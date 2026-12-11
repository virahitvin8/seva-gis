import crypto from 'node:crypto';

const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const OAUTH_TICKET_TTL_MS = 2 * 60 * 1000;

const ALLOWED_ORIGINS = new Set([
  'https://sevagis.dpdns.org',
  'https://localhost',
  'capacitor://localhost',
  'http://localhost:8443',
  'http://127.0.0.1:8443',
  'http://localhost:8081',
  'http://127.0.0.1:8081',
  'http://localhost:5173',
]);

const pendingOAuthStates = new Map();
const pendingOAuthTickets = new Map();

export function isValidGoogleClientIdFormat(clientId) {
  return (
    Boolean(clientId) &&
    typeof clientId === 'string' &&
    /^\d{10,}-[a-zA-Z0-9_-]{15,}\.apps\.googleusercontent\.com$/i.test(clientId.trim()) &&
    !clientId.includes('your-google') &&
    !clientId.includes('placeholder')
  );
}

export function resolveAllowedAppOrigin(req) {
  const envOrigin = (process.env.GOOGLE_APP_ORIGIN || '').trim().replace(/\/$/, '');
  if (envOrigin) return envOrigin;

  const referer = String(req.headers.origin || req.headers.referer || '');
  for (const allowed of ALLOWED_ORIGINS) {
    if (referer.startsWith(allowed)) return allowed;
  }

  const hostHeader = String(req.headers.host || '').split(',')[0].trim();
  const proto = hostHeader.startsWith('localhost') || hostHeader.startsWith('127.0.0.1') ? 'http' : 'https';
  const candidate = hostHeader ? `${proto}://${hostHeader}` : '';
  if (ALLOWED_ORIGINS.has(candidate)) return candidate;

  return 'https://sevagis.dpdns.org';
}

function issueOAuthState(appOrigin) {
  const now = Date.now();
  for (const [key, entry] of pendingOAuthStates) {
    if (now - entry.issuedAt > OAUTH_STATE_TTL_MS) pendingOAuthStates.delete(key);
  }
  const state = crypto.randomUUID();
  pendingOAuthStates.set(state, { issuedAt: now, appOrigin });
  return state;
}

function consumeOAuthState(state) {
  const entry = state ? pendingOAuthStates.get(state) : undefined;
  if (!entry) return null;
  pendingOAuthStates.delete(state);
  if (Date.now() - entry.issuedAt > OAUTH_STATE_TTL_MS) return null;
  return entry;
}

function issueOAuthTicket(user) {
  const now = Date.now();
  for (const [key, entry] of pendingOAuthTickets) {
    if (now - entry.issuedAt > OAUTH_TICKET_TTL_MS) pendingOAuthTickets.delete(key);
  }
  const ticket = crypto.randomUUID();
  pendingOAuthTickets.set(ticket, { issuedAt: now, user });
  return ticket;
}

function consumeOAuthTicket(ticket) {
  const entry = ticket ? pendingOAuthTickets.get(ticket) : undefined;
  if (!entry) return null;
  pendingOAuthTickets.delete(ticket);
  if (Date.now() - entry.issuedAt > OAUTH_TICKET_TTL_MS) return null;
  return entry.user;
}

export async function handleGoogleOAuthRoutes(req, res, urlPath) {
  const clientId = (process.env.GOOGLE_CLIENT_ID || process.env.VITE_GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || '').trim();
  const configured = isValidGoogleClientIdFormat(clientId);

  if (urlPath === '/api/auth/google/status' && req.method === 'GET') {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({
      configured,
      clientId: configured ? clientId : null,
      redirectAvailable: Boolean(configured && clientSecret),
      diagnostic: configured
        ? 'Google OAuth ready'
        : 'Configure GOOGLE_CLIENT_ID / VITE_GOOGLE_CLIENT_ID in host environment or use Email / Guest sign-in.',
    }));
    return true;
  }

  if (urlPath === '/api/auth/google/url' && req.method === 'GET') {
    if (!configured) {
      res.statusCode = 400;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({
        error: 'OAUTH_CLIENT_NOT_CONFIGURED',
        message: 'Google OAuth Client ID is not configured on this server. Sign up with your Gmail address or continue as Guest.',
      }));
      return true;
    }

    const parsed = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const includeDrive = parsed.searchParams.get('drive') === '1';
    const loginHint = parsed.searchParams.get('login_hint') || '';
    const appOrigin = resolveAllowedAppOrigin(req);
    const redirectUri = (process.env.GOOGLE_REDIRECT_URI || `${appOrigin}/api/auth/google/callback`).trim();
    const scopes = includeDrive
      ? 'openid email profile https://www.googleapis.com/auth/drive.file'
      : 'openid email profile';
    const state = issueOAuthState(appOrigin);

    const qs = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: scopes,
      prompt: 'select_account',
      state,
    });
    if (includeDrive) qs.set('access_type', 'offline');
    if (loginHint && loginHint.includes('@')) qs.set('login_hint', loginHint);

    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ authUrl: `https://accounts.google.com/o/oauth2/v2/auth?${qs.toString()}`, state }));
    return true;
  }

  if (urlPath === '/api/auth/google/callback' && req.method === 'GET') {
    const parsed = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const error = parsed.searchParams.get('error');
    const code = parsed.searchParams.get('code');
    const state = parsed.searchParams.get('state');
    const stateEntry = consumeOAuthState(state);
    const appOrigin = stateEntry?.appOrigin || resolveAllowedAppOrigin(req);

    if (error) {
      res.statusCode = 302;
      res.setHeader('Location', `${appOrigin}/#google-oauth-error=${encodeURIComponent(error)}`);
      res.end();
      return true;
    }
    if (!stateEntry) {
      res.statusCode = 400;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: 'OAUTH_STATE_INVALID', message: 'Expired or invalid OAuth state. Restart sign-in.' }));
      return true;
    }
    if (!code) {
      res.statusCode = 400;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: 'OAUTH_CODE_MISSING' }));
      return true;
    }
    if (!configured || !clientSecret) {
      res.statusCode = 501;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({
        error: 'OAUTH_SERVER_NOT_CONFIGURED',
        message: 'Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET for server-side callback exchange.',
      }));
      return true;
    }

    const redirectUri = (process.env.GOOGLE_REDIRECT_URI || `${appOrigin}/api/auth/google/callback`).trim();
    try {
      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        }),
        signal: AbortSignal.timeout(10000),
      });
      const tokenData = await tokenRes.json();
      if (!tokenRes.ok || !tokenData?.id_token) {
        res.statusCode = 302;
        res.setHeader('Location', `${appOrigin}/#google-oauth-error=${encodeURIComponent(tokenData?.error || 'token_exchange_failed')}`);
        res.end();
        return true;
      }

      const payloadJson = JSON.parse(Buffer.from(tokenData.id_token.split('.')[1], 'base64url').toString('utf8'));
      const email = typeof payloadJson.email === 'string' ? payloadJson.email : '';
      const sub = typeof payloadJson.sub === 'string' ? payloadJson.sub : email;
      const name = typeof payloadJson.name === 'string' ? payloadJson.name : (payloadJson.given_name || email.split('@')[0] || 'Google User');
      const picture = typeof payloadJson.picture === 'string' ? payloadJson.picture : undefined;

      const ticket = issueOAuthTicket({
        id: `google_${sub}`,
        email,
        name,
        picture,
        isGoogleUser: true,
      });

      res.statusCode = 302;
      res.setHeader('Location', `${appOrigin}/#google-oauth-ticket=${encodeURIComponent(ticket)}`);
      res.end();
      return true;
    } catch (err) {
      res.statusCode = 302;
      res.setHeader('Location', `${appOrigin}/#google-oauth-error=${encodeURIComponent(String(err?.message || 'oauth_error'))}`);
      res.end();
      return true;
    }
  }

  if (urlPath === '/api/auth/google/session' && req.method === 'GET') {
    const parsed = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const ticket = parsed.searchParams.get('ticket') || '';
    const user = consumeOAuthTicket(ticket);
    if (!user) {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ success: false, error: 'Invalid or expired Google OAuth session ticket.' }));
      return true;
    }
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ success: true, user }));
    return true;
  }

  return false;
}
