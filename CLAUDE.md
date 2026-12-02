# Context Studio coding-agent entrypoint

Read [AGENTS.md](AGENTS.md) first; its repository safeguards apply to all work. Read [the documentation index](docs/README.md) for the product overview, implementation status, architecture and task-specific reading order.

The existing application is a Next.js frontend/BFF, Python Studio API and Temporal worker, and Go CEL runtime. Sources, versioned Data Products and semantic bindings are an accepted extension whose implementation status must be checked rather than inferred from the design.

Before implementation:

1. Inspect the working tree and preserve user changes.
2. Read the original product plan and applicable area `AGENTS.md`.
3. Follow canonical schema/codegen ownership and v1 compatibility requirements.
4. Use the implementation backlog and current delivery log to choose the next uncompleted task.
5. Run checks relevant to the change and record actual results, limitations and external prerequisites.

Do not copy private logs, credentials, source records, raw questions or prompts into documentation. Do not automatically commit, push, merge, provision external accounts or claim live connector verification without the corresponding authorization and evidence.

Area instructions: [frontend](apps/web/AGENTS.md), [Studio](services/studio/AGENTS.md), [runtime](services/orchestrator/AGENTS.md), [connectors](services/connectors/AGENTS.md), and [contracts](packages/contracts/AGENTS.md).
