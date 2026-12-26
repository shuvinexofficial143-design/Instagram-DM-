# Known issues and verification queue

These are remaining verification items, not confirmed production incidents.

| Observation | Evidence | Status |
| --- | --- | --- |
| Local analyzer coverage is intentionally conservative | `api/openai/analyze-prompt.ts` and prompt tests | Explicit English/Hindi/Hinglish condition + choices are covered; broader free-form phrasing may return partial/local fallback and requires owner review |
| Analyzer fallback may appear ready | Analyzer response and `SmartPromptAnalyzer.tsx` | Mitigated: local fallback and partial analysis have distinct labels and warnings; broader usability review remains |
| Hardcoded button aliases and generic fallback replies | Targeted live runtime review | No broad alias-rewrite path was identified in the inspected runtime; complete repository-wide alias/fallback audit remains open |
| Legacy compiled prompt markers | `stripLegacyCompiledPrompt` in `openaiConfig.ts` | Compatibility stripper intentionally retained until a separately approved data migration is applied and verified |
| Multiple customer-fact scans | `captureCustomerData` and `scanCustomerFacts` call paths | Provider-call count and latency still need measurement before optimization |
| Full acceptance suite | 40-scenario register | Individual automated regressions exist, but the full 40-scenario acceptance matrix has not been run as one signed-off pass |
| Live Meta delivery | Connected Instagram test account | Not performed; CI/mocks are not proof of Meta acceptance |
| Deployment compatibility | Vercel and Supabase Edge | No deployment verification performed for this phase; no deployment was authorized |

## Resolved in Phase 8
- Removed the unused English-only heading parser; structured button-group metadata is the active path.
- Removed unused prompt-section splitting/category generation and no-op builder wrappers.
- Removed the write-only in-memory reply-cache map; persistent DB cache path remains.
- Kept the legacy marker compatibility path until the associated data migration can be safely applied.

## Current verification
- Push CI [51899887316](https://github.com/shuvinexofficial143-design/Instagram-DM-/actions/runs/51899887316): success.
- PR CI [51899891573](https://github.com/shuvinexofficial143-design/Instagram-DM-/actions/runs/51899891573): success.
- Admin workspace verification [51899891570](https://github.com/shuvinexofficial143-design/Instagram-DM-/actions/runs/51899891570): success.
- Vite's existing large-chunk warning remains non-blocking; production build passes.

## Release boundary
The version-history migration is committed to PR #82 but unapplied. No production deployment, migration application, Edge Function deployment, merge to `main`, real Meta delivery or customer-data mutation occurred.
