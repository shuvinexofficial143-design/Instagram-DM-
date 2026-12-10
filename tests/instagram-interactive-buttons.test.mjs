import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {transform} from 'esbuild';
const source=readFileSync(new URL('../supabase/functions/instagram-live-webhook/interactiveButtons.ts',import.meta.url),'utf8');
const {code}=await transform(source,{loader:'ts',format:'esm'});
const mod=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
test('prompt permission respects explicit prohibition',()=>{assert.equal(mod.promptAllowsInteractiveButtons('You may create buttons.'),true);assert.equal(mod.promptAllowsInteractiveButtons('Never use buttons.'),false);assert.equal(mod.promptAllowsInteractiveButtons('Answer naturally.'),false);assert.equal(mod.promptDisablesInteractiveButtons('Never use buttons.'),true);assert.equal(mod.promptDisablesInteractiveButtons('Answer naturally.'),false);});
test('customer request enables buttons without prompt permission',()=>{assert.equal(mod.customerRequestsInstagramButtons('Button ke roop mein next chij bhejo'),true);assert.equal(mod.customerRequestsInstagramButtons('Please send clickable buttons'),true);assert.equal(mod.customerRequestsInstagramButtons('Hi'),false);});
test('AI marker is removed and valid buttons retained',()=>{const r=mod.extractInstagramButtons('Choose.\\n[[IG_BUTTONS]]{"buttons":[{"type":"postback","title":"Pricing","payload":"pricing"},{"type":"web_url","title":"Website","url":"https://example.com"}]}[[/IG_BUTTONS]]',true);assert.equal(r.text,'Choose.');assert.equal(r.buttons.length,2);});
test('invalid urls are dropped and titles are capped at 20 characters',()=>{const r=mod.normalizeInstagramButtons([{type:'web_url',title:'bad',url:'javascript:alert(1)'},{type:'postback',title:'1234567890123456789012345',payload:'ok'}]);assert.deepEqual(r,[{type:'postback',title:'12345678901234567890',payload:'ok'}]);});
test('short interactive replies use a single Generic Template card with real buttons',()=>{const b=[{type:'postback',title:'Pricing',payload:'pricing'}];assert.deepEqual(mod.instagramButtonMessage('Choose one',b),{attachment:{type:'template',payload:{template_type:'generic',elements:[{title:'Choose one',buttons:b}]}}});});
test('long interactive replies retain the full Button Template text',()=>{const b=[{type:'postback',title:'Pricing',payload:'pricing'}];const message=mod.instagramButtonMessage('x'.repeat(200),b);assert.equal(message.attachment.payload.template_type,'button');assert.equal(message.attachment.payload.text.length,200);assert.equal(mod.instagramButtonMessage('x'.repeat(641),b),null);});

test('Roman Hinglish button requests enable interactive buttons',()=>{
 assert.equal(mod.customerRequestsInstagramButtons('Mere ko button bana kar bhejo'),true);
 assert.equal(mod.customerRequestsInstagramButtons('buttons bana do'),true);
 assert.equal(mod.customerRequestsInstagramButtons('mujhe buttons chahiye'),true);
});

test('real multiline legacy labels become three buttons and extra label is removed',()=>{
 const r=mod.extractInstagramButtons(`Bilkul 😊\\n\\nAapke demo mein ye options rahenge:\\n\\n[🎁 Start Free Trial]\\n[💳 View Subscription Plans]\\n[💎 Complete Setup]\\n[📞 Talk to Our Team]`,true);
 assert.equal(r.buttons.length,3);
 assert.equal(r.buttons[0].title,'🎁 Start Free Trial');
 assert.equal(r.text,'Bilkul 😊\\n\\nAapke demo mein ye options rahenge:');
 assert.ok(!r.text.includes('[📞 Talk to Our Team]'));
});

test('plain stacked menu labels become actual Instagram postback buttons',()=>{
 const r=mod.extractInstagramButtons(`Bilkul, aapko koi follow karne ki zarurat nahi hai. Button yahin Instagram DM mein dikhega.\\n\\nDemo Flow\\n\\nTalk to Team`,true);
 assert.deepEqual(r.buttons.map(button=>button.title),['Demo Flow','Talk to Team']);
 assert.equal(r.text,'Bilkul, aapko koi follow karne ki zarurat nahi hai. Button yahin Instagram DM mein dikhega.');
 const payload=mod.instagramButtonMessage(r.text,r.buttons);
 assert.equal(payload.attachment.payload.template_type,'generic');
 assert.equal(payload.attachment.payload.elements[0].buttons.length,2);
});