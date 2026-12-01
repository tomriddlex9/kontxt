# Context runtime

This Go service executes the local eligibility vertical slice using cel-go. It serves signed, immutable Context versions, fixture data, Context packages, and an authenticated MCP endpoint. It does not call an LLM to produce an outcome.

Run `make bootstrap` and `make seed` at the repository root first. The root development tooling supplies the key paths, signed manifests, exported synthetic source snapshots, service token, and Studio URL. Startup requires `LOCAL_FIXTURES=true`; production connectors are deliberately unconfigured.

Required environment:

- `MANIFEST_PUBLIC_KEY_FILE`, `ACCESS_PUBLIC_KEY_FILE`: Ed25519 PKIX public PEMs.
- `MANIFEST_DIR`: signed manifests; `*.source.json` files are not loaded.
- `DATA_DIR`: synthetic JSON sources `hris`, `leave`, `remote`, `device` keyed by employee ID.
- `INTERNAL_SERVICE_TOKEN`: at least 24 characters; used for manifest loading and run-record callbacks.
- `STUDIO_API_URL`: enables asynchronous run persistence. Omitting it explicitly logs that run history will not be retained.
- `ADDR`: listen address, default `:8080`.
- `OTEL_EXPORTER_OTLP_ENDPOINT`: optional OTLP HTTP collector; spans are still correlated locally when unset.

The development publisher canonicalizes sorted compact JSON, hashes the body excluding `manifest_hash` and `signature`, and signs `{context_id,version,manifest_hash}` as EdDSA JWS (`kid=local-manifest`). No unsigned or `sha256:dev` path exists. Access JWTs use `kid=local-access`, issuer `context-studio`, audience `context-runtime`, expiry, and explicit roles/domains.

API:

- `GET /healthz`, `GET /readyz`.
- `GET /v1/contexts`: permitted effective Live versions.
- `POST /v1/contexts/{id}:run`, `:resolve`: `{employee_id,inputs,mode,version?}`. Test-mode owners may supply `today` for reproducible examples. `:resolve` omits wording.
- `POST /v1/ask`: `{question,employee_id?,context_id?,inputs?,mode?,version?}`. The local bounded parser recognizes demonstrated leave/work-abroad questions; callers can supply structured inputs. Unsupported questions ask for clarification.
- `POST /v1/manifests`: internal service Bearer token plus signed Manifest body; validates and compiles CEL before activating. Live versions cannot be overwritten.
- `POST /mcp`: authenticated JSON-RPC initialization, tool discovery and invocation. Generic `find_context`/`resolve_context` tools and one tool per permitted Live Context return structured package JSON in text content.

Every runtime call checks role/domain and employee access before reading data. Askers can read only their own records; owner/admin/reviewer roles can preview within their domain. Cache keys isolate caller, environment, source, subject, and selected fields; original source timestamps survive cache hits. Only approved fields are fetched into packages. These are explicit **local fixture policies**, not production OPA policies.

Packages retain deterministic outcomes, rule results, conditions, facts/freshness, missing facts/owners, citations, trace ID and nine step timings. Eligibility uses approved Boolean rules; numeric value, classification and checklist outputs use an approved `intent.output_expr` CEL expression. Noneligibility results carry `outcome.status` and a null value when missing or inapplicable. Pinned eligibility chains merge conditions/rules/facts/citations with a maximum depth of two and cycle guards. Explicit one-record `source.field` equality joins refuse mismatched or missing links. Arbitrary source queries, multi-record cardinalities and exception override semantics remain unsupported and fail closed. Test snapshots use immutable `x.y.z-test.<12hex>` versions, selected only when explicitly pinned.

Operational logs are JSON and exclude questions, tokens and raw business facts. OpenTelemetry provides one run span plus nine step spans with requirement numbers. The bounded run recorder retries delivery to Studio three times and drains on graceful shutdown. Overflow, delivery failure and shutdown timeout produce correlated error events. This in-memory queue is not a durable outbox and can lose records on process failure; production requires durable delivery.

Checks (from this directory):

```sh
GOCACHE=/tmp/kontxt-go-build GOMODCACHE=/tmp/kontxt-go-mod go test ./...
GOCACHE=/tmp/kontxt-go-build GOMODCACHE=/tmp/kontxt-go-mod go test -race ./...
GOCACHE=/tmp/kontxt-go-build GOMODCACHE=/tmp/kontxt-go-mod go vet ./...
GOCACHE=/tmp/kontxt-go-build GOMODCACHE=/tmp/kontxt-go-mod go run ./cmd/manifestcheck
```

The real cel-go suite covers 64 work-abroad combinations, leave thresholds/notice, missing conditions, signature/key failures, permissions, cache/freshness isolation, immutable versions, chains/cycles/depth, join mismatches, all output types, the four natural-language examples, HTTP packages, MCP calls and run-record delivery. `-tags nocel` is a development-only fallback and is not the release correctness gate.
