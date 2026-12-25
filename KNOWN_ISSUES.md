# Known issues and verification queue

These observations concern the inspected source snapshot, not confirmed production incidents. Reproduce before changing behavior.

| Observation | Evidence | Status |
| --- | --- | --- |
| Local analyzer previously emitted no conditional button groups | api/openai/analyze-prompt.ts localAnalyze | Phase 2 adds conservative English/Hindi/Hinglish extraction; only explicit condition + options syntax is covered; broader free-form phrasing remains unverified |
| Fallback can appear ready | Analyzer returns ok with local fallback; SmartPromptAnalyzer displays Setup ready | Source confirmed; UI reproduction pending |
| Broad negative button detection | promptDisablesInteractiveButtons in interactiveButtons.ts | Source confirmed; false-positive fixtures needed |
| Button title rewriting | validTitle shortcuts and configured section aliases | Source confirmed; compatibility review needed |
| Forced token floor | chatModelParams in openaiConfig.ts | Source confirmed; model compatibility and cost tests needed |
| Original prompt requested in model output | analyzer request schema and instructions | Source confirmed; normalization already preserves source |
| Multiple fact scans | captureCustomerData invokes scanCustomerFacts with empty key then key | Source confirmed; measure actual provider calls before changes |

## Confirmed CI blocker
- The full automation regression step currently fails at `tests/instagram-interactive-buttons.test.mjs:24`: a contextual first-reply prohibition combined with a separate permission for other clear choices is still interpreted as a global button prohibition. This belongs to Phase 3 (Instagram Button Engine), not Phase 1. Do not mark the full regression suite green until fixed and rerun.

## Pending verification
Welcome selection, stale analysis, atomic publication, postback routing, preview/live parity, tenant isolation, duplicate delivery, delivery failure recovery and live Meta behavior require targeted tests. The 80-item register is a proposal, not a list of independently confirmed defects.
