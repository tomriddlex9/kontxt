# Context Studio repository instructions

Read `docs/Helio Context Layer — Product, UX & Architecture Plan.md` and the area instructions before changing behavior. Frontend rules live in `apps/web/AGENTS.md`.

- Use Context terminology in UI, identifiers, APIs, tests, and documentation.
- `packages/contracts/schemas/models.schema.json` owns shared document shapes. Change schemas first and run `pnpm codegen`; never hand-edit generated models or fixtures.
- Keep outcome evaluation in Go CEL. Frontend and Python render/request packages, never invent outcomes.
- Agents propose; authorized people accept, approve, and publish. Published versions are immutable.
- Keep secrets, tokens, raw questions, prompts, and employee values out of logs.
- Protect domain boundaries and do not bypass authorization for fixture or cached reads.
- Run checks relevant to changes and report failures accurately. The offline CEL subset is not production validation.
- Preserve user work. No destructive Git cleanup or automatic commits.
