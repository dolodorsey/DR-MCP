-- Non-mutating smoke test. Readiness can never authorize any outbound writes.
select
  has_function_privilege('anon','public.social_automation_account_readiness_v2(text,uuid)','EXECUTE') as anon_can_execute,
  has_function_privilege('authenticated','public.social_automation_account_readiness_v2(text,uuid)','EXECUTE') as authenticated_can_execute,
  has_function_privilege('service_role','public.social_automation_account_readiness_v2(text,uuid)','EXECUTE') as service_can_execute,
  (select p.prosecdef from pg_proc p where p.oid='public.social_automation_account_readiness_v2(text,uuid)'::regprocedure) as security_definer;
with actual as (
  select id,brand_key from public.social_accounts where brand_key='american_track_field' and username='americantnf'
), checks as (
 select public.social_automation_account_readiness_v2(brand_key,id) as correct,
        public.social_automation_account_readiness_v2('sos',id) as wrong_brand
 from actual
)
select correct->>'status' as actual_status, correct->'blockers' as actual_blockers,
       correct->>'outbound_authorized' as actual_outbound_authorized,
       wrong_brand->>'status' as wrong_brand_status
from checks;
