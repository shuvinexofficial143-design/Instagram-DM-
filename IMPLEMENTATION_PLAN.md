# Approved improvement register

All entries are proposed work unless independently verified. Numbers 1–80 preserve the original requested scope. Architecture and testing phases include supporting tasks. Phases 1–3 are implemented on the isolated hardening branch and the full CI validate and support workflows passed on the Phase 3 head. Phases 4–10 remain pending; the 40 acceptance scenarios and real Meta delivery are not yet complete.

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
47. [ ] Validate critical owner rules
48. [x] Unify reply paths
49. [x] Respect language preferences
50. [x] Limit questions per turn


**Phase 4 progress:** 11/12 tasks implemented and verified on the current branch. The live runtime honors explicit first-contact welcome replies; AI/vision model IDs and completion parameters are centralized; the legacy 4,096-token floor is absent; the secondary sales-layout model request has been removed; catalog loading and image preparation now run concurrently; configured send_dm fallback text remains the AI failure fallback; catalog/customer replies use verified facts and source-backed constraints; live and preview share the same reply engine; owner/customer language preferences are preserved; and the runtime now enforces at most one question per reply. Task 47 (a separate validator for critical owner-authored rules) remains pending. CI validate run [51808759528](https://github.com/shuvinexofficial143-design/Instagram-DM-/actions/runs/51808759528) passed TypeScript, prompt/live-preview, automation/Sheets, customer-data, DM runtime, security, billing, regression and production build checks.

## Phase 5 — Conversation Memory

51. [ ] Avoid repeated name requests
52. [ ] Avoid repeated phone requests
53. [ ] Use relevant conversation history
54. [ ] Separate intent from flow stage
55. [ ] Distinguish new and returning customers
56. [ ] Persist selected buttons
57. [ ] Resume flow after interruptions
58. [ ] Support changes of interest
59. [ ] Prefer latest verified facts
60. [ ] Respect human handoff and pause

## Phase 6 — Database and Save

61. [ ] Validate button groups before save
62. [ ] Version prompt with metadata
63. [ ] Migrate legacy data safely
64. [ ] Validate active automation selection
65. [ ] Make publication atomic
66. [ ] Support version rollback
67. [ ] Remove only proven unused fields
68. [ ] Verify workspace isolation
69. [ ] Separate draft and live settings
70. [ ] Read back saved configuration

## Phase 7 — Preview and Live Testing

71. [ ] Share runtime decisions
72. [ ] Preview actual payload shape
73. [ ] Simulate new customers
74. [ ] Simulate returning customers
75. [ ] Support clickable preview buttons
76. [ ] Reset isolated test conversations
77. [ ] Expose safe diagnostic errors
78. [ ] Show intent, flow and version
79. [ ] Measure generation and delivery separately
80. [ ] Isolate preview from customer data

## Phase 8 — Legacy cleanup

The 14 candidates require dependency checks before removal.

- [ ] Old incomplete local prompt analyzer
- [ ] Broad negative button regex
- [ ] Hardcoded button name replacements
- [ ] English-only heading extractor
- [ ] Ordinary text-list conversion to buttons
- [ ] Disabled instant greeting fast path
- [ ] Inactive reply cache branch if unused
- [ ] Legacy compiled prompt markers after migration
- [ ] Duplicate system prompt builders
- [ ] Duplicate AI request logic where confirmed
- [ ] Unused button helpers
- [ ] Preview-only reply processing
- [ ] Obsolete generic hardcoded responses
- [ ] Unused imports, dead code and redundant conditions

## Phase 9 — Complete Architecture

- [ ] Preserve owner source
- [ ] Compile validated operational metadata
- [ ] Store versioned configuration
- [ ] Normalize incoming events
- [ ] Resolve scoped state and intent
- [ ] Build central runtime context
- [ ] Validate structured replies
- [ ] Adapt to Instagram payloads
- [ ] Record acknowledged delivery and memory
- [ ] Share decisions with isolated preview

## Phase 10 — Final Testing

- [ ] Execute acceptance scenarios
- [ ] Run TypeScript checks
- [ ] Run production build
- [ ] Run regression suite
- [ ] Verify database isolation
- [ ] Verify authorized live delivery and deployment compatibility when separately approved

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
