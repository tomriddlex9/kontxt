# Studio API and workflow instructions

Read the root `AGENTS.md`, current delivery status, and relevant architecture specs before behavior changes.

- HTTP adapters validate canonical documents and delegate to application use cases. Database models and migrations belong to infrastructure; authorization and lifecycle rules must not live only in HTTP handlers.
- Keep outcomes and formula execution in Go CEL. Python owns metadata, proposal orchestration, comparison of recorded evidence, governance and persistence.
- Use current authenticated users, roles, memberships and domains. Source metadata needs explicit business-unit membership even for a platform administrator; never use the v1 administrator domain bypass to grant v2 scope access.
- Keep approval/audit and source state changes in one database transaction. Store safe IDs and error classes in audit detail, never endpoint values, credentials, source rows or whole request bodies.
- Publish immutable contract versions; data-only refreshes must follow the approved refresh policy. A pending or requested operation is not completed evidence.
- Add numbered checksum-verified migrations; never edit an applied migration or clear data to resolve drift. Preserve v1 published records during backfills.
- Temporal payloads carry safe identifiers, trace context and fingerprints, not secrets, source records or embedding inputs.
- Run strict mypy, Ruff, relevant API/authorization tests, and actual PostgreSQL checks for migrations/RLS. SQLite tests do not certify PostgreSQL policy behavior.
