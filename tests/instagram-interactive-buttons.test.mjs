import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {transform} from 'esbuild';
const source=readFileSync(new URL('../supabase/functions/instagram-live-webhook/interactiveButtons.ts',import.meta.url),'utf8');
const {code}=await transform(source,{loader:'ts',format:'esm'});
const mod=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));

test('button permission is derived from business instructions and respects explicit prohibition',()=>{
 assert.equal(mod.promptAllowsInteractiveButtons('You may create buttons when useful.'),true);
 assert.equal(mod.promptAllowsInteractiveButtons('आप जरूरत के अनुसार बटन बना सकते हो।'),true);
 assert.equal(mod.promptAllowsInteractiveButtons('Never use buttons.'),false);
 assert.equal(mod.promptAllowsInteractiveButtons('Answer naturally.'),false);
});
test('AI button marker is removed from customer text and accepts at most three valid buttons',()=>{
 const result=mod.extractInstagramButtons('Choose an option.\n[[IG_BUTTONS]]{"buttons":[{"type":"postback","title":"Pricing","payload":"pricing"},{"type":"web_url","title":"Website","url":"https://example.com"},{"type":"postback","title":"Demo","payload":"demo"},{"type":"postback","title":"Extra","payload":"extra"}]}[[/IG_BUTTONS]]',true);
 assert.equal(result.text,'Choose an option.');
 assert.equal(result.buttons.length,3);
 assert.equal(result.buttons[0].payload,'pricing');
 assert.equal(result.buttons[1].url,'https://example.com');
});
test('invalid and unsafe buttons are dropped; malformed JSON never leaks its marker',()=>{
 const invalid=mod.normalizeInstagramButtons([{type:'web_url',title:'Bad','url':'javascript:alert(1)'},{type:'postback',title:'A title that is far too long','payload':'x'},{type:'postback',title:'OK','payload':'safe'}]);
 assert.deepEqual(invalid,[{type:'postback',title:'OK',payload:'safe'}]);
 const malformed=mod.extractInstagramButtons('Reply [[IG_BUTTONS]]{broken}[[/IG_BUTTONS]]',true);
 assert.equal(malformed.text,'Reply');assert.deepEqual(malformed.buttons,[]);
 const unclosed=mod.extractInstagramButtons('Reply [[IG_BUTTONS]]{broken',true);assert.equal(unclosed.text,'Reply');assert.deepEqual(unclosed.buttons,[]);
});
test('button template follows Instagram button-template structure and text limit',()=>{
 const buttons=[{type:'postback',title:'Pricing',payload:'pricing'}];
 assert.deepEqual(mod.instagramButtonMessage('Choose one',buttons),{attachment:{type:'template',payload:{template_type:'button',text:'Choose one',buttons}}});
 assert.equal(mod.instagramButtonMessage('x'.repeat(641),buttons),null);
});
