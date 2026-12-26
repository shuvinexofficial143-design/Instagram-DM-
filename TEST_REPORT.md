# Test report

## Phase 1 — System Prompt Engine — 2026-12-25

**Branch:** `work/unified-dm-runtime-hardening-20261225`
**Validated commit:** `be4473548b190a877e70df0375d2bdeb7584bf7d`
**CI run:** [51752270101](https://github.com/shuvinexofficial143-design/Instagram-DM-/actions/runs/51752270101)
**Preview:** [Vercel preview](https://instagram-rngsxs14h-nageshvarparamar764-5823.vercel.app)

| Check | Result |
| --- | --- |
| TypeScript (`bun run lint`) | Passed |
| Prompt structure/compiler tests | 25 passed, 0 failed |
| DM runtime and preview/live parity tests | 11 passed, 0 failed |
| UI regressions | Passed |
| Connection regressions | Passed |
| Meta invalid-token recovery | Passed |
| Vercel preview build | READY; no TypeScript errors in deployment events |
| Full automation/Sheets regression step | Failed on Phase 3 button-permission test at `tests/instagram-interactive-buttons.test.mjs:24` |
| Remaining workflow steps after that failure | Skipped by CI |
| Real Meta test-message delivery | Not performed |
| Supabase production schema/Edge deployment | Not changed or verified in this Phase 1 pass |

The historical Phase 3 blocker was the assertion that a contextual first-reply prohibition must not disable buttons for unrelated clear choices. It was resolved in Phase 3 by separating global and contextual rules; the full validate workflow subsequently passed on the Phase 3 head.

## Scope and limitations

- No production deployment, merge to `main`, database migration, Supabase Edge Function deployment, or live Instagram delivery was performed.
- The 40 acceptance scenarios have not been executed as a set. Unit/static parity tests are not proof of real Meta delivery.
- Preview build includes an existing Vite warning about a JavaScript chunk exceeding 500 kB; build completed successfully.
- Earlier source-audit results and historical test counts are not substituted for this run's evidence.



## Phase 2 — Prompt Analyzer — 2026-12-25

**Branch:** `work/unified-dm-runtime-hardening-20261225`  
**CI run:** [51771662535](https://github.com/shuvinexofficial143-design/Instagram-DM-/actions/runs/51771662535)  
**Validated head:** `df6e5a88c1f80478bc29e138d20affb1863f0c54`

| Check | Result |
| --- | --- |
| TypeScript check | Passed |
| Prompt engine / analyzer / live-preview regression step | Passed, including the new multilingual fallback cases |
| UI regressions | Passed |
| Connection regressions | Passed |
| Meta invalid-token recovery | Passed |
| Automation and customer Sheet regressions | Failed; full details require the failed job log review |
| Remaining validate-job steps | Skipped after the automation/Sheets failure |
| Support workflow production bundle | Passed |

Phase 2 adds deterministic local extraction for explicit English, Hindi and Hinglish button conditions; exact owner button labels are preserved rather than silently truncated. Ambiguous conditions, more than three choices and invalid groups are rejected. AI analysis quality is classified as complete or partial, with a distinct local fallback state and user-visible warning. The response includes source prompt hash, analysis quality, button-flow count and warnings. The original prompt remains the saved source; the model is not asked to reproduce it. Existing stale-hash rejection and publish-time button validation were retained and covered by existing save tests.

This historical Phase 2 code run was **not green** because the automation/Sheets step failed. The same step and the complete validate workflow subsequently passed on the Phase 3 head. The Phase 2 run alone does not establish later integration or production checks. No production deployment, Supabase migration/Edge deploy, or live Meta test was performed.


## Phase 3 — Instagram Button Engine — 2026-12-25

**Branch:** `work/unified-dm-runtime-hardening-20261225`  
**Validated head:** `8e40eb1d8d5da930cc5c4a24825300892df5bcf3`  
**Validate CI:** [51797350267](https://github.com/shuvinexofficial143-design/Instagram-DM-/actions/runs/51797350267)  
**Support CI:** [51797354558](https://github.com/shuvinexofficial143-design/Instagram-DM-/actions/runs/51797354558)

| Check | Result |
| --- | --- |
| TypeScript check | Passed |
| Prompt engine / analyzer / live-preview parity | Passed |
| UI regressions | Passed |
| Connection regressions | Passed |
| Meta invalid-token recovery | Passed |
| Automation and customer Sheet regressions | Passed |
| Customer data isolation and safe export | Passed |
| DM runtime and interactive button tests | Passed |
| Durable webhook queue | Passed |
| Guest store authorization | Passed |
| Customer support security | Passed |
| Billing and migration regressions | Passed |
| Catalog, cleanup, invoices and lifecycle regressions | Passed |
| Dashboard hydration and admin security | Passed |
| Production build and support production bundle | Passed |

Phase 3 separates global button prohibitions from contextual rules; contextual first-turn, pricing and customer-field restrictions no longer disable unrelated choices. Owner button labels are preserved and invalid platform-length labels fail closed. Postbacks, web URL buttons and quick replies use separate validated payloads. Malformed or mixed marker blocks, more than three choices, unsafe URLs and ordinary instructional lists do not become interactive menus. Postback and quick-reply selections are passed to the next AI turn as structured, untrusted data; sent-menu metadata is persisted so an identical menu is not repeated after a selection unless requested. AI routing timeouts return a clear fallback. Meta send failures now retain structured error classification. The assistant preview consumes the same delivery-payload shape as the live sender, including typed button clicks.

**Limitations:** CI exercises code and mocked/integration regressions, not a real Instagram account's message delivery. The 40 acceptance scenarios have not been run as a complete set. No production deployment, Supabase schema migration, Edge Function deployment, merge to `main`, or customer-data change occurred.


## Phase 4 — AI Reply Runtime (in progress) — 2026-12-25

**Branch:** work/unified-dm-runtime-hardening-20261225  
**Validated head:** f262fc6371bb620a3fecddfe48a83fc6565fe024  
**CI run:** [51808759528](https://github.com/shuvinexofficial143-design/Instagram-DM-/actions/runs/51808759528) — passed

| Check | Result |
| --- | --- |
| TypeScript check | Passed |
| Prompt engine and live/preview parity | Passed |
| UI, connection and Meta token recovery | Passed |
| Automation/Google Sheets regressions | Passed |
| Customer data and isolation regressions | Passed |
| DM runtime regressions | Passed |
| Durable queue, guest authorization and support security | Passed |
| Billing, migrations, catalog and lifecycle regressions | Passed |
| Admin security and production build | Passed |
| Real Meta message delivery | Not performed |
| 40 acceptance scenarios as a complete set | Not performed |

Implemented/verified in this Phase 4 pass: shared vision-model configuration; compatible completion-token parameters with no 4,096-token floor; removal of the redundant secondary sales-layout model request; parallel catalog retrieval and image preparation; one-question-per-reply prompt and validation guard; preservation of exact welcome, configured fallback, verified catalog/customer facts, language preferences and shared live/preview reply generation. 11/12 Phase 4 items are checked in IMPLEMENTATION_PLAN.md. The separate critical owner-rule validator remains pending; do not mark Phase 4 complete until it is implemented and tested.

No merge, production deployment, Supabase migration/Edge Function deployment, or customer-data mutation was performed. PR #82 remains draft/open.


## Phases 4–7 — Runtime, Memory, Versioned Save and Preview — 2026-12-26

**Validated commit before this report update:** `ff2d45dd05c371efe2ebdcb2ce37becb9047d446`  
**Validate CI:** [51897790879](https://github.com/shuvinexofficial143-design/Instagram-DM-/actions/runs/51897790879) — success  
**PR CI:** [51897795547](https://github.com/shuvinexofficial143-design/Instagram-DM-/actions/runs/51897795547) — success  
**Admin workspace verification:** [51897795514](https://github.com/shuvinexofficial143-design/Instagram-DM-/actions/runs/51897795514) — success

| Area | Result |
| --- | --- |
| TypeScript check | Passed |
| Prompt engine and live/preview parity | Passed |
| UI, connection and Meta token recovery | Passed |
| Automation save, versioning, rollback and Google Sheets regressions | Passed |
| Customer data capture, isolation and safe exports | Passed |
| DM runtime, critical owner rules and conversation memory | Passed |
| Durable queue, guest authorization and support security | Passed |
| Billing, migrations, catalog, cleanup, invoice and lifecycle regressions | Passed |
| Dashboard hydration, page safeguards and admin security | Passed |
| Production build | Passed |

### Phase 4 — AI Reply Runtime

Critical owner-rule validation runs after reply formatting and before outbound persistence/quota reservation. Unsupported prices, unauthorized discounts, contradictory/unverified availability, false order confirmation and unverified private contact details fail closed. False order/private-contact claims enter human handoff. Unit/runtime tests cover evidence matching, conflicting availability, public business contact allowlists, current-customer contact facts and handoff ordering.

### Phase 5 — Conversation Memory

Verified customer facts retain source message IDs and sequence/timestamp evidence; corrections supersede older facts. Bounded recent history, summary memory, manual anchors and scoped historical search are combined without promoting memory text to instructions. Current-turn intent is separate from conversation stage. Selected button data is retained in the conversation transcript. Human handoff and pause states stop automated replies. Smart-memory, customer-facts and runtime regressions passed.

### Phase 6 — Database and Save

The additive migration seeds snapshots for existing automation records and adds workspace-scoped version history. Save/status transitions are serialized and transactional; active AI automation selection is constrained; rollback creates a paused draft; delete removes history in the same transaction; store actions independently read back saved state. A draft saved against an already-active automation is stored as a separate draft snapshot while the live row remains active. Version history is bounded to the most recent 50 snapshots per automation.

### Phase 7 — Preview and Live Testing

Preview uses a local test transcript and the authenticated workspace catalog; it does not read production inbox history or customer memory. It shares the runtime reply engine and canonical Instagram message payload builder. New/returning customer behavior is simulated from local transcript history; button clicks are structured; reset clears transcript, payload and diagnostics and invalidates stale requests. Diagnostics expose intent, customer type, flow stage, prompt version and generation time; preview delivery is explicitly marked not sent. Live event logs separate AI generation, send and Meta delivery timing.

### Release boundary and limitations

- The migration is committed to the draft PR but has **not** been applied to the connected Supabase project.
- No Edge Function deployment, Vercel production deployment, merge to `main`, or live customer-data mutation occurred.
- Real Meta message delivery and the complete 40-scenario acceptance run remain pending; passing CI is not proof of live Meta delivery.
- Existing Vite large-chunk warning remains non-blocking; production build passed.


### Final save/read-back follow-up — 2026-12-26

**Validated commit:** `bc14e49a225dfc9009ad6ebb51bf7ba7a2a477ff`

- Validate CI: [51898277590](https://github.com/shuvinexofficial143-design/Instagram-DM-/actions/runs/51898277590) — passed.
- PR CI: [51898282502](https://github.com/shuvinexofficial143-design/Instagram-DM-/actions/runs/51898282502) — passed.
- Admin workspace verification: [51898282562](https://github.com/shuvinexofficial143-design/Instagram-DM-/actions/runs/51898282562) — passed.
- Save read-back now canonical-compares the stored trigger configuration and actions against the submitted configuration. Separate active-draft saves read back the draft snapshot and verify the live row remains active. Rollback read-back compares the restored configuration as well as its paused status/version.
- An intermediate CI run caught a stale test assertion after the read-back logic changed; the assertion was corrected and the full follow-up CI passed. No product-code test failure remains on the validated commit.


## Phase 8–10 cleanup, architecture audit and CI — 2026-12-26

**Branch:** `work/unified-dm-runtime-hardening-20261225`  
**Validated head:** `7618fd3431a77388725e1a779365ad882af9ef48`  
**Push CI:** [51899887316](https://github.com/shuvinexofficial143-design/Instagram-DM-/actions/runs/51899887316) — success  
**PR CI:** [51899891573](https://github.com/shuvinexofficial143-design/Instagram-DM-/actions/runs/51899891573) — success  
**Admin workspace verification:** [51899891570](https://github.com/shuvinexofficial143-design/Instagram-DM-/actions/runs/51899891570) — success

### Phase 8 — verified cleanup
- Removed the unused prompt-section splitter/category builder and no-op prompt-structuring wrappers; retained direct source-preserving personalization and prompt-size validation.
- Removed the unused English-only owner menu-heading extractor; structured owner button groups remain the active path.
- Removed the write-only in-memory reply-cache map while preserving the persistent database reply-cache path.
- Kept the legacy compiled-prompt compatibility marker stripper because the associated production data migration has not been applied.
- Existing local analyzer, deterministic greeting path, explicit-menu detection, shared preview/runtime reply generation and canonical payload builder were retained because they are active and covered by tests.

### Phase 9 — architecture verification
- Updated `ARCHITECTURE.md` with source-of-truth boundaries, save flow, live event pipeline, scoped context, structured reply validation, confirmed delivery and isolated preview parity.
- Verified the implementation path across prompt compiler, live webhook, reply/catalog engine, customer facts, memory, button adapter, account store and versioned migration.

### Phase 10 — CI results
- TypeScript check: passed.
- Prompt/live-preview parity and UI regressions: passed.
- Connection, Meta invalid-token recovery, automation/Sheets and customer-data isolation: passed.
- DM runtime, durable queue, guest authorization, support security, billing and migration regressions: passed.
- Catalog, cleanup, invoice, lifecycle, dashboard, visual and admin security regressions: passed.
- Production build: passed.

### Not completed / release-gated
- The complete 40-scenario acceptance matrix has not been executed and signed off as one run.
- Real Meta test-message delivery, Vercel deployment verification and Supabase Edge Function verification were not performed.
- The version-history migration remains staged and unapplied; no production migration, deployment, merge or live customer-data mutation occurred.
