"""Authorize a candidate mapping and evaluate it through the Go test gateway."""
from datetime import date

import httpx
from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.application.contexts import context, docs, document, terms_for, version
from app.auth import fail, visible_domain
from app.config import Settings
from app.contracts import validate
from app.db import User, audit
from app.types import JsonObject


def question_value(kind: str, value: object) -> None:
    valid = (isinstance(value, bool) if kind == "bool" else
             isinstance(value, (int, float)) and not isinstance(value, bool) if kind == "number" else
             isinstance(value, str))
    if kind == "date" and isinstance(value, str):
        try:
            date.fromisoformat(value)
        except ValueError:
            valid = False
    if not valid:
        fail(422, "sample_input_type", "Provide a sample question value with the glossary term's declared type")


def sample_mapping(db: Session, settings: Settings, actor: User, context_id: str, version_id: str, term_id: str, body: JsonObject) -> JsonObject:
    body = validate("MappingSampleRequest", body)
    row = context(db, context_id, actor, edit=True)
    candidate = version(db, row, version_id)
    if candidate.state in {"retired", "test"}:
        fail(409, "sample_version_unavailable", "Use an active Context version to test a candidate mapping")
    term = next((item for item in terms_for(db, candidate.document) if item["id"] == term_id), None)
    term_record = document(db, "glossary", term_id)
    if not term or not term_record or not visible_domain(actor, term_record.domain):
        fail(422, "sample_term_unavailable", "Choose a visible glossary term used by this version's policy pins")
    employee = document(db, "employees", body["employeeId"])
    if not employee or not visible_domain(actor, employee.domain):
        fail(422, "sample_employee_unavailable", "Select a known synthetic employee available to your domains")
    target, access = body["target"], []
    binding = {"fact": term["name"], "var": "request.sample", "term_id": term_id}
    if target["kind"] == "question":
        if "input" not in body:
            fail(422, "sample_input_required", "Provide the typed sample question value to test this mapping")
        question_value(term["type"], body["input"])
        binding.update(source="question", field="sample")
    elif target["kind"] in {"field", "derived"}:
        field_id = target["fieldId"] if target["kind"] == "field" else target["from"]
        found = [(product, field) for product in docs(db, "dataProducts", actor)
                 for table in product["tables"] for field in table["fields"] if field["id"] == field_id]
        if len(found) != 1:
            fail(422, "sample_field_unavailable", "Choose one unambiguous field in the visible data catalog")
        product, field = found[0]
        source = product["id"].removeprefix("dp_")
        if source not in {"hris", "leave", "remote", "device"} or field_id.split(".")[0] != source:
            fail(422, "sample_source_unconfigured", "This catalog entry has no configured local test-data adapter")
        if product["id"] not in candidate.document["dataProducts"]:
            fail(422, "data_product_not_selected", "Select this data product in the Context before testing its mapping")
        grants = candidate.assembly.get("accessGrants", {}).get(product["id"], {})
        if product["access"] not in {"granted", "test"} and grants.get("test") != "granted":
            fail(403, "sample_test_access_required", "The named data owner must grant test access before sampling this field")
        pii = any(item.get("pii") for table in product["tables"] for item in table["fields"] if item["name"] == field["name"])
        binding.update(source=source, field=field["name"], owner=product["owner"], pii=bool(pii))
        if target["kind"] == "field":
            if field["type"] != term["type"]:
                fail(422, "mapping_type_mismatch", "Choose a field with the glossary term's declared type")
        else:
            if field["type"] != "date" or term["type"] != "number":
                fail(422, "mapping_type_mismatch", "Supported date calculations produce a number from a date field")
            expression = target["expr"]
            if expression == "today - date_of_joining" and source == "hris" and field["name"] == "date_of_joining":
                function = "days_since"
            else:
                supported = {f"{name}({argument})": name
                             for name in ("days_since", "working_days_until")
                             for argument in (field_id, f"{source}.{field['name']}")}
                selected = supported.get(expression)
                if selected is None:
                    fail(422, "unsupported_calculation", "Use days_since or working_days_until with this exact catalog date field")
                function = selected
            binding.update(source="derived", expr=f"{function}({source}.{field['name']})")
            binding.pop("field")
        access = [{"data_product": source, "mode": "test", "fields": [field["name"]]}]
    else:
        fail(422, "sample_mapping_required", "Choose a field, supported calculation or typed question before testing")
    execution = {"employee_id": body["employeeId"], "domain": row.domain, "binding": binding, "access": access,
                 "actor": {"id": actor.id, "roles": actor.roles, "domains": actor.domains,
                           **({"employee_id": actor.employee_id} if actor.employee_id else {})},
                 **({"input": body["input"]} if "input" in body else {})}
    validate("MappingSampleExecution", execution)
    if not settings.internal_service_token:
        fail(503, "service_token_missing", "Configure the internal service identity before testing mappings")
    headers = {"Authorization": "Bearer " + settings.internal_service_token}
    from opentelemetry.propagate import inject
    inject(headers)
    try:
        response = httpx.post(settings.orchestrator_url + "/v1/internal/mapping-samples", json=execution, headers=headers, timeout=10)
    except httpx.RequestError:
        fail(503, "mapping_sample_unavailable", "The test-data gateway is unavailable. No mapping was saved")
    if response.status_code != 200:
        fail(403 if response.status_code == 403 else 422 if response.status_code < 500 else 503,
             "mapping_sample_rejected", "The test-data gateway could not evaluate this candidate with its current permissions")
    try:
        value = validate("MappingSampleValue", response.json())
    except (ValueError, HTTPException):
        fail(502, "mapping_sample_invalid_response", "The test-data gateway returned an invalid sample response")
    if binding.get("pii") or value["masked"]:
        value = {**value, "value": "***" if value["available"] else None, "masked": True}
    if not value["available"]:
        value = {**value, "value": None}
    if value["available"] and not value["masked"]:
        try:
            question_value(term["type"], value["value"])
        except HTTPException:
            value = {**value, "available": False, "value": None, "reason": "invalid_input"}
    result = validate("MappingSampleResult", {**value, "termId": term_id, "employeeId": body["employeeId"]})
    audit(db, actor.id, "mapping.sampled", f"{row.id}@{candidate.version}:{term_id}", row.domain,
          {"contextId": row.id, "version": candidate.version, "termId": term_id,
           "source": value["source"], "available": value["available"], "masked": value["masked"], "mode": "test"})
    return result
