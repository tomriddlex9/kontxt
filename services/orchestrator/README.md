# Context runtime

This Go service executes governed Contexts using cel-go, OPA, and authenticated local identities (Go 1.27.4 or newer; Docker uses the patched Go 1.27.4 builder). It serves signed, immutable Context versions, fixture data, Context packages, and an authenticated MCP endpoint. It does not call an LLM to produce an outcome.

Run `make bootstrap` and `make seed` at the repository root first. The root development tooling supplies the key paths, signed manifests, exported synthetic source snapshots, service token, and Studio URL. Startup requires `LOCAL_FIXTURES=true`; production connectors are deliberately unconfigured.

Required environment:

- `MANIFEST_PUBLIC_KEY_FILE`, `ACCESS_PUBLIC_KEY_FILE`: Ed25519 PKIX public PEMs.
- `MANIFEST_DIR`: signed manifests; `*.source.json` files are not loaded.
- `DATA_DIR`: live-mode synthetic JSON sources `hris`, `leave`, `remote`, `device` keyed by employee ID.
- `TEST_DATA_DIR`: a separate directory of test-only snapshots, including `TEST_*` boundary people. Startup refuses shared live/test directory paths. Live calls reject all `TEST_*` employee IDs.
- `DATA_MAX_STALENESS_SECONDS`: optional JSON map of product or product.field maximum cache ages; a stricter field age wins. Zero forces a live read.
- `RUN_SPOOL_DIR`, `RUN_SPOOL_KEY`: durable outbox directory and a separate base64-encoded 32-byte AES key; `RUN_SPOOL_MAX_BYTES` defaults to 64 MiB.
- `RUN_STATE_DIR`: optional encrypted retirement ledger directory, defaulting to a subdirectory of the spool.
- `PRINCIPAL_STORE_DIR`: optional encrypted machine-grant ledger, default `RUN_SPOOL_DIR/principals`. Startup restores version high-water marks but denies machine tokens until a full authoritative Studio snapshot succeeds. Human calls may start while machine synchronization is pending.
- `MANIFEST_STORE_DIR`: optional encrypted signed-manifest capsule directory, defaulting to `RUN_SPOOL_DIR/manifests`. Valid publications are committed before activation and restored before serving after restart.
- `INTERNAL_SERVICE_TOKEN`: at least 24 characters; used for manifest loading and run-record callbacks.
- `STUDIO_API_URL`: enables asynchronous run persistence. Omitting it explicitly logs that run history will not be retained.
- `ADDR`: listen address, default `:8080`.
- `OTEL_EXPORTER_OTLP_ENDPOINT`: optional OTLP HTTP collector; spans are still correlated locally when unset.

The development publisher canonicalizes sorted compact JSON, hashes the body excluding `manifest_hash` and `signature`, and signs `{context_id,version,manifest_hash}` as EdDSA JWS (`kid=local-manifest`). No unsigned or `sha256:dev` path exists. Access JWTs use `kid=local-access`, issuer `context-studio`, audience `context-runtime`, expiry, and explicit roles/domains.

API:

- `GET /healthz`, `GET /readyz`.
- `GET /v1/contexts`: permitted effective Live versions.
- `POST /v1/contexts/{id}:run`, `:resolve`: `{employee_id,inputs,mode,version?}`. Test-mode owners may supply `today` for reproducible examples. `:resolve` omits wording.
- `POST /v1/ask`: `{question,employee_id?,context_id?,inputs?,mode?,version?}`. The local bounded parser recognizes demonstrated leave/work-abroad questions using the selected cached Manifest input schema, including cloned Context IDs; callers can supply structured inputs. Unsupported questions ask for clarification.
- `POST /v1/principals`: internal service Bearer token plus a versioned app/agent grant; persists before acknowledgment and rejects stale/conflicting grant versions.
- `POST /v1/manifests`: internal service Bearer token plus signed Manifest body; validates and compiles CEL before activating. Loaded versions cannot be overwritten. Validated/compiled publications are encrypted and synced before activation; disk failure never activates an unrecorded version.
- `POST /v1/contexts/{id}:retire`: internal service token and `{reason}`; writes a durable encrypted tombstone, disables every version, and makes subsequent calls return 410. Restarting or reloading manifests cannot resurrect a retired Context.
- `POST /mcp`: authenticated JSON-RPC initialization, tool discovery and invocation. Generic `find_context`/`resolve_context` tools and one tool per permitted Live Context return structured package JSON in text content.
- `/contextstudio.v1.RuntimeService/{RunContext,ResolveContext,Ask}`: generated ConnectRPC handlers support Connect protobuf/JSON, gRPC, and gRPC-Web. The same port accepts HTTP/2 without TLS for local development (h2c). A verified Bearer JWT interceptor and shared `runPackage` use case preserve the REST authorization, evaluation, wording and durable-acceptance behavior.
- `/contextstudio.v1.StudioService/{ListContexts,GetContext,UpdateAssembly,GetReadiness,GetRun}`: when `STUDIO_API_URL` is configured, a design-time facade forwards the incoming opaque Studio Bearer session to the canonical Studio HTTP application API. Studio owns session verification, authorization, revision checks, audit and persistence. This path uses no Runtime JWT privilege and is outside the answer path. Unknown upstream document fields fail the generated DTO boundary; upstream errors map to Connect/gRPC status codes.

Every data read runs the embedded OPA policy before consulting the cache. It checks verified principal roles/domains, the Context's allowed callers/domains, self versus authorized preview, mode, product, and approved fields. New publications carry signed `governance.access` grants. Older local fixture artifacts derive a bounded allowance from their signed bindings and the known synthetic catalog; this compatibility path is unavailable to production connectors, which are unconfigured. Cache keys isolate caller, environment, source, subject, and selected fields; original source timestamps survive cache hits. Only approved fields are fetched into packages. Test and live reads use separate source registries. Preview grants retain the actual actor as `sub` while carrying only target asker rights, target employee/domain scope, and `preview_as`. Packages and operational audit logs retain both actor and subject identity. Preview grants cannot use test mode, inherit owner rights, or ask about a different named employee.

Packages record real UTC `created_at`, verified `caller_id`/`caller_kind`, normalized `mode`, and deterministic outcomes, rule results, conditions, facts/freshness, missing facts/owners, citations, trace ID and nine step timings. Eligibility uses approved Boolean rules; numeric value, classification and checklist outputs use an approved `intent.output_expr` CEL expression. Noneligibility results carry `outcome.status` and a null value when missing or inapplicable. Pinned eligibility chains merge conditions/rules/facts/citations with a maximum depth of two and cycle guards. Explicit one-record `source.field` equality joins refuse mismatched or missing links. Explicit exception predicates require an authored `allow` or `deny` effect. Allow rules override only named ordinary Boolean failures; missing facts stay unknown and denies dominate allows. Original failed statuses remain `not_met` with `overridden_by` links. Exception predicates report `applied`, `not_applicable` or `missing` and retain their exact source rule references. Generic value exceptions can use conditional output expressions. Explicit value units remain dimension metadata even for null/inapplicable results; units are never inferred. Arbitrary source queries and multi-record cardinalities remain outside the local fixture connector scope. Test snapshots use immutable `x.y.z-test.<12hex>` versions, selected only when explicitly pinned.

Operational logs are JSON and exclude questions, tokens and raw business facts. OpenTelemetry provides one run span, nine step spans with requirement numbers, and data-fetch spans; optional OTLP HTTP export includes data latency/freshness/cache metrics and spool backlog/delivery/backpressure counters.

Before returning an accepted outcome, the recorder encrypts its package and metadata using AES-256-GCM, writes a mode-0600 file atomically, and syncs it to disk. The background worker retries pending files after restart and deletes a record only after Studio acknowledges it with HTTP 201. Full or unavailable storage returns 503 without an accepted outcome. Corrupt ciphertext or a wrong key fails closed. Spool directories use mode 0700 and an exclusive process lock; keys are supplied separately. Shutdown may leave encrypted pending files for the next process. Back up and retain the spool key while pending records exist; changing it requires controlled migration.

Checks (from this directory):

```sh
GOCACHE=/tmp/kontxt-go-build GOMODCACHE=/tmp/kontxt-go-mod go test ./...
GOCACHE=/tmp/kontxt-go-build GOMODCACHE=/tmp/kontxt-go-mod go test -race ./...
GOCACHE=/tmp/kontxt-go-build GOMODCACHE=/tmp/kontxt-go-mod go vet ./...
GOCACHE=/tmp/kontxt-go-build GOMODCACHE=/tmp/kontxt-go-mod go run ./cmd/manifestcheck
```

The real cel-go suite covers 64 work-abroad combinations, leave thresholds/notice, missing conditions, signature/key failures, OPA roles/domains/grants/field/mode decisions, physical source separation, per-field freshness, immutable versions, chains/cycles/depth, join mismatches, all output types/units, explicit exception precedence/provenance, cloned Context question schemas, the four natural-language examples, HTTP packages, MCP calls, real HTTP/2-framed Connect protobuf/JSON/gRPC/gRPC-Web runtime calls, Studio RPC session/CRUD/error forwarding, encrypted restart delivery/backpressure/tampering, durable retirement, and signed publication restoration after restart. `-tags nocel` is a development-only fallback and is not the release correctness gate.

Machine clients use five-minute EdDSA JWTs carrying `caller_kind`, `allowed_contexts`, `employee_ids`, `grant_version`, domains, and an empty roles array. Every call checks the synchronized active registry version, explicit token scopes, the raw client ID in signed Context callers, and signed field grants through OPA. Machine clients cannot preview, test, inherit legacy fixture field allowances, or use wildcards. Grant changes invalidate previous still-valid tokens with 403; bad/expired JWTs return 401. A local per-client token bucket enforces the registry rate (1–100 requests/second); multiple replicas would require a shared limiter. The authoritative Studio mirror refreshes every 30 seconds; pushes are serialized with snapshots. This is a single-process local control-plane trust boundary authenticated with the internal service token. Packages include the exact `principal_grant_version` for historical audit.

MCP Context tools include `_meta.context_id` and `_meta.version`. Machine tool schemas expose scoped `employee_id` as transport metadata; it is removed before business input validation. A sole scoped employee may be defaulted, otherwise the caller must choose explicitly. Machine natural-language resolution defaults a Context only when exactly one permitted Context exists.

Signed binding `pii` tags preserve raw values only inside evaluation. Returned facts and tagged question inputs are `[redacted]`; retained natural-language questions are suppressed when sensitive question fields are used. Tags propagate through chained package composition. CEL output expressions cannot read a sensitive binding, including bracket, dynamic-index or whole-map access: publication returns `sensitive_output_restricted`. This guard examines the checked CEL AST, so quoted field names remain harmless literals. Source fetch errors mark step 5 `error` with safe generic detail; an absent record remains a missing fact rather than a connector outage.
