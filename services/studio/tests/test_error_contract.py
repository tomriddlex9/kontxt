"""Framework and unexpected failures obey the same privacy-safe error boundary."""

import pytest

pytest_plugins = ["test_studio"]


@pytest.mark.parametrize("method,path,content,status,code", [
    ("GET", "/v1/unknown-route", None, 404, "not_found"),
    ("DELETE", "/v1/auth/login", None, 405, "method_not_allowed"),
    ("POST", "/v1/auth/login", b"{", 422, "invalid_request"),
])
def test_framework_errors_have_canonical_fields_and_correlation(client, method, path, content, status, code):
    response = client.request(method, path, content=content, headers={"content-type": "application/json"})
    assert response.status_code == status
    assert response.json()["code"] == code and response.json()["message"]
    assert response.json()["trace_id"] == response.headers["x-trace-id"]
    assert response.headers["cache-control"] == "no-store"
    if status == 405:
        assert "POST" in response.headers["allow"]


def test_unexpected_errors_never_expose_exception_contents(client, capfd):
    private_canary = "synthetic-private-error-content"

    @client.app.get("/_test/unexpected")
    def fail_unexpectedly():
        raise ValueError(private_canary)

    response = client.get("/_test/unexpected")
    assert response.status_code == 500
    assert response.json()["code"] == "internal_error"
    assert response.json()["trace_id"] == response.headers["x-trace-id"]
    assert private_canary not in response.text
    assert private_canary not in capfd.readouterr().err
