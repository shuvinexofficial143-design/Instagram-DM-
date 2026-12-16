import { randomUUID } from 'node:crypto';
import { authenticatedUser, authenticatedWorkspace, cleanEnvironment, normalizeAppUrl, UpstreamError, upstreamFetch, SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from '../../src/server/supabaseConfig.js';
import { createInstagramOAuthState, type InstagramReconnectTarget } from '../../src/server/instagramOAuthState.js';
import { isConfiguredAdmin, synchronizeAdminPolicy } from '../../src/server/adminPolicy.js';

const LEGACY_PROD_HOST = 'autoreplys.vercel.app';
const DEFAULT_PROD_ORIGIN = 'https://autoreplyio.vercel.app';
const PROD_ORIGIN = (() => {
  const configured = normalizeAppUrl(process.env.APP_URL || DEFAULT_PROD_ORIGIN);
  return new URL(configured).hostname.toLowerCase() === LEGACY_PROD_HOST ? DEFAULT_PROD_ORIGIN : configured;
})();
const PROD_HOST = new URL(PROD_ORIGIN).host.toLowerCase();
const GUEST_COOKIE = 'autoreply_guest_workspace';

function cleanEnv(name: string): string {
  return cleanEnvironment(process.env[name]);
}

function getRedirectUri(req: any): string {
  const configured = cleanEnv('REDIRECT_URI');
  const host = String(req?.headers?.host || '').trim().toLowerCase();
  const proto = String(req?.headers?.['x-forwarded-proto'] || 'https').split(',')[0].trim();

  if (host === PROD_HOST || host === LEGACY_PROD_HOST) {
    return `${PROD_ORIGIN}/api/auth/instagram/callback`;
  }

  if (configured && !configured.includes('localhost')) {
    const normalized = normalizeAppUrl(configured);
    return new URL(normalized).hostname.toLowerCase() === LEGACY_PROD_HOST
      ? `${PROD_ORIGIN}/api/auth/instagram/callback`
      : normalized;
  }

  if (host) {
    return `${proto}://${host}/api/auth/instagram/callback`;
  }

  return `${PROD_ORIGIN}/api/auth/instagram/callback`;
}

function getCookie(req: any, name: string): string {
  const raw = String(req?.headers?.cookie || '');
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    if (key !== name) continue;
    const value = part.slice(idx + 1).trim();
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }
  return '';
}

function isWorkspaceId(value: string): boolean {
  return /^guest_[a-f0-9-]{16,}$/i.test(value) ||
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function getOrCreateWorkspaceId(req: any, res: any): string {
  const existing = getCookie(req, GUEST_COOKIE);
  if (isWorkspaceId(existing)) return existing;

  const workspaceId = `guest_${randomUUID()}`;
  const proto = String(req?.headers?.['x-forwarded-proto'] || 'https').split(',')[0].trim();
  const secure = proto === 'https' ? '; Secure' : '';

  res.setHeader(
    'Set-Cookie',
    `${GUEST_COOKIE}=${encodeURIComponent(workspaceId)}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax${secure}`
  );

  return workspaceId;
}

export default async function handler(req: any, res: any) {
  try {
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET');
      return res.status(405).json({
        ok: false,
        code: 'METHOD_NOT_ALLOWED',
        error: 'Method Not Allowed',
      });
    }

    const appId = cleanEnv('INSTAGRAM_APP_ID');
    const appSecret = cleanEnv('INSTAGRAM_APP_SECRET');
    const stateSecret = cleanEnv('AUTH_SESSION_SECRET') || appSecret;

    if (!appId) {
      return res.status(503).json({
        ok: false,
        code: 'INSTAGRAM_APP_ID_MISSING',
        error: 'INSTAGRAM_APP_ID is missing in Vercel Environment Variables.',
      });
    }

    if (!appSecret) {
      return res.status(503).json({
        ok: false,
        code: 'INSTAGRAM_APP_SECRET_MISSING',
        error: 'INSTAGRAM_APP_SECRET is missing in Vercel Environment Variables.',
      });
    }

    if (!stateSecret) {
      return res.status(503).json({
        ok: false,
        code: 'OAUTH_STATE_SECRET_MISSING',
        error: 'AUTH_SESSION_SECRET is missing in Vercel Environment Variables.',
      });
    }

    // Signed-in users are bound to their Supabase UID, so each Google account
    // gets its own Instagram account/tokens. Guest cookie remains only as legacy fallback.
    const verifiedUser = await authenticatedUser(req);
    const authenticatedUid = verifiedUser?.id || "";
    if (req.headers?.authorization && !authenticatedUid) {
      return res.status(401).json({ ok: false, code: "SESSION_EXPIRED", error: "Your login session expired. Sign in again before connecting Instagram." });
    }
    if (isConfiguredAdmin(verifiedUser)) await synchronizeAdminPolicy();
    const intent = String(req.query?.intent || 'connect');
    if (!['connect','add','reconnect'].includes(intent)) {
      return res.status(400).json({ok:false,code:'INVALID_CONNECTION_INTENT',error:'Choose Connect Instagram or Reconnect for a saved account.'});
    }
    let workspaceId = authenticatedUid || getOrCreateWorkspaceId(req,res);
    // A generic Connect must never inherit a disconnected account's cookie or
    // workspace. Registration reuses the owner's existing account if chosen.
    if (authenticatedUid && intent !== 'reconnect') workspaceId = randomUUID();
    else if (authenticatedUid && (req.headers?.['x-autoreply-workspace'] || String(req.headers?.cookie || '').includes('autoreply_active_workspace=')))
      workspaceId = (await authenticatedWorkspace(req))?.id || authenticatedUid;

    // Reconnect is restricted to an account still linked to this login.
    let target: InstagramReconnectTarget | undefined;
    if (authenticatedUid && intent === 'reconnect') {
      const response = await upstreamFetch(`${SUPABASE_URL}/rest/v1/autoreply_instagram_memberships?workspace_id=eq.${encodeURIComponent(workspaceId)}&owner_user_id=eq.${encodeURIComponent(authenticatedUid)}&connection_archived=eq.false&select=ig_user_id,profile`, {
        headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: String(req.headers.authorization) },
      }, 'Instagram reconnect identity');
      if (!response.ok) throw new UpstreamError('Instagram reconnect identity');
      const rows = await response.json();
      if (!Array.isArray(rows)) throw new UpstreamError('Instagram reconnect identity');
      const membership = rows[0];
      if (membership) {
        const ids = [...new Set([membership.ig_user_id, membership.profile?.ig_scoped_id].filter(id => typeof id === 'string' && /^\d{5,30}$/.test(id)))];
        const username = String(membership.profile?.username || '');
        if (!ids.length || !/^[a-zA-Z0-9._]{1,30}$/.test(username)) throw new Error('The saved Instagram identity could not be verified. Please contact support.');
        target = { ids, username };
      }
      if (!target) return res.status(409).json({ok:false,code:'RECONNECT_ACCOUNT_NOT_FOUND',error:'This saved account could not be found. Choose Connect Instagram to select an account.'});
    }
    const redirectUri = getRedirectUri(req);
    const state = createInstagramOAuthState(workspaceId, authenticatedUid, stateSecret, target);

    const scopes = [
      'instagram_business_basic',
      'instagram_business_manage_messages',
      'instagram_business_manage_comments',
      'instagram_business_content_publish',
    ].join(',');

    const params = new URLSearchParams({
      client_id: appId,
      redirect_uri: redirectUri,
      scope: scopes,
      response_type: 'code',
      force_reauth: 'true',
      state,
    });

    return res.status(200).json({
      ok: true,
      url: `https://www.instagram.com/oauth/authorize?${params.toString()}`,
      redirectUri,
    });
  } catch (error: any) {
    console.error('[INSTAGRAM_OAUTH_START_FAILED]', error);
    return res.status(error?.status || (error instanceof UpstreamError ? 503 : 500)).json({
      ok: false,
      code: error instanceof UpstreamError ? 'AUTH_SERVICE_UNAVAILABLE' : 'OAUTH_START_FAILED',
      error: error?.message || String(error) || 'Instagram OAuth could not start.',
    });
  }
}
