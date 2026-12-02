# Runtime and Data Gateway instructions

Read the root `AGENTS.md` and runtime/binding architecture before changes.

- Go CEL owns all outcome and approved-formula evaluation. Agents, the frontend and connector adapters must not manufacture results.
- Preserve v1 signed bytes, wire contracts and recorded packages. Add v2 execution paths explicitly; do not silently reinterpret v1 fields or resign published versions.
- Authorize the current principal and approved resource/field scope before cache or source access. Recheck current grants and business-unit restrictions; local fixtures never authorize real sources.
- Compile only approved, exact-version binding and product plans. Graph or embedding outages must not change approved runtime meaning or select a different source silently.
- Distinguish connector failure, stale data, missing facts, invalid joins and ambiguous cardinality. Never substitute guessed facts or partial aggregations as complete results.
- Keep cache keys scoped by identity, mode, approved product version, selector and projected fields. Respect cancellation, deadlines, bounded work and source freshness.
- Retain exact saved packages and existing privacy-safe telemetry. Run real CEL tests, race checks, vet and pinned lint tooling; `nocel` is not production validation.
