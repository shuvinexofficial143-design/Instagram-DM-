# Project memory

## Identity
Auto Replys is an Instagram DM automation SaaS. Repository: shuvinexofficial143-design/Instagram-DM-. Development branch: fix/unified-dm-runtime. Baseline inspected: 865a4e05771f42a49bc2509d797eee0b78c31b18. Main is production and must remain untouched by this documentation task.

## Product behavior
Business owners configure automation instructions, triggers and optional interactive menus. The assistant should answer in the owner's requested language and tone, use verified business/catalog facts, collect missing customer details one at a time after appropriate intent, and honor human handoff. A greeting or browsing does not imply purchase. Customer-facing buttons must be real supported Instagram payloads.

## Decisions and history
- Existing source preserves the owner's prompt in analyzer normalization. The latest inspected commit is titled “fix prompt setup without rewriting owner instructions”.
- Existing runtime includes catalog resolution and photo delivery, customer fact extraction, smart memory, webhook turn coordination, quotas, and handoff. Preserve these during redesign.
- Earlier smart-memory documentation describes recent messages, incremental summaries, evidence-backed facts and scoped retrieval. Its production claims and benchmarks are historical and require fresh verification before reuse.
- The approved improvement request comprises 10 phases and 80 proposed items. These are not 80 confirmed bugs. See IMPLEMENTATION_PLAN.md for scope.
- The user wants a centralized prompt engine, reliable button handling and shared preview/live behavior. Rebuild only defective parts after dependency review.

## Collaboration
Separate ChatGPT sessions do not automatically share conversational memory. Use repository documents and current source as shared context. Assign non-overlapping ownership, use separate branches and reconcile changes before merging. No credentials belong in these files.
