import test from 'node:test';
import assert from 'node:assert/strict';
import {previewAutomation,validateFlow} from './preview.mjs';
const now=Date.parse('2026-12-28T23:00:00Z');
const event={provider:'meta',provider_event_id:'comment:1',comment_id:'1',brand_key:'sos',account_id:'a1',connection_id:'c1',sender_id:'u1',recipient_id:'ig1',ig_handle:'atlsuperheros',event_type:'comments',media_id:'post1',text:'HERO please',received_at:'2026-12-28T22:00:00Z',needs_response:true};
const account={id:'a1',brand_key:'sos',connection_id:'c1',username:'atlsuperheros',instagram_user_id:'ig1',enabled:true,status:'connected',capabilities:['comments','messages']};
const identity={verified:true,account_id:'a1',brand_key:'sos',expected_handle:'atlsuperheros'};
const flow={id:'hero',version:1,brand_key:'sos',account_id:'a1',connection_id:'c1',entry:'tag',trigger:{type:'comment',keywords:['hero'],media_id:'post1'},nodes:[{id:'tag',type:'tag',value:'provider_interest',next:'draft'},{id:'draft',type:'draft_message',channel:'private_comment_reply',text:'Thanks for your interest. A team member can help.',next:'wait'},{id:'wait',type:'await_reply',next:'end'},{id:'end',type:'stop'}]};
const context={suppression_status:'clear',provider_policy:{verified:true,eligible:true,source_id:'1',account_id:'a1',channel:'private_comment_reply',expires_at:'2026-12-29T00:00:00Z'}};
const base={event,account,identity,flow,context,now};
test('correct match proposes tag, draft, wait; never dispatches',()=>{const p=previewAutomation(base);assert.equal(p.status,'waiting_for_reply');assert.equal(p.external_writes,0);assert.equal(p.actions[1].provider_policy,'verified_eligible');assert.equal(p.actions[1].dispatch,'never');assert.equal(p.actions[1].approval_required,true);});
for (const [name,patch,reason] of [
 ['wrong brand',{event:{...event,brand_key:'stush'}},'identity_mismatch'],
 ['wrong connection',{event:{...event,connection_id:'other'}},'identity_mismatch'],
 ['missing canonical guard',{identity:null},'canonical_identity_unverified'],
 ['wrong handle',{event:{...event,ig_handle:'stushusa'}},'event_handle_mismatch'],
 ['wrong recipient',{event:{...event,recipient_id:'other'}},'invalid_inbound_recipient_or_self'],
 ['self event',{event:{...event,sender_id:'ig1'}},'invalid_inbound_recipient_or_self'],
 ['disabled',{account:{...account,enabled:false}},'account_not_read_ready'],
 ['echo',{event:{...event,raw_payload:{message:{is_echo:true}}}},'outbound_echo'],
 ['unbound event',{event:{...event,account_id:null}},'unbound_event'],
 ['wrong flow brand',{flow:{...flow,brand_key:'stush'}},'flow_scope_mismatch'],
 ['unknown suppression',{context:{}},'suppression_unknown'],
 ['not response eligible',{event:{...event,needs_response:false}},'event_not_response_eligible']
])test(name,()=>{const p=previewAutomation({...base,...patch});assert.equal(p.status,'blocked');assert.equal(p.reason,reason);assert.deepEqual(p.actions,[]);});
test('explicit stop',()=>assert.equal(previewAutomation({...base,event:{...event,text:'STOP'}}).status,'stop'));
test('human takeover',()=>assert.equal(previewAutomation({...base,context:{...context,human_takeover:true}}).status,'handoff'));
test('suppressed',()=>assert.equal(previewAutomation({...base,context:{...context,suppression_status:'suppressed'}}).status,'stop'));
test('whole keyword not substring',()=>assert.equal(previewAutomation({...base,event:{...event,text:'superhero'}}).status,'no_match'));
test('media scope',()=>assert.equal(previewAutomation({...base,event:{...event,media_id:'post2'}}).status,'no_match'));
test('expired policy still holds draft',()=>{const p=previewAutomation({...base,context:{...context,provider_policy:{...context.provider_policy,expires_at:'2026-12-28T22:30:00Z'}}});assert.equal(p.actions[1].provider_policy,'unverified_hold');assert.equal(p.actions[1].dispatch,'never');});
test('different account policy cannot carry over',()=>assert.equal(previewAutomation({...base,context:{...context,provider_policy:{...context.provider_policy,account_id:'a2'}}}).actions[1].provider_policy,'unverified_hold'));
test('duplicate webhook event_index produces same idempotency key',()=>{const p=previewAutomation(base);const q=previewAutomation({...base,event:{...event,event_index:7},context:{...context,completed_keys:[p.idempotency_key]}});assert.equal(q.status,'duplicate');});
test('malformed / cyclic/unreachable flow rejected',()=>{assert.throws(()=>validateFlow({...flow,nodes:[{id:'tag',type:'tag',value:'t',next:'tag'}]}),/cycle/);assert.throws(()=>validateFlow({...flow,nodes:[...flow.nodes,{id:'unreachable',type:'stop'}]}),/unreachable/);});
test('branch on custom field, deterministic split',()=>{const f={...flow,entry:'set',nodes:[{id:'set',type:'set_field',field:'interest',value:'hero',next:'check'},{id:'check',type:'condition',op:'equals',field:'interest',value:'hero',yes:'split',no:'end'},{id:'split',type:'split',percent:100,yes:'assign',no:'end'},{id:'assign',type:'assign',value:'provider_recruiting',next:'end'},{id:'end',type:'stop'}]};const p=previewAutomation({...base,flow:f});assert.equal(p.status,'planned');assert.equal(p.actions[1].queue,'provider_recruiting');assert.deepEqual(p,previewAutomation({...base,flow:f}));});
test('story reply triggers only when story payload present',()=>{const f={...flow,trigger:{type:'story_reply'},nodes:[{id:'tag',type:'tag',value:'interest',next:'end'},{id:'end',type:'stop'}]}; const e={...event,event_type:'message',raw_payload:{message:{reply_to:{story:{id:'1'}}}}}; assert.equal(previewAutomation({...base,flow:f,event:e}).status,'planned');assert.equal(previewAutomation({...base,flow:f,event:{...e,raw_payload:{}}}).status,'no_match');});
test('founder personal DM never proposed',()=>{const a={...account,brand_key:'dolodorsey',username:'dolodorsey'}; const e={...event,brand_key:'dolodorsey',ig_handle:'dolodorsey'};assert.equal(previewAutomation({...base,account:a,event:e,identity:{...identity,brand_key:'dolodorsey',expected_handle:'dolodorsey'}}).reason,'founder_dm_hold');});
