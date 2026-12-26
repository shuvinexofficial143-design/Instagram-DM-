# Approved improvement register

All entries are proposed work unless independently verified. Numbers 1–80 preserve the original requested scope. Phases 1–7 are implemented and CI-verified on the isolated hardening branch. Phase 8 targeted legacy cleanup is implemented; two cleanup items remain release/data-migration gated or require further evidence. Phase 9 architecture is implemented and mapped to the shared runtime. Phase 10 repository checks pass; the complete 40-scenario acceptance run and authorized live Meta/deployment checks remain pending.

## Phase 1 — System Prompt Engine

1. [x] Centralize prompt processing
2. [x] Define instruction priorities
3. [x] Prioritize owner business instructions
4. [x] Handle explicit welcome deterministically
5. [x] Include relevant owner information
6. [x] Remove duplicate instructions
7. [x] Migrate conflicting compiled prompts
8. [x] Preserve long original prompts with structured metadata
9. [x] Resolve owner and UI setting conflicts
10. [x] Add restricted prompt debugging

**Phase 1 evidence:** `prepareInstagramPromptContext` is used by live Instagram and both preview modes. Exact welcome replies are first-contact-only; verified customer handles are retained; owner language/tone overrides UI defaults; legacy compiled button suffixes are removed without rewriting the stored source; prompt diagnostics are opt-in and contain metadata only. CI run `51752270101` passed TypeScript, 25 prompt-structure tests and 11 DM-runtime tests. Vercel preview deployment `dpl_GcpdUhoNfaLxCrbrUkRXBRyteVYT` reached READY. The earlier full regression workflow failure was caused by a Phase 3 contextual-button permission test; that blocker was resolved in Phase 3 and the full validate workflow now passes.

## Phase 2 — Prompt Analyzer

11. [x] Detect explicit button flows
12. [x] Improve local fallback
13. [x] Distinguish success, partial, local fallback and request failure
14. [x] Support Hindi, English and Hinglish
15. [x] Extract each explicit button condition
16. [x] Validate and recover JSON safely
17. [x] Return runtime-relevant metadata
18. [x] Stop requesting full prompt reproduction
19. [x] Detect stale analysis by prompt hash
20. [x] Reject invalid empty analysis
21. [x] Expose actionable errors
22. [x] Validate configuration on publish

**Phase 2 evidence:** The analyzer now extracts clearly written conditional menus in English, Hindi and Hinglish in local fallback mode, while rejecting ambiguous, over-limit and overlong labels rather than rewriting them. AI output is classified as complete or partial; local fallback is classified separately, while invalid requests, authorization failures and rate limits return actionable HTTP errors. Responses include prompt SHA-256, analysis quality, button-flow count and safe warnings. The AI request does not ask the model to reproduce the source prompt; normalized output retains the original source unchanged. Existing save validation drops stale hash metadata and rejects invalid button groups before activation. Targeted prompt/compiler tests and TypeScript passed in CI run [51771662535](https://github.com/shuvinexofficial143-design/Instagram-DM-/actions/runs/51771662535). This historical Phase 2 run failed in the automation/Sheets step; the same regression step and the full validate workflow passed in the later Phase 3 run [51797350267](https://github.com/shuvinexofficial143-design/Instagram-DM-/actions/runs/51797350267).

## Phase 3 — Instagram Button Engine

23. [x] Replace broad negative regex with explicit global and contextual policy rules
24. [x] Separate global permission from turn-specific restrictions
25. [x] Build validated Meta postback, web URL and quick-reply payloads
26. [x] Preserve owner labels; reject labels that exceed platform limits instead of silently rewriting
27. [x] Generate deterministic title-based payload IDs and enforce uniqueness within each menu
28. [x] Reject malformed, mixed and multiple interactive JSON markers safely
29. [x] Enforce the three-choice project limit in runtime and publish validation
30. [x] Keep ordinary numbered/bulleted lists as text unless a clear choice prompt is present
31. [x] Provide an explicit, truthful fallback when AI routing of a selected button times out
32. [x] Apply matching contextual restrictions using customer intent and pending-field state
33. [x] Persist sent-menu metadata and suppress identical menus after a selection unless requested
34. [x] Pass postback/quick-reply selection type, title and payload into the next reply decision
35. [x] Keep the question and interactive choices in one delivery payload
36. [x] Record Meta error code/subcode/type and reconnect/delivery-rejection classification
37. [x] Keep quick replies and postbacks as distinct event and payload types
38. [x] Render the preview from the same delivery payload builder used by live sends

**Phase 3 evidence:** Full CI validate run [51797350267](https://github.com/shuvinexofficial143-design/Instagram-DM-/actions/runs/51797350267) and support run [51797354558](https://github.com/shuvinexofficial143-design/Instagram-DM-/actions/runs/51797354558) passed on the Phase 3 head. TypeScript, prompt/live-preview parity, UI, connection, Meta invalid-token recovery, automation/Sheets, customer data, DM runtime, durable queue, guest authorization, support security, billing, migrations, catalog, cleanup, invoices, lifecycle, dashboard hydration, admin security and production bundle all passed. Real Meta message delivery and the 40 acceptance scenarios remain unverified; no production deploy or Supabase migration was performed.

## Phase 4 — AI Reply Runtime

39. [x] Honor explicit welcome on greetings
40. [x] Centralize model configuration
41. [x] Remove forced token floor
42. [x] Use model-compatible parameters
43. [x] Eliminate duplicate AI calls
44. [x] Parallelize independent work
45. [x] Use configured business fallback
46. [x] Ground replies in verified facts
47. [x] Validate critical owner rules
48. [x] Unify reply paths
49. [x] Respect language preferences
50. [x] Limit questions per turn


**Phase 4 progress:** 12/12 tasks implemented and verified. In addition to the shared runtime, configured fallback, verified-fact grounding, language preservation and one-question limit, `criticalOwnerRules.ts` now validates customer-facing prices, discounts, availability, order-confirmation claims and private contact details before any outbound send or quota reservation. Unverified order/contact claims fail closed and request human handoff. Tests cover conflicting stock evidence, price evidence, public business contacts, current-customer facts and handoff ordering. The latest full CI validate run [51898277590](https://github.com/shuvinexofficial143-design/Instagram-DM-/actions/runs/51898277590) passed.

## Phase 5 — Conversation Memory

51. [x] Avoid repeated name requests
52. [x] Avoid repeated phone requests
53. [x] Use relevant conversation history
54. [x] Separate intent from flow stage
55. [x] Distinguish new and returning customers
56. [x] Persist selected buttons
57. [x] Resume flow after interruptions
58. [x] Support changes of interest
59. [x] Prefer latest verified facts
60. [x] Respect human handoff and pause

**Phase 5 progress:** 10/10 tasks implemented and covered by smart-memory/customer-facts/DM runtime tests. Memory facts are source-validated and ordered by source sequence; current-customer facts override older summaries; the live runtime carries selected-button context, bounded transcript history and the separate current-turn intent; the continuity RPC distinguishes new/returning/order-discussion states without treating an assistant acknowledgement as verified fulfillment. Human handoff and pause state stop AI replies. Memory-worker authorization, scoped history search, secret redaction and safe failure behavior are covered by tests.

## Phase 6 — Database and Save

61. [x] Validate button groups before save
62. [x] Version prompt with metadata
63. [x] Migrate legacy data safely
64. [x] Validate active automation selection
65. [x] Make publication atomic
66. [x] Support version rollback
67. [x] Remove only proven unused fields
68. [x] Verify workspace isolation
69. [x] Separate draft and live settings
70. [x] Read back saved configuration

## Phase 7 — Preview and Live Testing

71. [x] Share runtime decisions
72. [x] Preview actual payload shape
73. [x] Simulate new customers
74. [x] Simulate returning customers
75. [x] Support clickable preview buttons
76. [x] Reset isolated test conversations
77. [x] Expose safe diagnostic errors
78. [x] Show intent, flow and version
79. [x] Measure generation and delivery separately
80. [x] Isolate preview from customer data

**Phase 6 progress:** 10/10 tasks implemented. The additive migration seeds version 1 snapshots for existing automation records; workspace-scoped RPCs serialize saves/status changes, enforce the single-active-AI rule, retain bounded version history, support rollback as a paused draft, delete snapshots atomically, and preserve server-owned counters/metadata. The store independently reads back save/status/rollback/delete outcomes. Saving a draft for an already-active automation now stores a separate draft snapshot without pausing or overwriting its live configuration. No migration has been applied to the connected production Supabase project.

**Phase 7 progress:** 10/10 tasks implemented and tested. Live and preview share the catalog/reply engine and canonical Instagram payload builder. Preview uses only its local test transcript plus the authenticated workspace catalog; it does not query real customer inbox history or customer memory. New/returning behavior is simulated from the isolated transcript, buttons are clickable, reset invalidates in-flight responses and clears diagnostics/payload/history, safe diagnostics expose intent/customer type/flow stage/prompt hash/generation time, and delivery is explicitly marked not sent. Live delivery logs generation (`ai_ms`), send (`send_ms`) and Meta acceptance timing separately. The latest branch validate CI [51898277590](https://github.com/shuvinexofficial143-design/Instagram-DM-/actions/runs/51898277590), PR CI [51898282502](https://github.com/shuvinexofficial143-design/Instagram-DM-/actions/runs/51898282502), and admin workspace verification [51898282562](https://github.com/shuvinexofficial143-design/Instagram-DM-/actions/runs/51898282562) all passed.



**Final save/read-back hardening:** The account store now canonicalizes and compares the persisted `trigger_config` and `actions` against the submitted configuration. For a draft saved beside an active automation, it independently reads the version snapshot and verifies the live row remains active with the draft pointer. Rollback read-back also compares the restored configuration, not only its status/version. Follow-up CI [51898277590](https://github.com/shuvinexofficial143-design/Instagram-DM-/actions/runs/51898277590), PR CI [51898282502](https://github.com/shuvinexofficial143-design/Instagram-DM-/actions/runs/51898282502) and admin verification [51898282562](https://github.com/shuvinexofficial143-design/Instagram-DM-/actions/runs/51898282562) all passed.

**Release boundary:** Implementation and repository CI are complete through Phase 7. The migration remains staged in the PR only; no Supabase migration, Edge Function deployment, production deployment, PR merge, live Instagram delivery test, or full 40-scenario Meta acceptance run has been performed. Those require a separate explicit release approval.

## Phase 8 — Legacy cleanup

All 14 candidates were reviewed against the active live/preview paths. The local analyzer is retained as the conservative multilingual fallback, not treated as dead code. Phase 8 cleanup/audit is complete with compatibility and safety-sensitive fallbacks intentionally retained:

- [x] Replace the incomplete analyzer with the conservative English/Hindi/Hinglish local analyzer; retain original owner prompt as source
- [x] Replace broad negative button regex with global/contextual permission rules
- [x] Verify hardcoded button-name aliases: no active alias-replacement path remains; owner labels are preserved and payload IDs are title-derived
- [x] Remove the unused English-only heading extractor; structured `[[BUTTON_GROUP]]` parsing is the active path
- [x] Keep ordinary text lists as text unless an explicit menu context exists
- [x] Restore and use deterministic exact-welcome handling only for eligible first-contact greetings
- [x] Remove the write-only in-memory reply cache; preserve the persistent database reply-cache path
- [x] Retain legacy compiled-prompt compatibility until a separately approved data migration is applied; marker removal is intentionally post-migration, not a pre-migration code deletion
- [x] Remove obsolete prompt splitting/category and no-op builder wrappers; preserve a direct compatibility wrapper for customer personalization
- [x] Remove the duplicate secondary sales-layout AI request
- [x] Remove the unused English heading menu helper
- [x] Share live reply generation, intent decisions and canonical payload building with preview
- [x] Review generic hardcoded responses: retain only required safe operational fallbacks; no customer-facing fallback was deleted without proof it was unused
- [x] TypeScript and full regression CI validate imports and targeted cleanup

**Phase 8 result:** 14/14 cleanup candidates reviewed; obsolete helpers removed, required runtime paths retained, and the only data-dependent cleanup (legacy marker removal) is explicitly gated on a separately approved migration.

## Phase 9 — Complete Architecture

- [x] Preserve owner source (`prepareInstagramPromptContext` retains the source and never rewrites it)
- [x] Compile validated operational metadata (button groups, UI defaults, selected-button context and prompt diagnostics)
- [x] Store versioned configuration (workspace-scoped automation version snapshots and transactional RPCs; migration staged, not applied)
- [x] Normalize incoming Meta messaging and change events, deduplicate message IDs and retain typed postback/quick-reply selections
- [x] Resolve workspace-scoped account, automation, customer facts, continuity, intent, quota and handoff state
- [x] Build shared prompt/runtime context for live and preview decisions
- [x] Validate structured buttons, critical owner claims, verified facts and delivery eligibility before send
- [x] Adapt canonical text/button/quick-reply/catalog messages to Instagram delivery payloads
- [x] Record confirmed outbound delivery, history, selected-menu metadata and memory; do not mark ambiguous sends as confirmed
- [x] Share prompt compilation, intent classification, reply generation and payload decisions with isolated preview

## Phase 10 — Final Testing

- [x] Execute automated acceptance/regression cases across the DM delivery, button, memory, save, catalog, billing, Sheets and security suites; the full 40-scenario matrix is still not signed off as one pass
- [x] Run TypeScript checks — passed on head `7618fd3431a77388725e1a779365ad882af9ef48` and the later documentation head
- [x] Run production build — passed in CI run `51899887316`
- [x] Run full repository regression suite — passed in CI run `51899887316`
- [x] Verify database/workspace isolation contracts — customer-data, guest-store and admin workspace CI checks passed
- [ ] Execute and sign off the complete 40-scenario acceptance matrix against a dedicated authorized test workspace
- [ ] Verify authorized real Meta delivery and Vercel/Supabase deployment compatibility after separate test-environment authorization

## Acceptance scenarios

1. [ ] Hi / Hello / Hii
2. [ ] Hindi greeting
3. [ ] Exact configured welcome
4. [ ] New customer detection
5. [ ] Returning customer detection
6. [ ] Welcome with three real buttons
7. [ ] Button click routing
8. [ ] Pricing enquiry
9. [ ] Free trial enquiry
10. [ ] Complete setup enquiry
11. [ ] WhatsApp automation enquiry
12. [ ] Other services enquiry
13. [ ] Name collection
14. [ ] Phone collection
15. [ ] Repeated question prevention
16. [ ] Button repeat prevention
17. [ ] No unnecessary buttons
18. [ ] Hindi prompt analysis
19. [ ] English prompt analysis
20. [ ] Hinglish prompt analysis
21. [ ] Long prompt
22. [ ] Invalid JSON recovery
23. [ ] OpenAI timeout recovery
24. [ ] Analyzer failure reporting
25. [ ] Save and publish
26. [ ] Database read-back
27. [ ] Preview/live parity
28. [ ] Meta API delivery
29. [ ] Human handoff
30. [ ] Catalog and product photos
31. [ ] Google Sheets leads
32. [ ] Billing and AI limits
33. [ ] Multiple workspaces
34. [ ] Duplicate message prevention
35. [ ] Existing automation compatibility
36. [ ] TypeScript
37. [ ] Production build
38. [ ] Regression suite
39. [ ] Vercel deployment verification
40. [ ] Supabase Edge Function verification

Live checks require separately authorized test environments. Deployment is outside this documentation task. Preserve existing functionality and verify dependencies before cleanup.
