-- Additive, server-only/read-only configuration diagnostic. No provider calls.
-- Do not grant to anon/authenticated or use browser service-role credentials.
create function public.social_automation_account_readiness_v2(p_brand_key text, p_account_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $rpc$
with account_state as (
  select a.id as social_account_id,a.brand_key,a.platform,a.username,
         a.status as account_status,a.enabled,
         a.connection_id is not null as has_connection,
         c.status as connection_status,c.id is not null and c.disabled_at is null as connection_enabled,
         coalesce(c.credential_expires_at > now(),false) as token_unexpired,
         coalesce('messages'=any(a.capabilities),false) as messages_capability,
         coalesce('comments'=any(a.capabilities),false) as comments_capability,
         (select count(*) from public.instagram_brand_identity_guard g
           where g.brand_slug=a.brand_key and g.is_active is true) as guard_count,
         (select count(*) from public.instagram_brand_identity_guard g
           where g.brand_slug=a.brand_key and g.is_active is true
           and lower(ltrim(g.expected_handle,'@'))=lower(ltrim(a.username,'@'))) as exact_guard_matches,
         (select count(*) from public.social_account_associations s
           where s.account_id=a.id and s.connection_id=a.connection_id and s.selected is true
           and s.enabled is true and s.provider='meta' and s.facebook_page_id=a.facebook_page_id) as selected_associations,
         (select count(*) from public.brand_conversation_routes r where r.brand_key=a.brand_key and r.channel=a.platform
            and r.account_id=a.id and lower(ltrim(r.account_identifier,'@'))=lower(ltrim(a.username,'@'))
            and r.status='active') as exact_active_routes,
         (select count(*) from public.crm_messaging_programs p where p.brand_key=a.brand_key and a.platform=any(p.channels)) as messaging_programs,
         (select count(*) from public.crm_messaging_trigger_bindings t where t.brand_key=a.brand_key and t.active is true and a.platform=any(t.channel_plan)) as trigger_bindings,
         (select count(*) from public.social_inbound_events e where e.account_id=a.id and e.connection_id=a.connection_id
            and e.brand_key=a.brand_key and e.received_at>=now()-interval '30 days') as inbound_last_30d
    from public.social_accounts a
    left join public.social_connections c on c.id=a.connection_id
   where a.platform='instagram' and a.id=p_account_id and a.brand_key=p_brand_key
     and p_brand_key is not null and btrim(p_brand_key)<>''
), evaluated as (
  select a.*,array_remove(array[
     case when lower(ltrim(username,'@'))='dolodorsey' or brand_key in ('dolodorsey','dr_dorsey','dr-dorsey') then 'FOUNDER_DM_EXCLUDED' end,
     case when enabled is distinct from true or account_status is distinct from 'connected' then 'ACCOUNT_NOT_CONNECTED' end,
     case when guard_count<>1 or exact_guard_matches<>1 then 'CANONICAL_HANDLE_UNVERIFIED' end,
     case when not has_connection or not connection_enabled or connection_status is distinct from 'connected' or not token_unexpired then 'CONNECTION_UNVERIFIED' end,
     case when selected_associations<>1 then 'SELECTED_META_ASSOCIATION_UNVERIFIED' end,
     case when not messages_capability then 'MESSAGES_CAPABILITY_MISSING' end,
     case when exact_active_routes<>1 then 'EXACT_CONVERSATION_ROUTE_UNVERIFIED' end,
     case when messaging_programs=0 or trigger_bindings=0 then 'MESSAGING_PROGRAM_OR_BINDINGS_MISSING' end
  ]::text[],null) as blockers from account_state a
)
select coalesce(
  (select to_jsonb(e)||jsonb_build_object(
    'status',case when cardinality(e.blockers)>0 then 'blocked' else 'configuration_review_required' end,
    'outbound_authorized',false,'provider_tested',false,'mode','read_only',
    'checked_at',now()
  ) from evaluated e),
  jsonb_build_object('status','not_found','mode','read_only','outbound_authorized',false,'provider_tested',false)
);
$rpc$;
revoke all on function public.social_automation_account_readiness_v2(text,uuid) from public,anon,authenticated;
grant execute on function public.social_automation_account_readiness_v2(text,uuid) to service_role;
comment on function public.social_automation_account_readiness_v2(text,uuid) is
  'Read-only exact-brand/exact-account messaging diagnostic; no provider certification or write authorization.';
