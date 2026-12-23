# Frontend audit: mobile view and desktop filters
Branch: fix/frontend-mobile-filters-audit · Delivery: ask-on-risk · Runner: Vitest + Testing Library (jsdom), added by T1.
Executor: Antigravity CLI (`agy --model gemini-helium-medium`) via herdr-core; parent Claude audits, reviews and commits.

## Specs

- S1 (user, verbatim): "Necesito que auditemos el front, especificamente la vista movil, los filtros en la vista web, ocupa AGY helium en medio para hacer los reparos y tambien para los test pesimistas."
- S2 Desktop (>=1024px) filters must not render twice. Today the "Filtros rápidos" chip row (deals + stores) and the sidebar `FilterPanel` (deals + stores) are both visible at lg+. The quick row must be hidden from lg up (`lg:hidden`), the sidebar stays the single source.
- S3 Clearing the search box with its X button must refetch the catalog; today the grid keeps showing the results of the old search (`search` is not in the reset effect deps and the X only does `setSearch("")`).
- S4 "Restablecer filtros" keeps resetting store, brand, deal, in-stock and search (category and sort unchanged), AND it must be offered as a button in the empty-results state (today the empty state only has text).
- S5 Touch targets below 640px: the "En stock" toggle and the sort `Select` are `h-9` (36px) on mobile and `h-11` on sm+ (inverted). They must be at least 44px on coarse pointers / below sm. Quick-filter chips must keep 44px on touch.
- S6 Quick-filter chips (deals/stores row) lack the shared `focusRing`; they must have a visible keyboard focus ring, consistent with `chipClass`.
- S7 The filter bottom sheet (`<dialog id="panel-filtros">`) must lock background scroll while open (same approach as `ui/dialog.tsx` lines ~57-67) and restore it on close.
- S8 The sheet footer button "Ver N resultados" must not show a stale count while a fetch is in flight: show a loading label while `loading` is true.
- S9 If the viewport grows to >=1024px while the sheet is open, the sheet must close (the inline panel takes over).
- S10 Pessimistic tests: each rule S2-S9 gets at least one test that would fail on the current code (RED observed first), plus failure-path tests: API 500 shows the error state and Reintentar refetches; a slow earlier response never overwrites a newer one (abort); network error during "Cargar más" keeps already-loaded products; empty result shows reset CTA.

## Tasks

- T1 S10 — add Vitest + @testing-library/react + jsdom (bun devDependencies, `test` script), config only. Route: delegated (AGY). Status: done.
- T2 S2-S9 — RED tests, then fixes in `CatalogExplorer.tsx`. Route: delegated (AGY). Status: done (RED 10/11 failed -> GREEN).
- T3 — mobile visual pass at 375x812 (Playwright MCP or browser) of catalog, card, sheet; report any additional issue, fix only if trivial. Route: delegated (AGY). Status: done.

## Log

- L1 2026-12-22 user: "Necesito que auditemos el front, especificamente la vista movil, los filtros en la vista web, ocupa AGY helium en medio para hacer los reparos y tambien para los test pesimistas."
- L2 2026-12-22 parent audit of `frontend/src/components/CatalogExplorer.tsx` produced S2-S9. No frontend test runner exists; T1 adds one (Risk: item 5, dependencies).
- L3 2026-12-22 AGY T1-T3 done. Parent review found a regression introduced by the S10 append-error fix: failed append + IntersectionObserver re-creation = infinite retry loop. Sent back as A; also T3 findings B (sheet not anchored to bottom, needed top-auto), C ("(1 filtros)" pluralization), D (28px history button).
- L4 2026-12-22 A-C fixed test-first (RED 3 failed -> GREEN). D was a false positive: ProductCard.tsx:131 already has `after:-inset-2` giving a 44px hit area; regression test added. Parent re-ran: `bun run test` 15 passed; `bun run build` complete.
