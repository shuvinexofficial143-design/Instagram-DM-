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

The Phase 3 blocker is the assertion that a contextual first-reply prohibition must not disable buttons for unrelated clear choices. It failed because `promptAllowsInteractiveButtons(...)` returned false. It is not a Phase 1 prompt-compiler test, but it prevents the overall CI job from being green and must be fixed during Phase 3.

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

The full CI workflow is **not green** because the automation/Sheets step failed. Do not infer that later integration, production build, Meta delivery or Supabase deployment checks passed. No production deployment, Supabase migration/Edge deploy, or live Meta test was performed.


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
