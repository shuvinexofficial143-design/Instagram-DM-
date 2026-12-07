import assert from "node:assert/strict";
import test from "node:test";
import { classifyInstagramApiError } from "../src/lib/instagramApiError.ts";

test("Meta code 190 returns an actionable reconnect message", () => {
  const result = classifyInstagramApiError({
    error: {
      message: "Error validating access token: The session has been invalidated because the user changed their password.",
      type: "OAuthException",
      code: 190,
      error_subcode: 460,
    },
  }, 400);

  assert.equal(result.requiresReconnect, true);
  assert.equal(result.code, 190);
  assert.equal(result.subcode, 460);
  assert.match(result.message, /Settings > Instagram accounts/);
  assert.match(result.message, /Reconnect/);
  assert.doesNotMatch(result.message, /changed their password/);
});

test("expired OAuth tokens also require reconnect", () => {
  const result = classifyInstagramApiError({
    error: { message: "The access token has expired", type: "OAuthException", code: 190, error_subcode: 463 },
  }, 400);
  assert.equal(result.requiresReconnect, true);
});

test("permission errors are not mislabeled as expired tokens", () => {
  const result = classifyInstagramApiError({
    error: { message: "Permissions error", type: "OAuthException", code: 10 },
  }, 400);
  assert.equal(result.requiresReconnect, false);
  assert.equal(result.message, "Permissions error");
});

test("non-Graph errors retain their original message", () => {
  const result = classifyInstagramApiError({ error: { message: "Temporary failure", code: 2 } }, 503);
  assert.equal(result.requiresReconnect, false);
  assert.equal(result.message, "Temporary failure");
});
