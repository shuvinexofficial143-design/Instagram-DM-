const MAX_IMAGE_BYTES = 1_800_000;
const MAX_REDIRECTS = 4;
const ALLOWED_HOST = (hostname: string) => {
  const host = hostname.toLowerCase().replace(/\\.$/, "");
  return host === "lookaside.fbsbx.com" ||
    host === "fbsbx.com" || host.endsWith(".fbsbx.com") ||
    host === "fbcdn.net" || host.endsWith(".fbcdn.net") ||
    host === "cdninstagram.com" || host.endsWith(".cdninstagram.com");
};

function validImageBytes(bytes: Uint8Array, mime: string): boolean {
  if (mime === "image/jpeg") return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (mime === "image/png") return bytes.length >= 8 && [0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a].every((v,i)=>bytes[i]===v);
  if (mime === "image/webp") return bytes.length >= 12 &&
    String.fromCharCode(...bytes.subarray(0,4)) === "RIFF" &&
    String.fromCharCode(...bytes.subarray(8,12)) === "WEBP";
  return false;
}

async function readBoundedBody(response: Response): Promise<Uint8Array | null> {
  const declared = Number(response.headers.get("content-length") || 0);
  if (Number.isFinite(declared) && declared > MAX_IMAGE_BYTES) return null;
  if (!response.body) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    return bytes.length > 0 && bytes.length <= MAX_IMAGE_BYTES ? bytes : null;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_IMAGE_BYTES) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (!total) return null;
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}

/**
 * Download a Meta-hosted Instagram attachment and inline its bytes for OpenAI.
 * Fail closed: never hand an unverified/expiring customer URL to the model.
 * Only Meta's Instagram CDN hosts and HTTPS redirects are permitted.
 */
export async function prepareInstagramImageForVision(
  raw: string,
  fetcher: typeof fetch = fetch,
  timeoutMs = 7000,
): Promise<{ dataUrl: string | null; reason: string; bytes: number; redirects: number }> {
  const failed = (reason: string, redirects = 0) => ({ dataUrl: null, reason, bytes: 0, redirects });
  let target: URL;
  try { target = new URL(String(raw || "")); } catch { return failed("invalid_url"); }
  const validTarget = (url: URL) =>
    url.protocol === "https:" && ALLOWED_HOST(url.hostname) &&
    !url.username && !url.password && (!url.port || url.port === "443");
  if (!validTarget(target)) return failed("untrusted_host");

  const signal = AbortSignal.timeout(timeoutMs);
  let response: Response | null = null;
  let redirects = 0;
  try {
    while (true) {
      if (!validTarget(target)) return failed("unsafe_redirect", redirects);
      response = await fetcher(target.href, {
        redirect: "manual",
        signal,
        headers: { Accept: "image/jpeg,image/png,image/webp" },
      });
      if (response.status < 300 || response.status >= 400 || response.status === 304) break;
      if (redirects >= MAX_REDIRECTS) return failed("too_many_redirects", redirects);
      const location = response.headers.get("location");
      if (!location) return failed("redirect_without_location", redirects);
      try { target = new URL(location, target); } catch { return failed("invalid_redirect", redirects); }
      redirects += 1;
    }
    if (!response?.ok) return failed("http_error", redirects);
    const mime = String(response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (!["image/jpeg", "image/png", "image/webp"].includes(mime)) return failed("unsupported_mime", redirects);
    const bytes = await readBoundedBody(response);
    if (!bytes) return failed("empty_or_oversized", redirects);
    if (!validImageBytes(bytes, mime)) return failed("invalid_image_bytes", redirects);
    let binary = "";
    for (let offset = 0; offset < bytes.length; offset += 8192) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
    }
    const dataUrl = "data:" + mime + ";base64," + btoa(binary);
    if (dataUrl.length > 2_800_000) return failed("encoded_image_too_large", redirects);
    return { dataUrl, reason: "ok", bytes: bytes.length, redirects };
  } catch (error: any) {
    return failed(error?.name === "TimeoutError" || error?.name === "AbortError" ? "timeout" : "fetch_failed", redirects);
  }
}
