# Project changelog

## 2026-12-25 — Phase 1 System Prompt Engine
- Added `prepareInstagramPromptContext` as the shared compiler for live Instagram and both preview paths.
- Enforced owner-prompt priority; UI tone/language/assistant identity are defaults only when the owner has not specified them. Human handoff remains an explicit operational capability gate.
- Added first-contact-only exact welcome handling for labeled owner welcome scripts, including Hindi greeting detection.
- Removed only the verified legacy compiled prompt suffix; preserved unknown owner-authored sections and original long prompt text without silent truncation.
- Added opt-in prompt diagnostics that report lengths/flags only and never log prompt contents.
- Validation: TypeScript passed; 25 prompt-structure tests and 11 DM-runtime tests passed; Vercel preview build READY. Broader CI remains blocked by a Phase 3 contextual-button permission assertion.

## 2026-12-25 — Documentation handover
- Added shared agent guidance, source map, proposed improvement register, issue ledger and testing/handover records.
- Audited the development branch at 865a4e05771f42a49bc2509d797eee0b78c31b18. No runtime code, database or deployments changed in this documentation task.

## Historical source references
- 865a4e0577: fix prompt setup without rewriting owner instructions.
- 0244c9bf4a: fix AI prompt button flow compilation.
- 6e6b0acf37: billing and admin workspace refresh audit.
- docs/SMART_MEMORY_IMPLEMENTATION.md records October memory work and historical evidence. Consult current code and tests before relying on its deployment claims.


## 2026-12-25 — Phase 2 Prompt Analyzer
- Added multilingual local extraction of explicit conditional button flows for Hindi, English and Hinglish.
- Preserved owner-defined button labels exactly and rejected ambiguous or over-limit fallback groups.
- Classified AI analysis as complete/partial and local fallback separately; exposed prompt hash, quality, flow count and review warnings.
- Kept owner prompt source immutable and retained stale-analysis and publish-time button validation.
- Focused prompt tests and TypeScript passed; broader automation/Sheets CI step remains failed.


## 2026-12-25 — Phase 3 Instagram Button Engine
- Replaced broad button-disable checks with separate global and contextual permission evaluation.
- Added strict postback, web URL and quick-reply validation; enforced the three-choice limit before publish and at runtime.
- Preserved valid owner labels, rejected overlong labels, malformed/mixed JSON, unsafe URLs and ambiguous menus.
- Added deterministic payload IDs, structured button-selection context, repeated-menu suppression and an honest routing-timeout fallback.
- Persisted interactive payload metadata and added structured Meta delivery-error diagnostics.
- Updated the assistant preview to render the canonical live delivery payload and simulate postback versus quick-reply selection.
- Full CI validate and support workflows passed on the Phase 3 head; real Meta delivery and 40 acceptance scenarios remain pending.


## 2026-12-25 — Phase 4 AI Reply Runtime (in progress)
- Centralized the vision model ID alongside the shared DM model configuration.
- Removed the secondary sales-layout model request; presentation layout now uses deterministic intent rules after the primary reply, reducing duplicate AI latency/cost.
- Parallelized independent catalog loading and image preparation.
- Tightened customer-detail handling to ask at most one question per reply, including retry guidance and fallback collection.
- Preserved first-contact exact welcome, configured fallback text, verified catalog/customer facts, owner language priority and shared live/preview generation.
- CI validate run 51808759528 passed TypeScript, full regression steps and production build.
- Phase 4 remains in progress: the dedicated critical owner-rule validator is the remaining item.


## 2026-12-26 — Phases 4–7

- Added deterministic pre-send validation for high-impact owner rules and fail-closed human handoff for unverified order/private-contact claims.
- Unified current-turn intent classification across live and preview reply generation; strengthened conversation continuity, source-backed memory facts and selected-button context.
- Added workspace-scoped automation version history, atomic save/status/rollback/delete RPCs, independent read-back checks and paused-draft rollback.
- Saving a draft for an already-active automation now retains its live configuration and stores a separate draft snapshot.
- Added version history and safe draft restoration to the Automation Builder.
- Added isolated preview diagnostics, local new/returning conversation simulation, canonical Instagram payload rendering, clickable button selections and safe reset behavior.
- CI validate, PR CI, admin workspace verification and production build passed on the implementation commit.
- No production deployment, Supabase migration application, Edge Function deployment, PR merge or live Instagram send was performed.


## 2026-12-26 — Phase 8 targeted cleanup and Phase 9 architecture audit
- Removed obsolete prompt-section splitting and no-op prompt-builder wrappers while preserving the original owner prompt and size guard.
- Removed the unused English-only menu-heading extractor; structured button groups remain the active owner configuration format.
- Removed the write-only in-memory reply-cache branch while retaining persistent database caching.
- Removed the write-only cache and obsolete prompt/menu helpers only after checking current runtime references and replacing their tests.
- Updated architecture documentation to map the complete live and preview paths.
- Push CI, PR CI and admin workspace verification passed on head `7618fd3431a77388725e1a779365ad882af9ef48`.
- The complete 40-scenario acceptance run and authorized live Meta/deployment checks remain release-gated.
