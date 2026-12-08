import test from "node:test";
import assert from "node:assert/strict";
import { prepareInstagramImageForVision } from "../supabase/functions/instagram-live-webhook/imageVision.ts";

const jpeg = new Uint8Array([0xff,0xd8,0xff,0xe0,0x00,0x10,0x4a,0x46,0x49,0x46]);
const imageResponse = (bytes = jpeg, headers: Record<string,string> = {}) =>
  new Response(bytes, { status: 200, headers: { "content-type": "image/jpeg", ...headers } });

test("inlines verified image bytes from Meta CDN", async () => {
  const result = await prepareInstagramImageForVision("https://lookaside.fbsbx.com/image.jpg", async () => imageResponse());
  assert.equal(result.reason, "ok");
  assert.ok((result.dataUrl || "").startsWith("data:image/jpeg;base64,"));
  assert.equal(result.bytes, jpeg.length);
});

test("downloads approved CDN redirects and validates every redirect host", async () => {
  const urls: string[] = [];
  const fetcher: typeof fetch = async (input) => {
    const url = String(input); urls.push(url);
    return urls.length === 1
      ? new Response(null, { status: 302, headers: { location: "https://scontent.cdninstagram.com/photo.jpg" } })
      : imageResponse();
  };
  const result = await prepareInstagramImageForVision("https://lookaside.fbsbx.com/image.jpg", fetcher);
  assert.equal(result.reason, "ok");
  assert.equal(result.redirects, 1);
  assert.equal(urls.length, 2);

  const unsafe = await prepareInstagramImageForVision("https://lookaside.fbsbx.com/image.jpg", async () =>
    new Response(null, { status: 302, headers: { location: "https://127.0.0.1/private" } }));
  assert.equal(unsafe.reason, "unsafe_redirect");
});

test("rejects untrusted URLs without making a request", async () => {
  let called = false;
  const result = await prepareInstagramImageForVision("https://example.com/photo.jpg", async () => {
    called = true; return imageResponse();
  });
  assert.equal(result.reason, "untrusted_host");
  assert.equal(called, false);
});

test("rejects non-image MIME types and spoofed image bytes", async () => {
  const wrongMime = await prepareInstagramImageForVision("https://lookaside.fbsbx.com/a", async () =>
    new Response("not an image", { headers: { "content-type": "text/html" } }));
  assert.equal(wrongMime.reason, "unsupported_mime");
  const spoofed = await prepareInstagramImageForVision("https://lookaside.fbsbx.com/a", async () =>
    imageResponse(new TextEncoder().encode("not really jpeg")));
  assert.equal(spoofed.reason, "invalid_image_bytes");
});

test("rejects oversized payloads even when content-length is missing", async () => {
  const big = new Uint8Array(1_800_001); big.set([0xff,0xd8,0xff]);
  const result = await prepareInstagramImageForVision("https://lookaside.fbsbx.com/a", async () =>
    imageResponse(big));
  assert.equal(result.reason, "empty_or_oversized");
});

test("rejects redirects without a location and excessive redirect chains", async () => {
  const missing = await prepareInstagramImageForVision("https://lookaside.fbsbx.com/a", async () =>
    new Response(null, { status: 302 }));
  assert.equal(missing.reason, "redirect_without_location");
  let count = 0;
  const tooMany = await prepareInstagramImageForVision("https://lookaside.fbsbx.com/a", async (input) => {
    count++;
    return new Response(null, { status: 302, headers: { location: String(input) + "?r=" + count } });
  });
  assert.equal(tooMany.reason, "too_many_redirects");
  assert.equal(count, 5);
});
