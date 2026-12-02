# Shared contract instructions

Read the root `AGENTS.md` and relevant accepted source/binding specs.

- `schemas/models.schema.json` is the canonical shared document source. Change it first and run `pnpm codegen`; never hand-edit generated TypeScript, Zod, Python, Go or fixtures.
- Preserve every existing v1 definition and signed wire format. Add separately named v2 documents and explicit versioned transport paths.
- Keep public source configuration strictly nonsecret. Mutation contracts must not accept readiness, test evidence, grants or approval state that only trusted commands can establish.
- Represent organization/business-unit/domain scope and exact Context/intent/KP/DP version references explicitly. Distinguish metadata versions from data snapshots.
- Use portable schema constructs supported by every generator. Add meaningful cross-language validation and compatibility checks rather than relying solely on TypeScript types.
- Recorded public Manifest fixtures fingerprint schema provenance. Refresh them only through the official recording tool when inputs change; fixture signatures never establish runtime authority.
