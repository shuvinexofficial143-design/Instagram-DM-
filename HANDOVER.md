# Handover

## Current position — 2026-12-26
- Branch: `work/unified-dm-runtime-hardening-20261225`
- PR: [#82](https://github.com/shuvinexofficial143-design/Instagram-DM-/pull/82), Draft/Open, base `main`; not merged.
- Current validated head: `7618fd3431a77388725e1a779365ad882af9ef48`.
- Phases 1–7 implemented and CI-verified. Phase 8 cleanup/audit is complete (14/14 candidates reviewed; compatibility-only marker removal is post-migration). Phase 9 architecture is documented and mapped to the existing implementation. Phase 10 repository checks and automated regression cases passed; the full 40-scenario matrix and external live checks remain pending.
- Push CI [51899887316](https://github.com/shuvinexofficial143-design/Instagram-DM-/actions/runs/51899887316), PR CI [51899891573](https://github.com/shuvinexofficial143-design/Instagram-DM-/actions/runs/51899891573), and admin workspace verification [51899891570](https://github.com/shuvinexofficial143-design/Instagram-DM-/actions/runs/51899891570) all passed.

## Phase 8 cleanup
- Removed the unused prompt section splitter/category builder and no-op structuring wrappers; the owner prompt remains unchanged and personalization still uses the size-checked source.
- Removed the English-only legacy menu-heading parser; structured owner button groups remain active.
- Removed the write-only in-memory reply-cache map; the persistent database cache path remains.
- Retained the legacy compiled-prompt marker stripper because the associated data migration is not applied.
- Audit result: no active hardcoded button-alias replacement path remains; only required safe operational fallback messages are retained. The legacy marker stripper remains until the separately approved data migration is applied.

## Phase 9 architecture
- Owner source -> analyzer metadata -> workspace-scoped versioned save.
- Meta event verification/normalization -> dedupe/coalesced turn -> workspace-scoped context, facts, memory and intent.
- Shared prompt compiler/reply engine -> structured button and critical owner-rule validation -> Meta payload adapter -> confirmed delivery and memory update.
- Preview shares prompt, intent, reply and payload decisions but uses only local test history and workspace catalog; it never sends.

## Phase 10 verification and limitations
- TypeScript, all configured regression workflow steps, database-isolation contracts and production build passed on the current head.
- Automated regression/acceptance cases passed across the repository CI suite. The complete 40-scenario acceptance matrix has not been run as one signed-off pass.
- Real Meta delivery, Vercel deployment and Supabase Edge Function verification require an authorized non-production environment and remain pending.
- Version-history migration remains staged and unapplied. No merge, production deployment, Supabase migration or Edge Function deployment occurred.

## Safety / release boundary
Keep PR #82 Draft/Open. Do not merge, push to `main`, force-push, apply migrations, deploy Vercel/Edge Functions or change live customer data without explicit approval. Preserve existing Instagram connections, messages, catalog/photos, Sheets, billing, quotas, handoff, follow-ups and credentials.
