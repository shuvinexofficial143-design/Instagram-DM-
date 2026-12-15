/** Shared provider contract for live DMs, preview, extraction and memory. */
const CATEGORY_RULES: Array<[string, RegExp]> = [
  ["ROLE & IDENTITY", /\b(?:you are|act as|assistant|agent|persona|role|identity)\b|आप कौन|भूमिका/iu],
  ["BUSINESS KNOWLEDGE & OFFERS", /\b(?:business|brand|company|shop|product|service|price|pricing|offer|discount|catalog|stock|availability|knowledge|priority|essentials|delivery|payment|return|refund)\b|व्यापार|बिजनेस|प्रोडक्ट|कीमत|ऑफर|डिलीवरी|भुगतान/iu],
  ["CUSTOMER JOURNEY & TASKS", /\b(?:customer|lead|sales|order|booking|purchase|checkout|payment|follow.?up|demo|onboard|support|conversation|browsing|buying|handoff)\b|ग्राहक|ऑर्डर|खरीद|डेमो|बातचीत/iu],
  ["RESPONSE STYLE & LANGUAGE", /\b(?:tone|style|language|reply|response|concise|short|friendly|professional|emoji|format)\b|भाषा|जवाब|इमोजी/iu],
  ["CUSTOMER DATA & PERSONALIZATION", /\b(?:username|instagram handle|customer name|phone|mobile|email|address|city|collect|capture|personaliz)\b|यूजरनेम|नाम|फोन|पता/iu],
  ["BUTTONS & INTERACTION", /\b(?:button|interactive|postback|quick repl|menu|option|cta|call.?to.?action)\b|बटन|विकल्प/iu],
  ["POLICIES, LIMITS & GUARDRAILS", /\b(?:never|must not|do not|don't|avoid|policy|refund|return|delivery|shipping|privacy|handoff|human|staff|claim|promise)\b|नहीं करना|कभी न|नियम|रिफंड|डिलीवरी/iu],
];

function categoryFor(text: string): string {
  const heading = text.match(/^\s{0,3}#{1,4}\s+(.+)$/m)?.[1]?.trim();
  if (heading) {
    const matched = CATEGORY_RULES.find(([label, pattern]) => pattern.test(heading));
    if (matched) return matched[0];
  }
  const matched = CATEGORY_RULES.find(([, pattern]) => pattern.test(text));
  return matched?.[0] || "ADDITIONAL BUSINESS INSTRUCTIONS";
}

/** Split without summarizing, rewriting, reordering, or dropping any source text. */
export function splitBusinessPrompt(prompt: unknown, maxSectionChars = 2200): Array<{index:number;category:string;content:string}> {
  const source = String(prompt ?? "");
  const limit = Math.max(500, Math.min(4000, Number(maxSectionChars) || 2200));
  const sections = [];
  let current = "";
  const flush = () => {
    if (!current) return;
    sections.push({ index: sections.length + 1, category: categoryFor(current), content: current });
    current = "";
  };
  for (const line of source.match(/[^\n]*(?:\n|$)/g) || []) {
    if (!line) continue;
    if (current && current.length + line.length > limit) flush();
    if (line.length > limit) {
      let part = "";
      for (const character of line) {
        if (part.length + character.length > limit) {
          current = part;
          flush();
          part = "";
        }
        part += character;
      }
      current = part;
    } else {
      current += line;
    }
  }
  flush();
  return sections;
}

/** Adds a compact navigation index while retaining every original instruction verbatim. */
export function structureBusinessPrompt(prompt: unknown): string {
  const source = String(prompt ?? "").trim();
  if (!source) return source;
  const sections = splitBusinessPrompt(source);
  const index = sections.map(section => `- Section ${section.index} — ${section.category}`).join("\n");
  const body = sections.map(section => `## Section ${section.index} — ${section.category}\n${section.content}`).join("\n");
  return [
    "# SYSTEM PROMPT — NAVIGATION MAP",
    "Read and follow every section. This map only organizes the business instructions; it does not replace, summarize, weaken, or override them.",
    "Apply specific rules together. If two rules appear to conflict, follow the more specific rule for the current customer request while preserving safety, factual accuracy, and the business owner's explicit constraints.",
    "# SECTION INDEX",
    index,
    "# COMPLETE BUSINESS INSTRUCTIONS — SOURCE TEXT PRESERVED",
    body,
  ].join("\n\n");
}

/** Resolve only the verified Instagram handle; never fabricate a display name. */
export function personalizeBusinessPrompt(prompt: unknown, rawUsername: unknown): string {
  const username = String(rawUsername ?? "").trim().replace(/^@/, "").toLowerCase();
  const verified = /^[a-z0-9._]{1,30}$/.test(username) && !/^\d+$/.test(username) ? username : "";
  const replacement = verified ? `@${verified}` : "not available";
  const source = String(prompt ?? "").replace(/\{\{\s*(?:customer_username|instagram_username|username)\s*\}\}/gi, replacement);
  if (!verified) return source;
  return `${source}\n\n# VERIFIED CUSTOMER PROFILE\nCustomer's Instagram username (verified from the connected Instagram conversation): @${verified}. Use their handle naturally when it helps the conversation; do not force it into every reply and do not mistake the numeric Instagram ID for a username.`;
}

export const DM_AI_MODEL = 'gpt-5.6-luna';
export const MAX_BUSINESS_PROMPT_CHARS = 180000;
export const MAX_BUSINESS_PROMPT_BYTES = 240000;

export function businessPrompt(value:unknown, fallback='You are a helpful Instagram assistant. Reply briefly about this business.') {
 const prompt=String(value||fallback).trim();
 const bytes=new TextEncoder().encode(prompt).length;
 if(prompt.length>MAX_BUSINESS_PROMPT_CHARS || bytes>MAX_BUSINESS_PROMPT_BYTES) {
  throw Error('Business instructions are too large. Maximum: 180,000 characters and 240,000 UTF-8 bytes. Nothing is silently cut.');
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
