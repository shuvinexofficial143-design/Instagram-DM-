import assert from 'node:assert/strict';
import test from 'node:test';
import { splitBusinessPrompt, structureBusinessPrompt, personalizeBusinessPrompt } from '../supabase/functions/instagram-live-webhook/openaiConfig.ts';

test('splits a long prompt into labeled sections without losing or reordering source text', () => {
  const source = '# ROLE\nYou are a sales assistant.\n\n# PRICING\nNever invent prices.\n'.repeat(90);
  const sections = splitBusinessPrompt(source, 700);
  assert.ok(sections.length > 1);
  assert.equal(sections.map(section => section.content).join(''), source);
  assert.ok(sections.every(section => section.category));
});

test('adds a navigation index and preserves the complete original instructions', () => {
  const source = 'Business: Acme\n\nNever invent delivery dates.\n\nUse a friendly tone.';
  const structured = structureBusinessPrompt(source);
  assert.match(structured, /SECTION INDEX/);
  assert.match(structured, /BUSINESS KNOWLEDGE/);
  const sections = splitBusinessPrompt(source);
  assert.ok(sections.every(section => structured.includes(section.content)));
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

test('classifies catalog priority, sales journey and button headings', () => {\n  const source = '# KNOWLEDGE & PRIORITY RULES\\nUse the live catalog for prices.\\n# CONVERSATION & SALES FLOW\\nDo not collect address while browsing.\\n# INTERACTIVE BUTTONS RULE\\nButtons only for clear choices.';\n  const sections = splitBusinessPrompt(source);\n  assert.ok(sections.some(section => section.category === 'BUSINESS KNOWLEDGE & OFFERS'));\n  assert.ok(sections.some(section => section.category === 'CUSTOMER JOURNEY & TASKS'));\n  assert.ok(sections.some(section => section.category === 'BUTTONS & INTERACTION'));\n});\n\ntest('handles an empty prompt without creating an empty section', () => {
  assert.deepEqual(splitBusinessPrompt(''), []);
  assert.equal(structureBusinessPrompt(''), '');
});
