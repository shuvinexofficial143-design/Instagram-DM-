export type CriticalOwnerRuleInput = {
  draft: unknown;
  ownerPrompt?: unknown;
  evidenceText?: unknown;
  currentCustomerFacts?: Record<string, unknown> | null;
  verifiedOrder?: boolean;
  language?: "hi" | "en";
};

export type CriticalOwnerRuleResult = {
  ok: boolean;
  violations: string[];
  safeReply: string;
};

const PRICE_PATTERNS = [
  /(?:₹|\bINR\b|\bRs\.?\s*)\s*([\d,]+(?:\.\d{1,2})?)/giu,
  /\b([\d,]+(?:\.\d{1,2})?)\s*(?:rupees?|रुपये|रु\.?|₹)\b/giu,
];
const DISCOUNT_CLAIM = /\b(?:discount|off\s+\d|save\s+\d|coupon|promo(?:tional)?\s+code|free\s+shipping|complimentary)\b|छूट|डिस्काउंट|मुफ्त|फ्री\s+डिलीवरी/iu;
const POSITIVE_AVAILABILITY = /\b(?:in\s+stock|stock\s+available|(?:product|item|variant|size|colour|color|design|model)\s+(?:is\s+)?(?:currently\s+)?available(?:\s+now)?|available\s+(?:for\s+(?:purchase|sale|order)|in\s+stock)|we\s+have\s+(?:it|the\s+(?:product|item|size|variant))\s+(?:available|in\s+stock)|(?:availability|stock\s+status)\s*[:=]\s*(?:available|in\s+stock))\b|(?:प्रोडक्ट|उत्पाद|आइटम|वेरिएंट|साइज़|साइज|डिज़ाइन|डिजाइन)\s+(?:उपलब्ध\s+है|स्टॉक\s+में\s+है)|स्टॉक\s+में\s+(?:है|उपलब्ध)|स्टॉक\s+उपलब्ध/iu;
const NEGATIVE_AVAILABILITY = /\b(?:out\s+of\s+stock|sold\s+out|no\s+stock|(?:product|item|variant|size|colour|color|design|model)\s+(?:is\s+)?(?:not\s+available|unavailable)|(?:not\s+available|unavailable)\s+for\s+(?:purchase|sale|order)|(?:availability|stock\s+status)\s*[:=]\s*(?:unavailable|out\s+of\s+stock|sold\s+out)|(?:availability|stock\s+status)\s*[:=]\s*available\b[^.\n]{0,80}\b(?:unavailable|not\s+available|out\s+of\s+stock|sold\s+out))\b|(?:प्रोडक्ट|उत्पाद|आइटम|वेरिएंट|साइज़|साइज|डिज़ाइन|डिजाइन)\s+(?:उपलब्ध\s+नहीं|स्टॉक\s+में\s+नहीं)|स्टॉक\s+(?:खत्म|नहीं\s+है|उपलब्ध\s+नहीं)/iu;
const ORDER_CONFIRMATION = /\b(?:order|booking)\s+(?:is\s+)?(?:confirmed|placed|successfully\s+placed)\b|\bwe\s+(?:have\s+)?placed\s+your\s+order\b|ऑर्डर\s+(?:कन्फर्म|पक्का|बुक|दर्ज)\s+(?:हो\s+गया|कर\s+दिया)|आपका\s+ऑर्डर\s+कन्फर्म/iu;
const EMAIL = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/giu;
const PHONE = /(?:\+?\d[\d ().-]{8,}\d)/gu;

function normalizeAmount(value: string): string {
  return value.replace(/,/g, "").replace(/\.0+$/, "").trim();
}
function valuesText(value: unknown): string {
  if (typeof value === "string") return value;
  if (value == null) return "";
  try { return JSON.stringify(value); } catch { return String(value); }
}
function hasNegatedDiscountPolicy(prompt: string): boolean {
  return /(?:never|no|not|don't|do\s+not|cannot|can't|without)[^\n]{0,55}(?:discount|coupon|offer|छूट|डिस्काउंट)|(?:छूट|डिस्काउंट)[^\n]{0,45}(?:नहीं|मत|कभी\s+नहीं)/iu.test(prompt);
}
function hasAuthorizedDiscount(prompt: string): boolean {
  return !hasNegatedDiscountPolicy(prompt) &&
    /(?:\b(?:discount|coupon|offer|promo(?:tional)?\s+code)\b|छूट|डिस्काउंट)[^\n]{0,100}(?:\d+\s*%|authorized|allow|available|give|offer|लागू|दे सकते|उपलब्ध)|(?:\d+\s*%)[^\n]{0,70}(?:discount|off|छूट|डिस्काउंट)/iu.test(prompt);
}
function containsAmount(evidence: string, amount: string): boolean {
  const normalized = normalizeAmount(amount);
  const numericPattern = /[\d,]+(?:\.\d{1,2})?/g;
  for (const match of evidence.matchAll(numericPattern)) {
    if (normalizeAmount(match[0]) !== normalized) continue;
    const start = match.index || 0;
    const context = evidence.slice(Math.max(0, start - 48), Math.min(evidence.length, start + match[0].length + 24));
    if (/(?:₹|\bINR\b|\bRs\.?\b|\bprice\b|\bcost\b|\brate\b|कीमत|मूल्य|दाम)/iu.test(context)) return true;
  }
  return false;
}
function factValues(facts: Record<string, unknown> | null | undefined): string[] {
  if (!facts || typeof facts !== "object") return [];
  return Object.values(facts).flatMap(value => {
    if (typeof value === "string" || typeof value === "number") return [String(value).trim()];
    if (value && typeof value === "object" && "value" in value &&
        (typeof (value as any).value === "string" || typeof (value as any).value === "number")) {
      return [String((value as any).value).trim()];
    }
    return [];
  }).filter(Boolean);
}
function normalizedDigits(value: string): string {
  return value.replace(/\D/g, "");
}
function hasPhoneContext(text: string, start: number, end: number): boolean {
  const context = text.slice(Math.max(0, start - 45), Math.min(text.length, end + 25));
  if (/\b(?:order|tracking|invoice|reference|ticket|transaction)\s*(?:number|no\.?|id)?\b/iu.test(context)) return false;
  return /\b(?:phone|mobile|call|contact|whatsapp|number)\b|फोन|मोबाइल|कॉल|संपर्क|व्हाट्सएप/iu.test(context);
}

/** Deterministic pre-send checks for high-impact business claims. */
export function validateCriticalOwnerRules(input: CriticalOwnerRuleInput): CriticalOwnerRuleResult {
  const draft = String(input.draft ?? "").trim();
  const ownerPrompt = String(input.ownerPrompt ?? "");
  const evidenceText = valuesText(input.evidenceText);
  const evidence = [ownerPrompt, evidenceText].join("\n");
  const violations: string[] = [];

  for (const pattern of PRICE_PATTERNS) {
    for (const match of draft.matchAll(pattern)) {
      if (!containsAmount(evidence, match[1])) violations.push("unverified_price");
    }
  }

  if (DISCOUNT_CLAIM.test(draft) && !hasAuthorizedDiscount(ownerPrompt)) {
    violations.push("unauthorized_discount");
  }

  const claimsPositiveStock = POSITIVE_AVAILABILITY.test(draft);
  const claimsNegativeStock = NEGATIVE_AVAILABILITY.test(draft);
  const evidencePositiveStock = POSITIVE_AVAILABILITY.test(evidence);
  const evidenceNegativeStock = NEGATIVE_AVAILABILITY.test(evidence);
  if ((claimsPositiveStock && (!evidencePositiveStock || evidenceNegativeStock)) ||
      (claimsNegativeStock && (!evidenceNegativeStock || evidencePositiveStock)) ||
      (evidencePositiveStock && evidenceNegativeStock)) {
    violations.push("unverified_availability");
  }

  if (ORDER_CONFIRMATION.test(draft) && input.verifiedOrder !== true) {
    violations.push("unverified_order_confirmation");
  }

  const allowedPrivateValues = [
    ...factValues(input.currentCustomerFacts),
    ownerPrompt,
    evidenceText,
  ].map(value => value.toLowerCase());
  for (const match of draft.matchAll(EMAIL)) {
    if (!allowedPrivateValues.some(value => value.includes(match[0].toLowerCase()))) {
      violations.push("unverified_customer_email");
    }
  }
  for (const match of draft.matchAll(PHONE)) {
    const digits = normalizedDigits(match[0]);
    if (digits.length < 10 || digits.length > 15 ||
        !hasPhoneContext(draft, match.index || 0, (match.index || 0) + match[0].length)) continue;
    const allowed = allowedPrivateValues.some(value => normalizedDigits(value).includes(digits));
    if (!allowed) violations.push("unverified_customer_phone");
  }

  const unique = [...new Set(violations)];
  const safeReply = input.language === "hi"
    ? "मैं अभी उपलब्ध सत्यापित जानकारी से इसकी पुष्टि नहीं कर पा रहा हूँ। गलत जानकारी देने के बजाय पहले इसकी पुष्टि ज़रूरी है।"
    : "I can’t verify that from the available records yet. I’d rather confirm it first than give you incorrect information.";
  return { ok: unique.length === 0, violations: unique, safeReply };
}
