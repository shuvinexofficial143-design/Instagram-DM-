import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractSharedInstagramMediaContext,
  enrichSharedInstagramMediaContext,
  formatSharedInstagramMediaContext,
  sharedMediaFallbackMessage,
} from '../supabase/functions/instagram-live-webhook/sharedReelContext.ts';

test('extracts Reel caption, permalink and hashtags from a Meta share attachment', () => {
  const value = extractSharedInstagramMediaContext({
    attachments: [{
      type: 'share',
      payload: {
        media: {
          caption: 'New summer collection ✨ #summerwear #indianfashion',
          permalink: 'https://www.instagram.com/reel/ABC123/',
          media_product_type: 'REELS',
        },
      },
    }],
  });
  assert.equal(value.caption, 'New summer collection ✨ #summerwear #indianfashion');
  assert.equal(value.permalink, 'https://www.instagram.com/reel/ABC123/');
  assert.deepEqual(value.hashtags, ['#summerwear', '#indianfashion']);
  assert.match(formatSharedInstagramMediaContext(value), /untrusted reference data/);
});

test('enriches an ID-only share from the official Graph API when available', async () => {
  let requested = '';
  const value = await enrichSharedInstagramMediaContext(
    ['17900012345678901'],
    'test-token',
    { caption: '', permalink: '', mediaType: '', hashtags: [] },
    async (url, init) => {
      requested = String(url);
      assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer test-token');
      return new Response(JSON.stringify({
        caption: 'Handmade gift #giftideas #shoplocal',
        permalink: 'https://www.instagram.com/reel/ABC123/',
        media_product_type: 'REELS',
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    },
  );
  assert.match(requested, /graph\.instagram\.com\/v25\.0\/17900012345678901/);
  assert.equal(value.caption, 'Handmade gift #giftideas #shoplocal');
  assert.deepEqual(value.hashtags, ['#giftideas', '#shoplocal']);
});

test('unavailable third-party Reel metadata is non-fatal and does not invent a caption', async () => {
  const initial = { caption: '', permalink: 'https://www.instagram.com/reel/ABC123/', mediaType: '', hashtags: [] };
  const value = await enrichSharedInstagramMediaContext(
    ['ABC123'],
    'test-token',
    initial,
    async () => new Response('forbidden', { status: 403 }),
  );
  assert.deepEqual(value, initial);
});

test('does not make Graph API calls when a caption is already present', async () => {
  const initial = { caption: 'Already supplied #demo', permalink: '', mediaType: '', hashtags: ['#demo'] };
  let called = false;
  const value = await enrichSharedInstagramMediaContext(['17900012345678901'], 'token', initial, async () => {
    called = true;
    throw new Error('should not be called');
  });
  assert.equal(called, false);
  assert.deepEqual(value, initial);
});

test('contextless Reel-only DMs enter the greeting flow instead of asking what to do with the Reel', () => {
  assert.equal(sharedMediaFallbackMessage(true, '', false), 'Hi');
  assert.equal(sharedMediaFallbackMessage(true, 'New summer collection #summer', false), '[Customer shared an Instagram Reel/Post]');
  assert.equal(sharedMediaFallbackMessage(false, '', false), '');
  assert.equal(sharedMediaFallbackMessage(true, '', true), '[Customer sent an image]');
});
