"""Mapping samples use a bounded Go request without changing authored bindings."""
import copy

import httpx
from sqlalchemy import func, select
from test_studio import login, working_copy

from app.application.contexts import document
from app.db import AuditEvent, VersionRecord

pytest_plugins = ["test_studio"]


def test_mapping_sample_requires_actual_test_grant_and_preserves_authoring(client, monkeypatch):
    admin, owner = login(client), login(client, "owner@context.local")
    detail = working_copy(client, admin)
    base = f"/v1/contexts/ctx_wfa/versions/{detail['version']}"
    route = base + "/bindings/g_vpn:sample"
    body = {"employeeId": "E1042", "target": {"kind": "field", "fieldId": "device.device.vpn_enrolled"}}
    calls = []
    def sample(*args, **kwargs):
        calls.append(kwargs["json"])
        return httpx.Response(200, json={"source": "device.vpn_enrolled", "available": True, "value": True, "masked": False, "cached": False})
    monkeypatch.setattr("app.application.mapping_samples.httpx.post", sample)
    assert client.post(route, headers=owner, json=body).status_code == 403
    assert client.post(route, headers=login(client, "priya@context.local"), json=body).status_code == 403
    assert not calls
    assert client.patch(base + "/data", headers=owner, json={"patch": {"accessRequested": ["dp_device"]}}).status_code == 200
    assert client.post(base + "/access/dp_device:decide", headers=login(client, "data@context.local"),
                       json={"env": "test", "result": "granted", "reason": "Synthetic mapping check"}).status_code == 200
    before = client.get("/v1/contexts/ctx_wfa", headers=owner).json()["assembly"]
    response = client.post(route, headers=owner, json=body)
    assert response.status_code == 200, response.text
    assert response.json()["available"] and response.json()["value"] is True
    execution = calls[0]
    assert execution["binding"]["var"] == "request.sample"
    assert execution["access"] == [{"data_product": "device", "mode": "test", "fields": ["vpn_enrolled"]}]
    assert execution["actor"]["id"] == "usr_owner" and "admin" not in execution["actor"]["roles"]
    assert "employee_id" not in execution["actor"]
    assert client.get("/v1/contexts/ctx_wfa", headers=owner).json()["assembly"] == before
    with client.app.state.session_factory() as db:
        event = db.scalar(select(AuditEvent).where(AuditEvent.action == "mapping.sampled"))
        assert "value" not in event.detail and "input" not in event.detail and "employeeId" not in event.detail


def test_mapping_samples_enforce_catalog_pii_and_typed_question_and_derived_whitelist(client, monkeypatch):
    admin = login(client)
    detail = working_copy(client, admin)
    base = f"/v1/contexts/ctx_wfa/versions/{detail['version']}/bindings/"
    calls = []
    def sample(*args, **kwargs):
        calls.append(kwargs["json"])
        binding = kwargs["json"]["binding"]
        return httpx.Response(200, json={"source": binding["source"], "available": True,
                              "value": kwargs["json"].get("input", 365), "masked": False, "cached": False})
    monkeypatch.setattr("app.application.mapping_samples.httpx.post", sample)
    good = client.post(base + "g_tenure:sample", headers=admin, json={"employeeId": "E1042",
                       "target": {"kind": "derived", "expr": "today - date_of_joining", "from": "hris.employee.date_of_joining"}})
    assert good.status_code == 200, good.text
    assert calls[-1]["binding"]["expr"] == "days_since(hris.date_of_joining)"
    assert calls[-1]["access"][0]["mode"] == "test"
    question = client.post(base + "g_vpn:sample", headers=admin,
                           json={"employeeId": "E1042", "target": {"kind": "question"}, "input": False})
    assert question.status_code == 200 and question.json()["value"] is False
    assert calls[-1]["input"] is False and calls[-1]["access"] == []
    assert calls[-1]["binding"]["source"] == "question"
    for body in [
        {"employeeId": "E1042", "target": {"kind": "question"}, "input": {"nested": "not bool"}},
        {"employeeId": "E1042", "target": {"kind": "field", "fieldId": "device.device.vpn_enrolled"}, "pii": False},
        {"employeeId": "unknown", "target": {"kind": "question"}, "input": True},
        {"employeeId": "E1042", "target": {"kind": "derived", "expr": "arbitrary(hris.date_of_joining)", "from": "hris.employee.date_of_joining"}},
    ]:
        count = len(calls)
        assert client.post(base + "g_vpn:sample", headers=admin, json=body).status_code == 422
        assert len(calls) == count
    with client.app.state.session_factory.begin() as db:
        product = document(db, "dataProducts", "dp_device")
        value = copy.deepcopy(product.document)
        for table in value["tables"]:
            for field in table["fields"]:
                if field["name"] == "vpn_enrolled":
                    field["pii"] = True
        product.document = value
        version = db.get(VersionRecord, f"ctx_wfa@{detail['version']}")
        version.assembly = {**version.assembly, "accessGrants": {"dp_device": {"test": "granted"}}}
    masked = client.post(base + "g_vpn:sample", headers=admin, json={"employeeId": "E1042",
                         "target": {"kind": "field", "fieldId": "device.device.vpn_enrolled"}})
    assert masked.status_code == 200 and masked.json()["value"] == "***" and masked.json()["masked"]
    assert calls[-1]["binding"]["pii"] is True


def test_mapping_sample_unavailable_upstream_does_not_save_evidence(client, monkeypatch):
    admin = login(client)
    detail = working_copy(client, admin)
    route = f"/v1/contexts/ctx_wfa/versions/{detail['version']}/bindings/g_tenure:sample"
    monkeypatch.setattr("app.application.mapping_samples.httpx.post", lambda *a, **k: httpx.Response(503))
    with client.app.state.session_factory() as db:
        audits = db.scalar(select(func.count(AuditEvent.id)))
    response = client.post(route, headers=admin, json={"employeeId": "E1042", "target": {"kind": "question"}, "input": 1})
    assert response.status_code == 503
    with client.app.state.session_factory() as db:
        assert db.scalar(select(func.count(AuditEvent.id))) == audits
        assert db.get(VersionRecord, f"ctx_wfa@{detail['version']}").assembly["tests"] is None


def test_derived_sample_calculations_require_exact_catalog_arguments(client, monkeypatch):
    admin = login(client)
    detail = working_copy(client, admin)
    route = f"/v1/contexts/ctx_wfa/versions/{detail['version']}/bindings/g_tenure:sample"
    calls = []

    def sample(*args, **kwargs):
        calls.append(kwargs["json"])
        return httpx.Response(200, json={"source": "hris.date_of_joining", "available": True,
                              "value": 365, "masked": False, "cached": False})

    monkeypatch.setattr("app.application.mapping_samples.httpx.post", sample)
    for function in ("days_since", "working_days_until"):
        for argument in ("hris.employee.date_of_joining", "hris.date_of_joining"):
            response = client.post(route, headers=admin, json={"employeeId": "E1042", "target": {
                "kind": "derived", "expr": f"{function}({argument})", "from": "hris.employee.date_of_joining"}})
            assert response.status_code == 200
            assert calls[-1]["binding"]["expr"] == f"{function}(hris.date_of_joining)"
    for expression in (
        "days_since(" + "days_since((" * 5000,
        "days_since(hris.date_of_joining))",
        "days_since(leave.start_date)",
        "days_since( hris.date_of_joining)",
        "working_days_until(hris.date_of_joining) trailing",
    ):
        count = len(calls)
        response = client.post(route, headers=admin, json={"employeeId": "E1042", "target": {
            "kind": "derived", "expr": expression, "from": "hris.employee.date_of_joining"}})
        assert response.status_code == 422
        assert response.json()["code"] == "unsupported_calculation"
        assert len(calls) == count
