"""Exercise the real runtime with the pinned official MCP Python SDK.

Run: UV_CACHE_DIR=/tmp/context-studio-mcp-cache uv run --isolated --no-project \
    --with mcp==1.26.0 python tools/dev/mcp-check.py
Only scalar verification counts are printed. Tokens and packages stay in memory.
"""
import asyncio
import importlib.metadata
import json
import logging
import os
from datetime import date, timedelta
from pathlib import Path

import httpx
from mcp import ClientSession
from mcp.client.streamable_http import streamablehttp_client

STATE = {"stage": "configuration"}

ROOT = Path(__file__).resolve().parents[2]
for line in (ROOT / ".env").read_text().splitlines():
    if line and not line.startswith("#") and "=" in line:
        key, value = line.split("=", 1)
        os.environ.setdefault(key, value)
logging.getLogger("httpx").setLevel(logging.WARNING)
logging.getLogger("mcp").setLevel(logging.WARNING)


async def main():
    runtime = os.environ["ORCHESTRATOR_URL"].rstrip("/")
    studio = os.environ["STUDIO_API_URL"].rstrip("/")
    session = None
    token = os.environ.get("MCP_BEARER_TOKEN")
    async with httpx.AsyncClient(timeout=15) as client:
        try:
            if not token:
                STATE["stage"] = "login"
                response = await client.post(studio + "/v1/auth/login", json={
                    "email": "admin@context.local", "password": os.environ["SEED_ADMIN_PASSWORD"]})
                response.raise_for_status()
                session = response.json()["session_token"]
                STATE["stage"] = "access_claim"
                response = await client.get(studio + "/v1/auth/me", headers={"Authorization": "Bearer " + session})
                response.raise_for_status()
                token = response.json()["access_token"]
            STATE["stage"] = "streamable_http"
            async with streamablehttp_client(runtime + "/mcp", headers={"Authorization": "Bearer " + token}) as streams:
                async with ClientSession(streams[0], streams[1]) as mcp:
                    STATE["stage"] = "initialize"
                    initialized = await mcp.initialize()
                    STATE["protocolVersion"] = initialized.protocolVersion
                    assert initialized.protocolVersion == "2025-06-18", "Unsupported negotiated protocol"
                    STATE["stage"] = "ping"
                    await mcp.send_ping()
                    STATE["stage"] = "list_tools"
                    listing = await mcp.list_tools()
                    tool = next(t for t in listing.tools if
                                (t.model_dump(by_alias=True).get("_meta") or {}).get("context_id") == "ctx_wfa")
                    assert "employee_id" not in tool.inputSchema.get("properties", {}), "Transport changed business schema"
                    packages = []
                    for employee, expected in (("E1042", "yes_with_conditions"), ("E1107", "no"),
                                               ("E1219", "no"), ("E1301", "cant_decide")):
                        STATE["stage"] = "tools_call"
                        result = await mcp.call_tool(tool.name, {
                            "days": 5, "start_date": (date.today() + timedelta(days=30)).isoformat(),
                            "abroad_days": 10, "destination": "Dubai"}, meta={"helio/employee_id": employee})
                        assert not result.isError, "MCP tool reported an error"
                        package = json.loads(result.content[0].text)
                        assert package["outcome"]["value"] == expected, "MCP outcome changed"
                        assert package["rules"] and package["facts"] and package["citations"], "MCP provenance absent"
                        packages.append(len(result.content[0].text.encode("utf-8")))
                    print(json.dumps({"sdk": "mcp", "sdkVersion": importlib.metadata.version("mcp"),
                                      "protocolVersion": initialized.protocolVersion, "transport": "streamable-http",
                                      "pingPassed": True, "discoveryPassed": True, "casesPassed": len(packages),
                                      "maximumPackageBytes": max(packages)}, indent=2))
        finally:
            if session:
                await client.post(studio + "/v1/auth/logout", headers={"Authorization": "Bearer " + session})


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except Exception as error:
        # SDK validation errors can embed response content; never echo details.
        def classes(value):
            if isinstance(value, BaseExceptionGroup):
                return [name for child in value.exceptions for name in classes(child)]
            return [type(value).__name__]
        print(json.dumps({"mcpCheck": "failed", "errorClasses": classes(error), **STATE}))
        raise SystemExit(1) from None
