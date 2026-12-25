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
