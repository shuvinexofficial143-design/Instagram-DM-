# Architecture

## Source map

| Layer | Source | Responsibility |
| --- | --- | --- |
| Automation UI | `src/components/Automations/AutomationBuilder.tsx`, `AiAssistantSetup.tsx`, `SmartPromptAnalyzer.tsx` | Owner prompt, button groups, local preview, setup analysis and diagnostics |
| Prompt analysis API | `api/openai/analyze-prompt.ts` | Authenticated/rate-limited analysis; conservative English/Hindi/Hinglish local fallback; source hash and quality metadata |
| Automation API | `api/automations.ts` | Workspace-authorized save, status, version listing and rollback validation |
| Account store | `supabase/functions/instagram-account-store/index.ts` | Workspace-scoped persistence, transactional RPC forwarding, save/read-back and version history |
| Prompt compiler | `supabase/functions/instagram-live-webhook/openaiConfig.ts` | Source-preserving prompt context, operational defaults, selected-button context and model parameters |
| Button contract | `supabase/functions/instagram-live-webhook/interactiveButtons.ts` | Structured button-group parsing, policy, validation, canonical Instagram payloads and repeat suppression |
| Live ingress/runtime | `supabase/functions/instagram-live-webhook/index.ts` | Meta event normalization, dedupe, scoped context, turn coordination, intent, reply orchestration, quota, handoff and delivery logging |
| Reply/catalog engine | `supabase/functions/instagram-live-webhook/catalogRuntime.ts` | Shared AI reply generation, catalog grounding, images, catalog delivery and fallback |
| Owner-rule validation | `supabase/functions/instagram-live-webhook/criticalOwnerRules.ts` | Reject unsupported price, discount, availability, order and private-contact claims |
| Customer facts | `supabase/functions/instagram-live-webhook/customerFacts.ts` | Evidence-backed field extraction, correction handling and one-field-at-a-time collection |
| Memory | `supabase/functions/instagram-live-webhook/smartMemory.ts`, `supabase/functions/instagram-memory-worker/index.ts` | Workspace-scoped conversation memory, summaries, search and background processing |
| Delivery workers | `supabase/functions/instagram-dm-followup-worker`, `instagram-campaign-worker` | Scheduled follow-up and campaign execution |
| Schema | `supabase/migrations` | Workspace isolation, continuity, automation versioning and runtime persistence |

## Owner configuration and save flow

1. The owner-authored prompt remains the source of truth. The compiler adds validated operational metadata and UI defaults only where the owner has not specified a rule.
2. The analyzer returns structured metadata, source hash and quality/warnings; it does not replace the stored prompt.
3. Save/publish validates button groups and stale analysis metadata, then forwards a workspace-scoped operation to the account store.
4. The versioned configuration migration adds bounded snapshots and workspace-scoped transactional save/status/rollback/delete operations. The migration is staged in the PR and has not been applied to Supabase.

## Live Instagram DM flow

1. Verify the Meta webhook signature, normalize messaging/change payloads, ignore business echoes, and deduplicate inbound message IDs.
2. Resolve the connected account, active automation and all customer/conversation state within the authenticated workspace scope.
3. Register/coalesce the DM turn and load bounded history, source-validated facts, continuity/memory, pending field, selected button and handoff/pause state.
4. Compile the owner prompt with runtime context; classify the current-turn intent separately from conversation stage.
5. Generate one shared reply through the catalog/reply engine. Parse structured choices and owner-configured groups; do not convert ordinary instructions into buttons.
6. Validate critical owner rules, verified facts, structured payloads, quota and current automation/handoff state before dispatch.
7. Send through the Instagram adapter. A send is confirmed only when Meta returns the required message acknowledgement. Ambiguous delivery is not blindly retried.
8. Persist confirmed outbound state, menu metadata, conversation history and memory; log generation, send and Meta acknowledgement timing separately.

## Preview parity and isolation

The builder preview uses the same prompt compiler, intent classifier, reply/catalog engine, critical-rule checks and canonical button payload builder as live generation. Its transcript is local and bounded; it does not read real inbox history or customer-memory tables. It may use the authenticated workspace catalog. Preview always reports delivery as `not_sent`; it never sends to Instagram.

## Security and data boundaries

- Workspace identity is resolved server-side; service-role operations remain in trusted Edge Functions.
- Customer facts and memory are scoped to the current workspace/customer and are treated as untrusted context, never as system instructions.
- Handoff and pause are terminal gates for automated delivery.
- Version history is workspace/automation scoped, bounded, and protected by backend-only access.
- Tests cover customer isolation, guest authorization, admin workspace boundaries, billing/quota, webhook duplication, handoff and delivery acknowledgement.

## Verification boundary

Repository CI and source-level tests do not prove live Meta delivery or deployed runtime compatibility. The full 40-scenario acceptance run, authorized Meta test-message delivery, Vercel deployment verification, Supabase Edge Function verification and application of the staged migration remain separate release gates. No production deployment, merge, migration application or live customer-data mutation was performed for this work.
