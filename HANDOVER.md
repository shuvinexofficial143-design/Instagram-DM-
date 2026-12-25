# Handover

## Current position
Phases 1–3 — System Prompt Engine, Prompt Analyzer and Instagram Button Engine — are implemented on `work/unified-dm-runtime-hardening-20261225`. Current branch head: `915b1c36fbe785b000a9e9c9d17849432cd7e155` (documentation-only update after code validation). Phase 3 validated code head: `8e40eb1d8d5da930cc5c4a24825300892df5bcf3`; validate run: `51797350267`; support run: `51797354558`. Pull request #82 remains draft/open; `main` is unchanged.

## Phase 1 verification
- TypeScript check passed.
- Prompt structure/compiler: 25 passed, 0 failed.
- DM runtime and live/preview parity: 11 passed, 0 failed.
- UI, connection and Meta invalid-token recovery steps passed.
- Vercel preview build READY: https://instagram-rngsxs14h-nageshvarparamar764-5823.vercel.app
- The earlier contextual-button CI blocker was resolved during Phase 3; the full Phase 3 validate workflow now passes.
- No production deployment, Supabase migration, Edge Function deploy or real Meta delivery test occurred.

## Phase 2 verification
- TypeScript and focused prompt/analyzer/live-preview tests passed in CI run `51771662535`.
- New local fallback tests cover explicit English, Hindi and Hinglish button conditions, ambiguity rejection, and exact label preservation.
- UI, connection and Meta invalid-token recovery steps passed.
- This historical Phase 2 run failed in the automation/Sheets step. The same broader automation/Sheets step passed in the later full Phase 3 validate run `51797350267`.
- No production deployment, Supabase migration/Edge deploy, or real Meta delivery test occurred.

## Phase 3 verification
- Global and contextual button permissions are separated; first-turn, pricing and pending-field restrictions are evaluated per turn.
- Postbacks, web URLs and quick replies have separate validation and payloads; three-choice limit enforced at save and runtime.
- Owner labels are preserved; ordinary lists, malformed markers and invalid menus fail closed.
- Structured selection context, repeated-menu suppression, timeout fallback and Meta error diagnostics are implemented.
- Preview uses the canonical delivery payload builder; typed postback and quick-reply clicks continue the preview conversation.
- Full validate and support CI workflows passed at the Phase 3 head.
- Real Meta delivery and the 40 acceptance scenarios remain pending.

## Next work
Phase 4 — AI Reply Runtime — is next. Recheck branch head and PR activity before editing because another agent may be active. Keep the PR draft/open and do not merge or production deploy until the remaining acceptance and real Meta verification gates are completed.

## Multi-agent handoff template
- Branch and head
- Owned files and overlapping files
- Completed changes and commit links
- Tests run with results
- Unverified behavior and blockers
- Next action
