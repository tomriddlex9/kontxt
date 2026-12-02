# Context Studio — Frontend Guide for Coding Agents

> Put this file at `apps/web/AGENTS.md` (and link it from `CLAUDE.md` if you use one).
> It is the source of truth for how the web app is structured, routed, wired to data and styled.
> When this guide and your defaults disagree, follow this guide. When this guide and
> `packages/contracts` disagree, the contracts win and this guide must be updated.

---

## 0. Read this first

**What we are building.** Context Studio is a separate web application that builds, governs and
serves **Contexts**. A Context is an approved, versioned assembly of policy rules (from Helio
Knowledge Products) joined to live business data, which answers one kind of question. People,
apps and AI agents use Contexts to get correct, explainable answers.

**The four tests.** Every screen and component must serve at least one:

| Test | In the UI this means |
| --- | --- |
| Correct | Outcomes shown come from the Orchestrator's rules. Never render an AI-generated verdict. |
| Explainable | Every outcome links to the rules, facts and source pages behind it (Why this answer?, trace). |
| Governed | Versions, pins, approvals and states are always visible; Live things are never edited in place. |
| Machine-usable | Everything a person sees about a run exists in the Context package; the UI renders the package, it never invents fields. |

**Hard rules for agents (do not break):**

1. Use the word **Context** for the central object. Never "Decision", "Recipe", "Rule set" or "Workflow".
2. Do not invent API fields. Types come from `src/lib/contracts` (generated). If you need a field that is not there, stop and propose a contract change.
3. Do not add a new colour, font, radius or shadow. Use the tokens in section 9.
4. Do not show an outcome without its rules and citations being reachable from the same card.
5. "Can't decide" is a first-class outcome. Never hide it, never replace it with a guess.
6. Agent output is always a **proposal** in the UI: it carries the Suggested marker until a person accepts it.
7. Every list and panel has loading, empty and error states (section 12).
8. Every interactive element is reachable by keyboard and has a visible focus ring.

---

## 1. Vocabulary (UI copy and code names)

| Concept | UI label | Code name | Never call it |
| --- | --- | --- | --- |
| Context | Context | `Context`, `context` | Decision, recipe |
| Context version | v1.3, "working copy" for an unpublished one | `ContextVersion` | revision, draft object |
| Context Assembly | Assembly | `assembly` | wizard, builder |
| Knowledge Product | Knowledge Product, KP (Engineer view) | `Kp` | policy doc |
| KP rule | Rule 5 | `KpRule` | clause |
| Compiled rule | (hidden unless Engineer view) CEL | `CompiledRule` | code |
| Glossary term | term, "business fact" in help text | `GlossaryTerm` | variable |
| Mapping | mapping | `Mapping` | binding (UI), wire |
| Data product | data product | `DataProduct` | database, table |
| Proposal (agent output) | Suggested | `Proposal` | AI answer |
| Run | run | `Run` | execution, job |
| Context package | Context package | `ContextPackage` | response blob |
| Outcome | Yes / Yes, with conditions / No / Can't decide / value / checklist | `Outcome` | verdict (UI) |
| Manifest | Manifest (Engineer view only) | `Manifest` | config |

Copy rules: sentence case everywhere; buttons say exactly what happens ("Accept mapping", "Send for approval", "Run examples"); the toast after an action uses the same verb ("Mapping accepted"); errors say what happened and how to fix it, never "Something went wrong".

---

## 2. Stack and commands

| Concern | Choice |
| --- | --- |
| Framework | Next.js 15, App Router, React 19, TypeScript strict |
| Styling | Tailwind CSS v4, shadcn/ui (Radix), `packages/theme` tokens |
| Fonts | Geist Sans (all text), Geist Mono (IDs, CEL, field paths, only in Engineer view) |
| Icons | lucide-react, 16 px default, `strokeWidth` 1.75 |
| Server state | TanStack Query v5 |
| Tables | TanStack Table v8 + shadcn `table` |
| Forms | React Hook Form + Zod (schemas generated from contracts) |
| Client UI state | Zustand (UI preferences only, see section 6) |
| Canvas | React Flow (`@xyflow/react`) |
| Charts | shadcn `chart` (Recharts) |
| Mocks | MSW v2, handlers generated from contract fixtures |
| Tests | Vitest + Testing Library, Storybook + axe, Playwright |

```bash
pnpm dev                 # Next dev server on :3000, MSW on when NEXT_PUBLIC_MOCKS=on
pnpm storybook           # component workshop on :6006
pnpm test                # unit tests
pnpm e2e                 # Playwright against MSW (or real services with MOCKS=off)
pnpm codegen             # regenerate src/lib/contracts from packages/contracts
pnpm lint && pnpm typecheck
pnpm dlx shadcn@latest add <component>   # only components listed in section 8
```

---

## 3. Folder structure

```text
apps/web/
  AGENTS.md                      # this file
  src/
    app/
      layout.tsx                 # <html>, fonts, Providers (Query, Tooltip, Toaster), MSW boot in dev
      (app)/
        layout.tsx               # SidebarProvider + AppSidebar + TopBar + <main>
        page.tsx                 # redirects by role: askers -> /ask, owners -> /contexts
        ask/page.tsx
        contexts/
          page.tsx               # catalog
          loading.tsx
          [contextId]/
            page.tsx             # detail (tabs via ?tab=)
            loading.tsx
            not-found.tsx
            assemble/page.tsx    # Assembly (step via ?step=)
            runs/[runId]/page.tsx
        inbox/page.tsx
        knowledge/page.tsx
        knowledge/[kpId]/page.tsx
        data/page.tsx            # tabs via ?tab=products|glossary|canvas
        data/products/[productId]/page.tsx
        runs/page.tsx
        settings/page.tsx        # tabs via ?tab=
        admin/page.tsx           # tabs via ?tab=
      api/                       # backend-for-frontend route handlers (server only)
        ask/route.ts
        contexts/[...path]/route.ts      # proxy to Studio API with session token
        agent-runs/[id]/events/route.ts  # SSE passthrough
      error.tsx
      not-found.tsx
    components/
      ui/                        # shadcn source. Edit only for theming. No product logic here.
      shell/                     # AppSidebar, TopBar, CommandMenu, KpSyncBadge, PreviewAsMenu, DomainSwitcher
      shared/                    # PageHeader, StatCard, EmptyState, ErrorState, Sparkline, EngineerOnly, Code
      context/                   # ContextCard, ContextStatePill, TrustChips, VersionRail, PackageView, LogicFlow
      assembly/                  # StepNav, ReadinessRail, SuggestionBadge, LivePreview, AgentActivityFeed
      assembly/steps/            # DescribeStep, KnowledgeStep, DataStep, LogicStep, TestStep, PublishStep
      mapping/                   # MappingCanvas, TermNode, FieldNode, DataProductGroup, MappingPanel
      ask/                       # AskBox, UnderstoodChips, AnswerCard, CantDecideNotice
      trace/                     # TraceTimeline, RuleResultList, FactsTable
      knowledge/                 # KpRuleCard, ThresholdList, UsedByList
      data/                      # DataProductCard, FieldRow, GlossaryTable
      inbox/                     # InboxRow, InboxList
      runs/                      # RunsTable, OutcomePill
      admin/                     # HealthTiles, StepLatencyChart, AuditTable
    lib/
      contracts/                 # GENERATED. Never edit by hand.
      api/
        client.ts                # fetch wrapper: base URL, auth header (server), error mapping
        keys.ts                  # TanStack Query key factory
        contexts.ts, assembly.ts, runs.ts, knowledge.ts, data.ts, inbox.ts, admin.ts
      hooks/                     # useContext, useAssembly, useAgentRun (SSE), useAsk, useEngineerView
      store/ui.ts                # Zustand: engineerView, previewAs, domain
      format.ts                  # dates, numbers, durations, versions
      copy.ts                    # shared UI strings (outcome labels, state labels)
      utils.ts                   # cn()
    mocks/
      browser.ts, handlers/*.ts  # MSW
      fixtures/*.json            # generated from db/seed via tools/codegen
  e2e/                           # Playwright specs, one per screen + acceptance.spec.ts
  .storybook/
```

Rules:
- One component per file, named export, file name in kebab-case, component in PascalCase.
- `components/ui` is shadcn only. Product components import from it; never the other way.
- A product component lives in the folder of the area that owns it. If two areas need it, move it to `shared/`.
- No barrel `index.ts` files (they break tree-shaking and server/client boundaries).

---

## 4. Routing

All app routes live under the `(app)` route group, which renders the shell. URL search params are the
state for tabs, steps and filters, so every view is linkable and the back button works.

| Route | File | Render | Search params | Loads (API) | Main components | Who sees it |
| --- | --- | --- | --- | --- | --- | --- |
| `/` | `(app)/page.tsx` | server | — | session role | redirect | all |
| `/ask` | `ask/page.tsx` | server shell + client island | `q` (prefill) | `POST /api/ask` | `AskBox`, `UnderstoodChips`, `AnswerCard`, `TraceTimeline` | askers and above |
| `/contexts` | `contexts/page.tsx` | server (list) + client filters | `state` (`live`\|`in_review`\|`attention`\|`drafts`\|`suggested`\|`all`), `domain`, `q` | `GET /v1/contexts` | `StatCard`×4, `SuggestedContextCard`, `ContextCard`, `CreateContextDialog` | owners, reviewers |
| `/contexts/[contextId]` | `[contextId]/page.tsx` | server + client tabs | `tab` (`overview`\|`logic`\|`sources`\|`examples`\|`activity`\|`package`), `v` (version) | `GET /v1/contexts/{id}` | `TrustChips`, `Tabs`, `LogicFlow`, `ExamplesTable`, `VersionRail`, `PackageView` | owners, reviewers |
| `/contexts/[contextId]/assemble` | `assemble/page.tsx` | client | `step` (`describe`\|`knowledge`\|`data`\|`logic`\|`test`\|`publish`), `v` | `GET …/versions/{v}`, `GET …/readiness`, SSE agent runs | `StepNav`, step components, `ReadinessRail`, `LivePreview`, `AgentActivityFeed` | Context owner |
| `/contexts/[contextId]/runs/[runId]` | `runs/[runId]/page.tsx` | server | — | `GET /v1/runs/{id}` | `PackageView`, `TraceTimeline`, `RuleResultList`, `FactsTable` | owners, reviewers |
| `/inbox` | `inbox/page.tsx` | server + client actions | `group` (`needs`\|`waiting`\|`done`) | `GET /v1/inbox` | `InboxList`, `InboxRow` | all signed-in |
| `/knowledge` | `knowledge/page.tsx` | server | `q`, `domain` | `GET /v1/knowledge` | `StatCard`, KP table | owners |
| `/knowledge/[kpId]` | `knowledge/[kpId]/page.tsx` | server + client tabs | `tab` (`overview`\|`rules`\|`keywords`\|`glossary`), `v` | `GET /v1/knowledge/{id}` | `KpRuleCard`, `ThresholdList`, `UsedByList` | owners |
| `/data` | `data/page.tsx` | client | `tab` (`products`\|`glossary`\|`canvas`), `product` | `GET /v1/data-products`, `GET /v1/glossary` | `DataProductCard`, `GlossaryTable`, `MappingCanvas` | owners, data owners |
| `/data/products/[productId]` | page | server | — | `GET /v1/data-products/{id}/fields` | `FieldRow`, access panel | data owners |
| `/runs` | `runs/page.tsx` | server + client filters | `type` (`runs`\|`agents`\|`egress`), `outcome`, `mode`, `context` | `GET /v1/runs` | `RunsTable` | owners, admins |
| `/settings` | `settings/page.tsx` | client | `tab` (`defaults`\|`agents`\|`lifecycle`\|`egress`) | `GET /v1/settings` | `SettingRow`, `EgressStatus` | admins, domain admins |
| `/admin` | `admin/page.tsx` | client | `tab` (`health`\|`users`\|`audit`\|`api`\|`models`) | `GET /v1/health`, `/v1/audit`, … | `HealthTiles`, `StepLatencyChart`, `AuditTable` | admins |

Routing rules:
- Read search params with `useSearchParams` inside a `<Suspense>` client island, or from `searchParams` in a server page. Update them with `router.replace` (tabs, filters) or `router.push` (steps, so Back goes to the previous step).
- Every dynamic route has `loading.tsx` (skeletons matching the final layout) and calls `notFound()` for unknown ids.
- Role checks happen on the server (layout or page). The UI hides what a role cannot do; the API still enforces it.
- Breadcrumbs are derived from the route: `Contexts / Work from abroad after leave / Assembly`. Nested `runs` links to `/runs`.
- The command menu (Cmd+K) searches Contexts, KPs, glossary terms and pages; results navigate with `router.push`.

---

## 5. Data layer

**Contracts first.** `pnpm codegen` writes `src/lib/contracts/*.ts` (types + Zod schemas) from
`packages/contracts`. All API functions are typed with these. MSW fixtures are generated from the same
seed data, so mocks and the real API cannot drift.

**API client** (`lib/api/client.ts`):
- Browser calls go to Next.js route handlers (`/api/...`), which add the session token and forward to the Studio API or Orchestrator. The browser never holds an access token.
- Errors are normalised to `{ code, message, owner?, traceId? }` and thrown as `ApiError`.
- `ApiError.code === "missing_data"` is not an error for Ask: it becomes a "Can't decide" outcome.

**Query keys** (`lib/api/keys.ts`):

```ts
export const qk = {
  contexts: (f?: ContextFilter) => ["contexts", f] as const,
  context: (id: string, v?: string) => ["context", id, v ?? "live"] as const,
  readiness: (id: string, v: string) => ["context", id, v, "readiness"] as const,
  bindings: (id: string, v: string) => ["context", id, v, "bindings"] as const,
  run: (runId: string) => ["run", runId] as const,
  runs: (f?: RunFilter) => ["runs", f] as const,
  kp: (id: string, v?: string) => ["kp", id, v ?? "live"] as const,
  glossary: () => ["glossary"] as const,
  dataProducts: () => ["data-products"] as const,
  inbox: (g?: InboxGroup) => ["inbox", g] as const,
};
```

**Mutations:** optimistic for Assembly edits (accept proposal, change mapping, confirm rule), with rollback
on error and `toast.success("<Verb>ed")`. After a mutation that changes readiness, invalidate
`qk.readiness`. Publishing and approvals are **not** optimistic: show progress, then the result.

**Streaming:**
- `useAgentRun(runId)` subscribes to `/api/agent-runs/{id}/events` (SSE) and merges proposals into the
  Assembly cache as they arrive.
- Ask streams the wording after the outcome: render the outcome from the package immediately, then
  append wording when it arrives.

**Server vs client:** fetch in server components for first paint (catalog, detail, run, knowledge),
pass data to client islands as props, and hydrate TanStack Query with `HydrationBoundary` where the
island mutates it.

---

## 6. State rules

| State | Where it lives |
| --- | --- |
| Which tab, step, filter, version | URL search params |
| Server data (Contexts, runs, proposals…) | TanStack Query cache |
| Form drafts inside a step | React Hook Form, autosaved (debounced 800 ms) through a mutation |
| Engineer view, Preview as, domain | Zustand `store/ui.ts`, persisted to localStorage inside try/catch |
| Canvas viewport, selection | React Flow internal state, selection mirrored to `?term=` |

Do not put server data in Zustand. Do not put UI preferences in the URL.

**Engineer view** reveals: IDs, version hashes, CEL expressions, field paths, requirement numbers on
trace steps, the Manifest viewer. Wrap such content in `<EngineerOnly>`. Business users must be able to
do everything with Engineer view off.

**Preview as** runs Ask and package previews with another person's permissions. Show a persistent
banner in the TopBar while it is on, with "Stop previewing".

---

## 7. Component architecture

Four layers, each only importing from the layers below:

1. **`ui/`** — shadcn primitives, themed. No product knowledge.
2. **`shared/`** — product-agnostic building blocks (`PageHeader`, `StatCard`, `EmptyState`).
3. **Area components** (`context/`, `assembly/`, `mapping/`, …) — know about contracts, never fetch.
4. **Screens** (`app/**/page.tsx` + one client island per screen) — fetch, compose, handle routing.

Conventions:
- Props are typed from contracts (`ContextSummary`, `ContextPackage`), never `any` or loose objects.
- Area components are presentational: data in via props, events out via callbacks (`onAccept`, `onChange`). Fetching and mutations live in the screen island or a hook.
- Mark a file `"use client"` only if it uses state, effects, browser APIs or event handlers.
- Each area component ships with a Storybook story covering: default, loading, empty, error, and every status variant.

Component file template:

```tsx
"use client"; // only if needed
import { Badge } from "@/components/ui/badge";
import type { ContextState } from "@/lib/contracts";
import { stateLabel } from "@/lib/copy";

export interface ContextStatePillProps {
  state: ContextState;
}

/** Lifecycle state of a Context. Colour is never the only signal: the label is always shown. */
export function ContextStatePill({ state }: ContextStatePillProps) {
  const tone = { live: "success", suggested: "info", draft: "neutral", in_review: "warning",
    needs_attention: "warning", expiring: "warning", retired: "outline" }[state];
  return <Badge variant={tone} data-dot>{stateLabel[state]}</Badge>;
}
```

---

## 8. Component catalogue

### 8.1 shadcn/ui components (the only ones allowed)

`sidebar`, `breadcrumb`, `command`, `button`, `badge`, `card`, `tabs`, `table`, `dialog`, `sheet`,
`drawer`, `dropdown-menu`, `popover`, `hover-card`, `tooltip`, `form`, `input`, `textarea`, `select`,
`checkbox`, `radio-group`, `switch`, `toggle-group`, `calendar`, `accordion`, `collapsible`, `alert`,
`progress`, `skeleton`, `separator`, `scroll-area`, `resizable`, `sonner`, `chart`.

Variants added in our theme: `Badge` gets `success | warning | danger | info | neutral | outline`
and a `data-dot` attribute for the leading dot; `Button` keeps shadcn's variants and adds `brand`
(green, used only for "Send for approval" and "Publish").

### 8.2 Product components

| Component | Area | Built on | Props (key) | Used in |
| --- | --- | --- | --- | --- |
| `AppSidebar` | shell | `sidebar` | `role`, `inboxCount` | layout |
| `TopBar` | shell | `breadcrumb`, `switch`, `tooltip` | `crumbs` | layout |
| `CommandMenu` | shell | `command`, `dialog` | — | layout |
| `KpSyncBadge` | shell | `badge`, `tooltip` | `status: EgressStatus` | TopBar |
| `PreviewAsMenu` | shell | `dropdown-menu` | `people` | sidebar footer |
| `PageHeader` | shared | — | `title`, `description`, `actions`, `meta` | every screen |
| `StatCard` | shared | `card`, `hover-card` | `label`, `value`, `icon`, `href`, `items`, `active`, `tone` | catalog, knowledge |
| `EmptyState` / `ErrorState` | shared | `card`, `button` | `title`, `body`, `action` | every list |
| `Sparkline` | shared | svg | `values` | ContextCard |
| `EngineerOnly`, `Code` | shared | — | `children` | anywhere |
| `ContextCard` | context | `card`, `badge` | `context: ContextSummary` | catalog |
| `SuggestedContextCard` | context | `card`, `button` | `context`, `source: "egress" \| "handoff"` | catalog |
| `ContextStatePill` | context | `badge` | `state` | catalog, detail, Assembly |
| `TrustChips` | context | `badge` | `examples`, `pins`, `reviewBy`, `cantDecideRate` | detail |
| `VersionRail` | context | `card` | `versions`, `current` | detail |
| `LogicFlow` | context | React Flow | `manifest \| version` | detail, Assembly Logic |
| `PackageView` | context | `card`, `collapsible`, `table` | `pkg: ContextPackage`, `mode: "person" \| "agent"` | run page, detail Package tab |
| `CreateContextDialog` | context | `dialog`, `radio-group`, `textarea` | `onCreate` | catalog |
| `StepNav` | assembly | `tabs` | `steps`, `current`, `blocked` | Assembly |
| `ReadinessRail` | assembly | `card`, `button` | `blockers: Blocker[]`, `onFix` | Assembly |
| `SuggestionBadge` | assembly | `badge`, `tooltip`, `button` | `proposal: Proposal`, `onAccept`, `onReject` | all steps |
| `RuleCard` | assembly | `card`, `checkbox`, `alert` | `rule`, `compiled`, `onConfirm` | Knowledge step |
| `ConflictChooser` | assembly | `radio-group` | `conflict`, `onResolve` | Logic step |
| `ExamplesTable` | assembly | `table`, `badge` | `examples`, `results` | Test step, detail |
| `LivePreview` | assembly | `input`, `button`, `alert` | `contextId`, `version` | Assembly rail |
| `AgentActivityFeed` | assembly | `scroll-area` | `runs: AgentRun[]` | Assembly rail |
| `MappingCanvas` | mapping | React Flow, `toggle-group`, `resizable` | `terms`, `products`, `mappings`, `onChange`, `onRequestAccess` | Data step, `/data?tab=canvas` |
| `TermNode` / `FieldNode` / `DataProductGroup` | mapping | React Flow nodes | node data | MappingCanvas |
| `MappingPanel` | mapping | `card`, `button` | `mapping`, `samples`, `onAccept`, `onChange` | MappingCanvas |
| `AskBox` | ask | `input`, `button` | `onAsk`, `placeholder` | Ask |
| `UnderstoodChips` | ask | `popover`, `select`, `calendar`, `input` | `inputs`, `schema`, `onChange` | Ask |
| `AnswerCard` | ask | `card`, `collapsible`, `badge` | `pkg: ContextPackage` | Ask |
| `CantDecideNotice` | ask | `alert`, `button` | `missing`, `onNotify` | AnswerCard |
| `TraceTimeline` | trace | — | `steps: TraceStep[]`, `animate` | AnswerCard, run page |
| `RuleResultList` | trace | — | `rules: RuleResult[]` | AnswerCard, run page |
| `FactsTable` | trace | `table` | `facts` | run page, PackageView |
| `KpRuleCard` | knowledge | `card`, `badge` | `rule: KpRule` | KP detail, Knowledge step |
| `InboxRow` | inbox | `card`, `button` | `item: InboxItem`, `onDone` | Inbox |
| `RunsTable` | runs | `table` | `runs`, `filters` | Run history |
| `OutcomePill` | runs | `badge` | `outcome` | everywhere an outcome appears |
| `HealthTiles`, `StepLatencyChart`, `AuditTable` | admin | `card`, `chart`, `table` | metrics | Admin |

---

## 9. Look and feel

**Direction:** a Vercel-style system (dense, precise, hairline borders, Geist, no decoration) in
Helio's colours (navy-black sidebar, warm canvas, Helio star green as the single accent). The app must
feel like a sibling of the Helio KP app. Read real values from Helio's CSS before shipping; these
were taken from photos.

### 9.1 Theme tokens (`src/app/globals.css`)

```css
@import "tailwindcss";

:root {
  --background: #f5f1ea;          /* warm canvas */
  --foreground: #15161c;
  --card: #ffffff;
  --card-foreground: #15161c;
  --popover: #ffffff;
  --popover-foreground: #15161c;
  --muted: #eee8de;               /* sunken areas, chips */
  --muted-foreground: #5a564e;
  --subtle-foreground: #8b857a;   /* timestamps, hints */
  --surface: #fcfaf6;             /* table headers, panel footers */
  --border: #e3dccf;
  --border-strong: #cfc5b4;
  --input: #e3dccf;
  --ring: #1f9a50;
  --primary: #15161c;
  --primary-foreground: #ffffff;
  --secondary: #ffffff;
  --secondary-foreground: #15161c;
  --accent: #e4f4e8;
  --accent-foreground: #0f5a2d;
  --brand: #34c76f;               /* Helio star green: the only accent */
  --brand-strong: #1f9a50;
  --success: #1f9a50;  --success-bg: #e4f4e8;
  --warning: #a86a12;  --warning-bg: #f8ecd6;
  --destructive: #b83a26; --destructive-bg: #f8e3dd;
  --info: #2e5bc9;     --info-bg: #e5ecfa;
  --sidebar: #121319;
  --sidebar-foreground: #e9e6df;
  --sidebar-muted: #9a978f;
  --sidebar-accent: #1b1d26;
  --sidebar-border: #262935;
  --sidebar-primary: #34c76f;
  --chart-1: #1f9a50; --chart-2: #15161c; --chart-3: #a86a12; --chart-4: #2e5bc9; --chart-5: #8b857a;
  --radius: 0.5rem;               /* 8px cards; controls use radius-md = 6px */
}

@theme inline {
  --font-sans: var(--font-geist-sans), ui-sans-serif, system-ui;
  --font-mono: var(--font-geist-mono), ui-monospace;
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --color-card: var(--card);
  --color-muted: var(--muted);
  --color-muted-foreground: var(--muted-foreground);
  --color-subtle-foreground: var(--subtle-foreground);
  --color-surface: var(--surface);
  --color-border: var(--border);
  --color-border-strong: var(--border-strong);
  --color-primary: var(--primary);
  --color-primary-foreground: var(--primary-foreground);
  --color-accent: var(--accent);
  --color-accent-foreground: var(--accent-foreground);
  --color-brand: var(--brand);
  --color-brand-strong: var(--brand-strong);
  --color-success: var(--success);   --color-success-bg: var(--success-bg);
  --color-warning: var(--warning);   --color-warning-bg: var(--warning-bg);
  --color-destructive: var(--destructive); --color-destructive-bg: var(--destructive-bg);
  --color-info: var(--info);         --color-info-bg: var(--info-bg);
  --color-sidebar: var(--sidebar);
  --color-sidebar-foreground: var(--sidebar-foreground);
  --color-sidebar-accent: var(--sidebar-accent);
  --color-sidebar-border: var(--sidebar-border);
  --color-sidebar-primary: var(--sidebar-primary);
  --radius-sm: 4px; --radius-md: 6px; --radius-lg: 8px; --radius-xl: 12px;
}
```

Dark mode is not in scope for the first release. Do not add `dark:` classes.

### 9.2 Typography

| Role | Size / line height | Weight | Tracking | Example |
| --- | --- | --- | --- | --- |
| Page title | 24 / 32 | 600 | -0.02em | "Contexts" |
| Ask hero | 32 / 40 | 600 | -0.02em | "Ask about your policies" |
| Outcome headline | 20 / 28 | 600 | -0.01em | "Yes, Priya can take 5 days…" |
| Section title | 15 / 22 | 600 | -0.01em | "Readiness" |
| Body | 14 / 21 | 400 | 0 | paragraphs |
| UI text (default) | 13 / 20 | 400–500 | 0 | buttons, tables, nav |
| Small / meta | 12 / 16 | 400 | 0 | timestamps, owners |
| Micro | 11 / 14 | 500 | 0 | counts, badges in nav |
| Mono (Engineer view) | 12 / 18 | 400 | 0 | `ctx_hr_wfa`, CEL |

No ALL CAPS labels. No italic for emphasis (italic only for the word *Suggested* in prose). Numbers in
tables and stats use `tabular-nums`.

### 9.3 Layout and spacing

- Spacing scale: 4, 8, 12, 16, 20, 24, 32, 48. Page padding 24 (16 on mobile); section gap 32; card padding 16 (20 for content cards).
- Sidebar 240 px, fixed, full height. Top bar 56 px, sticky, canvas background at 90% with backdrop blur.
- Content max width 1240 px, left-aligned inside the main area.
- Detail and Assembly pages: main column + 300 px right rail (`grid-cols-[1fr_300px]`), rail sticky at `top-20`, rail drops below content under 1280 px.
- Grids: catalog cards 1 / 2 / 3 columns at sm / md / xl; stat cards 2 / 4 columns.
- Breakpoints: Tailwind defaults. Below `md` the sidebar becomes a `drawer` opened from the top bar.

### 9.4 Surfaces, borders, elevation

- Cards: white, 1 px `border`, radius 8, **no shadow**. Hover on clickable cards: border becomes `border-strong`.
- Tables: inside a bordered card; header row `surface` background, 12 px subtle text; row dividers 1 px `border`; row hover `surface`.
- Only popovers, menus, dialogs and tooltips get a shadow: `0 1px 2px rgb(21 22 28 / .06), 0 8px 24px -6px rgb(21 22 28 / .14)`.
- Dashed borders mean "not yet real": Suggested Contexts, data nodes in Logic, empty states.

### 9.5 Colour usage

| Meaning | Text | Background | Where |
| --- | --- | --- | --- |
| Live / Yes / Confirmed / Pass | `success` | `success-bg` | state pills, outcome pills, test results |
| Suggested (agent proposal) | `info` | `info-bg` | SuggestionBadge, suggested cards, dashed lines |
| Awaiting review / Expiring / Needs attention / Can't decide | `warning` | `warning-bg` | pills, CantDecideNotice, readiness dots |
| No / Fail / Unmapped / Error | `destructive` | `destructive-bg` | pills, red mapping stubs, errors |
| Primary action | `primary-foreground` | `primary` (navy) | one primary button per screen |
| Brand moment | `brand` | — | logo star, active-step underline, sync dot, sparkline stroke |

Rules: colour never carries meaning alone (always a label or icon too); at most one primary button per
view; the brand green is never used for large fills.

### 9.6 Iconography and motion

- lucide icons, 16 px in UI, 14 px inside badges, `aria-hidden` unless the icon is the only label.
- Motion only answers an action: popover and dialog open (150 ms), collapsible expand (200 ms), trace rows reveal once in sequence (45 ms stagger, 360 ms each) when an answer appears. That trace reveal is the only orchestrated animation in the app.
- Respect `prefers-reduced-motion` globally.

---

## 10. Screen specs

Each spec lists layout, behaviour and required states. ASCII is layout only, not exact spacing.

### 10.1 Ask

```text
[ Ask about your policies ]                     (hero, only before the first question)
[ ______________________________________ (↑) ]  AskBox
( example question chips )
We understood: [Person ▾] [Leave 5 days ▾] [From 14 Dec ▾] [Abroad in Dubai ▾]
┌ AnswerCard ───────────────────────────────────────────────┐
│▌ Work from abroad after leave  v1.3                        │
│  Yes, Priya can take 5 days of leave, then …               │
│  ① Manager approves …            Remote Work Policy · R4   │
│  Was this right? 👍 👎                                      │
├ Why this answer? ▾  (RuleResultList with page badges)      │
├ Technical trace ▾  (TraceTimeline, link to run page)       │
└────────────────────────────────────────────────────────────┘
Recent questions (list)
```

- Outcome renders from the package immediately; wording streams after.
- Left accent bar colour follows the outcome (success, destructive, warning).
- Changing an understood chip re-runs with the edited inputs (no new question reading).
- Can't decide: `CantDecideNotice` names the owner and offers "Tell me when it's fixed".
- Thumbs-down opens a one-line reason field and creates an Inbox item for the owner.
- States: idle (hero + examples + recent), running (skeleton card), answered, error (ErrorState with retry).

### 10.2 Contexts catalog

```text
PageHeader: Contexts                                   [+ Create Context]
[Live 3] [Awaiting review 1] [Needs attention 2] [Drafts and revisions 1]   (hover lists)
✦ Suggested by agents  (dashed info cards, "Review draft")
[search] [domain ▾] [state ▾]
┌ContextCard┐┌ContextCard┐┌ContextCard┐
```

- Stat card click sets `?state=`; the active card has a `foreground` border.
- ContextCard: domain tag, state pill, name, question (2 lines), needs-attention line, owner, "Uses N KPs and M data products", sparkline.
- Create dialog offers: Describe the question, Start from Knowledge Products, Use a template. There is no blank option.

### 10.3 Context detail

```text
← Contexts
Work from abroad after leave  [Live]        [Open working copy] [Manifest ↓] [Retire] [Try it]
[24/24 examples pass] [3 KPs pinned] [Review by 1 May 2027] [3.8% can't decide]
(warning alert if a pinned KP has a newer version: "Re-test against v1.4")
Tabs: Overview | Logic | Knowledge and data | Examples | Activity | Package   ‖  VersionRail
                                                                               Identity (Engineer)
                                                                               Used by
                                                                               Recorded actions
```

### 10.4 Context Assembly

```text
← Work from abroad after leave
Assembly [Live] Working copy v1.4, beside live v1.3                         ✓ Saved
[1 Describe ✓][2 Knowledge ●][3 Data ●][4 Logic ✓][5 Test ●][6 Publish ●]   (StepNav)
┌ step content ─────────────────────────────┐ ┌ Readiness (3 to do) ┐
│                                            │ │ item ........ [Fix] │
│                                            │ ├ Live preview ───────┤
│                                            │ ├ Agent activity ─────┤
└────────────────────────────────────────────┘ └─────────────────────┘
[Back]                                              [Next: Data]
```

- Steps are tabs, never locked. A step shows a warning dot while it has blockers, a check when clear.
- Every agent-made item shows `SuggestionBadge` (Suggested, Why?, Accept). Accepting removes the badge and updates readiness optimistically.
- Readiness items each have one fix button that jumps to the step and focuses the item.
- Publish is disabled until readiness is empty; the button text says why when disabled.

### 10.5 Mapping canvas (Assembly step 3 and `/data?tab=canvas`)

```text
[All 10][Unmapped 1][Suggested 4][Confirmed 5]        [Show all fields] [✦ Accept 2 confident matches]
 Terms (left, 280px nodes)           Data products → tables → fields (right, 230px nodes)
 Employee service tenure  - - - - -> Calculated: service_days
 Employment type         ─────────> HRIS · employee.employment_type
 ISG manager notified    ━ (red stub)
┌ MappingPanel: selected mapping, reason, masked samples, [Test on a sample] [Reject] [Accept] ┐
```

- Lines: solid `border-strong` = confirmed, dashed `border-strong` = suggested, selected = `brand-strong` 2 px, red 2 px stub = unmapped. No percentages on lines.
- Dragging from a term handle to a field creates a confirmed manual mapping; the agent re-checks type and shows a warning on mismatch.
- Only mapped fields and join keys show by default; "Show all fields" reveals the rest.
- Access badges on each data product: Granted, Test only, Requested, No access (with Request access in the panel).
- Keyboard: Tab moves between terms; Enter selects; A accepts; R rejects.

### 10.6 Run page

PackageView (outcome, conditions, facts with source and freshness, citations), TraceTimeline (non-animated),
RuleResultList, data snapshot note. Engineer view adds the raw package JSON in a collapsible.

### 10.7 Inbox

Tabs: Needs you / Waiting on others / Done, each with a count. Rows: icon, title, one-line reason,
timestamp, one primary action (+ "Done" ghost button in Needs you). Empty state: "Nothing needs you.
New KP versions, failed answers and approval requests land here."

### 10.8 Knowledge, Data & glossary, Run history, Configuration, Admin

Follow sections 3–4 for data and components. Knowledge mirrors Helio's KP detail anatomy (Overview,
Rules, Keywords, plus Glossary terms and Used by). Configuration rows are label + hint on the left,
control on the right. Admin Health shows four tiles, a step latency chart (p50 dark, p95 light) and a
data product table.

---

## 11. Traceability map (concept → UI → component → API → table)

| Concept | Screen | Component | API | Table |
| --- | --- | --- | --- | --- |
| Context | Catalog, detail | `ContextCard`, `ContextStatePill` | `GET /v1/contexts` | `context`, `context_version` |
| Pin | Detail › Knowledge and data | `PinnedKnowledgeList` | `GET /v1/contexts/{id}` | `context_kp_pin` |
| Compiled rule | Assembly › Knowledge | `RuleCard` | `PATCH …/{v}/knowledge` | `context_rule` |
| Mapping | Assembly › Data | `MappingCanvas`, `MappingPanel` | `GET/PUT …/{v}/bindings` | `context_binding`, `glossary_mapping` |
| Proposal | Assembly (all steps) | `SuggestionBadge`, `AgentActivityFeed` | `/v1/agent-runs/{id}/events`, `/v1/proposals/{id}:accept` | `agent_run`, `proposal` |
| Readiness | Assembly | `ReadinessRail` | `GET …/{v}/readiness` | computed |
| Example / test run | Assembly › Test, detail › Examples | `ExamplesTable` | `POST …/{v}/tests:run` | `example`, `test_run` |
| Approval | Assembly › Publish, Inbox | `PublishStep`, `InboxRow` | `POST …/{v}:submit`, `/v1/approvals/{id}:decide` | `approval` |
| Run / package | Ask, run page | `AnswerCard`, `PackageView` | `POST /api/ask`, `GET /v1/runs/{id}` | `run` |
| Trace | Ask, run page | `TraceTimeline` | in `GET /v1/runs/{id}` | `trace_step` |
| Can't decide | Ask, Inbox | `CantDecideNotice` | package `missing[]` | `exception_case` |
| KP egress status | TopBar, Settings | `KpSyncBadge`, `EgressStatus` | `GET /v1/settings/egress` | `egress_event` |

---

## 12. Required states for every data view

| State | Pattern |
| --- | --- |
| Loading | `skeleton` blocks in the final layout shape (no spinners for page loads) |
| Empty | `EmptyState`: one sentence on what will appear and one action ("Create Context", "Clear filters") |
| Error | `ErrorState`: what failed, how to fix, Retry button, `traceId` in Engineer view |
| Partial (some data missing) | Render what exists; mark the missing part inline (e.g. "No access yet · Request access") |
| Permission denied | Explain which role is needed and who grants it |
| Offline / timeout | Keep the last data, show a warning `alert` with Retry |

---

## 13. Accessibility checklist

- WCAG 2.1 AA contrast: body text on canvas ≥ 4.5:1 (`muted-foreground` on `background` passes; `subtle-foreground` only for 12 px+ meta, never for actionable text).
- Visible focus ring: 2 px `ring`, 2 px offset, on every interactive element.
- Status always has a text label; icons-only buttons have `aria-label`.
- `aria-live="polite"` on the answer region and on readiness counts.
- The canvas has a list alternative: the same mappings are editable from a table (`/data?tab=glossary`).
- Skip-to-content link at the top of the layout.

---

## 14. Testing and definition of done

A frontend task is done when:

- [ ] It uses only contract types and shadcn components from section 8.1
- [ ] Loading, empty, error (and partial where relevant) states exist and have stories
- [ ] Storybook story with axe passing; keyboard path checked
- [ ] Playwright test for the screen updated; `e2e/acceptance.spec.ts` still green
- [ ] Copy follows section 1 (Context vocabulary, verbs, sentence case)
- [ ] Engineer-only details are wrapped in `<EngineerOnly>`
- [ ] No new colours, fonts, radii or shadows
- [ ] It passes at least one of the four tests in section 0

Acceptance path (`e2e/acceptance.spec.ts`): open a Suggested Context → accept Describe → confirm the
Please check rule → accept two mappings and request one access → resolve the conflict → run examples
(all pass) → send for approval → (mock) approve → Ask for Priya (Yes with conditions), Rahul (No,
over the cap), Arjun (No, probation), Meera (Can't decide, laptop record missing) → open Meera's run
and see the missing fact and owner.

---

## 15. Don'ts

- Don't render an outcome produced by an LLM, or reword the outcome headline beyond the wording field.
- Don't build a locked wizard; steps are tabs.
- Don't start any create flow from a blank form.
- Don't fetch inside area components; don't put server data in Zustand.
- Don't add percentages to agent suggestions; show reasons in words.
- Don't add dashboards, charts or KPIs to Ask or Assembly; they belong in Admin › Health.
- Don't use the word "Decision" anywhere.
