/** Shared provider contract for live DMs, preview, extraction and memory. */
import { structureBusinessPrompt, personalizeBusinessPrompt } from './promptStructure.mjs';
export { structureBusinessPrompt, personalizeBusinessPrompt, splitBusinessPrompt } from './promptStructure.mjs';

export const DM_AI_MODEL = 'gpt-5.6-luna';
export const MAX_BUSINESS_PROMPT_CHARS = 120000;
export const MAX_BUSINESS_PROMPT_BYTES = 180000;

export function businessPrompt(value:unknown, fallback='You are a helpful Instagram assistant. Reply briefly about this business.') {
 const prompt=String(value||fallback).trim();
 const bytes=new TextEncoder().encode(prompt).length;
 if(prompt.length>MAX_BUSINESS_PROMPT_CHARS || bytes>MAX_BUSINESS_PROMPT_BYTES) {
  throw Error('Business instructions are too large. Maximum: 120,000 characters and 180,000 UTF-8 bytes. Nothing is silently cut.');
 }
 return prompt;
}

export function structuredBusinessPrompt(value:unknown, fallback?:string) {
 return structureBusinessPrompt(businessPrompt(value, fallback));
}

export function customerAwareBusinessPrompt(value:unknown, username:unknown, fallback?:string) {
 return personalizeBusinessPrompt(structuredBusinessPrompt(value, fallback), username);
}

export function chatModelParams(maxVisibleTokens=600, model=DM_AI_MODEL, effort:'low'|'none'='low') {
 return {model,reasoning_effort:effort,max_completion_tokens:Math.max(4096,maxVisibleTokens+2048)};
}
