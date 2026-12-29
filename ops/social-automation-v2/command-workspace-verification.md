# Command workspace migration verification

Applied to Gateway dzlmtvodpyhetvektfuo as migration 20261229071233. Exact-brand snapshot and append-only drafts only. No existing row or outbound dispatch changed.

- 24 draft versions, six each for sos, american_track_field, stush, iconic_live. All version 1 and unbound.
- Live transaction as service_role: successful version 2 save, subsequent stale version rejection, wrong account rejection, wrong CRM program rejection, founder scope rejection. Rolled back, verified 24 rows at max version 1.
- anon table select false; authenticated snapshot RPC false; anon save RPC false; service_role update false.
- Dashboard implementation tracked at https://github.com/dolodorsey/khg-dashboard/pull/302. No provider readiness certification or permission repair implied. Existing global outbound hold retained.
