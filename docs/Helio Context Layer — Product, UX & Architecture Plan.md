# Context Layer — Architecture Plan v2

Nov 27, 2026 · @Siddhant

## Summary

**Context Studio** is a separate application that builds, governs and serves **Contexts**: approved bundles of policy rules (from Helio Knowledge Products) joined to live business data, which people, apps and AI agents use to get correct, explainable answers. It has three jobs: **context assembly** (building a Context), the **context layer** (storing and governing Contexts), and **orchestration** (running a Context on live data).

**The goal:** turn enterprise policies into correct, explainable, governed context that people and AI agents can act on. Every feature must pass at least one of these tests:

| Test | Means | Enforced by |
| --- | --- | --- |
| Correct | Outcomes come from approved rules and live data, never AI judgement | Compiled CEL rules; the LLM never evaluates |
| Explainable | Every outcome traces to a rule, a source page and a data value | Trace per run, citations in every Context package |
| Governed | Versions are pinned, owners approve, a policy change never silently changes an answer | Signed Manifests, version pins, approvals, audit |
| Machine-usable | Agents and apps consume Contexts directly, not only people through the UI | Context package over REST, gRPC and MCP |

**What changed from v1 of this plan:**

- The central object is the **Context** everywhere in the product, UI and code. The app is about building context, and a verdict is only one thing a Context can produce.
- New first-class output: the **Context package**, the governed context an AI agent receives (applicable rules, resolved facts, citations, outcome), so agents get context, not just yes/no.
- Added the full Postgres schema, an entity diagram, Manifest and Context package schemas, API and MCP contracts, and the shadcn/ui component inventory for every screen.
- KP egress, agents in Assembly, the mapping canvas and the Go/Python split are kept from v1 and refined.

## 1. Core concepts

A **Context** is the one object everything revolves around: the approved, versioned assembly of policy rules and data mappings that answers one kind of question. Everything else either feeds a Context, governs it or consumes what it produces.

&#91;embedded content: Concept map · from policy and data to a Context package\]

| Concept | What it is | Owned by |
| --- | --- | --- |
| Knowledge Product (KP) | One approved policy as structured IF/THEN rules with parameters, keywords, page references and a version | Helio KP app |
| KP egress | Signed events that push Live KP versions and Handoff selections into Context Studio | KP app sends, ingestion verifies |
| KP mirror | Context Studio's read-only copy of every KP version it received | Ingestion |
| Data product | A business data source (HRIS, Leave system, Device inventory) with tables and fields | Data owner |
| Glossary term | A business fact the rules need, such as "Employee service tenure" | Extracted by the Intake agent |
| Mapping | Where a term's value comes from: a field, a calculation, or the question | Mapping agent proposes, owner confirms |
| Glossary registry | All confirmed mappings, reused by every later Context | Data & glossary |
| Compiled rule | A KP rule's English IF/THEN as an exact CEL expression | Rule compiler agent proposes, owner confirms |
| **Context** | One kind of question answered by pinned rules, mappings, rule order, conflict resolutions, chains, examples and approvals | Context owner |
| Context version | A numbered state of a Context; Live versions are never edited, only replaced | Studio API |
| Context Assembly | The six steps that build a Context version, pre-filled by agents | Owner, with agents |
| Agent / proposal | An AI worker that drafts one part of Assembly; its output is a proposal a person accepts, changes or rejects | Agent service |
| Pin | A Context version's link to one exact KP version; KP updates never change it silently | Context version |
| Manifest | The signed, frozen form of a published Context version; the only thing the Orchestrator reads | Published on approval |
| Orchestrator | The runtime that runs a Manifest on live data in nine steps | Run time (Go) |
| Run | One execution of a Context for one request | Orchestrator |
| Context package | What a run returns: outcome, conditions, rules, facts, citations, trace id | Orchestrator |
| Outcome | The answer field of a package: Yes, Yes with conditions, No, Can't decide, a value or a checklist | Rules, never AI |
| Trace | The step-by-step record of a run, enough to replay and audit it | Orchestrator |
| Inbox | Every item that needs a person: reviews, policy changes, missing data, access, approvals | Studio API |

## 2. What a Context produces, and for whom

Every run of a Context produces one **Context package**; a verdict, value or checklist is the `outcome` field inside it. People see it rendered as an answer card; agents receive it as structured JSON.

### Outputs

| Output type | Example | Typical consumer |
| --- | --- | --- |
| Context package (always) | Rules that apply to Priya's request, her resolved facts (tenure 423 days, balance 18), conditions, citations to page 16 and 17 | AI agents via MCP, apps via API |
| Eligibility | Yes / Yes with conditions / No / Can't decide | Ask screen, HR bot |
| Value | Daily meal allowance abroad: 45 USD | Expense app |
| Classification | Approval route: manager + HR | Workflow tools |
| Checklist | Documents needed for paternity leave | Ask screen, onboarding flows |

"Can't decide" is a valid outcome: when a fact is missing or can't be linked, the package says which fact, who owns the fix, and includes no guess.

### Personas

| Persona | Main job | Where they work |
| --- | --- | --- |
| Context owner (HR or Finance lead) | Builds and maintains Contexts, accepts agent suggestions, resolves conflicts | Contexts, Assembly, Inbox |
| Policy owner (works in the Helio KP app) | Confirms their rules are used correctly; reacts to KP changes | Inbox |
| Data owner (HRIS, IT, Finance systems) | Grants access, confirms mappings, fixes missing data | Inbox, Data & glossary |
| Asker (employee, manager, HR agent) | Gets an answer they can act on | Ask, or a chatbot calling the API |
| AI agent or app | Calls a Live Context as a tool and receives a Context package | MCP, REST, gRPC |
| Platform admin | Users, domains, connectors, models, audit | Configuration, Admin |

### Jobs to be done

1. Turn approved policies into usable context without writing code.
2. Give AI agents trusted context instead of letting them interpret raw policy text.
3. When a policy changes, show which Contexts are affected and upgrade them safely.
4. When data is missing, say so, name the owner, and never guess.
5. Prove any past answer: which rule, which data, which version, who approved.

## 3. Information architecture

Context Studio has its own sidebar, database and login, and mirrors Helio's layout so users moving between the two feel at home.

### Sidebar

- **Platform**
  - **Ask**: one ask box; answers in layers (answer, why, technical trace)
  - **Contexts**: the Context catalog
  - **Inbox**: everything that needs a person, with a count badge
  - **Knowledge**: read-only mirror of Live KPs from the egress, "Open in Helio" on each
  - **Data & glossary**: data products, field catalog, glossary registry, org-wide mapping canvas
  - **Run history**: answers, test runs, agent runs, egress syncs
- **Administration**
  - **Configuration**: Context defaults, agents, lifecycle, KP egress
  - **Admin**: users and roles, Health, Access & audit, API & agents, Models
- **Footer:** domain switcher, theme toggle, user, **Preview as…**
- **Top bar:** breadcrumb, **KP sync** chip, **Engineer view** toggle, command menu (Cmd+K), help

### Routes

| Route | Screen |
| --- | --- |
| `/ask` | Ask box, understood chips, layered answer |
| `/contexts?state=live` | Context catalog with stat cards and "Suggested by agents" |
| `/contexts/[id]` | Context detail: Overview, Logic, Knowledge & data, Examples, Activity, Package preview; version rail |
| `/contexts/[id]/assemble?step=` | Assembly, six steps |
| `/contexts/[id]/runs/[runId]` | One run: Context package, trace, rules, data snapshot |
| `/inbox` | Needs you, Waiting on others, Done |
| `/knowledge`, `/knowledge/[kpId]` | KP mirror with Used by and glossary terms |
| `/data`, `/data/products/[id]`, `/data/glossary` | Data products, fields, glossary registry, mapping canvas |
| `/runs` | Run history, filter by type |
| `/settings?tab=` | Context defaults, Agents, Lifecycle, KP egress |
| `/admin?tab=` | Users & roles, Health, Access & audit, API & agents, Models |

### Context lifecycle

| State | Meaning | Moves to |
| --- | --- | --- |
| Suggested | Drafted by agents from a KP egress event or a Helio handoff; nobody has opened it | Draft (owner opens it) or dismissed |
| Draft | Being assembled; counts in "Drafts and revisions" | Awaiting review (submitted) |
| Awaiting review | Approvals out to the owner, KP owners and data owners | Live (all approve) or Draft (changes requested) |
| Live | Signed Manifest in service; callers get it | Expiring soon, Needs attention, Retired; edits create a new Draft version beside it |
| Needs attention | Live, but a pinned KP has a newer version, tests fail on new data, or Can't decide rate is high | Live (re-tested and upgraded) |
| Expiring soon | Review-by date within 14 days | Live (reviewed) or Retired |
| Retired | Read-only; callers get a clear "retired" error | none |

## 4. KP egress and ingestion

The KP app pushes; Context Studio never reads Helio's database or screens. Every event is verified before it touches the KP mirror, and a new KP version never changes a Live Context on its own.

### Events

| Event | Sent when | Context Studio does |
| --- | --- | --- |
| `kp.version.published` | A KP version goes Live in Helio | Store it in the mirror, extract glossary terms, run the Intake agent, raise "Policy changed" items for Contexts pinned to an older version |
| `kp.version.retired` | A KP is retired | Mark it retired; dependent Contexts move to Needs attention |
| `kp.review_by.changed` | Review date changes | Recompute Expiring soon on dependent Contexts |
| `handoff.created` | Someone uses Helio's Handoff tray | Create a Suggested Context with exactly the selected KPs and rules |

Transport: CloudEvents 1.0 on Azure Event Hubs (Kafka protocol), partitioned by `kp_id` so versions of one KP arrive in order. A **snapshot API** on the KP side (`GET /egress/v1/kps?since=`) backfills on first connect and reconciles nightly.

### Ingestion checks, in order

1. **Signature:** JWS signed by the KP app's key (public key from Key Vault). Fail: quarantine.
2. **Schema:** validates against `egress-event.schema.json`. Fail: quarantine.
3. **Idempotency:** event `id` already seen. Duplicate: ignore.
4. **Version order:** a published version must be newer than the stored one for that KP. Older: quarantine.
5. **Apply:** write `kp_version` and `kp_rule` rows in one transaction, then emit internal events for the Intake agent and impact analysis.

Quarantined events show in Configuration › KP egress and raise an Inbox item for the platform admin. Egress lag over 10 minutes raises an alert.

### Payload carried for each KP version

Business context, scope in and out, stakeholders, preconditions, every rule (IF, THEN, parameter chips, exceptions, applies-when, source page), thresholds and limits, "Business information needed", owner, domain, confidence, review-by date, version and a payload hash. This is everything Assembly needs, so agents never call Helio.

## 5. Context Assembly

Assembly has six steps (**Describe → Knowledge → Data → Logic → Test → Publish**), and agents fill every step before the owner opens the draft. The owner reviews and corrects; nobody starts from a blank canvas. Steps are tabs, not a locked wizard, and a Readiness rail lists only what still needs a person.

### How a draft is born

1. **A KP version arrives through egress.** The Intake agent extracts glossary terms and proposes the Contexts the KP supports, which appear under *Suggested by agents*.
2. **A handoff arrives from Helio.** A Suggested Context is created with exactly the selected KPs and rules.
3. **The owner describes a question in one sentence.** The Intent agent drafts step 1 and the rest follow.

In all three cases a Temporal workflow, `AssembleContext`, runs the agents in order and stores each output as a proposal. The UI streams proposals as they land, so the owner can start on step 1 while step 3 is still filling.

### The agents

| Agent | Runs at | Produces | Auto-accept |
| --- | --- | --- | --- |
| Intake | Each KP egress event | Glossary terms; proposed Contexts; overlap warnings with existing Contexts | Never |
| Intent | Step 1 | Name, outcome type and fields, 5–10 sample questions, asker roles | Never |
| Knowledge | Step 2 | KPs and rules that answer the sample questions, each with a reason | Never |
| Rule compiler | Step 2 | Each IF/THEN as CEL using the KP's parameters; self-tested on boundaries; low confidence marked *Please check* | Never |
| Mapping | Step 3 | Each term mapped to a field, a calculation or the question; joins; unit conversions | Only mappings already confirmed in the glossary registry with matching type |
| Logic | Step 4 | Rule order from dependencies; conflicts in plain words; chaining to existing Contexts | Order only, when there are no conflicts |
| Test | Step 5 | Boundary, exception and missing-data examples; runs; failure explanations with proposed fixes | Never |
| Review | Step 6 | A short summary for each approver covering only their part | n/a |
| Triage | After go-live | Can't-decide runs and thumbs-down answers grouped by cause; Inbox items; new example candidates | Never |

Guardrails, enforced in code rather than prompts: agents return proposals only; they read KP text, metadata and masked test samples; they have no internet access, no production data and no write access outside the draft; every action is stored with input, output, model and reason and shown behind *Why?*.

### The six steps

| Step | Agents fill in | The person | Done when |
| --- | --- | --- | --- |
| 1. Describe | Name, outcome, sample questions, askers | Edits wording, picks asker roles | Name, outcome type, 3+ sample questions |
| 2. Knowledge | KPs, rules, compiled CEL | Unticks rules; confirms *Please check* rules against the source sentence | 1+ Live KP pinned; every rule compiled and confirmed |
| 3. Data | Every term mapped, joins, calculations | Reviews the mapping canvas; accepts, redraws, requests access | Every term mapped; sources linked; access granted (test to continue, production to publish) |
| 4. Logic | Order, conflicts, chains | Resolves conflicts in plain words, with a reason | No open conflicts or cycles; chain depth within limit |
| 5. Test | Examples, runs, explanations | Marks expected outcomes right or wrong | 100% pass; every rule both met and not met; 2+ examples per outcome |
| 6. Publish | Approver summaries | Sets effective and review dates and allowed callers; submits | All approvals in; Manifest signed |

### Step 3: the mapping canvas

The Data step is a board, not a form: glossary terms on the left, data products with their tables and fields on the right, lines as mappings. The Mapping agent draws every line before the owner arrives.

&#91;embedded content: Assembly step 3 · mapping canvas, terms from the Working Hours and Leave Policy KP\]

- **Terms come from** the KP's "Business information needed" list, rule parameters and the facts the compiled rules reference.
- **The agent matches on** field names and descriptions (embeddings), types and units, column profiles from test data, and the glossary registry. Weak matches stay unmapped: it never guesses.
- **Lines:** solid is confirmed, dashed is suggested, red is unmapped. Selecting a line shows the reason, three masked sample values, any transformation, *Test on a sample employee*, Accept and Change.
- **Special targets:** *From the question* (dates, destinations) and *Calculated* (`service_days` from `date_of_joining`).
- **Joins** show the shared key; a missing key shows "Can't connect" with *Ask the data owner*. Each data product carries an access badge with *Request access* in place.
- **Reuse:** every confirmed line goes into the glossary registry, so the next Context needing the same term maps itself.

## 6. Runtime: the Orchestrator

The Orchestrator (Go) runs one signed Manifest per request in nine steps and returns a Context package. It holds compiled plans in memory, so the KP app, the agents and the database are never on the answer path.

### The nine steps

1. **Resolve the Manifest version** pinned for this caller and Context.
2. **Read the question** into structured inputs (small fast model), skipped when the caller sends inputs.
3. **Plan rule order:** preconditions, then rules, then exceptions.
4. **Load pinned rules** from the Manifest (already compiled).
5. **Fetch data** from every needed data product in parallel through the Data Gateway, with access checks and masking.
6. **Join records** across sources on the Manifest's keys.
7. **Evaluate rules** with cel-go.
8. **Call chained Contexts** when a fact is itself a Context (max depth 2).
9. **Compose the Context package:** outcome, conditions, applicable rules, facts, citations, trace id; plain-language wording streams after for people.

Trace, audit and telemetry are written asynchronously after the response.

### Three ways to call it

| Mode | Caller sends | Gets back | Typical caller |
| --- | --- | --- | --- |
| Run | Context id + structured inputs | Context package with outcome | Apps, workflows |
| Ask | Free-text question | Routed Context + package + wording | Ask screen, chatbots |
| Resolve (agents) | Context id or question | Context package without wording, sized for an LLM prompt | AI agents via MCP |

### Where each of the 14 requirements lives

| # | Requirement | Component | Seen in the UI |
| --- | --- | --- | --- |
| 1 | Context interpretation | Manifest resolver | Context detail › Identity |
| 2 | Intent-based execution | Question reader + intent router | Ask › understood chips |
| 3 | KP retrieval | Pinned rules in the Manifest (cached) | Why this answer? |
| 4 | DP retrieval | Data Gateway | Assembly › Data; trace |
| 5 | Dynamic data relationships | Relationship resolver | Mapping canvas joins |
| 6 | Rule dependency management | Execution planner | Assembly › Logic; flow diagram |
| 7 | Business rule execution | cel-go rule engine | Why this answer? (met / not met) |
| 8 | Context chaining | Chain handler | Assembly › Logic; trace |
| 9 | Outcome generation | Package composer + wording check | Answer card; Context package |
| 10 | Explainability & traceability | Trace recorder | Technical trace; Run history |
| 11 | Exception handling | Exception manager | Can't answer yet; Inbox |
| 12 | Test execution | Test mode in the gateway | Assembly › Test |
| 13 | Governance & security | Policy guard (OPA) + audit | Admin › Access & audit |
| 14 | Execution monitoring | OpenTelemetry | Admin › Health |

### Latency budget (targets, to confirm by load test)

| Step | Budget | How |
| --- | --- | --- |
| Edge and auth | < 10 ms | Token checked locally with cached keys; OPA in-process |
| Read the question | 300–600 ms | Small fast model, structured output, cache for repeat questions; skipped for structured calls |
| Resolve, plan, load rules | < 5 ms | Compiled plans in memory, warmed on publish and startup |
| Fetch data | 20–200 ms | Parallel, only needed fields, per-source timeouts, CDC cache for hot fields |
| Join and evaluate | < 5 ms | In-memory joins; cel-go (about 18 µs per run in the scaffold) |
| Compose package | < 10 ms | Deterministic; wording streams afterwards |

Targets: p95 under 300 ms for structured calls and agent resolves, under 1.5 s to the outcome for free-text questions. Freshness is visible in the package ("from cache, 40 s old"); past a data product's maximum staleness the gateway reads live.

## 7. System architecture and tech stack

Four parts: **intake** from the KP egress, **design time** (Assembly and agents, Python), **run time** (the Orchestrator and Data Gateway, Go) and the **web app** (Next.js). Compiled rules travel inside the signed Manifest, so serving a Context never calls the KP app and never depends on an LLM for the outcome.

&#91;embedded content: Context Studio architecture · intake, design time, run time, shared services\]

The test runner calls the same Orchestrator in test mode, so a Context is tested by exactly the code that serves it. Agents reach only the LLM gateway and masked test data; production data is read by the Data Gateway alone.

### Services

| Service | Language | Owns | Talks to |
| --- | --- | --- | --- |
| `web` | Next.js (TypeScript) | All screens; backend-for-frontend; session | Studio API, Orchestrator |
| `studio-api` | Python, FastAPI | Contexts, versions, Assembly state, approvals, Inbox, glossary, catalog | Postgres, Temporal, Orchestrator (test mode) |
| `agents` | Python, LangGraph | The nine agents, as Temporal activities | LLM gateway, Postgres (read), test data |
| `ingest` | Python | KP egress consumer, verification, KP mirror | Event Hubs, Postgres, Temporal |
| `orchestrator` | Go | Manifest plans, rule evaluation, Context packages, MCP server | Data Gateway, Redis, Postgres (async writes) |
| `data-gateway` | Go | Connectors, OPA checks, masking, CDC cache, test datasets | Source systems, Redis |

### Tech stack

| Layer | Choice | Why |
| --- | --- | --- |
| Web | Next.js 15 (App Router, React 19, TypeScript) | Server components for catalogs; route handlers keep tokens server-side; streaming |
| UI | shadcn/ui on Radix + Tailwind v4, themed with Helio tokens (section 10) | Accessible primitives we own as source; fast to match Helio |
| Canvas | React Flow (xyflow) | Mapping canvas, logic diagram |
| Client data | TanStack Query and Table, React Hook Form + Zod, Zustand | Caching, optimistic Assembly edits, typed forms |
| Contracts | Protobuf + ConnectRPC; JSON Schema for Manifest and events | One contract for gRPC and HTTP/JSON; types generated for TS, Go and Python |
| Runtime | Go 1.23, cel-go, OPA (embedded) | Steady p95, cheap parallel fetch, reference CEL, sub-ms policy checks |
| Design time | Python 3.12, FastAPI, Pydantic v2, LangGraph | AI libraries; human-in-the-loop agent graphs |
| Workflows | Temporal | Assembly runs, approvals, egress sync and test runs survive restarts and retry safely |
| Events | Azure Event Hubs (Kafka protocol), CloudEvents, JWS | Ordered per KP, replayable |
| Database | PostgreSQL 16 + pgvector + PgBouncer; row-level security | Everything relational in one place; vectors for matching; domain isolation |
| Cache | Azure Managed Redis (or Valkey) | Compiled plans, hot data, sessions, rate limits |
| Hot data | Debezium CDC (or source change feeds) | Answers without hitting source systems each time |
| Files | Azure Blob | Test datasets, exports, encrypted run snapshots |
| LLM | LiteLLM → Gemini on a Vertex private endpoint (or Azure OpenAI) | Fast model for questions, strong model for agents; swap per task |
| Observability | OpenTelemetry → Azure Monitor or Grafana | One trace per run, a span per step |
| Runtime platform | AKS private cluster + Linkerd mTLS (or Azure Container Apps) | Autoscaling, private networking |
| Delivery | GitHub Actions, CodeQL, Trivy, Renovate | Scanned images; type, unit and E2E tests gate deploys |

### What the LLM may and may not do

| Task | LLM? | Guard |
| --- | --- | --- |
| Read a question into inputs | Yes | Must match the Context's input schema; shown as editable chips |
| Route a question to a Context | Embeddings first, LLM breaks ties | Low confidence: the user picks |
| Assembly agents | Yes | Proposals only; a person accepts |
| Evaluate rules | **No** | cel-go only |
| Word the outcome for people | Yes | Structured outcome in; a check rejects any number or claim not in the package |

## 8. Data model

One PostgreSQL 16 database (with pgvector) holds everything relational. A **context\_version** is the centre: it pins KP versions, compiles their rules, binds glossary terms to fields, and when published stores the signed Manifest that the Orchestrator caches.

&#91;embedded content: Core entities · 22 of the 34 tables, in 6 groups\]

Lines show the cross-group links: a pin references a KP version, a compiled rule references a KP rule, a binding references a confirmed glossary mapping, and agent runs, runs and access grants all point back to a Context version or a data product.

### Schema

```sql
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TYPE context_state  AS ENUM ('suggested','draft','in_review','live','needs_attention','expiring','retired');
CREATE TYPE outcome_type   AS ENUM ('eligibility','value','classification','checklist');
CREATE TYPE rule_kind      AS ENUM ('precondition','rule','exception');
CREATE TYPE compile_status AS ENUM ('auto','please_check','confirmed');
CREATE TYPE target_kind    AS ENUM ('field','derived','question');
CREATE TYPE mapping_status AS ENUM ('suggested','confirmed','rejected');
CREATE TYPE run_mode       AS ENUM ('live','test');

-- People and domains
CREATE TABLE domain (id text PRIMARY KEY, name text NOT NULL);
CREATE TABLE app_user (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE, display_name text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE role_binding (
  user_id uuid REFERENCES app_user, domain_id text REFERENCES domain,
  role text NOT NULL CHECK (role IN ('admin','domain_admin','context_owner','policy_owner','data_owner','reviewer','asker')),
  PRIMARY KEY (user_id, domain_id, role));

-- KP mirror (written only by ingestion)
CREATE TABLE kp (id text PRIMARY KEY, domain_id text NOT NULL REFERENCES domain, name text NOT NULL,
  owner_email text NOT NULL, live_version text);
CREATE TABLE kp_version (
  kp_id text REFERENCES kp, version text,
  state text NOT NULL CHECK (state IN ('live','retired')),
  payload jsonb NOT NULL, payload_hash text NOT NULL, review_by date,
  received_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kp_id, version));
CREATE TABLE kp_rule (
  kp_id text, kp_version text, rule_id text, n int NOT NULL,
  when_text text NOT NULL, then_text text NOT NULL, params jsonb NOT NULL DEFAULT '[]', page int,
  PRIMARY KEY (kp_id, kp_version, rule_id),
  FOREIGN KEY (kp_id, kp_version) REFERENCES kp_version);
CREATE TABLE egress_event (
  id text PRIMARY KEY, type text NOT NULL, kp_id text, kp_version text,
  signature_ok boolean NOT NULL, status text NOT NULL CHECK (status IN ('applied','duplicate','quarantined')),
  reason text, received_at timestamptz NOT NULL DEFAULT now());

-- Data catalog and glossary
CREATE TABLE data_product (
  id text PRIMARY KEY, domain_id text REFERENCES domain, name text NOT NULL, system text,
  owner_id uuid REFERENCES app_user, connection_ref text NOT NULL, test_dataset_ref text,
  max_staleness interval NOT NULL DEFAULT '5 minutes');
CREATE TABLE dp_field (
  id text PRIMARY KEY, data_product_id text NOT NULL REFERENCES data_product ON DELETE CASCADE,
  table_name text NOT NULL, name text NOT NULL, data_type text NOT NULL, description text,
  pii_level smallint NOT NULL DEFAULT 0, embedding vector(768),
  UNIQUE (data_product_id, table_name, name));
CREATE TABLE field_profile (
  field_id text PRIMARY KEY REFERENCES dp_field ON DELETE CASCADE,
  masked_samples text[], null_rate real, distinct_count bigint, profiled_at timestamptz);
CREATE TABLE glossary_term (
  id text PRIMARY KEY, domain_id text REFERENCES domain, name text NOT NULL,
  data_type text NOT NULL, unit text, embedding vector(768), UNIQUE (domain_id, name));
CREATE TABLE glossary_term_source (
  term_id text REFERENCES glossary_term, kp_id text, kp_version text,
  PRIMARY KEY (term_id, kp_id, kp_version), FOREIGN KEY (kp_id, kp_version) REFERENCES kp_version);
CREATE TABLE glossary_mapping (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  term_id text NOT NULL REFERENCES glossary_term, target target_kind NOT NULL,
  field_id text REFERENCES dp_field, derived_expr text,
  status mapping_status NOT NULL, reason text, confirmed_by uuid REFERENCES app_user, confirmed_at timestamptz,
  reuse_count int NOT NULL DEFAULT 0,
  CHECK ((target = 'field') = (field_id IS NOT NULL)),
  CHECK ((target = 'derived') = (derived_expr IS NOT NULL)));
CREATE UNIQUE INDEX one_confirmed_mapping ON glossary_mapping (term_id) WHERE status = 'confirmed';

-- Contexts
CREATE TABLE context (
  id text PRIMARY KEY, domain_id text NOT NULL REFERENCES domain, name text NOT NULL,
  question text NOT NULL, owner_id uuid NOT NULL REFERENCES app_user, live_version_id uuid,
  created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE context_version (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  context_id text NOT NULL REFERENCES context, semver text NOT NULL, state context_state NOT NULL,
  outcome outcome_type NOT NULL, input_schema jsonb NOT NULL, sample_questions text[] NOT NULL DEFAULT '{}',
  manifest jsonb, manifest_hash text, signature text,
  effective_from date, review_by date, created_by uuid REFERENCES app_user, published_at timestamptz,
  UNIQUE (context_id, semver),
  CHECK (state NOT IN ('live','needs_attention','expiring') OR (manifest IS NOT NULL AND signature IS NOT NULL)));
ALTER TABLE context ADD FOREIGN KEY (live_version_id) REFERENCES context_version;
CREATE TABLE context_kp_pin (
  version_id uuid REFERENCES context_version ON DELETE CASCADE, kp_id text, kp_version text,
  PRIMARY KEY (version_id, kp_id), FOREIGN KEY (kp_id, kp_version) REFERENCES kp_version);
CREATE TABLE context_rule (
  version_id uuid REFERENCES context_version ON DELETE CASCADE, kp_id text, kp_version text, rule_id text,
  kind rule_kind NOT NULL, cel text NOT NULL, status compile_status NOT NULL, ord int NOT NULL,
  confirmed_by uuid REFERENCES app_user,
  PRIMARY KEY (version_id, kp_id, rule_id), FOREIGN KEY (kp_id, kp_version, rule_id) REFERENCES kp_rule);
CREATE TABLE context_binding (
  version_id uuid REFERENCES context_version ON DELETE CASCADE, term_id text REFERENCES glossary_term,
  var text NOT NULL, target target_kind NOT NULL, field_id text REFERENCES dp_field,
  derived_expr text, question_input text, mapping_id uuid REFERENCES glossary_mapping,
  PRIMARY KEY (version_id, term_id));
CREATE TABLE context_relationship (
  version_id uuid REFERENCES context_version ON DELETE CASCADE,
  left_field text REFERENCES dp_field, right_field text REFERENCES dp_field,
  PRIMARY KEY (version_id, left_field, right_field));
CREATE TABLE context_conflict (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), version_id uuid REFERENCES context_version ON DELETE CASCADE,
  description text NOT NULL, resolution text, reason text, resolved_by uuid REFERENCES app_user, resolved_at timestamptz);
CREATE TABLE context_chain (
  version_id uuid REFERENCES context_version ON DELETE CASCADE, when_expr text NOT NULL,
  target_context_id text REFERENCES context, target_semver text NOT NULL,
  PRIMARY KEY (version_id, target_context_id));
CREATE TABLE context_condition (
  version_id uuid REFERENCES context_version ON DELETE CASCADE, ord int,
  when_expr text, text text NOT NULL, policy_ref text NOT NULL, PRIMARY KEY (version_id, ord));
CREATE TABLE example (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), context_id text NOT NULL REFERENCES context,
  inputs jsonb NOT NULL, expected jsonb NOT NULL,
  origin text NOT NULL CHECK (origin IN ('generated','manual','real_question')), covers text[] NOT NULL DEFAULT '{}');
CREATE TABLE test_run (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), version_id uuid REFERENCES context_version,
  passed int NOT NULL, failed int NOT NULL, coverage jsonb, results jsonb, started_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE approval (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), version_id uuid NOT NULL REFERENCES context_version,
  approver_id uuid NOT NULL REFERENCES app_user,
  role text NOT NULL CHECK (role IN ('context_owner','kp_owner','data_owner')), scope jsonb NOT NULL,
  result text NOT NULL DEFAULT 'pending' CHECK (result IN ('pending','approved','changes_requested')),
  comment text, decided_at timestamptz);

-- Agents
CREATE TABLE agent_run (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), agent text NOT NULL, version_id uuid REFERENCES context_version,
  step text, workflow_id text, model text, status text NOT NULL CHECK (status IN ('running','done','failed')),
  started_at timestamptz NOT NULL DEFAULT now(), ms int);
CREATE TABLE proposal (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), agent_run_id uuid NOT NULL REFERENCES agent_run,
  subject_kind text NOT NULL, subject_id text NOT NULL, payload jsonb NOT NULL, reason text NOT NULL,
  confidence text NOT NULL CHECK (confidence IN ('high','medium','low')),
  outcome text NOT NULL DEFAULT 'open' CHECK (outcome IN ('open','accepted','changed','rejected')),
  decided_by uuid REFERENCES app_user, decided_at timestamptz);

-- Runtime (monthly partitions)
CREATE TABLE run (
  id text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  context_id text NOT NULL, version_id uuid NOT NULL, caller_id text NOT NULL,
  caller_kind text NOT NULL CHECK (caller_kind IN ('user','app','agent')), mode run_mode NOT NULL,
  question text, inputs jsonb, package jsonb NOT NULL, outcome text NOT NULL, latency_ms int NOT NULL,
  PRIMARY KEY (id, created_at)) PARTITION BY RANGE (created_at);
CREATE TABLE trace_step (
  run_id text NOT NULL, created_at timestamptz NOT NULL, n smallint NOT NULL, label text NOT NULL,
  requirement smallint, micros int, status text NOT NULL, detail jsonb,
  PRIMARY KEY (run_id, created_at, n)) PARTITION BY RANGE (created_at);
CREATE TABLE exception_case (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), context_id text REFERENCES context,
  kind text NOT NULL CHECK (kind IN ('missing_data','no_link','conflict','error')),
  fact text, owner_id uuid REFERENCES app_user, first_seen timestamptz, last_seen timestamptz,
  count int NOT NULL DEFAULT 1, status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','assigned','fixed')));

-- Access and operations
CREATE TABLE data_access (
  data_product_id text REFERENCES data_product, context_id text REFERENCES context,
  env run_mode NOT NULL, status text NOT NULL CHECK (status IN ('requested','granted','declined')),
  requested_by uuid REFERENCES app_user, decided_by uuid REFERENCES app_user, decided_at timestamptz,
  PRIMARY KEY (data_product_id, context_id, env));
CREATE TABLE inbox_item (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES app_user,
  kind text NOT NULL, subject_ref text NOT NULL, title text NOT NULL, reason text NOT NULL,
  action_label text NOT NULL, action_href text NOT NULL,
  state text NOT NULL DEFAULT 'needs' CHECK (state IN ('needs','waiting','done')),
  created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE api_client (
  id text PRIMARY KEY, name text NOT NULL, kind text NOT NULL CHECK (kind IN ('app','mcp')),
  allowed_contexts text[] NOT NULL, rate_limit_per_s int NOT NULL DEFAULT 20, created_by uuid REFERENCES app_user);
CREATE TABLE audit_event (
  id bigserial PRIMARY KEY, actor text NOT NULL, action text NOT NULL, object_ref text NOT NULL,
  reason text, before_hash text, after_hash text, prev_hash text, hash text NOT NULL,
  at timestamptz NOT NULL DEFAULT now());

-- Indexes, isolation, immutability
CREATE INDEX ON dp_field USING hnsw (embedding vector_cosine_ops);
CREATE INDEX ON glossary_term USING hnsw (embedding vector_cosine_ops);
CREATE INDEX ON context_version (context_id, state);
CREATE INDEX ON run (context_id, created_at DESC);
CREATE INDEX ON proposal (agent_run_id) WHERE outcome = 'open';
ALTER TABLE context ENABLE ROW LEVEL SECURITY;
CREATE POLICY context_by_domain ON context
  USING (domain_id = ANY (string_to_array(current_setting('app.domains', true), ',')));
REVOKE UPDATE, DELETE ON audit_event FROM studio_app;
```

Row-level security uses the same pattern on every domain-scoped table. `run` and `trace_step` get monthly partitions; old partitions move to cold storage after the retention period.

## 9. Contracts

Three contracts carry the whole system: the **Manifest** (what a Context is), the **Context package** (what a run returns) and the **egress event** (what the KP app sends). All three are versioned JSON Schemas in `packages/contracts`, with TypeScript, Go and Python types generated from them.

### Manifest (signed on publish; the only thing the Orchestrator reads)

```typescript
interface Manifest {
  context_id: string;              // "ctx_hr_wfa"
  version: string;                 // semver, "1.3.0"
  status: "live" | "test";
  manifest_hash: string;           // "sha256:…" over the canonical body
  signature: string;               // JWS, Key Vault key
  intent: {
    outcome_type: "eligibility" | "value" | "classification" | "checklist";
    outcome_fields: string[];
    sample_questions: string[];
    input_schema: JSONSchema;      // what Run and Resolve accept
  };
  knowledge: {
    kp_id: string; kp_version: string; payload_hash: string;
    rules: { id: string; kind: "precondition" | "rule" | "exception";
             cel: string; text: string; page?: number; on_fail?: "no" | "cant" }[];
  }[];
  bindings: {                      // glossary term -> where its value comes from
    term_id: string; var: string;  // "employee.service_days"
    source: { kind: "field"; data_product: string; field: string }
          | { kind: "derived"; expr: string }
          | { kind: "question"; input: string };
    owner?: string;
  }[];
  relationships: { left: string; right: string }[];   // join keys
  execution: { order: string[]; conflicts: { id: string; resolution: string }[] };
  chains: { when: string; context_id: string; version: string }[];
  conditions: { when?: string; text: string; policy: string }[];
  governance: { callers: string[]; masking: string[]; effective_from: string; review_by: string };
}
```

### Context package (what every run returns)

```json
{
  "run_id": "run_8f21",
  "context": { "id": "ctx_hr_wfa", "name": "Work from abroad after leave", "version": "1.3.0" },
  "outcome": { "type": "eligibility", "value": "yes_with_conditions" },
  "conditions": [
    { "text": "Manager approves leave and time abroad in advance", "source": "kp_remote_002@1.3#R4" }
  ],
  "rules": [
    { "id": "R5", "kp": "kp_7a1cfee662e4@1.0", "text": "240 days of continuous service", "status": "met", "page": 16 }
  ],
  "facts": [
    { "term": "Employee service tenure", "value": 423, "unit": "days", "source": "hris.employee.date_of_joining", "as_of": "2026-11-27T10:02:11Z", "cached": true }
  ],
  "missing": [],
  "citations": [ { "kp": "Working Hours, Attendance, and Leave Policy", "version": "1.0", "page": 16 } ],
  "trace_id": "4bf92f3577b34da6",
  "wording": "Yes, Priya can take 5 days of leave, then work from Dubai for 10 days, with 3 conditions."
}
```

For AI agents, `wording` is omitted and the package is capped at about 1,500 tokens; personal fields are masked by the caller's permissions before it leaves the gateway.

### REST and gRPC (ConnectRPC, same handlers)

| Area | Endpoints |
| --- | --- |
| Run | `POST /v1/contexts/{id}:run` · `POST /v1/contexts/{id}:resolve` · `POST /v1/ask` |
| Catalog | `GET /v1/contexts?state=&domain=&q=` · `GET /v1/contexts/{id}` · `GET /v1/contexts/{id}/versions/{v}/manifest` |
| Assembly | `POST /v1/contexts` · `PATCH /v1/contexts/{id}/versions/{v}/{step}` · `GET …/readiness` |
| Agents | `POST …/versions/{v}/agents/{agent}:run` · `GET /v1/agent-runs/{id}/events` (SSE) · `POST /v1/proposals/{id}:accept` · `:reject` |
| Mapping | `GET`/`PUT …/versions/{v}/bindings` · `GET /v1/glossary` · `GET /v1/data-products/{id}/fields` |
| Test and publish | `POST …/versions/{v}/tests:run` (SSE) · `POST …/versions/{v}:submit` · `POST /v1/approvals/{id}:decide` |
| Ops | `GET /v1/inbox` · `GET /v1/runs` · `GET /v1/runs/{id}` · `GET /v1/health` · `GET /v1/audit` |

Errors use one shape: `{ "code": "missing_data", "message": "…", "owner": "ISG", "trace_id": "…" }`.

### MCP server (for AI agents)

Each Live Context the caller may use is listed as one MCP tool, named from the Context (`work_from_abroad_after_leave`), with the Manifest's `input_schema` as its parameters and the Context package as its result. Two generic tools are always present: `find_context` (search Live Contexts by question) and `resolve_context` (free-text question in, Context package out). Clients authenticate with OAuth client credentials scoped to specific Contexts.

### Egress event

CloudEvents envelope (`id`, `type`, `source: helio-kp`, `time`) with the full KP version as `data`, JWS-signed. Schema: `packages/contracts/egress-event.schema.json`.

## 10. Frontend

The web app is Next.js 15 with shadcn/ui as the component base, re-themed to Helio's colours with a Vercel-style density (Geist, hairline borders, 6–8 px radii, no decorative shadows). shadcn components are copied into the repo as source, so we own and adjust them; product components are built on top of them.

### Project structure

```text
apps/web/src/
  app/
    (app)/layout.tsx              # SidebarProvider + AppSidebar + top bar
    (app)/ask/page.tsx
    (app)/contexts/page.tsx
    (app)/contexts/[id]/page.tsx
    (app)/contexts/[id]/assemble/page.tsx
    (app)/contexts/[id]/runs/[runId]/page.tsx
    (app)/inbox | knowledge | data | runs | settings | admin
    api/                          # backend-for-frontend route handlers
  components/
    ui/                           # shadcn/ui source (generated, then themed)
    context/                      # ContextCard, ContextStatePill, PackageView
    assembly/                     # StepNav, ReadinessRail, SuggestionBadge, steps/*
    mapping/                      # MappingCanvas, TermNode, FieldNode, MappingPanel
    ask/                          # AskBox, UnderstoodChips, AnswerCard
    trace/                        # TraceTimeline, RuleResultList
    shell/                        # AppSidebar, TopBar, CommandMenu, KpSyncBadge
  lib/
    api/                          # generated ConnectRPC + REST clients
    contracts/                    # generated types from packages/contracts
    hooks/                        # useContext, useAssembly, useAgentRun (SSE)
```

### shadcn/ui components used

`sidebar`, `breadcrumb`, `command`, `button`, `badge`, `card`, `tabs`, `table` (with TanStack Table for data tables), `dialog`, `sheet`, `drawer` (mobile), `dropdown-menu`, `popover`, `hover-card`, `tooltip`, `form`, `input`, `textarea`, `select`, `combobox` (popover + command), `checkbox`, `radio-group`, `switch`, `toggle-group`, `calendar` + `date-picker`, `accordion`, `collapsible`, `alert`, `progress`, `skeleton`, `separator`, `scroll-area`, `resizable`, `sonner`, `chart` (Recharts).

### Screens and their components

| Screen | shadcn/ui | Product components |
| --- | --- | --- |
| App shell | `sidebar`, `breadcrumb`, `command`, `dropdown-menu`, `switch`, `tooltip` | `AppSidebar`, `TopBar`, `KpSyncBadge`, `PreviewAsMenu`, `CommandMenu` |
| Ask | `input`, `button`, `popover`, `select`, `date-picker`, `collapsible`, `alert`, `badge` | `AskBox`, `UnderstoodChips`, `AnswerCard`, `RuleResultList`, `TraceTimeline` |
| Contexts catalog | `card`, `hover-card`, `badge`, `input`, `select`, `toggle-group`, `dialog`, `skeleton` | `StatCard`, `ContextCard`, `SuggestedContextCard`, `CreateContextDialog`, `Sparkline` |
| Context detail | `tabs`, `card`, `table`, `badge`, `alert`, `accordion`, `button` | `TrustChips`, `LogicFlow`, `PinnedKnowledgeList`, `ExamplesTable`, `VersionRail`, `PackageView` |
| Assembly | `tabs`, `form`, `input`, `textarea`, `radio-group`, `checkbox`, `resizable`, `progress`, `sonner`, `tooltip` | `StepNav`, `ReadinessRail`, `SuggestionBadge`, `RuleCard`, `ConflictChooser`, `LivePreview`, `AgentActivityFeed` |
| Mapping canvas | `resizable`, `sheet`, `toggle-group`, `button`, `badge`, `command` (field search) | `MappingCanvas` (React Flow), `TermNode`, `FieldNode`, `DataProductGroup`, `MappingPanel` |
| Run detail | `card`, `table`, `collapsible`, `badge` | `PackageView`, `TraceTimeline`, `FactsTable` |
| Inbox | `tabs`, `card`, `button`, `badge`, `dropdown-menu` | `InboxRow`, `InboxEmpty` |
| Knowledge | `table`, `tabs`, `badge`, `card` | `KpRuleCard`, `ThresholdList`, `UsedByList` |
| Data & glossary | `table`, `tabs`, `sheet`, `badge`, `button` | `DataProductCard`, `FieldRow`, `GlossaryTable`, `MappingCanvas` |
| Run history | `table`, `select`, `badge`, `date-picker` | `RunsTable`, `VerdictPill` |
| Configuration | `form`, `switch`, `select`, `input`, `tabs`, `alert` | `SettingRow`, `EgressStatus` |
| Admin | `tabs`, `table`, `chart`, `card`, `badge` | `HealthTiles`, `StepLatencyChart`, `AuditTable` |

### Theme: shadcn variables mapped to Helio

| shadcn variable | Value | Use |
| --- | --- | --- |
| `--background` | `#F5F1EA` (warm canvas) | Page |
| `--card`, `--popover` | `#FFFFFF` | Cards, menus |
| `--muted` | `#EEE8DE` | Sunken areas, chips |
| `--foreground` | `#15161C` | Text |
| `--muted-foreground` | `#5A564E` | Secondary text |
| `--border`, `--input` | `#E3DCCF` | Hairlines |
| `--primary` / `--primary-foreground` | `#15161C` / `#FFFFFF` | Primary buttons |
| `--accent` | `#E4F4E8` | Highlights, selected rows |
| `--ring` | `#1F9A50` | Focus ring |
| `--destructive` | `#B83A26` | Errors, "No" |
| `--sidebar` / `--sidebar-foreground` | `#121319` / `#E9E6DF` | Navy sidebar |
| `--sidebar-primary` | `#34C76F` | Helio star green |
| `--chart-1`…`--chart-5` | green, navy, amber, blue, grey | Health charts |
| `--radius` | `0.5rem` | Cards 8 px, controls 6 px |

Fonts: Geist Sans for everything, Geist Mono only for IDs, CEL and field paths in Engineer view. Values were read from photos of Helio; confirm them against Helio's CSS.

### Frontend rules

- Server components fetch; client components only where there is interaction (Assembly, canvas, Ask).
- Every list has loading (`skeleton`), empty (one action) and error (what happened, how to fix) states.
- All mutations are optimistic with rollback and a `sonner` toast naming the action ("Mapping accepted").
- Keyboard: every Assembly action reachable without a mouse; Cmd+K opens the command menu.
- Accessibility: WCAG 2.1 AA contrast on the warm canvas, visible focus, no colour-only status.

## 11. Security, governance and observability

Zero trust between every part: only the edge is public, every service call is authenticated, every data read is authorised, every change is audited.

| Area | Controls |
| --- | --- |
| Network | Private VNet; only Front Door + WAF public; private endpoints for Postgres, Redis, Blob, Key Vault, Event Hubs and the LLM; mTLS between services; agents have no internet egress. Helio's egress endpoint must move from plain HTTP to HTTPS before connecting. |
| Identity | OIDC SSO (Entra ID or Google) with PKCE; the Next.js server holds tokens and the browser gets an httpOnly, SameSite session cookie; apps and MCP clients use OAuth client credentials scoped to specific Contexts; services use workload identities; secrets in Key Vault, rotated. |
| Authorisation | Roles: Admin, Domain admin, Context owner, Policy owner, Data owner, Reviewer, Asker, service identities. Attribute rules in OPA inside the Data Gateway (self, reports, domain). Postgres row-level security by domain. Preview as runs with the previewed person's rights and is logged. |
| Incoming trust | KP events: JWS signature, schema, idempotency, version order, quarantine on failure. Manifests: signed on publish with pinned KP payload hashes; unsigned or mismatched Manifests are refused. |
| Data protection | Field-level PII tags drive masking in packages, traces and exports; run snapshots keep only the fields the rules used, encrypted with customer-managed keys, 90 days by default (set with Legal); test environment has no route to production data; TLS 1.3. |
| Agents and LLM | KP text, data values and questions treated as untrusted and delimited in prompts; validated structured outputs; read-only allow-listed tools; masked samples only; no accept, approve or publish rights; private model endpoints with zero data retention. |
| Audit | Insert-only, hash-chained `audit_event` table; daily export to immutable (WORM) Blob storage. |
| App security | CSP, CSRF protection, schema validation at every boundary, rate limits per user and client, dependency, container and secret scanning, penetration test before go-live. |

### Governance rules

- Only Live KP versions can be pinned; only signed, approved Manifests serve live traffic.
- A new KP version never changes a Live Context; it raises "Policy changed" with a one-click re-test.
- Approvals are scoped: each KP owner approves only their rules, each data owner only their fields.
- Review-by dates move Contexts to Expiring soon; expired Contexts keep serving but show in Needs attention.

### Observability

- One OpenTelemetry trace per run, one span per Orchestrator step tagged with its requirement number.
- Health dashboard: runs per day, outcome mix, Can't decide rate by reason, p50/p95 per step, data source errors and freshness, egress lag, agent acceptance rate, LLM cost.
- Alerts: Can't decide above 5% for a Context over an hour; a failing data source; p95 over target; egress lag over 10 minutes; a Live Context whose pinned KP was retired.

## 12. Team, metrics, risks, open questions

Built as one push with no phases. The first acceptance test is end to end on the Priya, Rahul, Arjun and Meera cases: KP arrives by egress, agents draft the Context, the owner publishes it, and an AI agent gets the right Context package over MCP.

### Team (assumed)

| Role | Count | Owns |
| --- | --- | --- |
| Tech lead / architect | 1 | Contracts, Manifest, Orchestrator |
| Backend engineers | 2 | Go Orchestrator and Data Gateway; Python Studio API and ingestion |
| Frontend engineers | 1–2 | Next.js app, shadcn theme, mapping canvas, Assembly |
| AI engineer | 1 | Agents (LangGraph), rule compiler, question reader, evaluations |
| Product designer | 0.5 | Screens, usability tests with Context owners |
| QA | 0.5 | E2E acceptance cases, golden test sets |

### Success metrics

| Metric | Target |
| --- | --- |
| Correct outcomes on the golden set | 98% or more |
| Confidently wrong outcomes on the golden set | 0 |
| Can't decide that should have been answered | 2% or less |
| Packages with full citations and trace | 100% |
| Time to build a Context from Live KPs | 1 day or less; 2 hours from a template |
| Agent suggestions accepted without change | Rules 80%+, mappings 70%+ |
| p95, structured run or agent resolve | 300 ms or less |
| p95 to outcome, free-text question | 1.5 s or less |

### Risks

| Risk | Effect | Mitigation |
| --- | --- | --- |
| Rule compiler gets a condition wrong | Confidently wrong outcomes | Type checks, boundary examples on every threshold, human confirm, KP owner approval |
| Mapping agent picks a plausible but wrong field | Right rule, wrong data | Masked samples on every line, test on a sample record, data owner approval, weak matches left unmapped |
| Agents treat the package as advice and reword it | Context lost downstream | Packages carry outcome, conditions and citations as structured fields; MCP tool descriptions say to quote them |
| KP egress lag or bad events | Contexts on stale KPs | Signed events, quarantine, lag alert, nightly reconcile, KP sync badge |
| Data owners slow to grant access | Contexts stuck in Draft | Request access inside Assembly; test data lets work continue; escalation after 5 days |
| Drift from the goal | Features that don't serve correct, explainable, governed, machine-usable context | Each feature must name which of the four tests it serves |

### Questions answered

| Question | Answer |
| --- | --- |
| Inside Helio or separate? | Separate Next.js application; KPs arrive through the KP egress layer. |
| Name of the central object? | Context, everywhere. A verdict is one field of a Context package. |
| Which v2 ideas are in? | All: layered answers, one Inbox, Can't answer yet, plain words with Engineer view, guided demos. |
| Blank canvas in Assembly? | No. Agents pre-fill every step, including the term-to-field mapping. |
| Stack? | Next.js + shadcn/ui; Go runtime; Python agents; managed Azure services. |
| Roadmap? | No phases; one push. |

### Still open

1. Who builds the KP egress and owns its event schema?
2. Is Azure Event Hubs available to both apps?
3. Who approves compiled rules: the Context owner, the KP owner, or both?
4. Which data sources come first for HR, and do test datasets exist?
5. SSO provider: Entra ID or Google?
6. Which LLM is approved for production use?
7. Which AI agents will call Contexts first, and what token budget do they allow for a Context package?
8. Retention period for run snapshots containing employee data.
9. Do we have Venu's Context Assembly HTML prototype to align step names?

## 13. Repository scaffold

One monorepo holds every part, built around `packages/contracts` so the web app, Go services and Python services share one definition of a Context, a Manifest and a Context package. Turborepo runs the JavaScript side; Go and Python keep their native tooling and are wired into the same `make` targets and CI.

### Layout

```text
context-studio/
  apps/
    web/                        Next.js 15 + shadcn/ui (all screens)
      src/app/(app)/...         routes from section 3
      src/components/ui/        shadcn source, themed
      src/components/<area>/    product components (section 10)
      src/mocks/                MSW handlers + fixtures generated from contracts
      e2e/                      Playwright acceptance tests
      .storybook/               component stories
  services/
    orchestrator/               Go: Orchestrator, Data Gateway, MCP server
      cmd/orchestrator, cmd/gateway, cmd/mcp
      internal/manifest, plan, rules, gateway, package, trace, policy (OPA), httpapi
    studio/                     Python: Studio API, ingestion, agents, Temporal workers
      app/api, app/domain, app/ingest, app/agents/<agent>, app/workflows
      evals/                    per-agent evaluation sets
  packages/
    contracts/                  JSON Schemas + protobuf; source of all types
      schemas/manifest, context-package, egress-event
      proto/contextstudio/v1/*.proto
      gen/ts, gen/go, gen/python (generated, committed)
    theme/                      Helio tokens as CSS variables + Tailwind preset
  db/
    migrations/                 versioned SQL (Atlas)
    seed/                       Working Hours KP, data products, Priya/Rahul/Arjun/Meera, sample Contexts
  infra/
    docker-compose.yml          Postgres+pgvector, Redis, Temporal, all services
    terraform/                  Azure: network, AKS, Postgres, Redis, Event Hubs, Key Vault, Front Door
    helm/                       one chart per service
  tools/
    codegen/                    schema -> TS/Go/Python, MSW fixtures
    egress-simulator/           publishes signed KP events locally
  .github/workflows/            web, orchestrator, studio, contracts, e2e, deploy
  Makefile  turbo.json  pnpm-workspace.yaml  .env.example  CODEOWNERS  README.md
```

### Tooling

| Concern | Web (TypeScript) | Orchestrator (Go) | Studio (Python) |
| --- | --- | --- | --- |
| Packages and tasks | pnpm, Turborepo | Go modules | uv |
| Lint and format | ESLint, Prettier | golangci-lint, gofumpt | Ruff, mypy (strict) |
| Unit tests | Vitest, Testing Library | `go test`, testify | pytest |
| Contract types | generated from `packages/contracts` | buf generate | datamodel-code-generator |
| Mocks | MSW from contract fixtures | test datasets in `db/seed` | Temporal test server |
| Component review | Storybook + axe accessibility checks | n/a | n/a |
| E2E | Playwright against docker-compose | n/a | n/a |

Shared: Conventional Commits, lefthook pre-commit (lint, format, typecheck, secret scan), Renovate, a dev container with every toolchain, and `CODEOWNERS` per folder.

### Bootstrap

```bash
# repo and web app
pnpm dlx create-turbo@latest context-studio --package-manager pnpm
cd context-studio/apps && pnpm create next-app@latest web --ts --tailwind --app --src-dir --turbopack
cd web && pnpm dlx shadcn@latest init
pnpm dlx shadcn@latest add sidebar breadcrumb command button badge card tabs table dialog sheet drawer \
  dropdown-menu popover hover-card tooltip form input textarea select checkbox radio-group switch \
  toggle-group calendar accordion collapsible alert progress skeleton separator scroll-area resizable sonner chart
pnpm add @xyflow/react @tanstack/react-query @tanstack/react-table zustand zod react-hook-form @hookform/resolvers geist
pnpm add -D msw @playwright/test vitest @testing-library/react storybook

# services
cd ../../services/orchestrator && go mod init contextstudio/orchestrator && go get github.com/google/cel-go github.com/open-policy-agent/opa connectrpc.com/connect
cd ../studio && uv init && uv add fastapi uvicorn pydantic sqlalchemy psycopg langgraph temporalio litellm pgvector

# everything locally
make up        # docker compose: Postgres, Redis, Temporal, services
make seed      # migrations + demo data
make dev       # web on :3000 with MSW, or against services with MOCKS=off
```

The scaffold already delivered (`context-studio.zip`) covers part of this; the plan below brings it in line with this layout and renames everything to Context.

### Configuration

| Variable | Used by | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_MOCKS` | web | `on` runs the whole UI on MSW mocks |
| `STUDIO_API_URL`, `ORCHESTRATOR_URL` | web (server only) | Backend addresses |
| `AUTH_ISSUER`, `AUTH_CLIENT_ID`, `AUTH_CLIENT_SECRET` | web | OIDC SSO |
| `DATABASE_URL` | studio, orchestrator | Postgres (via PgBouncer) |
| `REDIS_URL` | orchestrator, gateway | Plan and data cache |
| `TEMPORAL_ADDRESS` | studio | Workflows |
| `EGRESS_BROKER`, `EGRESS_TOPIC`, `EGRESS_PUBLIC_KEY_REF` | ingestion | KP egress |
| `MANIFEST_SIGNING_KEY_REF` | studio, orchestrator | Key Vault key for Manifests |
| `LLM_GATEWAY_URL`, `LLM_MODEL_FAST`, `LLM_MODEL_AGENT` | studio, orchestrator | Models per task |

Secrets are never in `.env` files outside local development; deployed services read them from Key Vault through workload identity.

## 14. Implementation plan

Build the frontend first, on mocks generated from the contracts, so the whole product is clickable and reviewed before any backend exists. Backend services then replace the mocks one endpoint at a time behind the same contracts, and integrations come last. Because every layer is built against `packages/contracts`, the UI never has to be redone when the real backend arrives. The stages run in order; there are no dates, only "done when" checks.

### Stage 0. Foundations

- [ ] Restructure the delivered scaffold into the section 13 layout; pnpm + Turborepo, Makefile, lefthook, dev container
- [ ] Rename Decision to Context across code, routes (`/contexts`), types, mock data and tests
- [ ] Write contracts v0: Manifest, Context package, egress event (JSON Schema) and the Studio and Orchestrator APIs (protobuf)
- [ ] Codegen to `gen/ts`, `gen/go`, `gen/python`; CI fails if generated code is stale
- [ ] `packages/theme`: Helio tokens taken from Helio's real CSS, mapped to shadcn variables
- [ ] Seed fixtures: Working Hours KP and 6 more KPs, 5 data products, 10 glossary terms, 4 employees, 7 Contexts in every lifecycle state
- [ ] CI for web, Go and Python: lint, typecheck, unit tests

Done when: `make dev` starts the empty shell, types generate in CI, and seed fixtures validate against the schemas.

### Stage 1. Frontend foundation

- [ ] shadcn init and the full component list from section 10, themed; Geist fonts
- [ ] App shell: `AppSidebar`, `TopBar` (breadcrumb, KP sync badge, Engineer view), `CommandMenu`, Preview as, domain switcher, mobile drawer
- [ ] Product primitives with Storybook stories: `StatCard`, `ContextCard`, `ContextStatePill`, `TrustChips`, `SuggestionBadge`, `ReadinessRail`, `TraceTimeline`, `RuleResultList`, `PackageView`, `InboxRow`
- [ ] MSW handlers for every endpoint in section 9, driven by the seed fixtures; TanStack Query hooks per resource
- [ ] Shared loading, empty and error states; toast conventions

Done when: every primitive has stories in all its states, axe reports no violations, and the shell runs on mocks.

### Stage 2. Frontend screens on mocks

In this order, because it follows the path from building a Context to using it:

- [ ] **Contexts catalog and detail**: stat cards with hover lists, Suggested by agents, filters, create dialog; detail tabs Overview, Logic (React Flow), Knowledge & data, Examples, Activity, Package preview; version rail
- [ ] **Context Assembly**: six steps, Readiness rail, live preview, agent activity feed, proposal Accept/Change/Reject
- [ ] **Mapping canvas**: terms, data products, fields, suggested and confirmed lines, drag-to-map, selection panel, access requests, "show all fields"
- [ ] **Ask**: ask box, understood chips, answer card (answer, why, technical trace), Can't answer yet; run page with the full Context package
- [ ] **Knowledge** and **Data & glossary**: KP mirror, field catalog, glossary registry, org-wide canvas
- [ ] **Inbox** and **Run history**
- [ ] **Configuration** and **Admin** (Health charts, audit, API & agents, models)

* [ ] Playwright test for each screen, plus the acceptance path: Suggested Context, Assembly, publish, Ask for Priya, Rahul, Arjun and Meera
* [ ] Review with Venu and two Context owners; fix what they find

Done when: the acceptance path is fully clickable on mocks, the review is signed off, and the static build is hosted for stakeholders.

### Stage 3. Backend: database and Studio API

- [ ] Migrations for the section 8 schema; row-level security; seed loader
- [ ] Studio API (FastAPI) for contexts, versions, Assembly steps, readiness, bindings, glossary, examples, approvals, inbox, runs (read), audit
- [ ] Development login with roles (real SSO comes in stage 6)
- [ ] Turn off MSW handlers one resource at a time; the web app runs with `MOCKS=off` per resource
- [ ] Audit writes on every change; hash chain

Done when: catalog, detail and every Assembly step persist through the real API, with all Playwright tests green against it.

### Stage 4. Backend: Orchestrator and Data Gateway

- [ ] Manifest compiler in Studio API (from a context\_version) and signing with a development key
- [ ] Orchestrator (Go): plan cache, cel-go evaluation, the nine steps, Context package composer, async trace writes
- [ ] Data Gateway: test-dataset connectors, OPA policies, masking, parallel fetch with timeouts, cache
- [ ] Endpoints `:run`, `:resolve`, `/v1/ask` (question reader stubbed with rules until stage 6)
- [ ] Test runner calls the Orchestrator in test mode; the Assembly Test step uses it
- [ ] Golden test set (60+ cases) and a load test against the latency budget

Done when: Ask and the Test step run on the real Orchestrator, the golden set passes in full, and p95 for structured runs is under 300 ms on test data.

### Stage 5. Backend: agents and workflows

- [ ] Temporal workers; `AssembleContext` workflow triggered by create, handoff and egress
- [ ] Proposal storage and SSE streaming to the Assembly screen
- [ ] Agents, in this order: Mapping (embeddings, column profiles, registry reuse), Rule compiler (with self-tests), Intake, Intent, Knowledge, Logic, Test, Review, Triage
- [ ] Evaluation harness per agent: expected proposals and acceptance rate, run in CI on every prompt or model change
- [ ] Guardrails in code: read-only tools, masked samples, no publish rights

Done when: a KP payload produces a full Suggested Context, and the evaluation set reaches 80%+ rules and 70%+ mappings accepted without change.

### Stage 6. Integrations

- [ ] **KP egress** with the Helio team: event schema agreed, Event Hubs consumer, JWS verification, quarantine, snapshot reconcile, KP sync badge live
- [ ] **Data products**: HRIS, Leave system and Device inventory connectors; CDC cache for hot fields; access requests wired to data owners
- [ ] **SSO**: OIDC in the Next.js server, roles from directory groups, service identities
- [ ] **LLM gateway**: LiteLLM on a private endpoint; question reader and wording on the fast model; agents on the strong model
- [ ] **MCP server** and API clients; connect the first internal AI agent and check it quotes Context packages correctly
- [ ] **Notifications**: email and Teams digests for Inbox items
- [ ] Manifest signing with Key Vault keys

Done when: the acceptance path runs end to end on staging with a real Helio KP over egress, real test data from each source, SSO, and an AI agent getting correct Context packages over MCP.

### Stage 7. Hardening and go-live

- [ ] Terraform and Helm for production; private networking; WAF
- [ ] Security review, penetration test, dependency and container scan clean
- [ ] Load and soak tests at 3x expected peak; chaos test on a failing data source
- [ ] Dashboards and alerts from section 11; runbooks for egress lag, data source failure and rollback of a Context version
- [ ] Backups and restore drill; retention jobs for runs
- [ ] Accessibility audit (WCAG 2.1 AA)
- [ ] Pilot with one HR team; review Can't decide reasons and thumbs-down answers daily

Done when: the success metrics in section 12 hold on the golden set and in the pilot, and security, data owners and HR sign off.

### Who works on what

Frontend leads stages 1–2. During those stages backend engineers work on contracts, migrations and Orchestrator internals behind the contracts, and the AI engineer builds agent evaluation sets, so stages 3–5 start ready.

| Stage | Frontend | Backend | AI engineer | QA and design |
| --- | --- | --- | --- | --- |
| 0 | Theme, shell skeleton | Contracts, codegen, CI | Seed data review | Fixtures |
| 1–2 | All screens on mocks | Migrations, Orchestrator core | Agent eval sets | Stories, Playwright, usability review |
| 3–4 | Switch screens to real API | Studio API, Orchestrator, gateway | Question reader stub | Golden set |
| 5 | Proposal streaming UI | Workflows | Agents | Agent acceptance review |
| 6–7 | SSO, polish | Integrations, infra | LLM gateway, MCP checks | Pilot, accessibility audit |

### Definition of done for every task

- Matches the contracts; generated types unchanged or regenerated in the same change
- Loading, empty and error states handled; keyboard reachable
- Tests: unit for logic, Playwright for screens, golden set for anything touching outcomes
- Audit event written for every change of state
- Passes the four tests from the summary: correct, explainable, governed, machine-usable
