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

