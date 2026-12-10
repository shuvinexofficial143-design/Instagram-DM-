export type InstagramInteractiveButton =
  | { type: 'postback'; title: string; payload: string }
  | { type: 'web_url'; title: string; url: string };

export function promptAllowsInteractiveButtons(prompt: unknown): boolean {
  const value = String(prompt || '');
  if (!/(?:buttons?|बटन)/iu.test(value)) return false;
  return !/(?:\b(?:do not|don't|never|no)\b|मत|नहीं|(?:^|\s)ना(?=\s|$))[^\n]{0,45}(?:buttons?|बटन)|(?:buttons?|बटन)[^\n]{0,45}(?:\b(?:do not|don't|never|disabled|not allowed)\b|मत|नहीं|(?:^|\s)ना(?=\s|$))/iu.test(value);
}

export function promptDisablesInteractiveButtons(prompt: unknown): boolean {
  const value = String(prompt || '');
  return /(?:\b(?:do not|don't|never|no|disable|disabled|avoid)\b|मत|नहीं|बंद रखें|इस्तेमाल न करें)[^\n]{0,60}(?:buttons?|बटन)|(?:buttons?|बटन)[^\n]{0,60}(?:\b(?:do not|don't|never|disabled|not allowed|avoid)\b|मत|नहीं|बंद रखें|इस्तेमाल न करें)/iu.test(value);
}

export function customerRequestsInstagramButtons(message: unknown): boolean {
  const value = String(message || '');
  return /(?:\b(?:send|show|make|create|give|reply|provide)\b[\s\S]{0,45}\b(?:buttons?|clickable options?)\b|\b(?:as|in)\s+(?:a\s+)?buttons?\b|\bbutton\b[\s\S]{0,35}\b(?:bana(?:o|na|kar)?|bhej(?:o|na)?|dikha(?:o)?|chahiye|do)\b|\b(?:bana(?:o|na|kar)?|bhej(?:o|na)?|dikha(?:o)?)\b[\s\S]{0,35}\bbuttons?\b|\bbuttons?\b[\s\S]{0,35}\b(?:bana|bhej|dikha|chahiye|do)\b|\bbutton\s+(?:ke|ki|mein|roop)\b|मुझे?\s*बटन|बटन[\s\S]{0,30}(?:भेज|बना|दिखा|चाहिए)|(?:बटन के रूप में|बटन की तरह))/iu.test(value);
}

function validTitle(value: unknown): string {
  const title = String(value || '').trim().replace(/\s+/g, ' ');
  return Array.from(title).slice(0, 20).join('');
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
      // Instagram supports at most three buttons. Drop any extra bracket-only
      // labels instead of leaking fake, non-clickable button text to the customer.
    } else kept.push(line);
  }

  // Some model responses ignore the machine-readable marker and emit a menu as
  // plain, short lines (often separated by blank lines). Recover only a trailing
  // group of 2-3 compact label-like lines; never scan or convert prose mid-reply.
  if (!candidates.length) {
    let end = lines.length - 1;
    while (end >= 0 && !lines[end].trim()) end--;
    let start = end;
    const isLabel = (line: string) => {
      const value = line.trim();
      return !!value && Array.from(value).length <= 20 &&
        !/^(?:[-*•]|\d+[.)])\s/u.test(value) &&
        !/[.!?;:]$/.test(value) && !/^\[\[/.test(value);
    };
    while (start >= 0 && end - start < 8) {
      if (!lines[start].trim()) { start--; continue; }
      if (!isLabel(lines[start])) break;
      start--;
    }
    const tail = lines.slice(start + 1, end + 1).filter(line => line.trim());
    if (tail.length >= 2 && tail.length <= 3) {
      candidates.push(...tail.map(line => line.trim()));
      lines.splice(start + 1);
      kept.length = 0;
      kept.push(...lines);
    }
  }

  const buttons = candidates.map((title, index) => ({ type: 'postback' as const, title: validTitle(title), payload: buttonPayload(validTitle(title), index) })).filter(button => button.title);
  return { text: kept.join('\n').replace(/\n{3,}/g, '\n\n').trim(), buttons };
}

export function instagramButtonMessage(text: string, buttons: unknown): any | null {
  const safeButtons = normalizeInstagramButtons(buttons);
  const body = String(text || '').trim();
  if (!safeButtons.length || !body || body.length > 640) return null;

  // A single Generic Template card gives Instagram a structured card surface
  // around the copy and its actions. Keep the complete copy within Meta's
  // title/subtitle limits; retain the Button Template for longer replies.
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