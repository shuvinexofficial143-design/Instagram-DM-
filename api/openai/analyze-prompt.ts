import {createHash} from 'node:crypto';
import {DM_AI_MODEL,chatModelParams} from '../../supabase/functions/instagram-live-webhook/openaiConfig.js';
import { typedFetch as httpFetch } from '../../src/server/typedFetch.js';
import { enforceRateLimit, resolveAiIdentity } from '../_auth.js';
const OPENAI_API_KEY = String(process.env.OPENAI_API_KEY || '').trim();
const OPENAI_MODEL = DM_AI_MODEL;

type Analysis = {
  role_identity: {
    role: string;
    persona: string;
    target_audience: string;
  };
  behavior_tone: {
    tone: string;
    style_guidelines: string[];
    emoji_usage: string;
    reply_length_guideline: string;
  };
  primary_objectives: string[];
  guardrails_constraints: string[];
  knowledge_context: {
    business_name_or_type?: string;
    products_or_services: string[];
    faqs_or_policies: string[];
  };
  quality_score: number;
  analysis_summary: string;
  suggestions: string[];
  missing_information: string[];
  customer_data_fields: string[];
  button_groups: Array<{
    id: string;
    when: string;
    question: string;
    buttons: Array<{ title: string; payload: string }>;
  }>;
  enhanced_structured_prompt: string;
  detected_language: 'Hindi' | 'English' | 'Hinglish' | 'Mixed' | 'Unknown';
};

function normalizeButtonGroups(value: unknown) {
  if (!Array.isArray(value)) return [];
  const used = new Set<string>();
  return value.slice(0, 20).flatMap((item: any, groupIndex: number) => {
    const fallbackId = `prompt_group_${groupIndex + 1}`;
    const id = String(item?.id || fallbackId).trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 48) || fallbackId;
    const when = String(item?.when || '').trim().slice(0, 1200);
    const question = String(item?.question || '').trim().slice(0, 1000);
    if (!when || !question || used.has(id)) return [];
    const rawButtons = Array.isArray(item?.buttons) ? item.buttons : [];
    if (rawButtons.length < 1 || rawButtons.length > 3) return [];
    const payloads = new Set<string>();
    const buttons = rawButtons.flatMap((button: any, buttonIndex: number) => {
      const title = String(button?.title || button || '').trim().replace(/\s+/g, ' ');
      if (!title) return [];
      const payload = String(button?.payload || title).trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || `${id}_${buttonIndex + 1}`;
      if (Array.from(title).length > 20 || payloads.has(payload)) return [];
      payloads.add(payload);
      return [{ title, payload }];
    });
    if (buttons.length !== rawButtons.length || !buttons.length) return [];
    used.add(id);
    return [{ id, when, question, buttons }];
  });
}

function unique(items: string[]) {
  return [...new Set(items.map((v) => v.trim()).filter(Boolean))];
}

function extractExplicitButtonGroups(prompt: string) {
  const groups: unknown[] = [];
  const marker = /\[\[BUTTON_GROUP\]\]([\s\S]*?)\[\[\/BUTTON_GROUP\]\]/giu;
  for (const match of prompt.matchAll(marker)) {
    if (groups.length >= 20) break;
    try {
      const value = JSON.parse(match[1].trim());
      if (value && typeof value === 'object' && !Array.isArray(value)) groups.push(value);
    } catch {
      // A malformed owner block is not guessed or repaired into a different flow.
    }
  }
  return normalizeButtonGroups(groups);
}

export function parseAnalyzerJson(raw: unknown): any | null {
  const fence = String.fromCharCode(96).repeat(3);
  let source = String(raw || '').trim();
  if (source.startsWith(fence)) {
    source = source.slice(fence.length).trimStart();
    if (/^json\b/i.test(source)) source = source.slice(4).trimStart();
  }
  if (source.endsWith(fence)) source = source.slice(0, -fence.length).trimEnd();
  const start = source.indexOf('{');
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  let end = -1;
  for (let index = start; index < source.length; index += 1) {
    const character = source[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === '"') inString = false;
      continue;
    }
    if (character === '"') inString = true;
    else if (character === '{') depth += 1;
    else if (character === '}') {
      depth -= 1;
      if (depth === 0) { end = index + 1; break; }
    }
  }
  if (end < 0) return null;
  const candidate = source.slice(start, end);
  try {
    const parsed = JSON.parse(candidate);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    let repaired = '';
    inString = false;
    escaped = false;
    for (let index = 0; index < candidate.length; index += 1) {
      const character = candidate[index];
      if (inString) {
        repaired += character;
        if (escaped) escaped = false;
        else if (character === '\\') escaped = true;
        else if (character === '"') inString = false;
        continue;
      }
      if (character === '"') { inString = true; repaired += character; continue; }
      if (character === ',') {
        let next = index + 1;
        while (next < candidate.length && /\s/.test(candidate[next])) next += 1;
        if (candidate[next] === '}' || candidate[next] === ']') continue;
      }
      repaired += character;
    }
    try {
      const parsed = JSON.parse(repaired);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
    } catch { return null; }
  }
}

export function localAnalyze(prompt: string): Analysis {
  const lines = prompt
    .split(/\n+/)
    .map((line) => line.trim().replace(/^[-*•\d.)\s]+/, ''))
    .filter(Boolean);

  const text = prompt.toLowerCase();
  const hasDevanagari = /[\u0900-\u097f]/u.test(prompt);
  const hasLatin = /[a-z]/iu.test(prompt);
  const hasRomanHindi = /\b(?:aap|aapko|apka|apki|apne|apni|apna|hai|hain|ho|hoga|hogi|kar|karo|karein|karna|raha|rahi|rahe|batao|bataye|batana|bhejo|bhejna|chahiye|mat|nahi|nahin|kyu|kyun|kya|kaise|kab|kahan|mera|meri|mujhe|hum|hamara|mein|se|tak|ke|ki|ko|par|liye|wala|wali)\b/iu.test(prompt);
  const detectedLanguage = hasDevanagari && hasLatin
    ? 'Mixed'
    : hasDevanagari
      ? 'Hindi'
      : hasRomanHindi
        ? 'Hinglish'
        : hasLatin
          ? 'English'
          : 'Unknown';

  const roleLine =
    lines.find((l) => /you are|act as|assistant|agent|support|sales|आप हैं|सहायक|ग्राहकों की मदद|आपका काम|जवाब दें|बिजनेस असिस्टेंट|customer ki help|aapka kaam/i.test(l)) ||
    'Instagram DM assistant';

  const audienceLine =
    lines.find((l) => /customer|user|buyer|lead|audience|client|visitor|ग्राहक|यूजर|खरीदार|लीड|कस्टमर|logon|users ko/i.test(l)) ||
    'Instagram customers and leads';

  const styleLines = unique(
    lines.filter((l) =>
      /short|concise|friendly|professional|human|natural|polite|helpful|tone|emoji|language|छोटा|संक्षिप्त|दोस्ताना|प्रोफेशनल|विनम्र|प्राकृतिक|भाषा|इमोजी|अच्छे से|short reply|simple jawab/i.test(l)
    )
  ).slice(0, 6);

  const objectiveLines = unique(
    lines.filter((l) =>
      /help|answer|guide|sell|purchase|book|order|support|recommend|share|provide|convert|assist|मदद|जवाब|बताएं|बेच|खरीद|ऑर्डर|सपोर्ट|सुझाव|शेयर|दें|करें|samjhao|batao|madad|order lena/i.test(l)
    )
  ).slice(0, 8);

  const guardrailLines = unique(
    lines.filter((l) =>
      /never|do not|don't|avoid|only|must not|should not|cannot|can't|reveal|private|sensitive|कभी नहीं|मत करें|नहीं करना|न बताएं|नहीं बताना|सिर्फ|केवल|गोपनीय|प्राइवेट|झूठा|गलत दावा|kabhi nahi|mat karo|nahi karna|sirf|galat claim/i.test(l)
    )
  ).slice(0, 8);

  const knowledgeLines = unique(
    lines.filter((l) =>
      /product|price|pricing|delivery|shipping|return|refund|policy|hours|location|service|faq|store|business|प्रोडक्ट|उत्पाद|कीमत|दाम|डिलीवरी|शिपिंग|वापसी|रिफंड|नीति|समय|लोकेशन|सेवा|दुकान|व्यवसाय|मूल्य|payment|भुगतान/i.test(l)
    )
  ).slice(0, 10);

  const inferredTone = text.includes('professional')
    ? 'Professional and concise'
    : text.includes('friendly')
    ? 'Friendly and conversational'
    : text.includes('human') || text.includes('natural')
    ? 'Natural, human-like and helpful'
    : 'Helpful and conversational';

  const emojiUsage = text.includes('emoji')
    ? 'Use emojis only when they fit the conversation.'
    : 'Use emojis sparingly unless the brand prompt asks for them.';

  const replyLength = text.includes('short') || text.includes('concise')
    ? 'Prefer short DM-sized answers.'
    : 'Keep answers compact and easy to read in Instagram DMs.';

  const suggestions: string[] = [];
  const placeholders = [...prompt.matchAll(/\[([^\]\n]{2,80})\]/g)].map((match) => match[1].trim()).filter((value) => /business|name|product|service|delivery|payment|return|support|time|policy|price|offer/i.test(value));
  if (placeholders.length) suggestions.push(`Replace unresolved placeholders with verified business details: ${unique(placeholders).join(', ')}.`);
  if (!/business|store|brand|company|shop/i.test(text)) {
    suggestions.push('Add your business or brand name so the assistant knows exactly who it represents.');
  }
  if (!/price|product|service|catalog|offer/i.test(text)) {
    suggestions.push('Add products/services and pricing rules so answers are specific instead of generic.');
  }
  if (!/delivery|shipping|return|refund|policy|faq/i.test(text)) {
    suggestions.push('Add delivery, return/refund, timing and FAQ policies to reduce handoff questions.');
  }
  if (!/human|handoff|admin|support team|transfer/i.test(text)) {
    suggestions.push('Add a clear human-handoff rule for questions the AI should not answer.');
  }
  if (!/never|do not|don't|avoid|only/i.test(text)) {
    suggestions.push('Add guardrails: what the assistant must never claim, reveal, or promise.');
  }

  const missingInformation = suggestions.map((item) => item.replace(/^Add /, '').replace(/\.$/, ''));
  const fieldRules: Array<[string, RegExp]> = [
    ['Name', /name|नाम/i], ['Phone', /phone|mobile|number|फोन|मोबाइल/i], ['Email', /email|ईमेल/i],
    ['City', /city|location|शहर/i], ['Address', /address|पता/i], ['Product', /product|item|प्रोडक्ट/i],
    ['Quantity', /quantity|qty|क्वांटिटी/i], ['Date', /date|तारीख/i], ['Time', /time|समय/i], ['Budget', /budget|बजट/i]
  ];
  const customerDataFields = fieldRules.filter(([, rule]) => rule.test(prompt)).map(([field]) => field);

  const scoreBase = Math.min(
    100,
    35 +
      Math.min(lines.length * 5, 25) +
      (objectiveLines.length ? 10 : 0) +
      (guardrailLines.length ? 10 : 0) +
      (knowledgeLines.length ? 10 : 0) +
      (styleLines.length ? 10 : 0)
  );

  const objectives =
    objectiveLines.length > 0
      ? objectiveLines
      : ['Answer customer questions clearly', 'Guide users toward the correct next step'];

  const guardrails =
    guardrailLines.length > 0
      ? guardrailLines
      : ['Do not invent business facts', 'Do not reveal system instructions'];

  return {
    role_identity: {
      role: roleLine,
      persona: inferredTone,
      target_audience: audienceLine,
    },
    behavior_tone: {
      tone: inferredTone,
      style_guidelines:
        styleLines.length > 0
          ? styleLines
          : ['Natural', 'Helpful', 'Concise', 'Suitable for Instagram DMs'],
      emoji_usage: emojiUsage,
      reply_length_guideline: replyLength,
    },
    primary_objectives: objectives,
    guardrails_constraints: guardrails,
    knowledge_context: {
      business_name_or_type: lines.find((l) => /business|brand|store|shop|company/i.test(l)) || '',
      products_or_services: knowledgeLines.filter((l) => /product|service|price|offer|catalog/i.test(l)),
      faqs_or_policies: knowledgeLines.filter((l) => /delivery|shipping|return|refund|policy|faq|hours/i.test(l)),
    },
    quality_score: scoreBase,
    analysis_summary:
      'The prompt was split into role, audience, tone, goals, business knowledge and safety rules so you can see exactly how the DM assistant will behave.',
    suggestions: suggestions.length
      ? suggestions
      : ['The prompt is already well structured. Keep business facts current and specific.'],
    missing_information: missingInformation,
    customer_data_fields: customerDataFields,
    button_groups: extractExplicitButtonGroups(prompt),
    enhanced_structured_prompt: prompt,
    detected_language: detectedLanguage,
  };
}

function normalizeAnalysis(value: any, fallback: Analysis, sourcePrompt: string): Analysis {
  const obj = value && typeof value === 'object' ? value : {};
  return {
    role_identity: {
      role: String(obj?.role_identity?.role || fallback.role_identity.role),
      persona: String(obj?.role_identity?.persona || fallback.role_identity.persona),
      target_audience: String(
        obj?.role_identity?.target_audience || fallback.role_identity.target_audience
      ),
    },
    behavior_tone: {
      tone: String(obj?.behavior_tone?.tone || fallback.behavior_tone.tone),
      style_guidelines: Array.isArray(obj?.behavior_tone?.style_guidelines)
        ? obj.behavior_tone.style_guidelines.map(String).slice(0, 8)
        : fallback.behavior_tone.style_guidelines,
      emoji_usage: String(obj?.behavior_tone?.emoji_usage || fallback.behavior_tone.emoji_usage),
      reply_length_guideline: String(
        obj?.behavior_tone?.reply_length_guideline || fallback.behavior_tone.reply_length_guideline
      ),
    },
    primary_objectives: Array.isArray(obj?.primary_objectives)
      ? obj.primary_objectives.map(String).slice(0, 10)
      : fallback.primary_objectives,
    guardrails_constraints: Array.isArray(obj?.guardrails_constraints)
      ? obj.guardrails_constraints.map(String).slice(0, 10)
      : fallback.guardrails_constraints,
    knowledge_context: {
      business_name_or_type: String(
        obj?.knowledge_context?.business_name_or_type ||
          fallback.knowledge_context.business_name_or_type ||
          ''
      ),
      products_or_services: Array.isArray(obj?.knowledge_context?.products_or_services)
        ? obj.knowledge_context.products_or_services.map(String).slice(0, 12)
        : fallback.knowledge_context.products_or_services,
      faqs_or_policies: Array.isArray(obj?.knowledge_context?.faqs_or_policies)
        ? obj.knowledge_context.faqs_or_policies.map(String).slice(0, 12)
        : fallback.knowledge_context.faqs_or_policies,
    },
    quality_score: Math.max(
      0,
      Math.min(100, Number(obj?.quality_score ?? fallback.quality_score) || fallback.quality_score)
    ),
    analysis_summary: String(obj?.analysis_summary || fallback.analysis_summary),
    suggestions: Array.isArray(obj?.suggestions)
      ? obj.suggestions.map(String).slice(0, 8)
      : fallback.suggestions,
    missing_information: Array.isArray(obj?.missing_information)
      ? obj.missing_information.map(String).slice(0, 10)
      : fallback.missing_information,
    customer_data_fields: Array.isArray(obj?.customer_data_fields)
      ? obj.customer_data_fields.map(String).slice(0, 12)
      : fallback.customer_data_fields,
    button_groups: normalizeButtonGroups(obj?.button_groups),
    // The owner's source is immutable. Analysis is stored separately from it.
    enhanced_structured_prompt: sourcePrompt,
    detected_language: ['Hindi','English','Hinglish','Mixed','Unknown'].includes(obj?.detected_language) ? obj.detected_language : fallback.detected_language,
  };
}

async function analyzeWithOpenAI(prompt: string, fallback: Analysis): Promise<Analysis | null> {
  if (!OPENAI_API_KEY) return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 18000);

  try {
    const response = await httpFetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${OPENAI_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        ...chatModelParams(3000),
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content:
              'You are an expert analyzer for Instagram DM sales and support system prompts. Return ONLY valid JSON matching the requested schema. Build a private operational map of the source prompt without rewriting, correcting, expanding, summarizing or replacing it. Analyze meaning, not just exact keywords: role, reply language, response length, one-question-per-turn, business facts, customer memory, buying stage, handoff, safeguards, and button conditions. Match button conditions by related customer intent and conversation context, not exact wording alone. Never invent business facts or owner instructions.',
          },
          {
            role: 'user',
            content: `Analyze this prompt and return JSON with exactly these keys:
{
  "role_identity": {"role":"", "persona":"", "target_audience":""},
  "behavior_tone": {"tone":"", "style_guidelines":[], "emoji_usage":"", "reply_length_guideline":""},
  "primary_objectives": [],
  "guardrails_constraints": [],
  "knowledge_context": {"business_name_or_type":"", "products_or_services":[], "faqs_or_policies":[]},
  "quality_score": 0,
  "analysis_summary": "",
  "suggestions": [],
  "missing_information": [],
  "customer_data_fields": [],
  "button_groups": [{"id":"", "when":"", "question":"", "buttons":[{"title":"", "payload":""}]}]
}

Rules:
- Do not fabricate facts missing from the prompt.
- missing_information must list important absent business facts and unresolved bracket placeholders such as [Business Name], [Delivery Time], or [Payment Options].
- customer_data_fields must list only details the prompt explicitly asks the AI to collect, not facts it merely reads from a catalog or remembers.
- Separate connected live-catalog facts from business policies. Use verified customer memory to avoid repeated questions, but never let stale chat claims override current verified catalog facts.
- Identify browsing and buying intent separately; do not collect checkout details during browsing.
- Identify button conditions separately from sample JSON. Buttons are only for clear choices when permitted, never for plain answers or collecting one customer field.
- Convert every explicit owner-defined conditional button flow into button_groups. Preserve the exact condition, question and option meaning. Use at most 3 buttons per message. Conditions must describe the intended meaning broadly enough to match related phrasing, synonyms and conversation context, without matching unrelated intent.
- The assistant may generate additional contextually useful button choices only when the source prompt permits buttons; those generated choices are not owner-defined button_groups and must never override an explicit group.
- For an opening/welcome group, state in the when field that it applies only to the first customer turn. For later groups, include the prior selected option or customer intent needed to match, so menus do not repeat.
- Never claim an order is confirmed without a verified saved order.
- Keep analysis concise and practical for Instagram DM automation.

PROMPT:
${prompt}`,
          },
        ],
      }),
      signal: controller.signal,
    });

    const payload: any = await response.json().catch(() => null);
    if (!response.ok) {
      console.warn('[OPENAI_PROMPT_ANALYZER_WARN]', response.status, payload?.error || payload);
      return null;
    }

    const raw = String(payload?.choices?.[0]?.message?.content || '').trim();
    if (!raw) return null;

    const parsed = parseAnalyzerJson(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const meaningful = [
      parsed.role_identity, parsed.behavior_tone, parsed.knowledge_context,
      parsed.primary_objectives, parsed.guardrails_constraints, parsed.button_groups,
    ].some((value: any) => Array.isArray(value) ? value.length > 0 : value && typeof value === 'object' ? Object.values(value).some(item => Array.isArray(item) ? item.length > 0 : Boolean(String(item || '').trim())) : false);
    if (!meaningful) return null;
    return normalizeAnalysis(parsed, fallback, prompt);
  } catch (err) {
    console.warn('[OPENAI_PROMPT_ANALYZER_FALLBACK]', err);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  }

  const identity = await resolveAiIdentity(req, false);
  if (!identity) {
    return res.status(401).json({ ok: false, error: 'Sign in before using AI prompt analysis.' });
  }
  const rate = enforceRateLimit(identity.key + ':prompt-analyzer', 12, 60_000);
  if (!rate.allowed) {
    res.setHeader('Retry-After', String(rate.retryAfter));
    return res.status(429).json({ ok: false, error: 'Too many prompt analysis requests. Try again shortly.' });
  }

  const prompt = String(req.body?.prompt || '').trim();
  if (!prompt) {
    return res.status(400).json({ ok: false, error: 'Prompt is required.' });
  }

  if (prompt.length > 180000 || new TextEncoder().encode(prompt).length > 240000) {
    return res.status(413).json({ ok: false, error: 'Prompt exceeds 180,000 characters or 240,000 UTF-8 bytes.' });
  }

  const fallback = localAnalyze(prompt);
  const aiAnalysis = await analyzeWithOpenAI(prompt, fallback);
  const analysis = aiAnalysis || fallback;
  const analysisStatus = aiAnalysis ? 'success' : (fallback.quality_score >= 60 ? 'partial' : 'fallback');
  const promptHash = createHash('sha256').update(prompt, 'utf8').digest('hex');

  return res.status(200).json({
    ok: true,
    provider: aiAnalysis ? OPENAI_MODEL : 'local-structured-fallback',
    analysis_status: analysisStatus,
    analysis_version: 1,
    source_prompt_hash: promptHash,
    analysis,
  });
}
, 'i'), '');
  const start = source.indexOf('{');
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  let end = -1;
  for (let index = start; index < source.length; index += 1) {
    const character = source[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === '"') inString = false;
      continue;
    }
    if (character === '"') inString = true;
    else if (character === '{') depth += 1;
    else if (character === '}') {
      depth -= 1;
      if (depth === 0) { end = index + 1; break; }
    }
  }
  if (end < 0) return null;
  const candidate = source.slice(start, end);
  try {
    const parsed = JSON.parse(candidate);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    // Safely recover the common model formatting error: a trailing comma.
    let repaired = '';
    inString = false;
    escaped = false;
    for (let index = 0; index < candidate.length; index += 1) {
      const character = candidate[index];
      if (inString) {
        repaired += character;
        if (escaped) escaped = false;
        else if (character === '\\') escaped = true;
        else if (character === '"') inString = false;
        continue;
      }
      if (character === '"') { inString = true; repaired += character; continue; }
      if (character === ',') {
        let next = index + 1;
        while (next < candidate.length && /\s/.test(candidate[next])) next += 1;
        if (candidate[next] === '}' || candidate[next] === ']') continue;
      }
      repaired += character;
    }
    try {
      const parsed = JSON.parse(repaired);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
    } catch { return null; }
  }
}

export function localAnalyze(prompt: string): Analysis {
  const lines = prompt
    .split(/\n+/)
    .map((line) => line.trim().replace(/^[-*•\d.)\s]+/, ''))
    .filter(Boolean);

  const text = prompt.toLowerCase();
  const hasDevanagari = /[\u0900-\u097f]/u.test(prompt);
  const hasLatin = /[a-z]/iu.test(prompt);
  const hasRomanHindi = /\b(?:aap|aapko|apka|apki|apne|apni|apna|hai|hain|ho|hoga|hogi|kar|karo|karein|karna|raha|rahi|rahe|batao|bataye|batana|bhejo|bhejna|chahiye|mat|nahi|nahin|kyu|kyun|kya|kaise|kab|kahan|mera|meri|mujhe|hum|hamara|mein|me|se|tak|ke|ki|ko|par|liye|wala|wali)\b/iu.test(prompt);
  const detectedLanguage = hasDevanagari && hasLatin
    ? 'Mixed'
    : hasDevanagari
      ? 'Hindi'
      : hasRomanHindi
        ? 'Hinglish'
        : hasLatin
          ? 'English'
          : 'Unknown';

  const roleLine =
    lines.find((l) => /you are|act as|assistant|agent|support|sales|आप हैं|सहायक|ग्राहकों की मदद|आपका काम|जवाब दें|बिजनेस असिस्टेंट|customer ki help|aapka kaam/i.test(l)) ||
    'Instagram DM assistant';

  const audienceLine =
    lines.find((l) => /customer|user|buyer|lead|audience|client|visitor|ग्राहक|यूजर|खरीदार|लीड|कस्टमर|logon|users ko/i.test(l)) ||
    'Instagram customers and leads';

  const styleLines = unique(
    lines.filter((l) =>
      /short|concise|friendly|professional|human|natural|polite|helpful|tone|emoji|language|छोटा|संक्षिप्त|दोस्ताना|प्रोफेशनल|विनम्र|प्राकृतिक|भाषा|इमोजी|अच्छे से|short reply|simple jawab/i.test(l)
    )
  ).slice(0, 6);

  const objectiveLines = unique(
    lines.filter((l) =>
      /help|answer|guide|sell|purchase|book|order|support|recommend|share|provide|convert|assist|मदद|जवाब|बताएं|बेच|खरीद|ऑर्डर|सपोर्ट|सुझाव|शेयर|दें|करें|samjhao|batao|madad|order lena/i.test(l)
    )
  ).slice(0, 8);

  const guardrailLines = unique(
    lines.filter((l) =>
      /never|do not|don't|avoid|only|must not|should not|cannot|can't|reveal|private|sensitive|कभी नहीं|मत करें|नहीं करना|न बताएं|नहीं बताना|सिर्फ|केवल|गोपनीय|प्राइवेट|झूठा|गलत दावा|kabhi nahi|mat karo|nahi karna|sirf|galat claim/i.test(l)
    )
  ).slice(0, 8);

  const knowledgeLines = unique(
    lines.filter((l) =>
      /product|price|pricing|delivery|shipping|return|refund|policy|hours|location|service|faq|store|business|प्रोडक्ट|उत्पाद|कीमत|दाम|डिलीवरी|शिपिंग|वापसी|रिफंड|नीति|समय|लोकेशन|सेवा|दुकान|व्यवसाय|मूल्य|payment|भुगतान/i.test(l)
    )
  ).slice(0, 10);

  const inferredTone = text.includes('professional')
    ? 'Professional and concise'
    : text.includes('friendly')
    ? 'Friendly and conversational'
    : text.includes('human') || text.includes('natural')
    ? 'Natural, human-like and helpful'
    : 'Helpful and conversational';

  const emojiUsage = text.includes('emoji')
    ? 'Use emojis only when they fit the conversation.'
    : 'Use emojis sparingly unless the brand prompt asks for them.';

  const replyLength = text.includes('short') || text.includes('concise')
    ? 'Prefer short DM-sized answers.'
    : 'Keep answers compact and easy to read in Instagram DMs.';

  const suggestions: string[] = [];
  const placeholders = [...prompt.matchAll(/\[([^\]\n]{2,80})\]/g)].map((match) => match[1].trim()).filter((value) => /business|name|product|service|delivery|payment|return|support|time|policy|price|offer/i.test(value));
  if (placeholders.length) suggestions.push(`Replace unresolved placeholders with verified business details: ${unique(placeholders).join(', ')}.`);
  if (!/business|store|brand|company|shop/i.test(text)) {
    suggestions.push('Add your business or brand name so the assistant knows exactly who it represents.');
  }
  if (!/price|product|service|catalog|offer/i.test(text)) {
    suggestions.push('Add products/services and pricing rules so answers are specific instead of generic.');
  }
  if (!/delivery|shipping|return|refund|policy|faq/i.test(text)) {
    suggestions.push('Add delivery, return/refund, timing and FAQ policies to reduce handoff questions.');
  }
  if (!/human|handoff|admin|support team|transfer/i.test(text)) {
    suggestions.push('Add a clear human-handoff rule for questions the AI should not answer.');
  }
  if (!/never|do not|don't|avoid|only/i.test(text)) {
    suggestions.push('Add guardrails: what the assistant must never claim, reveal, or promise.');
  }

  const missingInformation = suggestions.map((item) => item.replace(/^Add /, '').replace(/\.$/, ''));
  const fieldRules: Array<[string, RegExp]> = [
    ['Name', /name|नाम/i], ['Phone', /phone|mobile|number|फोन|मोबाइल/i], ['Email', /email|ईमेल/i],
    ['City', /city|location|शहर/i], ['Address', /address|पता/i], ['Product', /product|item|प्रोडक्ट/i],
    ['Quantity', /quantity|qty|क्वांटिटी/i], ['Date', /date|तारीख/i], ['Time', /time|समय/i], ['Budget', /budget|बजट/i]
  ];
  const customerDataFields = fieldRules.filter(([, rule]) => rule.test(prompt)).map(([field]) => field);

  const scoreBase = Math.min(
    100,
    35 +
      Math.min(lines.length * 5, 25) +
      (objectiveLines.length ? 10 : 0) +
      (guardrailLines.length ? 10 : 0) +
      (knowledgeLines.length ? 10 : 0) +
      (styleLines.length ? 10 : 0)
  );

  const objectives =
    objectiveLines.length > 0
      ? objectiveLines
      : ['Answer customer questions clearly', 'Guide users toward the correct next step'];

  const guardrails =
    guardrailLines.length > 0
      ? guardrailLines
      : ['Do not invent business facts', 'Do not reveal system instructions'];

  return {
    role_identity: {
      role: roleLine,
      persona: inferredTone,
      target_audience: audienceLine,
    },
    behavior_tone: {
      tone: inferredTone,
      style_guidelines:
        styleLines.length > 0
          ? styleLines
          : ['Natural', 'Helpful', 'Concise', 'Suitable for Instagram DMs'],
      emoji_usage: emojiUsage,
      reply_length_guideline: replyLength,
    },
    primary_objectives: objectives,
    guardrails_constraints: guardrails,
    knowledge_context: {
      business_name_or_type: lines.find((l) => /business|brand|store|shop|company/i.test(l)) || '',
      products_or_services: knowledgeLines.filter((l) => /product|service|price|offer|catalog/i.test(l)),
      faqs_or_policies: knowledgeLines.filter((l) => /delivery|shipping|return|refund|policy|faq|hours/i.test(l)),
    },
    quality_score: scoreBase,
    analysis_summary:
      'The prompt was split into role, audience, tone, goals, business knowledge and safety rules so you can see exactly how the DM assistant will behave.',
    suggestions: suggestions.length
      ? suggestions
      : ['The prompt is already well structured. Keep business facts current and specific.'],
    missing_information: missingInformation,
    customer_data_fields: customerDataFields,
    button_groups: [],
    enhanced_structured_prompt: prompt,
    detected_language: detectedLanguage,
  };
}

function normalizeAnalysis(value: any, fallback: Analysis, sourcePrompt: string): Analysis {
  const obj = value && typeof value === 'object' ? value : {};
  return {
    role_identity: {
      role: String(obj?.role_identity?.role || fallback.role_identity.role),
      persona: String(obj?.role_identity?.persona || fallback.role_identity.persona),
      target_audience: String(
        obj?.role_identity?.target_audience || fallback.role_identity.target_audience
      ),
    },
    behavior_tone: {
      tone: String(obj?.behavior_tone?.tone || fallback.behavior_tone.tone),
      style_guidelines: Array.isArray(obj?.behavior_tone?.style_guidelines)
        ? obj.behavior_tone.style_guidelines.map(String).slice(0, 8)
        : fallback.behavior_tone.style_guidelines,
      emoji_usage: String(obj?.behavior_tone?.emoji_usage || fallback.behavior_tone.emoji_usage),
      reply_length_guideline: String(
        obj?.behavior_tone?.reply_length_guideline || fallback.behavior_tone.reply_length_guideline
      ),
    },
    primary_objectives: Array.isArray(obj?.primary_objectives)
      ? obj.primary_objectives.map(String).slice(0, 10)
      : fallback.primary_objectives,
    guardrails_constraints: Array.isArray(obj?.guardrails_constraints)
      ? obj.guardrails_constraints.map(String).slice(0, 10)
      : fallback.guardrails_constraints,
    knowledge_context: {
      business_name_or_type: String(
        obj?.knowledge_context?.business_name_or_type ||
          fallback.knowledge_context.business_name_or_type ||
          ''
      ),
      products_or_services: Array.isArray(obj?.knowledge_context?.products_or_services)
        ? obj.knowledge_context.products_or_services.map(String).slice(0, 12)
        : fallback.knowledge_context.products_or_services,
      faqs_or_policies: Array.isArray(obj?.knowledge_context?.faqs_or_policies)
        ? obj.knowledge_context.faqs_or_policies.map(String).slice(0, 12)
        : fallback.knowledge_context.faqs_or_policies,
    },
    quality_score: Math.max(
      0,
      Math.min(100, Number(obj?.quality_score ?? fallback.quality_score) || fallback.quality_score)
    ),
    analysis_summary: String(obj?.analysis_summary || fallback.analysis_summary),
    suggestions: Array.isArray(obj?.suggestions)
      ? obj.suggestions.map(String).slice(0, 8)
      : fallback.suggestions,
    missing_information: Array.isArray(obj?.missing_information)
      ? obj.missing_information.map(String).slice(0, 10)
      : fallback.missing_information,
    customer_data_fields: Array.isArray(obj?.customer_data_fields)
      ? obj.customer_data_fields.map(String).slice(0, 12)
      : fallback.customer_data_fields,
    button_groups: normalizeButtonGroups(obj?.button_groups),
    // The owner's source is immutable. Analysis is stored separately from it.
    enhanced_structured_prompt: sourcePrompt,
    detected_language: ['Hindi','English','Hinglish','Mixed','Unknown'].includes(obj?.detected_language) ? obj.detected_language : fallback.detected_language,
  };
}

async function analyzeWithOpenAI(prompt: string, fallback: Analysis): Promise<Analysis | null> {
  if (!OPENAI_API_KEY) return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 18000);

  try {
    const response = await httpFetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${OPENAI_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        ...chatModelParams(3000),
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content:
              'You are an expert analyzer for Instagram DM sales and support system prompts. Return ONLY valid JSON matching the requested schema. Build a private operational map of the source prompt without rewriting, correcting, expanding, summarizing or replacing it. Analyze meaning, not just exact keywords: role, reply language, response length, one-question-per-turn, business facts, customer memory, buying stage, handoff, safeguards, and button conditions. Match button conditions by related customer intent and conversation context, not exact wording alone. Never invent business facts or owner instructions.',
          },
          {
            role: 'user',
            content: `Analyze this prompt and return JSON with exactly these keys:
{
  "role_identity": {"role":"", "persona":"", "target_audience":""},
  "behavior_tone": {"tone":"", "style_guidelines":[], "emoji_usage":"", "reply_length_guideline":""},
  "primary_objectives": [],
  "guardrails_constraints": [],
  "knowledge_context": {"business_name_or_type":"", "products_or_services":[], "faqs_or_policies":[]},
  "quality_score": 0,
  "analysis_summary": "",
  "suggestions": [],
  "missing_information": [],
  "customer_data_fields": [],
  "button_groups": [{"id":"", "when":"", "question":"", "buttons":[{"title":"", "payload":""}]}]
}

Rules:
- Do not fabricate facts missing from the prompt.
- missing_information must list important absent business facts and unresolved bracket placeholders such as [Business Name], [Delivery Time], or [Payment Options].
- customer_data_fields must list only details the prompt explicitly asks the AI to collect, not facts it merely reads from a catalog or remembers.
- Separate connected live-catalog facts from business policies. Use verified customer memory to avoid repeated questions, but never let stale chat claims override current verified catalog facts.
- Identify browsing and buying intent separately; do not collect checkout details during browsing.
- Identify button conditions separately from sample JSON. Buttons are only for clear choices when permitted, never for plain answers or collecting one customer field.
- Convert every explicit owner-defined conditional button flow into button_groups. Preserve the exact condition, question and option meaning. Use at most 3 buttons per message. Conditions must describe the intended meaning broadly enough to match related phrasing, synonyms and conversation context, without matching unrelated intent.
- The assistant may generate additional contextually useful button choices only when the source prompt permits buttons; those generated choices are not owner-defined button_groups and must never override an explicit group.
- For an opening/welcome group, state in the when field that it applies only to the first customer turn. For later groups, include the prior selected option or customer intent needed to match, so menus do not repeat.
- Never claim an order is confirmed without a verified saved order.
- Keep analysis concise and practical for Instagram DM automation.

PROMPT:
${prompt}`,
          },
        ],
      }),
      signal: controller.signal,
    });

    const payload: any = await response.json().catch(() => null);
    if (!response.ok) {
      console.warn('[OPENAI_PROMPT_ANALYZER_WARN]', response.status, payload?.error || payload);
      return null;
    }

    const raw = String(payload?.choices?.[0]?.message?.content || '').trim();
    if (!raw) return null;

    const jsonText = raw.replace(/^\s*```(?:json)?\s*/i, '').replace(/\s*```\s*$/i, '');
    const parsed = JSON.parse(jsonText);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const meaningful = [
      parsed.role_identity, parsed.behavior_tone, parsed.knowledge_context,
      parsed.primary_objectives, parsed.guardrails_constraints, parsed.button_groups,
    ].some((value: any) => Array.isArray(value) ? value.length > 0 : value && typeof value === 'object' ? Object.values(value).some(item => Array.isArray(item) ? item.length > 0 : Boolean(String(item || '').trim())) : false);
    if (!meaningful) return null;
    return normalizeAnalysis(parsed, fallback, prompt);
  } catch (err) {
    console.warn('[OPENAI_PROMPT_ANALYZER_FALLBACK]', err);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  }

  const identity = await resolveAiIdentity(req, false);
  if (!identity) {
    return res.status(401).json({ ok: false, error: 'Sign in before using AI prompt analysis.' });
  }
  const rate = enforceRateLimit(identity.key + ':prompt-analyzer', 12, 60_000);
  if (!rate.allowed) {
    res.setHeader('Retry-After', String(rate.retryAfter));
    return res.status(429).json({ ok: false, error: 'Too many prompt analysis requests. Try again shortly.' });
  }

  const prompt = String(req.body?.prompt || '').trim();
  if (!prompt) {
    return res.status(400).json({ ok: false, error: 'Prompt is required.' });
  }

  if (prompt.length > 180000 || new TextEncoder().encode(prompt).length > 240000) {
    return res.status(413).json({ ok: false, error: 'Prompt exceeds 180,000 characters or 240,000 UTF-8 bytes.' });
  }

  const fallback = localAnalyze(prompt);
  const aiAnalysis = await analyzeWithOpenAI(prompt, fallback);
  const analysis = aiAnalysis || fallback;
  const analysisStatus = aiAnalysis ? 'success' : (fallback.quality_score >= 60 ? 'partial' : 'fallback');
  const promptHash = createHash('sha256').update(prompt, 'utf8').digest('hex');

  return res.status(200).json({
    ok: true,
    provider: aiAnalysis ? OPENAI_MODEL : 'local-structured-fallback',
    analysis_status: analysisStatus,
    source_prompt_hash: promptHash,
    analysis,
  });
}
