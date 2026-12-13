export type InstagramInteractiveButton =
  | { type: 'postback'; title: string; payload: string }
  | { type: 'web_url'; title: string; url: string };

export function promptAllowsInteractiveButtons(prompt: unknown): boolean {
  const value = String(prompt || '');
  if (!/(?:buttons?|बटन)/iu.test(value)) return false;
  return !/(?:\b(?:do not|don't|never|no)\b|मत|नहीं|(?:^|\s)ना(?=\s|$))[^\n]{0,45}(?:buttons?|बटन)|(?:buttons?|बटन)[^\n]{0,45}(?:\b(?:do not|don't|never|disabled|not allowed)\b|मत|नहीं|(?:^|\s)ना(?=\s|$))/iu.test(value);
}

export function promptDisablesInteractiveButtons(prompt: unknown): boolean {
  // Rules against fake text labels are not a prohibition on real Instagram buttons.
  const value = String(prompt || '')
    .replace(/text में button का नाम लिखकर उसे clickable मत बताओ[।.!]?/giu, '')
    .replace(/यदि interactive buttons काम नहीं कर रहे हों तो उन्हें text में नकली buttons की तरह मत दिखाओ[।.!]?/giu, '')
    .replace(/(?:do not|don't|never)\\s+(?:show|display|print|present)\\s+(?:fake|decorative|plain[- ]text|text-only)\\s+buttons?[^\\n]*/giu, '')
    .replace(/(?:do not|don't|never)\\s+(?:omit|skip|forget|leave out|exclude)[^\\n]{0,35}(buttons?|बटन)/giu, '$1');
  return /(?:\\b(?:do not|don't|never|no|disable|disabled|avoid)\\b|मत|नहीं|बंद रखें|इस्तेमाल न करें)[^\\n]{0,60}(?:buttons?|बटन)|(?:buttons?|बटन)[^\\n]{0,60}(?:\\b(?:do not|don't|never|disabled|not allowed|avoid)\\b|मत|नहीं|बंद रखें|इस्तेमाल न करें)/iu.test(value);
}
/** Detect explicit business-prompt requirements, not ordinary optional button suggestions. */
/** Detect explicit business-prompt requirements, not ordinary optional button suggestions. */
export function promptRequiresInteractiveButtons(prompt: unknown): boolean {
  const value = String(prompt || '');
  if (promptDisablesInteractiveButtons(value)) return false;
  const required = '(?:must|mandatory|required|compulsory|always|every time|each time|should always|जरूरी|अनिवार्य|आवश्यक|हमेशा|हर बार|बनाना जरूरी|बनाकर भेजना जरूरी|बनाना है|भेजना है|रखना है|होने चाहिए|रहने चाहिए)';
  const explicit = new RegExp('(?:' + required + ')[^\\n]{0,100}(?:buttons?|बटन)|(?:buttons?|बटन)[^\\n]{0,100}(?:' + required + ')', 'iu').test(value);
  const notOmitted = /(?:do not|don't|never)\s+(?:omit|skip|forget|leave out|exclude)[^\n]{0,35}(?:buttons?|बटन)|(?:buttons?|बटन)[^\n]{0,60}(?:must not be omitted|should not be omitted|must never be skipped|छोड़ना नहीं)/iu.test(value);
  const opening = /(?:first|initial|opening|starting|welcome|पहले|शुरुआत|शुरू|स्टार्टिंग)[^\n]{0,100}(?:buttons?|बटन)|(?:buttons?|बटन)[^\n]{0,100}(?:first|initial|opening|starting|welcome|पहले|शुरुआत|शुरू|स्टार्टिंग)/iu.test(value);
  const action = /(?:must|should|required|always|send|show|create|make|include|add|provide|have|contain|चाहिए|भेज|बन|दिखा|रख)[^\n]{0,80}(?:buttons?|बटन)|(?:buttons?|बटन)[^\n]{0,80}(?:must|should|required|always|send|show|create|make|include|add|provide|have|contain|चाहिए|भेज|बन|दिखा|रख)/iu.test(value);
  const configuredMenu = /(?:welcome\\s+buttons|interested\\s+customer|final\\s+enquiry)\\s*:/iu.test(value);
  return explicit || notOmitted || (opening && action) || configuredMenu;
}

export type InstagramButtonSection = 'welcome' | 'interested' | 'final';

export function extractConfiguredInstagramButtons(prompt: unknown, section: InstagramButtonSection): InstagramInteractiveButton[] {
  const value = String(prompt || '');
  const heading = section === 'welcome'
    ? /(?:welcome\\s+buttons|welcome\\s+menu)\\s*:/iu
    : section === 'interested'
      ? /interested\\s+customer\\s*:/iu
      : /final\\s+enquiry\\s*:/iu;
  const match = value.match(heading);
  if (!match || match.index === undefined) return [];
  const start = match.index + match[0].length;
  const tail = value.slice(start);
  const nextHeading = tail.search(/\\n\\s*(?:\\d+\\.\\s*)?(?:interested\\s+customer|final\\s+enquiry|main\\s+goal|important\\s+rules|\\d+\\.\\s*[\\p{L}])/iu);
  const sectionText = nextHeading >= 0 ? tail.slice(0, nextHeading) : tail;
  const labels = sectionText.split(/\\r?\\n/u).map(line =>
    line.trim().replace(/^\\d{1,2}[.)]\\s*/u, '').replace(/^[-*•]\\s*/u, '').trim()
  ).filter(line => line.length > 0 && !/^\\d+\\./u.test(line)).slice(0, 3);
  const aliases: Record<string, string> = {
    '📸 Instagram Automation': 'Instagram DM',
    '💬 WhatsApp Automation': 'WhatsApp DM',
    '📢 Other Services': 'Other Services',
    '🎁 View Demo': 'View Demo',
    '💰 Pricing Information': 'Pricing Info',
    '📞 Talk to Our Team': 'Talk to Team',
    "✅ Yes, I'm Interested": 'Yes, Interested',
    '❓ Ask a Question': 'Ask Question',
    '👨‍💼 Talk to Our Team': 'Talk to Team',
  };
  return normalizeInstagramButtons(labels.map((label, index) => {
    const title = aliases[label] || validTitle(label.replace(/^[^\\p{L}\\p{N}]+/u, ''));
    return { type: 'postback' as const, title, payload: buttonPayload(title, index) };
  }));
}

export function customerRequestsInstagramButtons(message: unknown): boolean {
  const value = String(message || '');
  return /(?:\b(?:send|show|make|create|give|reply|provide)\b[\s\S]{0,45}\b(?:buttons?|clickable options?)\b|\b(?:as|in)\s+(?:a\s+)?buttons?\b|\bbutton\b[\s\S]{0,35}\b(?:bana(?:o|na|kar)?|bhej(?:o|na)?|dikha(?:o)?|chahiye|do)\b|\b(?:bana(?:o|na|kar)?|bhej(?:o|na)?|dikha(?:o)?)\b[\s\S]{0,35}\bbuttons?\b|\bbuttons?\b[\s\S]{0,35}\b(?:bana|bhej|dikha|chahiye|do)\b|\bbutton\s+(?:ke|ki|mein|roop)\b|मुझे?\s*बटन|बटन[\s\S]{0,30}(?:भेज|बना|दिखा|चाहिए)|(?:बटन के रूप में|बटन की तरह))/iu.test(value);
}

function validTitle(value: unknown): string {
  let title = String(value || '').trim().replace(/\s+/g, ' ').replace(/^\[|\]$/g, '');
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
  for (const [pattern, replacement] of shortcuts) {
    if (pattern.test(title)) { title = replacement; break; }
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

export function normalizeInstagramButtons(value: unknown): InstagramInteractiveButton[] {
  if (!Array.isArray(value)) return [];
  const result: InstagramInteractiveButton[] = [];
  for (const item of value.slice(0, 3)) {
    if (!item || typeof item !== 'object') continue;
    const title = validTitle((item as any).title);
    if (!title) continue;
    if ((item as any).type === 'postback') {
      const payload = String((item as any).payload || '').trim();
      if (!payload || payload.length > 1000) continue;
      result.push({ type: 'postback', title, payload });
    } else if ((item as any).type === 'web_url') {
      const url = String((item as any).url || '').trim();
      try {
        const parsed = new URL(url);
        if (parsed.protocol !== 'https:' || url.length > 2000) continue;
      } catch { continue; }
      result.push({ type: 'web_url', title, url });
    }
  }
  return result;
}

function menuLabel(line: string): string {
  return line.trim()
    .replace(/^(?:\d{1,2}[.)]|[-*•])\s*/u, '')
    .replace(/^\*\*(.*?)\*\*$/u, '$1')
    .replace(/^["'“”](.*)["'“”]$/u, '$1')
    .trim();
}

export function extractInstagramButtons(response: unknown, enabled: boolean): { text: string; buttons: InstagramInteractiveButton[] } {
  const raw = String(response || '');
  const marker = /\[\[IG_BUTTONS\]\]([\s\S]*?)\[\[\/IG_BUTTONS\]\]/iu;
  const match = raw.match(marker);
  if (!enabled) return { text: raw.replace(marker, '').trim(), buttons: [] };
  if (match) {
    const text = raw.replace(marker, '').replace(/\[\[IG_BUTTONS\]\][\s\S]*$/iu, '').replace(/\[\[\/?IG_BUTTONS\]\]/giu, '').trim();
    try { return { text, buttons: normalizeInstagramButtons(JSON.parse(match[1])?.buttons) }; }
    catch { return { text, buttons: [] }; }
  }

  const lines = raw.split(/\r?\n/);
  const candidates: string[] = [];
  const kept: string[] = [];
  for (const line of lines) {
    const item = line.trim().match(/^\[([^\]\r\n]{1,80})\]$/u);
    if (item) {
      if (candidates.length < 3) candidates.push(item[1].trim());
    } else kept.push(line);
  }

  // Recover short option lists even when the model ignores the JSON marker.
  // Accept up to 12 choices, then expose only the best three Instagram can show.
  if (!candidates.length) {
    let end = lines.length - 1;
    while (end >= 0 && !lines[end].trim()) end--;
    let start = end;
    while (start >= 0 && end - start < 12) {
      if (!lines[start].trim()) { start--; continue; }
      const label = menuLabel(lines[start]);
      const hasListPrefix = /^(?:\d{1,2}[.)]|[-*•])\s*/u.test(lines[start].trim());
      const isLabel = !!label && Array.from(label).length <= 120 &&
        !/[.!;:]$/.test(label) && !/^\[\[/.test(label) &&
        (hasListPrefix || Array.from(label).length <= 80);
      if (!isLabel) break;
      start--;
    }
    const tail = lines.slice(start + 1, end + 1).filter(line => line.trim());
    const separatedFromReply = start < 0 || !lines[start].trim() || /[:?]$/.test(lines[start].trim());
    const isExplicitList = tail.length > 0 && tail.every(line =>
      /^(?:\d{1,2}[.)]|[-*•])\s*/u.test(line.trim())
    );
    if (tail.length >= 2 && tail.length <= 12 && (separatedFromReply || isExplicitList)) {
      candidates.push(...tail.slice(0, 3).map(menuLabel));
      lines.splice(start + 1);
      kept.length = 0;
      kept.push(...lines);
    }
  }

  const buttons = candidates.slice(0, 3).map((title, index) => ({
    type: 'postback' as const,
    title: validTitle(title),
    payload: buttonPayload(validTitle(title), index),
  })).filter(button => button.title);
  return { text: kept.join('\n').replace(/\n{3,}/g, '\n\n').trim(), buttons };
}

export function instagramButtonMessage(text: string, buttons: unknown): any | null {
  const safeButtons = normalizeInstagramButtons(buttons);
  let body = String(text || '').trim();
  if (!safeButtons.length) return null;
  // A button-only AI response is still a valid interactive message.
  if (!body) body = 'कृपया नीचे दिए गए विकल्पों में से चुनें।';
  if (body.length > 640) body = body.slice(0, 637).trimEnd() + '…';

  if (body.length <= 160) {
    const title = body.slice(0, 80);
    const subtitle = body.slice(80, 160).trim();
    return {
      attachment: {
        type: 'template',
        payload: {
          template_type: 'generic',
          elements: [{
            title,
            ...(subtitle ? { subtitle } : {}),
            buttons: safeButtons,
          }],
        },
      },
    };
  }

  return { attachment: { type: 'template', payload: { template_type: 'button', text: body, buttons: safeButtons } } };
}
