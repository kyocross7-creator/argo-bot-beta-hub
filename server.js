// Argo-Bot Beta Hub
// Small public server for the friends beta:
//   - holds the OpenAI key and answers AI chat requests from the app
//   - holds the Twitch app Client ID/Secret and handles the Twitch login callback
//   - serves a small download / help page
// Secrets live only in environment variables on the server.

const express = require('express');
const crypto = require('crypto');

const TWITCH_SCOPES = 'moderator:read:followers channel:read:subscriptions bits:read';
const PENDING_TTL_MS = 15 * 60 * 1000;

function createHubApp(options = {}) {
  const env = options.env || process.env;
  const port = Number(env.PORT) || 8787;
  const hubBaseUrl = String(options.hubBaseUrl || env.HUB_BASE_URL || `http://localhost:${port}`).replace(/\/+$/, '');
  const openAiKey = String(options.openAiKey ?? env.OPENAI_API_KEY ?? '').trim();
  const openAiModel = String(options.openAiModel || env.OPENAI_MODEL || 'gpt-4o-mini').trim();
  const twitchClientId = String(options.twitchClientId ?? env.TWITCH_CLIENT_ID ?? '').trim();
  const twitchClientSecret = String(options.twitchClientSecret ?? env.TWITCH_CLIENT_SECRET ?? '').trim();
  const betaKey = String(options.betaKey ?? env.BETA_SHARED_KEY ?? '').trim();
  const downloadUrl = String(options.downloadUrl ?? env.DOWNLOAD_URL ?? '').trim();
  const aiMaxPerMinute = Math.max(1, Number(options.aiMaxPerMinute ?? env.AI_MAX_PER_MINUTE) || 80);
  const fetchImpl = options.fetchImpl || ((...args) => fetch(...args));
  const twitchRedirectUri = `${hubBaseUrl}/twitch/callback`;
  const pendingTwitch = new Map();
  let aiTimestamps = [];

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '32kb' }));

  function authorized(req) {
    if (!betaKey) return true;
    const provided = String(req.get('x-argo-beta') || '');
    const a = Buffer.from(provided);
    const b = Buffer.from(betaKey);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  function rejectUnauthorized(res) {
    return res.status(401).json({ error: 'Beta access key is missing or wrong.' });
  }
  function prunePending() {
    const now = Date.now();
    for (const [key, entry] of pendingTwitch) if (now - entry.createdAt > PENDING_TTL_MS) pendingTwitch.delete(key);
  }
  function isLocalReturnUrl(value) {
    try {
      const u = new URL(String(value));
      return u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost') && u.pathname === '/twitch/callback';
    } catch { return false; }
  }
  const escapeHtml = (value) => String(value || '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

  app.get('/health', (_req, res) => {
    res.json({ ok: true, ai: !!openAiKey, twitch: !!(twitchClientId && twitchClientSecret) });
  });

  app.get('/', (_req, res) => {
    const download = downloadUrl
      ? `<a class="btn primary" href="/download">Descargar Argo-Bot Beta</a>`
      : `<span class="pending">Descarga disponible muy pronto · Download coming soon</span>`;
    res.set('Cache-Control', 'no-store').type('html').send(`<!doctype html>
<html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Argo-Bot Beta</title>
<style>
  :root { color-scheme: dark; }
  body { margin:0; min-height:100vh; font:16px/1.55 system-ui, "Segoe UI", sans-serif; color:#f5f1ff; background:radial-gradient(900px 500px at 15% -10%, #4a2b8f55, transparent), radial-gradient(700px 500px at 100% 10%, #ff2fa633, transparent), #140f26; }
  main { max-width:760px; margin:0 auto; padding:48px 22px 64px; }
  h1 { font-size:34px; margin:0 0 6px; }
  .sub { color:#c9bfe6; margin:0 0 28px; }
  .card { background:#1d1733; border:1px solid #3a2f5e; border-radius:16px; padding:20px 22px; margin:0 0 16px; }
  h2 { font-size:19px; margin:0 0 8px; }
  p { margin:6px 0; color:#d9d1ef; }
  .steps { margin:8px 0 0; padding-left:22px; color:#d9d1ef; }
  .steps li { margin:4px 0; }
  .btn { display:inline-block; margin-top:10px; padding:10px 18px; border-radius:10px; font-weight:700; text-decoration:none; color:#fff; background:#3b2f66; }
  .btn.primary { background:linear-gradient(135deg, #ff2fa6, #7b4dff); }
  .btn.secondary { background:#2a2150; border:1px solid #5a49a0; }
  .pending { display:inline-block; margin-top:10px; color:#ffd166; font-weight:600; }
  code { background:#120e22; padding:2px 6px; border-radius:6px; }
  footer { margin-top:26px; color:#978cb8; font-size:13px; text-align:center; }
</style>
<main>
  <h1>Argo-Bot Beta</h1>
  <p class="sub">Beta cerrada para amigos de Argo · Closed beta for Argo's friends</p>
  <div class="card">
    <h2>Demo en el navegador · Browser demo</h2>
    <p>Mira cómo se ve Argo-Bot y toca el panel con datos de ejemplo, sin instalar nada. Es una demo: no conecta canales reales.</p>
    <a class="btn secondary" href="https://argo-bot-beta-demo-gxnnma.freebuff.site">Abrir la demo del panel</a>
  </div>
  <div class="card">
    <h2>1. Descarga la app · Download the app</h2>
    <p>Argo-Bot funciona en tu PC con TikTok, Kick y Twitch. La IA y la conexión de Twitch ya están incluidas: no necesitas claves.</p>
    ${download}
  </div>
  <div class="card">
    <h2>2. Abre Argo-Bot Beta y escribe tu canal</h2>
    <p>En la pestaña <b>Twitch</b> escribe el nombre de tu canal y pulsa <b>Conectar Twitch</b>. Se abrirá la página oficial de Twitch para iniciar sesión con tu cuenta.</p>
    <p>Después de iniciar sesión, Twitch te devuelve a esta web y la app queda conectada sola.</p>
  </div>
  <div class="card">
    <h2>3. Lo demás es igual que siempre</h2>
    <p>OBS, alertas, TTS, Overlays y AI Pet funcionan en tu PC. La IA usa la clave compartida de la beta, con límites por minuto.</p>
  </div>
  <footer>Argo-Bot Beta · hub ${escapeHtml(hubBaseUrl)}</footer>
</main>
</html>`);
  });

  app.get('/demo', (_req, res) => res.redirect(302, 'https://argo-bot-beta-demo-gxnnma.freebuff.site'));

  app.get('/download', (_req, res) => {
    if (!downloadUrl) return res.status(404).type('text').send('Download link is not ready yet.');
    res.redirect(302, downloadUrl);
  });

  // ---------- AI proxy ----------
  app.post('/api/ai/chat', async (req, res) => {
    if (!authorized(req)) return rejectUnauthorized(res);
    if (!openAiKey) return res.status(503).json({ error: 'AI is not configured on this beta hub yet.' });
    const now = Date.now();
    aiTimestamps = aiTimestamps.filter(t => now - t < 60000);
    if (aiTimestamps.length >= aiMaxPerMinute) return res.status(429).json({ error: 'The beta AI is busy. Try again in a minute.' });
    const body = req.body || {};
    const system = String(body.system || '').slice(0, 4000);
    const prompt = String(body.prompt || '').trim();
    if (!prompt || prompt.length > 2000) return res.status(400).json({ error: 'Invalid prompt.' });
    const maxTokens = Math.min(300, Math.max(16, Math.round(Number(body.maxTokens)) || 120));
    aiTimestamps.push(now);
    try {
      const response = await fetchImpl('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${openAiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: openAiModel,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: prompt },
          ],
          max_tokens: maxTokens,
          temperature: 0.7,
        }),
        signal: AbortSignal.timeout(20000),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (response.status === 429) return res.status(429).json({ error: 'The shared AI limit was reached. Try again later.' });
        return res.status(502).json({ error: `The AI service returned HTTP ${response.status}.` });
      }
      const reply = String(data?.choices?.[0]?.message?.content || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 360);
      if (!reply) return res.status(502).json({ error: 'The AI returned an empty reply.' });
      res.set('Cache-Control', 'no-store').json({ reply });
    } catch (e) {
      res.status(502).json({ error: 'The AI service did not answer.' });
    }
  });

  // ---------- Twitch login proxy ----------
  app.post('/api/twitch/start', (req, res) => {
    if (!authorized(req)) return rejectUnauthorized(res);
    if (!twitchClientId || !twitchClientSecret) return res.status(503).json({ error: 'Twitch login is not configured on this beta hub yet.' });
    const body = req.body || {};
    const returnUrl = String(body.returnUrl || '');
    const state = String(body.state || '');
    if (!isLocalReturnUrl(returnUrl)) return res.status(400).json({ error: 'Invalid return URL.' });
    if (!/^[A-Za-z0-9_-]{10,120}$/.test(state)) return res.status(400).json({ error: 'Invalid state.' });
    prunePending();
    pendingTwitch.set(state, { returnUrl, createdAt: Date.now() });
    const params = new URLSearchParams({
      client_id: twitchClientId,
      redirect_uri: twitchRedirectUri,
      response_type: 'code',
      scope: TWITCH_SCOPES,
      state,
      force_verify: 'true',
    });
    res.set('Cache-Control', 'no-store').json({
      authorizationUrl: `https://id.twitch.tv/oauth2/authorize?${params.toString()}`,
      redirectUri: twitchRedirectUri,
    });
  });

  app.get('/twitch/callback', async (req, res) => {
    const state = String(req.query.state || '');
    const entry = pendingTwitch.get(state);
    pendingTwitch.delete(state);
    res.set('Cache-Control', 'no-store');
    if (!entry || Date.now() - entry.createdAt > PENDING_TTL_MS) {
      return res.status(400).type('html').send('<!doctype html><html lang="es"><meta charset="utf-8"><title>Argo-Bot Beta</title><body style="font:16px system-ui;background:#140f26;color:#fff;padding:3rem;max-width:620px;margin:auto"><h1>El enlace de Twitch caducó</h1><p>Vuelve a Argo-Bot y pulsa «Conectar Twitch» otra vez.</p><p style="color:#c9bfe6">This Twitch link expired. Start again from the Argo-Bot app.</p></body></html>');
    }
    const redirectBack = (params) => res.redirect(302, `${entry.returnUrl}?${params.toString()}`);
    if (req.query.error) {
      const message = String(req.query.error_description || req.query.error || 'Twitch denied the login.').slice(0, 180);
      return redirectBack(new URLSearchParams({ hub_twitch_error: message, state }));
    }
    const code = String(req.query.code || '');
    if (!code) return redirectBack(new URLSearchParams({ hub_twitch_error: 'Twitch did not send a login code.', state }));
    try {
      const form = new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: twitchRedirectUri,
        client_id: twitchClientId,
        client_secret: twitchClientSecret,
      });
      const tokenRes = await fetchImpl('https://id.twitch.tv/oauth2/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form,
      });
      const tokenData = await tokenRes.json().catch(() => ({}));
      if (!tokenRes.ok || !tokenData.access_token || !tokenData.refresh_token) {
        throw new Error(tokenData.message || `Twitch token exchange returned HTTP ${tokenRes.status}.`);
      }
      const userRes = await fetchImpl('https://api.twitch.tv/helix/users', {
        headers: { 'Client-Id': twitchClientId, Authorization: `Bearer ${tokenData.access_token}` },
      });
      const userData = await userRes.json().catch(() => ({}));
      const user = Array.isArray(userData.data) ? userData.data[0] : null;
      if (!userRes.ok || !user || !user.id || !user.login) throw new Error('Twitch did not return your account details.');
      return redirectBack(new URLSearchParams({
        hub_twitch: '1',
        state,
        access_token: String(tokenData.access_token),
        refresh_token: String(tokenData.refresh_token),
        expires_in: String(Math.max(60, Number(tokenData.expires_in) || 3600)),
        user_id: String(user.id),
        user_login: String(user.login),
        client_id: twitchClientId,
      }));
    } catch (e) {
      return redirectBack(new URLSearchParams({ hub_twitch_error: String(e.message || e).slice(0, 180), state }));
    }
  });

  app.post('/api/twitch/refresh', async (req, res) => {
    if (!authorized(req)) return rejectUnauthorized(res);
    if (!twitchClientId || !twitchClientSecret) return res.status(503).json({ error: 'Twitch login is not configured on this beta hub yet.' });
    const refreshToken = String((req.body || {}).refreshToken || '').trim();
    if (!refreshToken) return res.status(400).json({ error: 'Missing refresh token.' });
    try {
      const form = new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        client_id: twitchClientId,
        client_secret: twitchClientSecret,
      });
      const response = await fetchImpl('https://id.twitch.tv/oauth2/token', {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form,
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.access_token) {
        return res.status(502).json({ error: data.message || `Twitch token refresh failed (HTTP ${response.status}).` });
      }
      res.set('Cache-Control', 'no-store').json({
        access_token: String(data.access_token),
        refresh_token: String(data.refresh_token || refreshToken),
        expires_in: Math.max(60, Number(data.expires_in) || 3600),
      });
    } catch (e) {
      res.status(502).json({ error: 'Twitch token refresh failed.' });
    }
  });

  app.locals.hubOptions = { hubBaseUrl, hasAi: !!openAiKey, hasTwitch: !!(twitchClientId && twitchClientSecret) };
  return app;
}

function startHub(options = {}) {
  const app = createHubApp(options);
  const port = Number((options.env || process.env).PORT) || options.port || 8787;
  return new Promise((resolve) => {
    const server = app.listen(port, '0.0.0.0', () => resolve({
      port: server.address().port,
      app,
      stop: () => new Promise(done => server.close(() => done())),
    }));
  });
}

module.exports = { createHubApp, startHub };

if (require.main === module) {
  startHub().then(({ port }) => {
    console.log(`Argo-Bot Beta Hub listening on port ${port}`);
  }).catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
