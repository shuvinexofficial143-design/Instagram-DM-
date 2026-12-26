# Architecture

## Source map
| Area | Source | Responsibility |
| --- | --- | --- |
| UI | src/components/Automations/AutomationsPage.tsx | Automation editor and management |
| Setup | src/components/Automations/SmartPromptAnalyzer.tsx | Calls analyzer and displays setup status |
| API | api/openai/analyze-prompt.ts | Authenticated rate-limited analysis, provider and local fallback |
| Persistence | api/automations.ts | Workspace-scoped API forwarding to store, save/status/delete |
| Prompt | supabase/functions/instagram-live-webhook/openaiConfig.ts | Prompt structuring, runtime instructions and model parameters |
| Buttons | supabase/functions/instagram-live-webhook/interactiveButtons.ts | Parsing, normalization, group application and Meta payload construction |
| Live ingress | supabase/functions/instagram-live-webhook/index.ts | Webhook, context, reply, delivery, quota, handoff and logging |
| Catalog | supabase/functions/instagram-live-webhook/catalogRuntime.ts | Catalog matching, images, grounded replies and delivery parts |
| Facts | supabase/functions/instagram-live-webhook/customerFacts.ts | Extraction, evidence validation and merge |
| Memory | supabase/functions/instagram-live-webhook/smartMemory.ts | Scoped context and memory helpers |
| Workers | supabase/functions/instagram-memory-worker, instagram-dm-followup-worker, instagram-campaign-worker | Background processing |
| Storage | supabase/functions/instagram-account-store and supabase/migrations | Workspace operations and schema evolution |

## Current flow
Editor -> analyzer API -> automation save API -> workspace store. Live Meta events enter the webhook, which loads scoped context and active automation, builds runtime instructions, generates or routes replies, validates payloads and sends to Instagram. Persisted history, facts, quotas and handoff state influence subsequent turns.

## Observed boundaries
- openaiConfig.ts includes business instructions plus runtime rules, including a natural greeting instruction. chatModelParams currently imposes a token floor.
- interactiveButtons.ts now separates global button prohibition from turn-specific restrictions, validates postback/web URL/quick-reply payloads, preserves valid owner labels, rejects malformed markers and over-limit menus, and supplies shared delivery-payload and repeated-menu helpers.
- analyze-prompt.ts now extracts explicit conditional button flows in English, Hindi and Hinglish during local fallback, reports complete/partial/fallback quality, and returns source-hash and runtime metadata. The model is not asked to reproduce the owner's prompt; normalized output preserves the original source. Save validation rejects stale analysis metadata and invalid button groups before activation.
- index.ts now passes typed postback/quick-reply selections into the next AI turn, persists sent-menu metadata, suppresses identical menus after a selection, provides a routing-timeout fallback, and logs structured Meta delivery errors. api/openai/chat.ts uses the same button policy and payload builder for preview; AiAssistantSetup renders that delivery payload and simulates typed selections.
- The source tree contains both TypeScript and JavaScript companions. Confirm generation and deployment conventions before editing either.
- Database migration files and historical docs describe intended schema. Live schema, deployed Edge version and production settings were not inspected in this documentation pass.

## Target direction
Preserve source prompt -> validated versioned analysis -> scoped conversation context -> shared reply decision and validation -> delivery adapter -> acknowledged state update. Button preview/live payload parity is implemented and covered by CI. Broader AI decision unification, real Meta delivery, end-to-end acceptance scenarios and production verification remain pending.


## Versioned automation configuration and isolated preview

Automation configuration history is stored in `autoreply_automation_versions`, keyed by workspace, automation and version. The table is service-role-only under RLS. Save, status transitions, rollback and delete use workspace-scoped transactional RPCs protected by a workspace advisory lock. Save/status/rollback/delete are independently read back by the account store. Rollback always creates a paused draft. Saving a draft against an active automation records a separate draft snapshot without replacing or pausing the live configuration.

The AI preview accepts only the current builder's bounded local transcript and selected workspace catalog. It does not query the production inbox or customer-memory tables. Preview and live generation share the catalog/reply engine and canonical interactive-message payload builder. Preview diagnostics report intent, customer type, flow stage, a prompt hash/version and generation duration; delivery is always marked `not_sent`. Live event logs keep AI generation, send and Meta delivery timings separate.
