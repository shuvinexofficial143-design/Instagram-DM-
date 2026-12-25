export type InstagramInteractiveButton =
  | { type: 'postback'; title: string; payload: string }
  | { type: 'web_url'; title: string; url: string };
export type InstagramQuickReply = { title: string; payload: string };

export function pendingCustomerField(history: unknown[]): 'Name' | 'Phone' | 'Email' | '' {
  const last = [...(Array.isArray(history) ? history : [])].reverse().find((message: any) =>
    message?.role === 'assistant' && message?.content
  ) as any;
  if (!last) return '';
  const value = String(last.content).toLowerCase();
  if (/(?:your|अपना|अपनी|आपका|आपकी|apna|apni|aapka|aapki)\s*(?:full\s*)?(?:name|naam)|(?:name|naam)\s*(?:please|bata|bataye|bataiye|bheje|share|likhe)|नाम\s*(?:बताएं|बताइए|भेजें|लिखें)/iu.test(value)) return 'Name';
  if (/(?:mobile|phone|contact)\s*(?:number|no\.?|नंबर)?|(?:number|mobile|phone)\s*(?:bata|bataye|bataiye|bheje|share)|(?:नंबर|मोबाइल)\s*(?:बताएं|बताइए|भेजें)/iu.test(value)) return 'Phone';
  if (/email\s*(?:address)?|ईमेल\s*(?:बताएं|भेजें)/iu.test(value)) return 'Email';
  return '';
}

function buttonClauses(prompt: unknown): string[] {
  return String(prompt || "").split(/[\n.!?;।]+|\bbut\b|\bhowever\b|लेकिन/iu).map(value => value.trim()).filter(Boolean);
}
function mentionsButtons(clause: string): boolean { return /(?:\bbuttons?\b|बटन)/iu.test(clause); }
function negativeButtonRule(clause: string): boolean {
  return /(?:\b(?:never|do not|don't|must not|should not|cannot|can't|avoid|disable|disabled|not allowed)\b|मत|नहीं|इस्तेमाल न करें|बंद रखें)/iu.test(clause);
}
function contextualButtonRule(clause: string): boolean {
  return /(?:\b(?:when|if|unless|except|during|while|only when|for customers who|for users who|for the first|in the first|on the first|for this flow)\b|(?:जब|अगर|यदि|जब तक|के दौरान|के समय|सिर्फ जब|के लिए जो|पहले संदेश|पहले जवाब))/iu.test(clause) ||
    /\b(?:for|in|during)\s+(?:the\s+)?(?:welcome|greeting|opening|pricing|price|cost|checkout|order|support|handoff|faq|product browsing|catalog|first message|first reply|first turn|phone|name|address|pincode|contact details)\b/iu.test(clause) ||
    /(?:स्वागत|शुरुआती संदेश|कीमत पूछने|ऑर्डर|चेकआउट|सपोर्ट|हैंडऑफ|उत्पाद देखने|फोन नंबर|नाम पूछने)/iu.test(clause);
}
function explicitGlobalButtonRule(clause: string): boolean {
  if (!mentionsButtons(clause) || !negativeButtonRule(clause)) return false;
  if (/(?:fake|decorative|plain[- ]text|text[- ]only|\btext\s+में\b|clickable|नकली|टेक्स्ट में)/iu.test(clause)) return false;
  if (/(?:do not|don't|never)\s+(?:omit|skip|forget|leave out|exclude)[^\n]{0,45}(?:buttons?|बटन)|(?:buttons?|बटन)[^\n]{0,55}(?:must not be omitted|should not be omitted|must never be skipped|छोड़ना नहीं)/iu.test(clause)) return false;
  if (contextualButtonRule(clause) && !/(?:\b(?:at all|anywhere|ever|under any circumstances|in every reply|in all replies)\b|बिल्कुल नहीं|किसी भी स्थिति में|कभी भी नहीं)/iu.test(clause)) return false;
  return true;
}
export function promptDisablesInteractiveButtons(prompt: unknown): boolean {
  return buttonClauses(prompt).some(explicitGlobalButtonRule);
}
export function promptAllowsInteractiveButtons(prompt: unknown): boolean {
  const clauses = buttonClauses(prompt);
  if (clauses.some(explicitGlobalButtonRule)) return false;
  return clauses.some(clause => mentionsButtons(clause) && !negativeButtonRule(clause) &&
    /(?:\b(?:use|show|display|send|create|make|include|provide|enable|offer|present|add|allow|may|can)\b[^\n]{0,70}(?:buttons?|बटन)|(?:buttons?|बटन)[^\n]{0,70}\b(?:are allowed|are enabled|should be used|must be used|use them|can be used|are supported)\b|(?:welcome|menu|विकल्प)[^\n]{0,50}(?:buttons?|बटन))/iu.test(clause));
}
export function promptRequiresInteractiveButtons(prompt: unknown): boolean {
  const clauses = buttonClauses(prompt);
  if (clauses.some(explicitGlobalButtonRule)) return false;
  const required = /(?:\b(?:must|mandatory|required|compulsory|should|always|every time|each time)\b|जरूरी|अनिवार्य|आवश्यक|हमेशा|हर बार|बनाना जरूरी|भेजना जरूरी|होने चाहिए|रहने चाहिए)/iu;
  const optional = /(?:\boptional\b|may be used when useful|can be used when useful|if useful|वैकल्पिक)/iu;
  const buttonPropertyRule = /(?:callback|payload|backend action|button title|button label|button id|clickable|url|link|callback id|बटन का नाम|कॉल बैक|पेलोड)/iu;
  return clauses.some(clause => mentionsButtons(clause) && !optional.test(clause) && !buttonPropertyRule.test(clause) && (
    (!negativeButtonRule(clause) && required.test(clause)) ||
    /(?:do not|don't|never)\s+(?:omit|skip|forget|leave out|exclude)[^\n]{0,45}(?:buttons?|बटन)|(?:buttons?|बटन)[^\n]{0,60}(?:must not be omitted|should not be omitted|must never be skipped|छोड़ना नहीं)/iu.test(clause)
  ));
}

export function promptRestrictsInteractiveButtonsForContext(
  prompt: unknown,
  options: { message?: unknown; firstTurn?: boolean; pendingField?: unknown } = {},
): boolean {
  const message = String(options.message || "").toLowerCase();
  const pendingField = String(options.pendingField || "").toLowerCase();
  return buttonClauses(prompt).some(clause => {
    if (!mentionsButtons(clause) || !negativeButtonRule(clause) || !contextualButtonRule(clause)) return false;
    if (/(?:\b(?:first|initial|opening|starting|welcome|greeting)\b|पहले|शुरुआत|स्वागत)/iu.test(clause) && options.firstTurn) return true;
    if (/(?:\b(?:name|phone|mobile|email|address|contact details)\b|नाम|फोन|मोबाइल|ईमेल|पता)/iu.test(clause)) {
      if (pendingField && (clause.toLowerCase().includes(pendingField) ||
        (pendingField === "phone" && /phone|mobile|contact|नंबर|फोन|मोबाइल/iu.test(clause)) ||
        (pendingField === "name" && /name|नाम/iu.test(clause)) ||
        (pendingField === "email" && /email|ईमेल/iu.test(clause)))) return true;
      if (/(?:phone|mobile|contact|नंबर|फोन|मोबाइल)/iu.test(clause) && /(?:phone|mobile|contact|number|नंबर|फोन|मोबाइल)/iu.test(message)) return true;
      if (/(?:name|नाम)/iu.test(clause) && /(?:name|naam|नाम)/iu.test(message)) return true;
      if (/(?:email|ईमेल)/iu.test(clause) && /(?:email|ईमेल)/iu.test(message)) return true;
    }
    const scope = clause.match(/pricing|price|cost|checkout|order|support|handoff|catalog|product browsing|कीमत|प्राइस|ऑर्डर|सपोर्ट|कैटलॉग/iu)?.[0]?.toLowerCase();
    const scopePatterns: Record<string, RegExp> = {
      pricing: /price|pricing|cost|plan|कीमत|प्राइस|पैसे/iu, price: /price|pricing|cost|plan|कीमत|प्राइस|पैसे/iu,
      cost: /price|pricing|cost|कीमत|प्राइस|पैसे/iu, checkout: /checkout|payment|pay|order|ऑर्डर|पेमेंट/iu,
      order: /order|ऑर्डर|खरीद/iu, support: /support|help|issue|समस्या|सपोर्ट/iu,
      handoff: /support|human|person|agent|सपोर्ट|इंसान/iu, catalog: /catalog|product|item|प्रोडक्ट|कैटलॉग/iu,
      "product browsing": /product|item|catalog|प्रोडक्ट|कैटलॉग/iu,
      "कीमत": /price|pricing|cost|कीमत|प्राइस/iu, "प्राइस": /price|pricing|cost|कीमत|प्राइस/iu,
      "ऑर्डर": /order|ऑर्डर|खरीद/iu, "सपोर्ट": /support|help|issue|समस्या|सपोर्ट/iu, "कैटलॉग": /catalog|product|प्रोडक्ट|कैटलॉग/iu,
    };
    if (scope && scopePatterns[scope]?.test(message)) return true;
    if (/for this flow/iu.test(clause)) return true;
    if (/(?:\bwhen\b|जब|अगर|यदि)/iu.test(clause)) {
      const condition = clause.split(/\bwhen\b|\bif\b|जब|अगर|यदि/iu).slice(1).join(" ");
      const words = condition.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(word => word.length >= 3);
      if (words.some(word => message.includes(word))) return true;
    }
    return false;
  });
}

export type InstagramButtonSection = 'welcome' | 'interested' | 'final';
export function extractConfiguredInstagramButtons(prompt: unknown, section: InstagramButtonSection): InstagramInteractiveButton[] {
  const value = String(prompt || '');
  const heading = section === 'welcome' ? /(?:welcome\s+buttons|welcome\s+menu)\s*:/iu :
    section === 'interested' ? /interested\s+customer\s*:/iu : /final\s+enquiry\s*:/iu;
  const match = value.match(heading);
  if (!match || match.index === undefined) return [];
  const tail = value.slice(match.index + match[0].length);
  const labels: string[] = [];
  for (const line of tail.split(/\r?\n/u)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const item = trimmed.match(/^(?:\d{1,2}[.)]|[-*•])\s*(.+)$/u);
    if (!item) {
      if (labels.length || /^(?:welcome\\s+buttons|welcome\\s+menu|interested\\s+customer|final\\s+enquiry|main\\s+goal|important\\s+rules)\\s*:/iu.test(trimmed)) break;
      continue;
    }
    labels.push(item[1].trim());
    if (labels.length > 3) return [];
  }
  if (!labels.length) return [];
  return normalizeInstagramButtons(labels.map((label, index) => ({
    type: 'postback' as const, title: validTitle(label, true), payload: buttonPayload(label, index),
  })), true);
}
export function customerRequestsInstagramButtons(message: unknown): boolean {
  const value = String(message || '');
  return /(?:\b(?:send|show|make|create|give|reply|provide)\b[\s\S]{0,45}\b(?:buttons?|clickable options?)\b|\b(?:as|in)\s+(?:a\s+)?buttons?\b|\bbutton\b[\s\S]{0,35}\b(?:bana(?:o|na|kar)?|bhej(?:o|na)?|dikha(?:o)?|chahiye|do)\b|\b(?:bana(?:o|na|kar)?|bhej(?:o|na)?|dikha(?:o)?)\b[\s\S]{0,35}\bbuttons?\b|\bbuttons?\b[\s\S]{0,35}\b(?:bana|bhej|dikha|chahiye|do)\b|\bbutton\s+(?:ke|ki|mein|roop)\b|मुझे?\s*बटन|बटन[\s\S]{0,30}(?:भेज|बना|दिखा|चाहिए)|(?:बटन के रूप में|बटन की तरह))/iu.test(value);
}
function validTitle(value: unknown, preserveOwnerLabel = false): string {
  let title = String(value || '').trim().replace(/\s+/g, ' ').replace(/^\[|\]$/g, '');
  const semanticTitle = title.replace(/^[^\p{L}\p{N}]+/u, '').trim();
  const shortcuts: Array<[RegExp, string]> = [
    [/^(?:start|begin)(?: your)? free trial.*$/iu, 'Start Free Trial'],
    [/^(?:view|see|check).*(?:subscription )?plans?.*$/iu, 'View Plans'],
    [/^(?:complete|finish).*(?:setup|installation).*$/iu, 'Complete Setup'],
    [/^(?:talk|speak|connect).*(?:our )?(?:team|human|support).*$/iu, 'Talk to Team'],
    [/^(?:book|get|watch).*(?:a )?demo.*$/iu, 'Book Demo'],
    [/^(?:ask|send).*(?:a )?(?:question|query).*$/iu, 'Ask Question'],
    [/^instagram.*automation.*$/iu, 'Instagram DM'],
    [/^whatsapp.*automation.*$/iu, 'WhatsApp DM'],
  ];
  if (!preserveOwnerLabel) {
    for (const [pattern, replacement] of shortcuts) if (pattern.test(semanticTitle)) { title = replacement; break; }
  }
  const chars = Array.from(title);
  if (chars.length <= 20) return title;
  if (preserveOwnerLabel) return '';
  const shortened = chars.slice(0, 20).join('');
  const boundary = shortened.lastIndexOf(' ');
  return (boundary >= 8 ? shortened.slice(0, boundary) : shortened).replace(/[\s|,;:.-]+$/u, '').trim();
}
function buttonPayload(title: string, index: number): string {
  void index;
  const slug = title.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 48);
  if (slug) return slug;
  let hash = 2166136261;
  for (const character of title) hash = Math.imul(hash ^ character.codePointAt(0)!, 16777619);
  return 'choice_' + (hash >>> 0).toString(36);
}
export function normalizeInstagramButtons(value: unknown, preserveOwnerLabels = false): InstagramInteractiveButton[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 3) return [];
  const result: InstagramInteractiveButton[] = [];
  const usedPayloads = new Set<string>();
  for (const item of value) {
    if (!item || typeof item !== 'object') return [];
    const title = validTitle((item as any).title, preserveOwnerLabels);
    if (!title) return [];
    if ((item as any).type === 'postback') {
      let payload = String((item as any).payload || '').trim();
      if (!payload || payload.length > 1000 || /[\u0000-\u001f\u007f]/u.test(payload)) return [];
      const base = payload;
      let suffix = 2;
      while (usedPayloads.has(payload.toLowerCase())) payload = base.slice(0, 990) + '_' + suffix++;
      usedPayloads.add(payload.toLowerCase());
      result.push({ type: 'postback', title, payload });
    } else if ((item as any).type === 'web_url') {
      const url = String((item as any).url || '').trim();
      try {
        const parsed = new URL(url);
        if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password || url.length > 2000 || /[\u0000-\u001f\u007f]/u.test(url)) return [];
        result.push({ type: 'web_url', title, url });
      } catch { return []; }
    } else return [];
  }
  return result;
}
export function normalizeInstagramQuickReplies(value: unknown, preserveOwnerLabels = false): InstagramQuickReply[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 3) return [];
  const usedPayloads = new Set<string>();
  const result: InstagramQuickReply[] = [];
  for (const item of value) {
    const title = validTitle(item?.title, preserveOwnerLabels);
    let payload = String(item?.payload || item?.title || '').trim();
    if (!title || !payload || payload.length > 1000 || /[\u0000-\u001f\u007f]/u.test(payload)) return [];
    const base = payload;
    let suffix = 2;
    while (usedPayloads.has(payload.toLowerCase())) payload = base.slice(0, 990) + '_' + suffix++;
    usedPayloads.add(payload.toLowerCase());
    result.push({ title, payload });
  }
  return result;
}
function menuLabel(line: string): string {
  return line.trim().replace(/^(?:\d{1,2}[.)]|[-*•])\s*/u, '').replace(/^\*\*(.*?)\*\*$/u, '$1').replace(/^["'“”](.*)["'“”]$/u, '$1').trim();
}
export function extractInstagramButtons(response: unknown, enabled: boolean): { text: string; buttons: InstagramInteractiveButton[]; quickReplies: InstagramQuickReply[] } {
  const raw = String(response || '');
  const stripMarkers = (value: string) => value
    .replace(/\[\[IG_BUTTONS\]\][\s\S]*?(?:\[\[\/IG_BUTTONS\]\]|$)/giu, '')
    .replace(/\[\[\/?IG_BUTTONS\]\]/giu, '').trim();
  const matches = [...raw.matchAll(/\[\[IG_BUTTONS\]\]([\s\S]*?)\[\[\/IG_BUTTONS\]\]/giu)];
  const openMarkers = raw.match(/\[\[IG_BUTTONS\]\]/giu) || [];
  const closeMarkers = raw.match(/\[\[\/IG_BUTTONS\]\]/giu) || [];
  if (!matches.length && openMarkers.length) return { text: stripMarkers(raw), buttons: [], quickReplies: [] };
  if (matches.length || openMarkers.length || closeMarkers.length) {
    const text = stripMarkers(raw);
    if (!enabled || matches.length !== 1 || openMarkers.length !== 1 || closeMarkers.length !== 1) return { text, buttons: [], quickReplies: [] };
    try {
      const parsed = JSON.parse(matches[0][1]) as any;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) ||
          (parsed.buttons !== undefined && !Array.isArray(parsed.buttons)) ||
          (parsed.quick_replies !== undefined && !Array.isArray(parsed.quick_replies))) return { text, buttons: [], quickReplies: [] };
      const hasButtons = Array.isArray(parsed.buttons) && parsed.buttons.length > 0;
      const hasQuickReplies = Array.isArray(parsed.quick_replies) && parsed.quick_replies.length > 0;
      if (hasButtons === hasQuickReplies) return { text, buttons: [], quickReplies: [] };
      const buttons = hasButtons ? normalizeInstagramButtons(parsed.buttons) : [];
      const quickReplies = hasQuickReplies ? normalizeInstagramQuickReplies(parsed.quick_replies) : [];
      if ((hasButtons && !buttons.length) || (hasQuickReplies && !quickReplies.length)) return { text, buttons: [], quickReplies: [] };
      return { text, buttons, quickReplies };
    } catch { return { text, buttons: [], quickReplies: [] }; }
  }
  if (!enabled) return { text: stripMarkers(raw), buttons: [], quickReplies: [] };
  const lines = raw.split(/\r?\n/);
  const bracketCandidates: string[] = [];
  for (const line of lines) {
    const item = line.trim().match(/^\[([^\]\r\n]{1,80})\]$/u);
    if (item) bracketCandidates.push(item[1].trim());
  }
  if (bracketCandidates.length) {
    if (bracketCandidates.length > 3) return { text: raw.trim(), buttons: [], quickReplies: [] };
    const text = lines.filter(line => !/^\s*\[[^\]\r\n]{1,80}\]\s*$/u.test(line)).join('\n').replace(/\n{3,}/g, '\n\n').trim();
    const buttons = normalizeInstagramButtons(bracketCandidates.map(title => ({ type: 'postback', title, payload: buttonPayload(title, 0) })));
    return { text: buttons.length ? text : raw.trim(), buttons, quickReplies: [] };
  }
  let end = lines.length - 1;
  while (end >= 0 && !lines[end].trim()) end--;
  let start = end;
  while (start >= 0 && end - start < 12) {
    if (!lines[start].trim()) { start--; continue; }
    const label = menuLabel(lines[start]);
    const hasListPrefix = /^(?:\d{1,2}[.)]|[-*•])\s*/u.test(lines[start].trim());
    const isLabel = !!label && Array.from(label).length <= 120 && !/[.!;:?？।]$/.test(label) && !/^\[\[/.test(label) && (hasListPrefix || Array.from(label).length <= 80);
    if (!isLabel) break;
    start--;
  }
  const tail = lines.slice(start + 1, end + 1).filter(line => line.trim());
  const prefix = lines.slice(0, start + 1).join(' ');
  const recentPrefix = prefix.split(/\s+/u).slice(-45).join(' ');
  const ordinaryList = /(?:\b(?:steps?|instructions?|requirements?|procedures?|process|features|benefits|things to do|ways to)\b|चरण|निर्देश|तरीके|फीचर्स|विशेषताएं)/iu.test(recentPrefix);
  const explicitMenuContext = /(?:\b(?:choose|select|pick one|which option|which would you|what would you like|what are you interested in|here are (?:the )?options|choose your interest|select one)\b|किस बारे में जानना|क्या जानना चाहेंगे|कौन-सा चुन|कौन-सी चुन|इनमें से चुन|विकल्प चुन)/iu.test(recentPrefix);
  const explicitList = tail.length > 0 && tail.every(line => /^(?:\d{1,2}[.)]|[-*•])\s*/u.test(line.trim()));
  const separated = start < 0 || !lines[start].trim() || (start + 1 < lines.length && !lines[start + 1].trim()) || /[:?]$/.test(lines[start].trim());
  if (tail.length >= 2 && tail.length <= 3 && !ordinaryList && explicitMenuContext && (explicitList || separated)) {
    const labels = tail.map(menuLabel);
    const buttons = normalizeInstagramButtons(labels.map((title, index) => ({ type: 'postback', title: validTitle(title), payload: buttonPayload(title, index) })));
    if (buttons.length) return { text: lines.slice(0, start + 1).join('\n').replace(/\n{3,}/g, '\n\n').trim(), buttons, quickReplies: [] };
  }
  return { text: raw.trim(), buttons: [], quickReplies: [] };
}
export function instagramButtonMessage(text: string, buttons: unknown, quickReplies: unknown = []): any | null {
  const safeButtons = normalizeInstagramButtons(buttons);
  const safeQuickReplies = normalizeInstagramQuickReplies(quickReplies);
  if (Array.isArray(buttons) && buttons.length && !safeButtons.length) return null;
  if (Array.isArray(quickReplies) && quickReplies.length && !safeQuickReplies.length) return null;
  if (safeButtons.length && safeQuickReplies.length) return null;
  let body = String(text || '').trim();
  if (!safeButtons.length && !safeQuickReplies.length) return null;
  if (!body) body = 'कृपया नीचे दिए गए विकल्पों में से चुनें।';
  if (safeQuickReplies.length) return { text: Array.from(body).slice(0, 1000).join(''), quick_replies: safeQuickReplies.map(item => ({ content_type: 'text', title: item.title, payload: item.payload })) };
  const bodyChars = Array.from(body);
  if (bodyChars.length > 640) body = bodyChars.slice(0, 637).join('').trimEnd() + '…';
  if (Array.from(body).length <= 160) {
    const chars = Array.from(body);
    const title = chars.slice(0, 80).join('');
    const subtitle = chars.slice(80, 160).join('').trim();
    return { attachment: { type: 'template', payload: { template_type: 'generic', elements: [{ title, ...(subtitle ? { subtitle } : {}), buttons: safeButtons }] } } };
  }
  return { attachment: { type: 'template', payload: { template_type: 'button', text: body, buttons: safeButtons } } };
}


export function shouldSuppressRepeatedInstagramMenu(
  history: unknown[],
  buttons: InstagramInteractiveButton[],
  quickReplies: InstagramQuickReply[],
  options: { selectedButton?: unknown; explicitRequest?: boolean } = {},
): boolean {
  if (!options.selectedButton || options.explicitRequest || (!buttons.length && !quickReplies.length)) return false;
  const previous: any = [...(Array.isArray(history) ? history : [])].reverse().find((message: any) => message?.role === 'assistant');
  if (!previous) return false;
  const previousButtons = Array.isArray(previous.interactiveButtons) ? previous.interactiveButtons : [];
  const previousQuickReplies = Array.isArray(previous.interactiveQuickReplies) ? previous.interactiveQuickReplies : [];
  const same = (a: any[], b: any[]) => a.length === b.length && a.every((item,index) =>
    String(item?.type || 'postback') === String(b[index]?.type || 'postback') &&
    String(item?.payload || '') === String(b[index]?.payload || '') &&
    String(item?.title || '') === String(b[index]?.title || '')
  );
  return (buttons.length > 0 && same(previousButtons, buttons)) ||
    (quickReplies.length > 0 && same(previousQuickReplies, quickReplies));
}

export type ConfiguredInstagramButtonGroup = {
  id: string;
  when: string;
  question: string;
  buttons: InstagramInteractiveButton[];
  quickReplies: InstagramQuickReply[];
};

/**
 * Owner-authored deterministic button definitions.
 * Each group is declared as:
 * [[BUTTON_GROUP]]{"id":"...","when":"...","question":"...","buttons":[{"title":"...","payload":"..."}]}[[/BUTTON_GROUP]]
 */
export function extractConfiguredInstagramButtonGroups(prompt: unknown): ConfiguredInstagramButtonGroup[] {
  const source = String(prompt || "");
  const groups: ConfiguredInstagramButtonGroup[] = [];
  const marker = /\[\[BUTTON_GROUP\]\]([\s\S]*?)\[\[\/BUTTON_GROUP\]\]/giu;
  for (const match of source.matchAll(marker)) {
    if (groups.length >= 20) break;
    try {
      const raw = JSON.parse(match[1].trim());
      const id = String(raw?.id || "").trim();
      const when = String(raw?.when || "").trim().slice(0, 1200);
      const question = String(raw?.question || "").trim().slice(0, 1000);
      if (!/^[a-z0-9_-]{1,48}$/iu.test(id) || !when || !question) continue;
      if (groups.some(group => group.id.toLowerCase() === id.toLowerCase())) continue;
      if ((raw.buttons !== undefined && !Array.isArray(raw.buttons)) || (raw.quick_replies !== undefined && !Array.isArray(raw.quick_replies))) continue;
      const rawButtons = Array.isArray(raw.buttons) ? raw.buttons : [];
      const rawQuickReplies = Array.isArray(raw.quick_replies) ? raw.quick_replies : [];
      if (rawButtons.some((item: any) => !item || !["postback", "web_url"].includes(String(item.type || "postback")))) continue;
      const buttonItems = rawButtons.map((item: any, index: number) => ({
        type: item?.type === "web_url" ? "web_url" : "postback",
        title: item?.title || item,
        ...(item?.type === "web_url" ? { url: item.url } : { payload: item?.payload || buttonPayload(String(item?.title || item), index) }),
      }));
      if (rawButtons.length > 3 || rawQuickReplies.length > 3 || (rawButtons.length && rawQuickReplies.length)) continue;
      const safeButtons = rawButtons.length ? normalizeInstagramButtons(buttonItems, true) : [];
      const quickReplyItems = rawQuickReplies.length ? rawQuickReplies : [];
      const safeQuickReplies = quickReplyItems.length ? normalizeInstagramQuickReplies(quickReplyItems, true) : [];
      if ((rawButtons.length && !safeButtons.length) || (rawQuickReplies.length && !safeQuickReplies.length)) continue;
      if (!safeButtons.length && !safeQuickReplies.length) continue;
      groups.push({ id, when, question, buttons: safeButtons, quickReplies: safeQuickReplies });
    } catch {
      // Invalid owner-authored blocks are ignored safely; no malformed payload reaches Meta.
    }
  }
  return groups;
}

/** Apply the model's selected group using the owner's exact question and button labels. */
export function applyConfiguredInstagramButtonGroup(
  response: unknown,
  groups: ConfiguredInstagramButtonGroup[],
): { text: string; buttons: InstagramInteractiveButton[]; quickReplies: InstagramQuickReply[]; groupId: string } {
  const raw = String(response || "");
  const matches = [...raw.matchAll(/\[\[IG_BUTTON_GROUP\]\]\s*([a-z0-9_-]{1,48})\s*\[\[\/IG_BUTTON_GROUP\]\]/giu)];
  const clean = raw
    .replace(/\[\[IG_BUTTON_GROUP\]\][\s\S]*?(?:\[\[\/IG_BUTTON_GROUP\]\]|$)/giu, "")
    .replace(/\[\[\/?IG_BUTTON_GROUP\]\]/giu, "").trim();
  if (matches.length !== 1) return { text: clean, buttons: [], quickReplies: [], groupId: "" };
  const match = matches[0];
  const group = groups.find(item => item.id.toLowerCase() === match[1].toLowerCase());
  if (!group) return { text: clean, buttons: [], quickReplies: [], groupId: "" };
  return {
    text: group.question || clean,
    buttons: group.buttons,
    quickReplies: group.quickReplies,
    groupId: group.id,
  };
}
