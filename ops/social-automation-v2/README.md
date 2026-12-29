# KHG conversational automation V2 — additive, preview only

## Decision
Extend the existing Meta ingestion path and CRM messaging infrastructure. Do not introduce a generic multi-brand gateway, restore the retired send-dm-router, replace BOH, migrate to an outside SaaS, alter account credentials/permissions, or change the deployed webhook. All live outbound messaging remains HOLD. Each flow is an exact account + exact connection + exact brand, never a division-level or alias fallback. Dorsey personal DMs remain excluded.

## Existing production baseline (read-only, 2026-12-28)
Gateway: 192 crm_messaging_programs, 720 crm_messaging_trigger_bindings, 18 crm_messaging_dispatch_queue records, 149 brand_conversation_routes, 32 brand_conversation_threads, 468 social_inbound_events.
The live instagram-ingest-worker v35 is ahead of repo source. Preserve it; social-inbound-poller-v1 v21 is live. The send-dm-router returns 410 intentionally. The database holds consent/suppression/status fields, but existing program configuration is not provider proof.
BOH remains the canonical enterprise/lead and conversion source, with growth_automation_playbooks/runs, integration_event_inbox, enterprise_directory_records, brand_conversion_configs and CRM agent manifests.

## Included implementation
- preview.mjs: strict event/brand/account/connection fencing; canonical guard; exact trigger/keyword/media targeting; comment, live comment, DM, story, mention, referral, postback; branch, split, draft, tags, fields, assignment, waits, await reply, handoff, stop, conversion tracking and integration intent; deterministic idempotency key; fail-closed provider policy checks. Every effect is a proposal only. No scheduler, service credentials, database mutation, provider call or live send.
- preview.test.mjs: 25 synthetic regression tests, including isolation, founder exclusion, suppression, duplicates, loop rejection, safe provider holds, and A/B branching.
- readiness.sql: read-only production account audit for exact binding and missing capability. Requires authorized server operator. Do not expose to browser clients. Does not prove live messaging eligibility and always returns outbound_authorized=false.

Run fixture suite: node --test supabase/functions/_shared/social-automation-v2/preview.test.mjs
Run readiness.sql in the Gateway SQL editor with authorized operator access. No migration required.

## Core flow contract
The approved future flow document is scoped to brand_key, account_id, connection_id, id, integer version, trigger {type, keywords?, media_id?}, entry and nodes. Store approved version and policy in the existing crm_messaging_programs/trigger_bindings metadata after checking actual constraints and owner approval. Do not seed active rows until all account bindings have verified evidence. Workflow simulator uses literal keyword matching, bounded acyclic graph, no arbitrary scripts or external URLs, and waits stop at a resume marker. Context must be server-derived, not trusted from browser: canonical identity, suppression, consent, policy source/expiry, human takeover, completed keys. A comment is not automatically consent for marketing. Every outbound draft is held even where API policy was verified.

## Readiness priorities by exact brand
- S.O.S.: 4 social account records. Canonical guard currently selects superheros.onstandby, but that record is connected_but_disabled/read-only; other connected handles are not fallback accounts. Resolve account intent with owner and verify direct identity and scope. Provider onboarding, Civilian service request, fleets and station partners are separate flows.
- American Track & Field: americantnf configured connected and guard matches, but no corresponding conversation route or CRM messaging program was found under american_track_field. Map BOH american-track-field to the exact gateway brand and explicitly approve one account/version; do not infer a brand alias in runtime. Athlete, coach/team, sponsor, official and venue lanes.
- STUSH: stushusa account/guard exists; legacy blocked hauseofstush route must not be silently replaced or used. Product availability, sizes, collections, orders, returns, ambassadors and opt-in retention lanes.
- Nightlife/events: iconic_live CRM programs exist (draft), but no exact active social account was identified for that brand key. Events are distinct entities with exact promoter/business account, event ID and date. Do not borrow Good Times or corporate credentials. RSVP, VIP/reservations, ticket questions, birthday leads, sponsorship and staffing lanes.
- Founder: continue personal DM exclusion without changing account access.

## Full release backlog (not implemented in this PR)
1. Readiness and evidence console: account-specific connection health, verified webhook subscription, event attribution, actual delivery receipts, unbound events held for review.
2. Program editor: versioned graph and templates, account selector, keyword/post/story triggers, conditions, multi-question capture, button payloads, draft preview, publishing guard, rollback and replay.
3. Inbox: thread/message reconciliation, unread and assignment state, human takeover, notes, stop reasons, response SLA and exact entity roles. Reuse brand_conversation_*; no cross-brand merging or duplicate CRM.
4. Runtime: atomic event claims, unique idempotency per exact account + provider event + flow version, bounded retry/backoff and dead-letter handling, pause, delay/resume, opt-out, stop-on-reply, interaction recheck before each step. Persist plan and proof in existing approved queue/ledger.
5. Official providers: exact account verified before every external write. Meta DMs/official private replies only where provider permissions and current policy permit; Facebook Messenger, opt-in email (Resend), SMS only when enabled and authorized, Shopify and website form events. No direct browser-session fallback. Never revive retired router.
6. Lead/commerce: dedupe inside exact entity, data minimization, approved form and booking links, explicit opt-in storage, verified CRM stage transition, last-touch/first-touch attribution with receipt IDs and actual payments only.
7. Metrics: matched vs held, response latency, contact capture with consent, booking/registration/application/cart events, qualified conversion, delivery and failure reason, opted-out contacts, human handoffs. Count actual verified records, not proposals.
8. Production QA: independent review, rollback plan, fixture/isolated DB tests, actual account provider permission/identity checks, single authorized sandbox/test contact, verify provider receipt before any expansion. No permission changes, external messaging or production merge in this PR.

## Release state
Implementation: isolated draft branch. Local tests only. Production change limited to the new server-only read-only readiness RPC (migration 20261229000705). Existing production data, credentials, webhooks, send routers, schedules and UI remain untouched. Runtime integration, persisted flow editor, UI and actual send/reply certification are NOT implemented. Readiness query is non-mutating and must be reviewed against current live schema before re-use. Existing data may change after the baseline audit.

## Exact-account diagnostic RPC
supabase/migrations/20261229000705_social_automation_account_readiness_v2.sql installs one stable SECURITY INVOKER function only, with execute revoked for PUBLIC, anon and authenticated and granted to service_role. It never selects credential values or message content, mutates data, sends, schedules or authorizes anything. account-readiness-verify.sql checks callable roles and mismatched brand rejection. Rollback: DROP FUNCTION public.social_automation_account_readiness_v2(text,uuid); only after confirming no dependent client. This is not the operational flow executor.

The read-only batch snapshot was executed against 66 Instagram account rows on Dec 28:
- 50 ACCOUNT_NOT_CONNECTED (first blocker)
- 7 CONNECTION_UNVERIFIED
- 8 CANONICAL_HANDLE_UNVERIFIED
- 1 FOUNDER_DM_EXCLUDED
- 0 rows clear observed configuration checks; no provider tests or live outbound authorizations.
These are account records, not distinct brands/accounts certified by Meta. Additional blockers can coexist.

## Verified deployment receipt (2026-12-28 ET)
The diagnostic RPC alone was applied to the live Gateway as migration `20261229000705_social_automation_account_readiness_v2`. Post-install tests confirmed service_role execute and SELECT privileges on all referenced tables; anon/authenticated cannot execute, SECURITY INVOKER (not definer), ATF account returned blocked with the expected readiness reasons, and same account with wrong brand returned not_found. The result never authorizes outbound. Supabase security advisor did not mention the new function; unrelated existing findings are outside scope. No provider-oriented action, campaign, thread or credential was changed. The preview engine and catalog still await integration and review.
