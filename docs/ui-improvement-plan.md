# UI review and delivery

## Scope and design direction

This pass reviews the implemented local application against the product plan and frontend guide. Production connectors, SSO, cloud hosting, production models and organizational sign-off remain the separately documented integration scope.

The frontend-design skill was installed with `npx skills add https://github.com/anthropics/skills --skill frontend-design --yes --agent codex`. Its source revision is recorded in `skills-lock.json`.

Retain the prescribed palette: canvas `#f5f1ea`, raised surface `#ffffff`, navy `#121319`, ink `#15161c`, green `#34c76f` and border `#e3dccf`. Use Geist Sans for interface text and Geist Mono only for technical details. Preserve the existing 4–48 px spacing scale, 4–12 px radii and hairline borders. No new fonts, decorative shadows or large green fills.

The layout is a precise policy workspace. Keep primary content left aligned. Ask uses a focused question composer with readable example questions; the catalog separates lifecycle navigation, suggestions and the searchable collection; recorded runs retain their evidence while presenting useful labels and readable dates.

```text
nav | sticky breadcrumb and compact tools
    | page title                         primary action
    | lifecycle filters
    | bounded suggestions
    | collection heading and filters
    | cards / readable scrollable table
```

The brief already defines the visual identity, so the design skill's generic palette/font experimentation does not apply. Improve hierarchy and usability within Helio's system rather than introducing a new brand.

## Observed issues and implementation

- The top bar's sticky element is constrained by its short parent. Make the complete top bar sticky and leave enough mobile space for the breadcrumb.
- The mobile drawer cannot scroll on short screens and lacks a current-page announcement. Add an independent scrolling region and current navigation semantics.
- Structured requests have empty questions, creating blank links in Ask, history and Context activity. Label them as structured requests, using the authorized Context name where available.
- Ask's empty-state check includes test runs even though the list excludes them. Derive both from the same live-run collection.
- Long questions need a multiline composer; example actions must clear the previous answer and errors consistently. Retry edited inputs using those same inputs.
- Catalog suggestions are unbounded and ignore collection filters. Limit the overview and honor domain/search selections. Keep search input responsive while URL navigation completes.
- Knowledge lifecycle cards all led to the same collection. Implement linkable status filters that survive search and reload.
- Status-card previews have a pointer gap and cannot be dismissed from the keyboard. Bridge the pointer gap and support Escape without losing the trigger.
- History tables collapse into narrow word columns on phones. Preserve column widths inside a named, keyboard-scrollable table region. Display readable timestamps with exact values available.
- Product cards and Inbox rows need clearer content/action separation, better wrapping and consistent status language.
- Login needs a clearer product identity, comfortable form controls and an accessible password visibility action.
- Publication documentation predates the successful GitHub push and CI; update it with actual evidence without declaring production integrations complete.

## Verification and merge

Run formatting, lint, types, unit tests, production build, targeted desktop/mobile/keyboard regressions, the complete local production acceptance path and Storybook accessibility. Review before/after screenshots at desktop and phone sizes. Push the verified branch, wait for GitHub CI, then merge to `main` without bypassing branch requirements. Verify `main` CI and leave the local application running from the final source.

## Observed local results

- Complete `make check` passed: generated contracts and provenance, formatting, lint, types, 85 frontend unit tests, strict mypy over 73 application modules, Ruff, all 136 Studio tests with real PostgreSQL enabled, pinned Go lint, Go race tests and the secret guard.
- The production frontend image built successfully. All 21 production browser scenarios passed with zero skips, including the signed Suggested six-step Assembly, scoped approvals, publication, four outcomes, machine lifecycle, CSP and five UI regressions.
- All 150 unique Storybook states passed the full-body WCAG audit. The combined component selector passed all 31 accessibility and keyboard checks.
- Full-page WCAG checks passed for login and the eight principal application routes. Desktop (1440 px) and phone (375 px) screenshot review found no page overflow across the eight routes. The short-screen drawer was checked at 375 × 400 px.
- The final production app remains available at `http://localhost:3000`. No shared schemas, generated fixtures, outcome evaluation or authorization boundaries changed in this UI pass.
- Initial remote PR checks exposed GitHub's anonymous API rate limit in Buf setup. The action now uses the workflow's existing read-only GitHub token. JavaScript/TypeScript, Python and Go CodeQL analysis passed on the initial UI commit.
- The PR's CodeQL result reported a high-severity regular-expression finding in candidate mapping samples. Replaced parsing with an exact function/field allowlist, retaining all supported calculations and rejecting malformed or long repeated inputs before any gateway call. All 137 Studio tests, including actual PostgreSQL checks and the new regression, pass; Ruff and strict mypy pass, and Studio/worker images rebuild successfully.

## Remaining integration and human acceptance

The local feature scope is implemented and the issues observed in this review are corrected. Real Helio/Event Hubs, HRIS/Leave/Device/CDC, directory SSO, private production models, external notifications, managed cloud keys/storage, production deployment, organizational design/security review and pilot acceptance still require their actual systems and owners. Selected-record equality joins and pinned eligibility-gate chains retain the explicit boundaries in `completion-audit.md`; this UI pass does not expand those contracts. Vendor-unfixed Studio image advisories remain documented in `tools/dev/IMAGE_SCAN.md`.
