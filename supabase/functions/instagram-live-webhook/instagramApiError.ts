export type InstagramApiErrorDetails = {
  message: string;
  code: number | null;
  subcode: number | null;
  type: string;
  requiresReconnect: boolean;
};

/**
 * Convert Meta's invalid-token response into an actionable message.
 * Error 190 includes revoked/expired sessions; Meta does not allow an
 * application to refresh a token after the user session was invalidated.
 */
export function classifyInstagramApiError(payload: any, status: number): InstagramApiErrorDetails {
  const error = payload?.error && typeof payload.error === "object" ? payload.error : {};
  const codeValue = Number(error.code);
  const subcodeValue = Number(error.error_subcode);
  const code = Number.isFinite(codeValue) && codeValue > 0 ? codeValue : null;
  const subcode = Number.isFinite(subcodeValue) && subcodeValue > 0 ? subcodeValue : null;
  const type = String(error.type || "");
  const original = String(error.message || `Instagram API HTTP ${status}`);
  const invalidToken = code === 190 ||
    (type === "OAuthException" && /access token|session.*invalid|invalidated|expired/i.test(original));

  if (invalidToken) {
    return {
      message: "Instagram connection expired or was revoked by Meta. Open Settings > Instagram accounts, tap Reconnect for this account, complete Instagram authorization, then retry the reply. Meta has invalidated the old token, so it cannot be repaired automatically.",
      code,
      subcode,
      type,
      requiresReconnect: true,
    };
  }

  return { message: original, code, subcode, type, requiresReconnect: false };
}
