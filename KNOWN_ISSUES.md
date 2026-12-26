# Known issues and verification queue

These observations concern the inspected source snapshot, not confirmed production incidents. Reproduce before changing behavior.

| Observation | Evidence | Status |
| --- | --- | --- |
| Local analyzer previously emitted no conditional button groups | api/openai/analyze-prompt.ts localAnalyze | Phase 2 adds conservative English/Hindi/Hinglish extraction; only explicit condition + options syntax is covered; broader free-form phrasing remains unverified |
| Fallback can appear ready | Analyzer returns ok with local fallback; SmartPromptAnalyzer displays setup status | Mitigated in Phase 2: local fallback and partial analysis now have distinct labels and review warnings. Broader usability review remains pending. |
| Broad negative button detection | promptDisablesInteractiveButtons in interactiveButtons.ts | Resolved in Phase 3: global prohibition is separate from contextual first-turn, pricing and pending-field restrictions; regression tests pass |
| Button title rewriting | validTitle and configured section extraction | Resolved for owner labels in Phase 3: valid labels are preserved exactly; over-limit labels are rejected rather than rewritten. Generated AI labels may still use safe shortening. |
| Forced token floor | chatModelParams in openaiConfig.ts | Source confirmed; model compatibility and cost tests needed |
| Original prompt requested in model output | analyzer request schema and instructions | Resolved in Phase 2: model is not asked to reproduce the source prompt; original source is retained. |
| Multiple fact scans | captureCustomerData invokes scanCustomerFacts with empty key then key | Source confirmed; measure actual provider calls before changes |

## Resolved CI blocker
- The contextual-button permission assertion in `tests/instagram-interactive-buttons.test.mjs` was resolved in Phase 3 by separating global disable rules from scoped first-reply, pricing and customer-field restrictions.
- The full validate workflow passed on head `8e40eb1d8d5da930cc5c4a24825300892df5bcf3` (run `51797350267`); the support workflow passed (run `51797354558`).

## Pending verification
Real Meta message delivery, all 40 acceptance scenarios as a complete set, production-like rate/timeout behavior and end-to-end selection across a connected Instagram account remain pending. CI and unit tests do not prove live Meta delivery. The 80-item register is a proposal, not a list of independently confirmed defects.


## Release verification still outstanding — 2026-12-26

- Phases 4–7 pass repository CI and production build, but this does not prove real Meta message delivery.
- The new version-history migration is staged in PR #82 and has not been applied to any Supabase environment.
- The complete 40-scenario acceptance suite and authorized real-account Instagram delivery checks remain outstanding.
- Vite reports a non-blocking large JavaScript chunk warning; build succeeds. Consider route-level code splitting in a separate performance pass.
