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
const AVAILABILITY_CLAIM = /\b(?:in\s+stock|out\s+of\s+stock|available\s+now|currently\s+available|not\s+available|sold\s+out|stock\s+available)\b|स्टॉक\s+में|स्टॉक\s+खत्म|उपलब्ध\s+है|उपलब्ध\s+नहीं/iu;
const ORDER_CONFIRMATION = /\b(?:order|booking)\s+(?:is\s+)?(?:confirmed|placed|successfully\s+placed)\b|\bwe\s+(?:have\s+)?placed\s+your\s+order\b|ऑर्डर\s+(?:कन्फर्म|पक्का|बुक|दर्ज)\s+(?:हो\s+गया|कर\s+दिया)|आपका\s+ऑर्डर\s+कन्फर्म/iu;
const EMAIL = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/giu;
const PHONE = /(?:\+?\d[\d\s().-]{7,}\d)/gu;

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
  const all = evidence.match(/[\d,]+(?:\.\d{1,2})?/g) || [];
  return all.some(item => normalizeAmount(item) === normalized);
}
function factValues(facts: Record<string, unknown> | null | undefined): string[] {
  if (!facts || typeof facts !== "object") return [];
  return Object.values(facts).flatMap(value => {
    if (typeof value === "string" || typeof value === "number") return [String(value).trim()];
    return [];
  }).filter(Boolean);
}

/**
 * Deterministic pre-send checks for high-impact business claims.
 * It never rewrites owner instructions or invents evidence; uncertain claims fail closed.
 */
export function validateCriticalOwnerRules(input: CriticalOwnerRuleInput): CriticalOwnerRuleResult {
  const draft = String(input.draft ?? "").trim();
  const ownerPrompt = String(input.ownerPrompt ?? "");
  const evidence = [ownerPrompt, valuesText(input.evidenceText)].join("\n");
  const violations: string[] = [];

  for (const pattern of PRICE_PATTERNS) {
    for (const match of draft.matchAll(pattern)) {
      if (!containsAmount(evidence, match[1])) violations.push("unverified_price");
    }
  }

  if (DISCOUNT_CLAIM.test(draft) && !hasAuthorizedDiscount(ownerPrompt)) {
    violations.push("unauthorized_discount");
  }

  if (AVAILABILITY_CLAIM.test(draft) &&
      !AVAILABILITY_CLAIM.test(evidence)) {
    violations.push("unverified_availability");
  }

  if (ORDER_CONFIRMATION.test(draft) && input.verifiedOrder !== true) {
    violations.push("unverified_order_confirmation");
  }

  const allowedPrivateValues = factValues(input.currentCustomerFacts).map(value => value.toLowerCase());
  for (const match of draft.matchAll(EMAIL)) {
    if (!allowedPrivateValues.includes(match[0].toLowerCase())) violations.push("unverified_customer_email");
  }
  for (const match of draft.matchAll(PHONE)) {
    const digits = match[0].replace(/\D/g, "");
    if (digits.length >= 9 && !allowedPrivateValues.some(value => value.replace(/\D/g, "") === digits)) {
      violations.push("unverified_customer_phone");
    }
  }

  const unique = [...new Set(violations)];
  const safeReply = input.language === "hi"
    ? "मैं अभी उपलब्ध सत्यापित जानकारी से इसकी पुष्टि नहीं कर पा रहा हूँ। गलत जानकारी देने के बजाय पहले इसकी पुष्टि ज़रूरी है।"
    : "I can’t verify that from the available records yet. I’d rather confirm it first than give you incorrect information.";
  return { ok: unique.length === 0, violations: unique, safeReply };
}
