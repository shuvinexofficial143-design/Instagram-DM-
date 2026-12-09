export type InstagramInteractiveButton =
  | { type: 'postback'; title: string; payload: string }
  | { type: 'web_url'; title: string; url: string };

export function promptAllowsInteractiveButtons(prompt: unknown): boolean {
  const value = String(prompt || '');
  if (!/(?:buttons?|बटन)/iu.test(value)) return false;
  return !/(?:\b(?:do not|don't|never|no)\b|मत|नहीं|(?:^|\s)ना(?=\s|$))[^\n]{0,45}(?:buttons?|बटन)|(?:buttons?|बटन)[^\n]{0,45}(?:\b(?:do not|don't|never|disabled|not allowed)\b|मत|नहीं|(?:^|\s)ना(?=\s|$))/iu.test(value);
}

function validTitle(value: unknown): string {
  const title = String(value || '').trim().replace(/\s+/g, ' ');
  return title.length > 0 && title.length <= 20 ? title : '';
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

export function extractInstagramButtons(
  response: unknown,
  enabled: boolean
): { text: string; buttons: InstagramInteractiveButton[] } {
  const raw = String(response || '');
  const marker = /\[\[IG_BUTTONS\]\]([\s\S]*?)\[\[\/IG_BUTTONS\]\]/iu;
  const match = raw.match(marker);
  const text = raw.replace(marker, '').replace(/\[\[IG_BUTTONS\]\][\s\S]*$/iu, '').replace(/\[\[\/?IG_BUTTONS\]\]/giu, '').trim();
  if (!enabled || !match) return { text, buttons: [] };
  try {
    const parsed = JSON.parse(match[1]);
    return { text, buttons: normalizeInstagramButtons(parsed?.buttons) };
  } catch {
    return { text, buttons: [] };
  }
}

export function instagramButtonMessage(text: string, buttons: unknown): any | null {
  const safeButtons = normalizeInstagramButtons(buttons);
  const body = String(text || '').trim();
  if (!safeButtons.length || !body || body.length > 640) return null;
  return {
    attachment: {
      type: 'template',
      payload: { template_type: 'button', text: body, buttons: safeButtons },
    },
  };
}
