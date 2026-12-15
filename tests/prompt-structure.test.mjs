import assert from 'node:assert/strict';
import test from 'node:test';
import { splitBusinessPrompt, structureBusinessPrompt, personalizeBusinessPrompt, buildInstagramRuntimePrompt } from '../supabase/functions/instagram-live-webhook/openaiConfig.ts';

test('splits a long prompt into labeled sections without losing or reordering source text', () => {
  const source = '# ROLE\nYou are a sales assistant.\n\n# PRICING\nNever invent prices.\n'.repeat(90);
  const sections = splitBusinessPrompt(source, 700);
  assert.ok(sections.length > 1);
  assert.equal(sections.map(section => section.content).join(''), source);
  assert.ok(sections.every(section => section.category));
});

test('passes the original instructions through without generated duplicate sections', () => {
  const source = 'Business: Acme\n\nNever invent delivery dates.\n\nUse a friendly tone.';
  const structured = structureBusinessPrompt(source);
  assert.equal(structured, source);
  assert.equal((structured.match(/Never invent delivery dates/g) || []).length, 1);
});

test('uses only a verified Instagram handle and resolves supported username placeholders', () => {
  const prompt = 'Greet {{customer_username}}; {{username}}';
  const personalized = personalizeBusinessPrompt(prompt, '@customer.shop');
  assert.ok(personalized.includes('Greet @customer.shop; @customer.shop'));
  assert.match(personalized, /VERIFIED CUSTOMER PROFILE/);
  const unsafe = personalizeBusinessPrompt(prompt, '123456789');
  assert.ok(unsafe.includes('Greet not available; not available'));
  assert.ok(!unsafe.includes('VERIFIED CUSTOMER PROFILE'));
});

test('classifies catalog priority, sales journey and button headings', () => {
  const source = '# KNOWLEDGE & PRIORITY RULES\nUse the live catalog for prices.\n# CONVERSATION & SALES FLOW\nDo not collect address while browsing.\n# INTERACTIVE BUTTONS RULE\nButtons only for clear choices.';
  const sections = splitBusinessPrompt(source);
  assert.ok(sections.some(section => section.category === 'BUSINESS KNOWLEDGE & OFFERS'));
  assert.ok(sections.some(section => section.category === 'CUSTOMER JOURNEY & TASKS'));
  assert.ok(sections.some(section => section.category === 'BUTTONS & INTERACTION'));
});

test('handles an empty prompt without creating an empty section', () => {
  assert.deepEqual(splitBusinessPrompt(''), []);
  assert.equal(structureBusinessPrompt(''), '');
});


test('builds one canonical live DM rule set without duplicate wrappers', () => {
  const prompt = buildInstagramRuntimePrompt('Owner rules: reply in Hinglish.', {
    buttonsEnabled: true,
    pendingField: 'Phone',
    automatedReplyCount: 2,
  });
  assert.match(prompt, /Owner rules: reply in Hinglish/);
  assert.match(prompt, /# INTERACTIVE RESPONSE RULES/);
  assert.match(prompt, /# PENDING CUSTOMER ANSWER/);
  assert.match(prompt, /# LIVE INSTAGRAM DM EXECUTION RULES/);
  assert.equal((prompt.match(/Never claim an order is placed\/confirmed/g) || []).length, 1);
  assert.equal((prompt.match(/\[\[IG_BUTTONS\]\]/g) || []).length, 1);
  assert.match(prompt, /Automatic replies already sent in this conversation: 2/);
});

test('omits button rules entirely when buttons are disabled', () => {
  const prompt = buildInstagramRuntimePrompt('Owner rules.', { buttonsEnabled: false });
  assert.ok(!prompt.includes('# INTERACTIVE RESPONSE RULES'));
  assert.ok(!prompt.includes('[[IG_BUTTONS]]'));
});
