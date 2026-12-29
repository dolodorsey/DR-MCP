// Pure, dependency-free planner. No provider, database, queue or network writes.
const own = (o,k) => Object.prototype.hasOwnProperty.call(o,k);
const str = v => typeof v === 'string' && v.trim().length > 0;
const norm = v => String(v ?? '').normalize('NFKC').trim().toLowerCase();
const handle = v => norm(v).replace(/^@/,'');
const atom = v => typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' || v === null;
const types = new Set(['draft_message','tag','set_field','assign','wait','condition','split','handoff','stop','track','await_reply','integration_intent']);
const blocked = (reason, extra={}) => ({mode:'preview',status:'blocked',reason,external_writes:0,actions:[],...extra});
const result = (status, extra={}) => ({mode:'preview',status,external_writes:0,actions:[],...extra});
const eventMap = {comments:'comment',live_comments:'live_comment',message:'dm',messaging_postbacks:'postback',messaging_referral:'referral',mentions:'mention'};
function eventKind(event) {
  if (event.event_type === 'message' && event.raw_payload?.message?.reply_to?.story) return 'story_reply';
  return eventMap[event.event_type] ?? null;
}
function keywordMatch(text, keyword) {
  const terms = norm(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const match = norm(keyword).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  if (!match.length) return false;
  return terms.some((_,i)=>match.every((v,j)=>terms[i+j]===v));
}
function wordsOptOut(s) {
  const t = norm(s).replace(/[.!?]+$/,'').trim();
  return ['stop','unsubscribe','opt out','opt-out','cancel subscription','do not contact','do not message me','remove me','stop messaging me','stop texting me'].some(v=>t===v || t.startsWith(v+' '));
}
function exactIdentity(event,account,identity) {
  if (![event?.brand_key,event?.account_id,event?.connection_id,event?.sender_id,event?.recipient_id].every(str)) return 'unbound_event';
  if (![account?.id,account?.brand_key,account?.connection_id,account?.username].every(str)) return 'unbound_account';
  if (account.id!==event.account_id || account.brand_key!==event.brand_key || account.connection_id!==event.connection_id) return 'identity_mismatch';
  if (account.status!=='connected' || account.enabled!==true) return 'account_not_read_ready';
  const ids=[account.instagram_user_id,account.external_account_id,account.facebook_page_id].filter(str);
  if (!ids.includes(event.recipient_id) || ids.includes(event.sender_id)) return 'invalid_inbound_recipient_or_self';
  if (event.ig_handle && handle(event.ig_handle)!==handle(account.username)) return 'event_handle_mismatch';
  if (!identity || identity.verified!==true || identity.account_id!==account.id || identity.brand_key!==account.brand_key || handle(identity.expected_handle)!==handle(account.username)) return 'canonical_identity_unverified';
  if (handle(account.username)==='dolodorsey' || ['dolodorsey','dr_dorsey','dr-dorsey'].includes(account.brand_key)) return 'founder_dm_hold';
  return null;
}
function validateFlow(flow) {
  if (!flow || !str(flow.id) || !str(flow.brand_key) || !str(flow.account_id) || !str(flow.connection_id) || !Number.isSafeInteger(flow.version) || flow.version<1 || !str(flow.entry) || !Array.isArray(flow.nodes) || flow.nodes.length<1 || flow.nodes.length>100) throw Error('invalid_flow');
  if (!flow.trigger || !['dm','comment','live_comment','story_reply','postback','referral','mention'].includes(flow.trigger.type)) throw Error('invalid_trigger');
  if (flow.trigger.keywords !== undefined && (!Array.isArray(flow.trigger.keywords) || flow.trigger.keywords.length>50 || !flow.trigger.keywords.every(k=>str(k)&&k.length<=100))) throw Error('invalid_keywords');
  if (flow.trigger.media_id !== undefined && !str(flow.trigger.media_id)) throw Error('invalid_media_id');
  const nodes = new Map();
  for (const n of flow.nodes) {
    if (!str(n?.id) || nodes.has(n.id) || !types.has(n.type)) throw Error('invalid_node');
    if (n.type==='condition' && (!str(n.field) || !['equals','exists','tag'].includes(n.op) || (n.op==='equals'&&!atom(n.value)))) throw Error('invalid_condition');
    if (n.type==='split' && (!Number.isInteger(n.percent) || n.percent<0 || n.percent>100)) throw Error('invalid_split');
    if (n.type==='wait' && (!Number.isInteger(n.seconds) || n.seconds<1 || n.seconds>2592000)) throw Error('invalid_wait');
    if (n.type==='draft_message' && (!str(n.text) || n.text.length>2000 || !['dm','private_comment_reply','public_comment_reply'].includes(n.channel))) throw Error('invalid_draft');
    if (n.type==='set_field' && (!str(n.field) || ['__proto__','constructor','prototype'].includes(n.field) || !atom(n.value))) throw Error('invalid_field');
    if (['tag','assign','track','integration_intent','handoff'].includes(n.type) && !str(n.value)) throw Error('invalid_action');
    nodes.set(n.id,n);
  }
  if (!nodes.has(flow.entry)) throw Error('missing_entry');
  const edges=n=>n.type==='condition'||n.type==='split'?[n.yes,n.no]:['stop','handoff'].includes(n.type)?[]:[n.next];
  for(const n of nodes.values()) for(const dest of edges(n)) if(!str(dest)||!nodes.has(dest)) throw Error('missing_edge');
  const visiting=new Set(),done=new Set();
  function visit(id) {
    if(visiting.has(id)) throw Error('cycle_not_allowed');
    if(done.has(id))return;
    visiting.add(id); for(const dest of edges(nodes.get(id)))visit(dest); visiting.delete(id);done.add(id);
  }
  visit(flow.entry);
  if(done.size!==nodes.size) throw Error('unreachable_node');
  return nodes;
}
function splitBucket(value) {
  let h=2166136261;
  for(const ch of value){h ^= ch.codePointAt(0);h=Math.imul(h,16777619);}
  return (h>>>0)%100;
}
export function previewAutomation({event,account,identity,flow,context={},now=Date.now()}={}) {
  if (!Number.isFinite(now)) return blocked('invalid_clock');
  const reason=exactIdentity(event,account,identity);
  if(reason)return blocked(reason);
  if(!str(event.provider)||!str(event.provider_event_id))return blocked('missing_provider_evidence');
  if(event.raw_payload?.message?.is_echo===true)return blocked('outbound_echo');
  if(context.suppressed===true||wordsOptOut(event.text))return result('stop',{reason:'suppression_or_opt_out'});
  if(context.human_takeover===true)return result('handoff',{reason:'human_takeover'});
  if(!['clear','suppressed'].includes(context.suppression_status))return blocked('suppression_unknown');
  if(context.suppression_status==='suppressed')return result('stop',{reason:'suppression_or_opt_out'});
  if(event.needs_response!==true)return blocked('event_not_response_eligible');
  if (!flow || flow.brand_key!==account.brand_key || flow.account_id!==account.id || flow.connection_id!==account.connection_id) return blocked('flow_scope_mismatch');
  let nodes;
  try {nodes=validateFlow(flow);} catch(e){return blocked(e.message);}
  const kind=eventKind(event);
  if(kind!==flow.trigger.type) return result('no_match',{reason:'trigger_type'});
  if(flow.trigger.media_id && flow.trigger.media_id!==event.media_id)return result('no_match',{reason:'media_scope'});
  if(flow.trigger.keywords?.length && !flow.trigger.keywords.some(k=>keywordMatch(event.text,k)))return result('no_match',{reason:'keyword'});
  const eventTime=Date.parse(event.received_at);
  if(!Number.isFinite(eventTime)||eventTime>now)return blocked('invalid_event_time');
  const sourceId=event.message_id||event.comment_id||event.provider_event_id;
  // Stable per provider event rather than webhook event_index; no contact data deduplicated across accounts.
  const key=[event.provider,account.id,sourceId,flow.id,String(flow.version)].map(encodeURIComponent).join(':');
  if(context.completed_keys?.includes(key))return result('duplicate',{idempotency_key:key});
  const fields=Object.assign(Object.create(null),context.fields??{});
  const tags=new Set(Array.isArray(context.tags)?context.tags:[]);
  const actions=[];
  for(let id=flow.entry,steps=0;steps<=nodes.size;steps++){
    const n=nodes.get(id);
    const add=(type,p={})=>actions.push({node:id,type,execution:'proposed_only',...p});
    if(n.type==='condition'){
      const match=n.op==='tag'?tags.has(n.field):n.op==='exists'?own(fields,n.field):own(fields,n.field)&&fields[n.field]===n.value;
      id=match?n.yes:n.no;continue;
    }
    if(n.type==='split'){id=splitBucket([account.id,event.sender_id,flow.id,String(flow.version)].join(':'))<n.percent?n.yes:n.no;continue;}
    if(n.type==='stop')return result('planned',{idempotency_key:key,termination:'complete',actions});
    if(n.type==='handoff'){add('handoff',{queue:n.value});return result('handoff',{idempotency_key:key,actions});}
    if(n.type==='await_reply'){add('await_reply',{resume_node:n.next});return result('waiting_for_reply',{idempotency_key:key,actions});}
    if(n.type==='wait'){add('wait',{duration_seconds:n.seconds,resume_node:n.next});return result('waiting',{idempotency_key:key,actions});}
    if(n.type==='tag'){tags.add(n.value);add('tag',{value:n.value});}
    if(n.type==='set_field'){fields[n.field]=n.value;add('set_field',{field:n.field,value:n.value});}
    if(n.type==='assign')add('assign',{queue:n.value});
    if(n.type==='track')add('track',{metric:n.value});
    if(n.type==='integration_intent')add('integration_intent',{action:n.value,approval_required:true});
    if(n.type==='draft_message') {
      const eligibleKind=n.channel==='dm'?['dm','story_reply','postback','referral'].includes(kind):['comment','live_comment'].includes(kind);
      if(!eligibleKind)return blocked('channel_trigger_conflict',{idempotency_key:key});
      // No inference that a comment constitutes an opt-in or that a provider window is open.
      const verifiedGate=context.provider_policy?.verified===true&&context.provider_policy?.eligible===true&&context.provider_policy?.channel===n.channel&&context.provider_policy?.source_id===sourceId&&context.provider_policy?.account_id===account.id&&Number.isFinite(Date.parse(context.provider_policy?.expires_at))&&Date.parse(context.provider_policy.expires_at)>now;
      const cap=n.channel==='public_comment_reply'?'comments':'messages';
      const canDraft=verifiedGate&&Array.isArray(account.capabilities)&&account.capabilities.includes(cap);
      add('draft_message',{channel:n.channel,text:n.text,approval_required:true,provider_policy:canDraft?'verified_eligible':'unverified_hold',consent:context.consent_status??'unknown',dispatch:'never'});
    }
    id=n.next;
  }
  return blocked('unexpected_flow_limit');
}
export {validateFlow};
