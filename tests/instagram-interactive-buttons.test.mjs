import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {transform} from 'esbuild';
const source=readFileSync(new URL('../supabase/functions/instagram-live-webhook/interactiveButtons.ts',import.meta.url),'utf8');
const {code}=await transform(source,{loader:'ts',format:'esm'});
const mod=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));

test('prompt permission respects explicit prohibition',()=>{
 assert.equal(mod.promptAllowsInteractiveButtons('You may create buttons.'),true);
 assert.equal(mod.promptAllowsInteractiveButtons('Never use buttons.'),false);
 assert.equal(mod.promptAllowsInteractiveButtons('Answer naturally.'),false);
 assert.equal(mod.promptAllowsInteractiveButtons('Do not use buttons for pricing questions.'),false);
 assert.equal(mod.promptAllowsInteractiveButtons('Use buttons only when the customer has clear service choices.'),true);
 assert.equal(mod.promptDisablesInteractiveButtons('Never use buttons.'),true);
 assert.equal(mod.promptDisablesInteractiveButtons('Answer naturally.'),false);
});
test('contextual button restrictions do not disable unrelated interactive menus',()=>{
 assert.equal(mod.promptDisablesInteractiveButtons('Do not use buttons in the first reply.'),false);
 assert.equal(mod.promptDisablesInteractiveButtons('Do not show buttons when customers ask for a phone number.'),false);
 assert.equal(mod.promptDisablesInteractiveButtons('Do not use buttons for pricing questions.'),false);
 assert.equal(mod.promptDisablesInteractiveButtons('Never use interactive buttons anywhere.'),true);
 assert.equal(mod.promptDisablesInteractiveButtons('Buttons are disabled for all replies.'),true);
 assert.equal(mod.promptAllowsInteractiveButtons('Do not use buttons in the first reply, but use buttons for other clear choices.'),true);
});
test('mandatory button rules are detected separately from optional suggestions',()=>{
 assert.equal(mod.promptRequiresInteractiveButtons('Always send buttons in the first reply.'),true);
 assert.equal(mod.promptRequiresInteractiveButtons('Buttons are mandatory for every menu.'),true);
 assert.equal(mod.promptRequiresInteractiveButtons('Buttons may be used when useful.'),false);
 assert.equal(mod.promptRequiresInteractiveButtons('In the first reply, buttons are optional.'),false);
 assert.equal(mod.promptRequiresInteractiveButtons('First message should have three buttons.'),true);
 assert.equal(mod.promptRequiresInteractiveButtons('Do not omit buttons from the first reply.'),true);
 assert.equal(mod.promptRequiresInteractiveButtons('Do not use buttons in the first reply.'),false);
 assert.equal(mod.promptRequiresInteractiveButtons('बटन बनाना जरूरी है।'),true);
});
test('customer request enables buttons without prompt permission',()=>{
 assert.equal(mod.customerRequestsInstagramButtons('Button ke roop mein next chij bhejo'),true);
 assert.equal(mod.customerRequestsInstagramButtons('Please send clickable buttons'),true);
 assert.equal(mod.customerRequestsInstagramButtons('Hi'),false);
});
test('AI marker is removed and valid buttons retained',()=>{
 const r=mod.extractInstagramButtons('Choose.\n[[IG_BUTTONS]]{"buttons":[{"type":"postback","title":"Pricing","payload":"pricing"},{"type":"web_url","title":"Website","url":"https://example.com"}]}[[/IG_BUTTONS]]',true);
 assert.equal(r.text,'Choose.');
 assert.equal(r.buttons.length,2);
});
test('invalid urls are dropped and titles are capped at 20 characters',()=>{
 const r=mod.normalizeInstagramButtons([{type:'web_url',title:'bad',url:'javascript:alert(1)'},{type:'postback',title:'1234567890123456789012345',payload:'ok'}]);
 assert.deepEqual(r,[{type:'postback',title:'12345678901234567890',payload:'ok'}]);
});
test('short interactive replies use a single Generic Template card with real buttons',()=>{
 const b=[{type:'postback',title:'Pricing',payload:'pricing'}];
 assert.deepEqual(mod.instagramButtonMessage('Choose one',b),{attachment:{type:'template',payload:{template_type:'generic',elements:[{title:'Choose one',buttons:b}]}}});
});
test('long interactive replies retain the full Button Template text',()=>{
 const b=[{type:'postback',title:'Pricing',payload:'pricing'}];
 const message=mod.instagramButtonMessage('x'.repeat(200),b);
 assert.equal(message.attachment.payload.template_type,'button');
 assert.equal(message.attachment.payload.text.length,200);
 const capped=mod.instagramButtonMessage('x'.repeat(641),b);
 assert.equal(capped.attachment.payload.buttons.length,1);
 assert.equal(capped.attachment.payload.text.length,638);
});
test('Roman Hinglish button requests enable interactive buttons',()=>{
 assert.equal(mod.customerRequestsInstagramButtons('Mere ko button bana kar bhejo'),true);
 assert.equal(mod.customerRequestsInstagramButtons('buttons bana do'),true);
 assert.equal(mod.customerRequestsInstagramButtons('mujhe buttons chahiye'),true);
});
test('legacy bracket labels become real buttons and extra labels are removed',()=>{
 const r=mod.extractInstagramButtons(`Bilkul 😊\n\nAapke demo mein ye options rahenge:\n\n[🎁 Start Free Trial]\n[💳 View Subscription Plans]\n[💎 Complete Setup]\n[📞 Talk to Our Team]`,true);
 assert.deepEqual(r.buttons.map(button=>button.title),['Start Free Trial','View Plans','Complete Setup']);
 assert.equal(r.text,'Bilkul 😊\n\nAapke demo mein ye options rahenge:');
});
test('plain stacked menu labels become actual Instagram postback buttons',()=>{
 const r=mod.extractInstagramButtons(`Bilkul, aapko koi follow karne ki zarurat nahi hai. Button yahin Instagram DM mein dikhega.\n\nDemo Flow\n\nTalk to Team`,true);
 assert.deepEqual(r.buttons.map(button=>button.title),['Demo Flow','Talk to Team']);
 assert.equal(r.text,'Bilkul, aapko koi follow karne ki zarurat nahi hai. Button yahin Instagram DM mein dikhega.');
 assert.equal(mod.instagramButtonMessage(r.text,r.buttons).attachment.payload.template_type,'generic');
});
test('numbered and bulleted trailing menus are converted into clickable buttons',()=>{
 for (const menu of [
  'Choose your interest:\n1. Instagram Automation\n2. WhatsApp Automation\n3. AI Calling',
  'Choose one:\n- Services\n- Pricing\n- Talk to Team',
 ]) {
  const r=mod.extractInstagramButtons(menu,true);
  assert.equal(r.buttons.length,3);
  assert.equal(r.text,menu.split('\n')[0]);
 }
});
test('button payloads remain postback actions that can carry a selected choice',()=>{
 const r=mod.extractInstagramButtons('Select one:\n1. Services\n2. Pricing',true);
 assert.equal(r.buttons[0].type,'postback');
 assert.equal(r.buttons[0].payload,'services');
 assert.equal(r.buttons[1].payload,'pricing');
});


test('four long unnumbered choices under a heading become three short clickable buttons',()=>{
 const r=mod.extractInstagramButtons(`Here are options:
Start your free trial with us today
View all subscription plans and pricing
Complete the setup with our team
Talk to our team for support`,true);
 assert.deepEqual(r.buttons.map(option=>option.title),['Start Free Trial','View Plans','Complete Setup']);
 assert.equal(r.text,'Here are options:');
 assert.ok(r.buttons.every(button=>Array.from(button.title).length<=20));
});

test('button-only AI output still creates a real Instagram template payload',()=>{
 const buttons=[{type:'postback',title:'View Plans',payload:'view_plans'}];
 const message=mod.instagramButtonMessage('',buttons);
 assert.equal(message.attachment.payload.template_type,'generic');
 assert.equal(message.attachment.payload.elements[0].title,'कृपया नीचे दिए गए विकल्पों में से चुनें।');
 assert.deepEqual(message.attachment.payload.elements[0].buttons,buttons);
});

test('long button labels are shortened to clear labels rather than cut mid-word',()=>{
 const r=mod.normalizeInstagramButtons([
  {type:'postback',title:'View all subscription plans and pricing details',payload:'view_plans'},
  {type:'postback',title:'Complete the setup with our expert team',payload:'complete_setup'},
  {type:'postback',title:'Talk to our customer support team',payload:'talk_to_team'}
 ]);
 assert.deepEqual(r.map(button=>button.title),['View Plans','Complete Setup','Talk to Team']);
});


test('welcome button labels do not force every reply to include buttons',()=>{
 assert.equal(mod.promptRequiresInteractiveButtons('Welcome Message + Welcome Buttons भेजो।'),false);
});


test('Aarvi prompt menu headings remain optional per conversation turn',()=>{
 const prompt=`7. Button Rules
केवल वास्तविक Interactive Buttons Supported होने पर ही Buttons भेजो।
जहाँ जरूरत हो, अधिकतम 3 Buttons इस्तेमाल करो।
Welcome Buttons:
1. 📸 Instagram Automation
2. 💬 WhatsApp Automation
3. 📢 Other Services
Interested Customer:
1. 🎁 View Demo
2. 💰 Pricing Information
3. 📞 Talk to Our Team
Final Enquiry:
1. ✅ Yes, I'm Interested
2. ❓ Ask a Question
3. 👨‍💼 Talk to Our Team
हर Button का सही Callback और Backend Action होना चाहिए।`;
 assert.equal(mod.promptRequiresInteractiveButtons(prompt),false);
 assert.deepEqual(mod.extractConfiguredInstagramButtons(prompt,'welcome').map(b=>b.title),['Instagram DM','WhatsApp DM','Other Services']);
 assert.deepEqual(mod.extractConfiguredInstagramButtons(prompt,'interested').map(b=>b.title),['View Demo','Pricing Info','Talk to Team']);
 assert.deepEqual(mod.extractConfiguredInstagramButtons(prompt,'final').map(b=>b.title),['Yes, Interested','Ask Question','Talk to Team']);
});

test('Aarvi welcome menu produces real postback callbacks when model omits its marker',()=>{
 const prompt=`Welcome Buttons:
1. 📸 Instagram Automation
2. 💬 WhatsApp Automation
3. 📢 Other Services
Interested Customer:
1. 🎁 View Demo
2. 💰 Pricing Information
3. 📞 Talk to Our Team`;
 const buttons=mod.extractConfiguredInstagramButtons(prompt,'welcome');
 const payload=mod.instagramButtonMessage('Hi! 😊',buttons);
 assert.equal(payload.attachment.payload.template_type,'generic');
 assert.deepEqual(payload.attachment.payload.elements[0].buttons.map(b=>b.payload),['instagram_dm','whatsapp_dm','other_services']);
});


test('Aarvi rule against fake text buttons does not disable real interactive buttons',()=>{
 const prompt=`केवल वास्तविक Interactive Buttons Supported होने पर ही Buttons भेजो।
Text में Button का नाम लिखकर उसे Clickable मत बताओ।
Welcome Buttons:
1. 📸 Instagram Automation
2. 💬 WhatsApp Automation
3. 📢 Other Services
हर Button का सही Callback और Backend Action होना चाहिए। यदि Interactive Buttons काम नहीं कर रहे हों तो उन्हें Text में नकली Buttons की तरह मत दिखाओ।`;
 assert.equal(mod.promptDisablesInteractiveButtons(prompt),false);
 assert.equal(mod.promptAllowsInteractiveButtons(prompt),true);
 assert.equal(mod.promptRequiresInteractiveButtons(prompt),false);
});

test('configured menu sections do not force a menu on every conversational turn',()=>{
 const prompt='Welcome Buttons:\n1. Services\n2. Pricing\nInterested Customer:\n1. Demo\n2. Talk to Team';
 assert.equal(mod.promptRequiresInteractiveButtons(prompt),false);
});
test('AI may return one or two buttons without padding to three',()=>{
 const r=mod.extractInstagramButtons('Pricing details.\n[[IG_BUTTONS]]{"buttons":[{"type":"postback","title":"View Plans","payload":"plans"}]}[[/IG_BUTTONS]]',true);
 assert.equal(r.buttons.length,1);
 assert.equal(r.quickReplies.length,0);
});
test('AI caps Instagram quick replies at three choices',()=>{
 const options=Array.from({length:13},(_,i)=>({title:'Option '+(i+1),payload:'option_'+(i+1)}));
 const r=mod.extractInstagramButtons('Choose one.\n[[IG_BUTTONS]]'+JSON.stringify({quick_replies:options})+'[[/IG_BUTTONS]]',true);
 assert.equal(r.buttons.length,0);
 assert.equal(r.quickReplies.length,3);
 const message=mod.instagramButtonMessage(r.text,r.buttons,r.quickReplies);
 assert.equal(message.quick_replies.length,3);
 assert.equal(message.quick_replies[2].payload,'option_3');
});
test('four postback options are converted to at most three quick replies',()=>{
 const options=Array.from({length:4},(_,i)=>({type:'postback',title:'Choice '+(i+1),payload:'choice_'+(i+1)}));
 const r=mod.extractInstagramButtons('Choose.\n[[IG_BUTTONS]]'+JSON.stringify({buttons:options})+'[[/IG_BUTTONS]]',true);
 assert.equal(r.buttons.length,0);
 assert.equal(r.quickReplies.length,3);
});
test('name collection replies can remain plain text with no repeated buttons',()=>{
 const r=mod.extractInstagramButtons('Apna naam bata dijiye.',true);
 assert.equal(r.text,'Apna naam bata dijiye.');
 assert.equal(r.buttons.length,0);
 assert.equal(r.quickReplies.length,0);
});

test('pending name capture suppresses menus until the customer supplies the requested name',()=>{
 assert.equal(mod.pendingCustomerField([{role:'assistant',content:'Please share your name.'}]),'Name');
 assert.equal(mod.pendingCustomerField([{role:'assistant',content:'Apna naam bataiye.'}]),'Name');
 assert.equal(mod.pendingCustomerField([{role:'assistant',content:'कृपया अपना नाम बताइए।'}]),'Name');
 assert.equal(mod.pendingCustomerField([{role:'assistant',content:'Please share your phone number.'}]),'Phone');
 assert.equal(mod.pendingCustomerField([{role:'assistant',content:'What is your email address?'}]),'Email');
 assert.equal(mod.pendingCustomerField([{role:'assistant',content:'Would you like a demo or pricing?'}]),'');
});

test('question-ended prompt stays separate from the following numbered menu',()=>{
 const message = `Which option would you like to know about?

1. AI Chatbot
2. DM Automation
3. Reel Automation`;
 const result = mod.extractInstagramButtons(message,true);
 assert.deepEqual(result.buttons.map(button=>button.title),['AI Chatbot','DM Automation','Reel Automation']);
 assert.equal(result.text,'Which option would you like to know about?');
 assert.equal(mod.instagramButtonMessage(result.text,result.buttons).attachment.payload.template_type,'generic');
});

test('Hindi question followed by numbered Instagram options becomes a clean tappable menu',()=>{
 const message = [
  'Instagram DM Automation से आप DMs को automatically manage कर सकते हैं—AI customer questions का जवाब दे सकता है, product information share कर सकता है और enquiries ले सकता है। 🤖📩',
  '',
  'आप किस बारे में जानना चाहेंगे?',
  '',
  '1. 🤖 AI Chatbot / AI Replies',
  '2. ⚡ DM & Auto Reply Automation',
  '3. 🎬 Comment to DM / Reel Automation'
 ].join('\n');
 const result = mod.extractInstagramButtons(message,true);
 assert.equal(result.buttons.length,3);
 assert.equal(result.quickReplies.length,0);
 assert.ok(result.text.endsWith('आप किस बारे में जानना चाहेंगे?'));
 assert.doesNotMatch(result.text,/AI Chatbot|DM & Auto Reply|Comment to DM/);
 assert.ok(result.buttons.every(button=>button.title.length<=20));
 assert.equal(mod.instagramButtonMessage(result.text,result.buttons).attachment.payload.template_type,'button');
});

test('real-button prohibition is contextual and does not misread fake-text guidance',()=>{
 assert.equal(mod.promptDisablesInteractiveButtons('Never use buttons.'),true);
 assert.equal(mod.promptDisablesInteractiveButtons('Do not show fake text buttons; use real Instagram buttons.'),false);
 assert.equal(mod.promptDisablesInteractiveButtons('Do not omit buttons from the welcome message.'),false);
 assert.equal(mod.promptDisablesInteractiveButtons('Buttons are not allowed for this flow.'),true);
});
test('duplicate postback payloads are made deterministic and unique',()=>{
 const result=mod.normalizeInstagramButtons([
  {type:'postback',title:'First',payload:'same'},
  {type:'postback',title:'Second',payload:'same'},
  {type:'postback',title:'Third',payload:'same'}
 ]);
 assert.deepEqual(result.map(item=>item.payload),['same','same_2','same_3']);
});
test('configured owner button labels are preserved rather than replaced with aliases',()=>{
 const prompt='[[BUTTON_GROUP]]{"id":"owner_menu","when":"Customer asks","question":"Choose","buttons":[{"title":"Plans & Pricing","payload":"plans"}]}[[/BUTTON_GROUP]]';
 const groups=mod.extractConfiguredInstagramButtonGroups(prompt);
 assert.equal(groups[0].buttons[0].title,'Plans & Pricing');
});


test('ordinary numbered instructions remain plain text rather than becoming buttons',()=>{
 const message='Here are the steps to finish setup:\n1. Connect your Instagram account\n2. Add your business details\n3. Review your automation';
 const result=mod.extractInstagramButtons(message,true);
 assert.equal(result.buttons.length,0);
 assert.equal(result.quickReplies.length,0);
 assert.equal(result.text,message);
});

test('numbered choices become buttons only when the surrounding text asks the customer to choose',()=>{
 const message='Which option would you like to explore?\n1. Pricing\n2. Free Trial\n3. Demo';
 const result=mod.extractInstagramButtons(message,true);
 assert.deepEqual(result.buttons.map(button=>button.title),['Pricing','Free Trial','Demo']);
});
