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

export function promptAllowsInteractiveButtons(prompt: unknown): boolean {
  const source = String(prompt || '');
  if (promptDisablesInteractiveButtons(source)) return false;
  if (/\[\[BUTTON_GROUP\]\][\s\S]*?\[\[\/BUTTON_GROUP\]\]/iu.test(source)) return true;
  const clauses = source.split(/[\n.!?;।]+/u).map(value => value.trim()).filter(Boolean);
  return clauses.some(clause => {
    if (/(?:\b(?:never|do not|don't|must not|should not|avoid|disable|disabled)\b|मत|नहीं)[^\n]{0,80}(?:buttons?|बटन)/iu.test(clause)) return false;
    if (/(?:buttons?|बटन)[^\n]{0,80}(?:\b(?:not allowed|disabled|avoid|must not|should not)\b|मत|नहीं)/iu.test(clause)) return false;
    return /(?:\b(?:use|show|display|send|create|make|include|provide|enable|offer|present|add|allow)\b[^\n]{0,55}(?:buttons?|बटन)|(?:buttons?|बटन)[^\n]{0,55}\b(?:are allowed|are enabled|should be used|must be used|use them|can be used)\b|(?:welcome|menu|विकल्प)[^\n]{0,50}(?:buttons?|बटन))/iu.test(clause);
  });
}
export function promptDisablesInteractiveButtons(prompt: unknown): boolean {
  const clauses = String(prompt || "").split(/[\n.!?;।]+/u).map(value => value.trim()).filter(Boolean);
  return clauses.some(clause => {
    // A prohibition on fake/plain-text labels is not a prohibition on real Meta buttons.
    if (/(?:fake|decorative|plain[- ]text|text[- ]only|नकली|text में|टेक्स्ट में)/iu.test(clause)) return false;
    if (/(?:do not|don't|never)\s+(?:omit|skip|forget|leave out|exclude)[^\n]{0,35}(?:buttons?|बटन)|(?:buttons?|बटन)[^\n]{0,55}(?:must not be omitted|should not be omitted|must never be skipped|छोड़ना नहीं)/iu.test(clause)) return false;

    // Conditional owner rules are retained in the prompt and handled for that
    // context only; they must not switch off every other button flow.
    const contextual = /(?:\b(?:when|if|unless|except|during|while|only when|for customers who|for users who)\b|(?:जब|अगर|यदि|जब तक|के दौरान|के समय|सिर्फ जब|के लिए जो))/iu.test(clause);
    const scopedArea = /\b(?:in|for|on)\s+(?:the\s+)?(?:welcome|greeting|opening|pricing|price|checkout|order|support|handoff|faq|product browsing|catalog|first message|first reply|first turn|phone|name|address|pincode|contact details)\b|(?:स्वागत|शुरुआती संदेश|कीमत पूछने|ऑर्डर|चेकआउट|सपोर्ट|हैंडऑफ|उत्पाद देखने)/iu.test(clause);
    const explicitlyGlobal = /(?:\b(?:at all|anywhere|ever|under any circumstances|in every reply|in all replies)\b|बिल्कुल नहीं|किसी भी स्थिति में|कभी भी नहीं)/iu.test(clause);
    if ((contextual || scopedArea) && !explicitlyGlobal) return false;

    const directNo = /\bno\s+(?:real\s+|interactive\s+)?buttons?\b/iu.test(clause);
    const beforeButton = /(?:\b(?:never|do not|don't|must not|should not|avoid|disable|disabled)\b|मत|नहीं|इस्तेमाल न करें|बंद रखें)[^\n]{0,55}(?:\b(?:use|show|display|send|create|make|include|provide|enable)\b)?[^\n]{0,35}(?:buttons?|बटन)/iu.test(clause);
    const afterButton = /(?:buttons?|बटन)[^\n]{0,45}(?:\b(?:are disabled|disabled|not allowed|must not|should not|cannot be used|avoid)\b|मत भेज|मत बन|मत दिखा|नहीं भेज|नहीं बन|नहीं दिखा|इस्तेमाल न करें|बंद रखें)/iu.test(clause);
    return directNo || beforeButton || afterButton;
  });
}
export function promptRequiresInteractiveButtons(prompt: unknown): boolean {
  const value = String(prompt || '');
  if (promptDisablesInteractiveButtons(value)) return false;
  const required = '(?:must|mandatory|required|compulsory|should|always|every time|each time|should always|जरूरी|अनिवार्य|आवश्यक|हमेशा|हर बार|बनाना जरूरी|बनाकर भेजना जरूरी|बनाना है|भेजना है|रखना है|होने चाहिए|रहने चाहिए)';
  const explicit = new RegExp('(?:' + required + ')[^\\n]{0,100}(?:buttons?|बटन)|(?:buttons?|बटन)[^\\n]{0,100}(?:' + required + ')', 'iu').test(value);
  const notOmitted = /(?:do not|don't|never)\s+(?:omit|skip|forget|leave out|exclude)[^\n]{0,35}(?:buttons?|बटन)|(?:buttons?|बटन)[^\n]{0,60}(?:must not be omitted|should not be omitted|must never be skipped|छोड़ना नहीं)/iu.test(value);
  const opening = /(?:first|initial|opening|starting|welcome|पहले|शुरुआत|शुरू|स्टार्टिंग)[^\n]{0,100}(?:buttons?|बटन)|(?:buttons?|बटन)[^\n]{0,100}(?:first|initial|opening|starting|welcome|पहले|शुरुआत|शुरू)/iu.test(value);
  const action = /(?:must|should|required|always|send|show|create|make|include|add|provide|have|contain|चाहिए|भेज|बन|दिखा|रख)[^\n]{0,80}(?:buttons?|बटन)|(?:buttons?|बटन)[^\n]{0,80}(?:must|should|required|always|send|show|create|make|include|add|provide|have|contain|चाहिए|भेज|बन|दिखा|रख)/iu.test(value);
  return explicit || notOmitted;
}
export type InstagramButtonSection = 'welcome' | 'interested' | 'final';
export function extractConfiguredInstagramButtons(prompt: unknown, section: InstagramButtonSection): InstagramInteractiveButton[] {
  const value = String(prompt || '');
  const heading = section === 'welcome' ? /(?:welcome\s+buttons|welcome\s+menu)\s*:/iu :
    section === 'interested' ? /interested\s+customer\s*:/iu : /final\s+enquiry\s*:/iu;
  const match = value.match(heading);
  if (!match || match.index === undefined) return [];
  const start = match.index + match[0].length;
  const tail = value.slice(start);
  const nextHeading = tail.search(/\n\s*(?:\d+\.\s*)?(?:interested\s+customer|final\s+enquiry|main\s+goal|important\s+rules|\d+\.\s*[\p{L}])/iu);
  const sectionText = nextHeading >= 0 ? tail.slice(0, nextHeading) : tail;
  const labels = sectionText.split(/\r?\n/u).map(line => line.trim().replace(/^\d{1,2}[.)]\s*/u, '').replace(/^[-*•]\s*/u, '').trim()).filter(line => line.length > 0 && !/^\d+\./u.test(line)).slice(0, 3);
  const aliases: Record<string, string> = {
    '📸 Instagram Automation': 'Instagram DM', '💬 WhatsApp Automation': 'WhatsApp DM',
    '📢 Other Services': 'Other Services', '🎁 View Demo': 'View Demo',
    '💰 Pricing Information': 'Pricing Info', '📞 Talk to Our Team': 'Talk to Team',
    "✅ Yes, I'm Interested": 'Yes, Interested', '❓ Ask a Question': 'Ask Question',
    '👨‍💼 Talk to Our Team': 'Talk to Team',
  };
  return normalizeInstagramButtons(labels.map((label, index) => {
    const title = aliases[label] || validTitle(label.replace(/^[^\p{L}\p{N}]+/u, ''));
    return { type: 'postback' as const, title, payload: buttonPayload(title, index) };
  }));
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
  const shortened = chars.slice(0, 20).join('');
  const boundary = shortened.lastIndexOf(' ');
  return (boundary >= 8 ? shortened.slice(0, boundary) : shortened).replace(/[\s|,;:.-]+$/u, '').trim();
}
function buttonPayload(title: string, index: number): string {
  const slug = title.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60);
  return slug || ('option_' + (index + 1));
}
export function normalizeInstagramButtons(value: unknown, preserveOwnerLabels = false): InstagramInteractiveButton[] {
  if (!Array.isArray(value)) return [];
  const result: InstagramInteractiveButton[] = [];
  const usedPayloads = new Set<string>();
  for (const item of value.slice(0, 3)) {
    if (!item || typeof item !== 'object') continue;
    const title = validTitle((item as any).title, preserveOwnerLabels);
    if (!title) continue;
    if ((item as any).type === 'postback') {
      let payload = String((item as any).payload || '').trim();
      if (payload && payload.length <= 1000) {
        const base = payload;
        let suffix = 2;
        while (usedPayloads.has(payload.toLowerCase())) payload = base.slice(0, 990) + '_' + suffix++;
        usedPayloads.add(payload.toLowerCase());
        result.push({ type: 'postback', title, payload });
      }
    } else if ((item as any).type === 'web_url') {
      const url = String((item as any).url || '').trim();
      try { if (new URL(url).protocol === 'https:' && url.length <= 2000) result.push({ type: 'web_url', title, url }); } catch {}
    }
  }
  return result;
}
export function normalizeInstagramQuickReplies(value: unknown, preserveOwnerLabels = false): InstagramQuickReply[] {
  if (!Array.isArray(value)) return [];
  const usedPayloads = new Set<string>();
  return value.slice(0, 3).map((item: any) => {
    const title = validTitle(item?.title, preserveOwnerLabels);
    let payload = String(item?.payload || item?.title || '').trim();
    if (payload) {
      const base = payload;
      let suffix = 2;
      while (usedPayloads.has(payload.toLowerCase())) payload = base.slice(0, 990) + '_' + suffix++;
      usedPayloads.add(payload.toLowerCase());
    }
    return title && payload && payload.length <= 1000 ? { title, payload } : null;
  }).filter((item): item is InstagramQuickReply => Boolean(item));
}
function menuLabel(line: string): string {
  return line.trim().replace(/^(?:\d{1,2}[.)]|[-*•])\s*/u, '').replace(/^\*\*(.*?)\*\*$/u, '$1').replace(/^["'“”](.*)["'“”]$/u, '$1').trim();
}
export function extractInstagramButtons(response: unknown, enabled: boolean): { text: string; buttons: InstagramInteractiveButton[]; quickReplies: InstagramQuickReply[] } {
  const raw = String(response || '');
  const marker = /\[\[IG_BUTTONS\]\]([\s\S]*?)\[\[\/IG_BUTTONS\]\]/iu;
  const match = raw.match(marker);
  if (!enabled) return { text: raw.replace(marker, '').trim(), buttons: [], quickReplies: [] };
  if (match) {
    const text = raw.replace(marker, '').replace(/\[\[IG_BUTTONS\]\][\s\S]*$/iu, '').replace(/\[\[\/?IG_BUTTONS\]\]/giu, '').trim();
    try {
      const parsed = JSON.parse(match[1]) || {};
      let buttons = normalizeInstagramButtons(parsed.buttons);
      let quickReplies = normalizeInstagramQuickReplies(parsed.quick_replies);
      if (Array.isArray(parsed.buttons) && parsed.buttons.length > 3) {
        quickReplies = normalizeInstagramQuickReplies(parsed.buttons);
        buttons = [];
      }
      return { text, buttons, quickReplies };
    } catch { return { text, buttons: [], quickReplies: [] }; }
  }
  const lines = raw.split(/\r?\n/);
  const candidates: string[] = [];
  const kept: string[] = [];
  for (const line of lines) {
    const item = line.trim().match(/^\[([^\]\r\n]{1,80})\]$/u);
    if (item) { if (candidates.length < 3) candidates.push(item[1].trim()); }
    else kept.push(line);
  }
  if (!candidates.length) {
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
    const separated = start < 0 || !lines[start].trim() || (start + 1 < lines.length && !lines[start + 1].trim()) || /[:?]$/.test(lines[start].trim());
    const explicitList = tail.length > 0 && tail.every(line => /^(?:\d{1,2}[.)]|[-*•])\s*/u.test(line.trim()));
    const hasMenuContext = /(?:\b(?:options?|choose|select|menu|buttons?|which|pick one|what would you like)\b|बटन|विकल्प|चुनें|चुनिए|कौन-सा|कौन-सी|क्या जानना|किस बारे में|किसमें रुचि|\b(?:kaunsa|konsa|konsi|chun|kya janna)\b)/iu.test(lines.slice(0, start + 1).join(' '));
    if (tail.length >= 2 && tail.length <= 13 && hasMenuContext && (explicitList || separated)) {
      candidates.push(...tail.slice(0, 3).map(menuLabel));
      lines.splice(start + 1);
      kept.length = 0;
      kept.push(...lines);
    }
  }
  const quickReplies = candidates.length > 3 ? normalizeInstagramQuickReplies(candidates.map((title, index) => ({ title, payload: buttonPayload(title, index) }))) : [];
  const buttons = (quickReplies.length ? [] : candidates.slice(0, 3)).map((title, index) => ({ type: 'postback' as const, title: validTitle(title), payload: buttonPayload(validTitle(title), index) })).filter(button => button.title);
  return { text: kept.join('\n').replace(/\n{3,}/g, '\n\n').trim(), buttons, quickReplies };
}
export function instagramButtonMessage(text: string, buttons: unknown, quickReplies: unknown = []): any | null {
  const safeButtons = normalizeInstagramButtons(buttons);
  const safeQuickReplies = normalizeInstagramQuickReplies(quickReplies);
  let body = String(text || '').trim();
  if (!safeButtons.length && !safeQuickReplies.length) return null;
  if (!body) body = 'कृपया नीचे दिए गए विकल्पों में से चुनें।';
  if (safeQuickReplies.length) return { text: body.slice(0, 1000), quick_replies: safeQuickReplies.map(item => ({ content_type: 'text', title: item.title, payload: item.payload })) };
  if (body.length > 640) body = body.slice(0, 637).trimEnd() + '…';
  if (body.length <= 160) {
    const title = body.slice(0, 80);
    const subtitle = body.slice(80, 160).trim();
    return { attachment: { type: 'template', payload: { template_type: 'generic', elements: [{ title, ...(subtitle ? { subtitle } : {}), buttons: safeButtons }] } } };
  }
  return { attachment: { type: 'template', payload: { template_type: 'button', text: body, buttons: safeButtons } } };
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
      const rawButtons = Array.isArray(raw.buttons) ? raw.buttons : [];
      const rawQuickReplies = Array.isArray(raw.quick_replies) ? raw.quick_replies : [];
      const buttonItems = rawButtons.map((item: any, index: number) => ({
        type: item?.type === "web_url" ? "web_url" : "postback",
        title: item?.title || item,
        ...(item?.type === "web_url" ? { url: item.url } : { payload: item?.payload || buttonPayload(String(item?.title || item), index) }),
      }));
      const safeButtons = rawButtons.length > 3 || rawQuickReplies.length
        ? []
        : normalizeInstagramButtons(buttonItems, true);
      const quickReplyItems = rawQuickReplies.length
        ? rawQuickReplies
        : (rawButtons.length > 3 ? rawButtons.map((item: any, index: number) => ({
            title: item?.title || item,
            payload: item?.payload || buttonPayload(String(item?.title || item), index),
          })) : []);
      const safeQuickReplies = normalizeInstagramQuickReplies(quickReplyItems, true);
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
  const match = raw.match(/\[\[IG_BUTTON_GROUP\]\]\s*([a-z0-9_-]{1,48})\s*\[\[\/IG_BUTTON_GROUP\]\]/iu);
  const clean = raw.replace(/\[\[IG_BUTTON_GROUP\]\][\s\S]*?\[\[\/IG_BUTTON_GROUP\]\]/giu, "").trim();
  if (!match) return { text: clean, buttons: [], quickReplies: [], groupId: "" };
  const group = groups.find(item => item.id.toLowerCase() === match[1].toLowerCase());
  if (!group) return { text: clean, buttons: [], quickReplies: [], groupId: "" };
  return {
    text: group.question || clean,
    buttons: group.buttons,
    quickReplies: group.quickReplies,
    groupId: group.id,
  };
}
