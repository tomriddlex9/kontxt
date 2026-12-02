"""Framing headers must not bypass bounded request parsing."""

import asyncio

import pytest

from app.request_limits import MAX_REQUEST_BYTES, RequestBodyLimitMiddleware

pytest_plugins = ["test_studio"]


@pytest.mark.parametrize("length,status,code", [(str(MAX_REQUEST_BYTES + 1), 413, "body_too_large"), ("-1", 400, "invalid_length")])
def test_declared_length_errors_keep_correlation_and_security_headers(client, length, status, code):
    response = client.post("/v1/auth/login", content=b"{}", headers={"content-type": "application/json", "content-length": length})
    assert response.status_code == status and response.json()["code"] == code
    assert response.json()["trace_id"] == response.headers["x-trace-id"]
    assert response.headers["x-request-id"]
    assert response.headers["cache-control"] == "no-store"


def test_chunked_request_exceeding_limit_is_rejected_before_contract_parsing(client):
    chunks = iter([b'{"email":"', b"x" * MAX_REQUEST_BYTES, b'","password":"invalid-test-password"}'])
    response = client.post("/v1/auth/login", content=chunks, headers={"content-type": "application/json"})
    assert response.status_code == 413
    assert response.json()["code"] == "body_too_large"
    assert response.json()["trace_id"] == response.headers["x-trace-id"]
    assert response.headers["cache-control"] == "no-store"


def test_accepted_stream_reaches_application_exactly_and_limit_counts_all_chunks():
    async def exercise(chunks, maximum):
        incoming = iter([{"type": "http.request", "body": chunk, "more_body": index < len(chunks) - 1}
                         for index, chunk in enumerate(chunks)])
        outgoing, consumed = [], []

        async def receive():
            return next(incoming)

        async def send(message):
            outgoing.append(message)

        async def downstream(scope, receive, send):
            consumed.append((await receive())["body"])

        await RequestBodyLimitMiddleware(downstream, maximum=maximum)(
            {"type": "http", "method": "POST", "headers": []}, receive, send,
        )
        return outgoing, consumed

    outgoing, consumed = asyncio.run(exercise([b"abc", b"def"], 6))
    assert consumed == [b"abcdef"] and not outgoing
    outgoing, consumed = asyncio.run(exercise([b"abc", b"def", b"g"], 6))
    assert not consumed
    assert outgoing[0]["type"] == "http.response.start" and outgoing[0]["status"] == 413
