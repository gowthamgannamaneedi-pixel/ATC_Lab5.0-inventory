// LOCAL DEVELOPMENT ONLY. Implements the few Supabase Auth endpoints this app
// uses, so the real sign-in and token checks run without a Supabase project.
// Nothing in server/ or web/ knows this exists: both simply point SUPABASE_URL here.
import { createServer } from 'node:http';
import { generateKeyPairSync, randomBytes, randomUUID, scryptSync, sign, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const PORT = 54321;
const SERVICE_KEY = 'local-dev-service-key';
const dir = join(resolve(import.meta.dirname, '..'), '.devdata');
const file = join(dir, 'auth.json');
mkdirSync(dir, { recursive: true });

const b64 = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
let state;
if (existsSync(file)) state = JSON.parse(readFileSync(file, 'utf8'));
else {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  state = { users: [], refresh: {}, key: privateKey.export({ format: 'pem', type: 'pkcs8' }), jwk: { ...publicKey.export({ format: 'jwk' }), kid: randomUUID(), alg: 'ES256', use: 'sig' } };
}
const save = () => writeFileSync(file, JSON.stringify(state));
save();

const hash = (pw, salt = randomBytes(16).toString('hex')) => `${salt}:${scryptSync(pw, salt, 32).toString('hex')}`;
const matches = (pw, stored) => timingSafeEqual(Buffer.from(hash(pw, stored.split(':')[0])), Buffer.from(stored));
const view = (u) => ({ id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, email_confirmed_at: u.created_at, created_at: u.created_at, updated_at: u.created_at, app_metadata: { provider: 'email' }, user_metadata: {}, identities: [] });

function session(u) {
  const now = Math.floor(Date.now() / 1000);
  const head = `${b64({ alg: 'ES256', typ: 'JWT', kid: state.jwk.kid })}.${b64({ iss: `http://localhost:${PORT}/auth/v1`, sub: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, iat: now, exp: now + 3600, session_id: randomUUID() })}`;
  const token = `${head}.${sign('sha256', Buffer.from(head), { key: state.key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
  const refresh = randomBytes(16).toString('hex');
  state.refresh[refresh] = u.id;
  save();
  return { access_token: token, token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, refresh_token: refresh, user: view(u) };
}

const server = createServer(async (req, res) => {
  const send = (status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': req.headers.origin ?? '*', 'Access-Control-Allow-Headers': req.headers['access-control-request-headers'] ?? '*', 'Access-Control-Allow-Methods': '*' });
    res.end(status === 204 ? undefined : JSON.stringify(body));
  };
  const fail = (status, code, msg) => send(status, { code: status, error_code: code, msg });
  try {
    if (req.method === 'OPTIONS') return send(204);
    const url = new URL(req.url, 'http://localhost');
    const path = url.pathname.replace('/auth/v1', '');
    let raw = '';
    for await (const c of req) raw += c;
    const body = raw ? JSON.parse(raw) : {};
    const bearer = req.headers.authorization?.slice(7) ?? '';

    if (path === '/.well-known/jwks.json') return send(200, { keys: [state.jwk] });
    if (path === '/token') {
      if (url.searchParams.get('grant_type') === 'password') {
        const u = state.users.find((x) => x.email === String(body.email).toLowerCase());
        return u && matches(String(body.password), u.password) ? send(200, session(u)) : fail(400, 'invalid_credentials', 'Invalid login credentials');
      }
      const u = state.users.find((x) => x.id === state.refresh[body.refresh_token]);
      delete state.refresh[body.refresh_token];
      return u ? send(200, session(u)) : fail(400, 'refresh_token_not_found', 'Invalid Refresh Token');
    }
    if (path === '/logout') return send(204);
    if (path === '/recover') return send(200, {}); // No email is sent locally.
    if (path === '/user') {
      const sub = JSON.parse(Buffer.from(bearer.split('.')[1] ?? '', 'base64url').toString() || '{}').sub;
      const u = state.users.find((x) => x.id === sub);
      if (!u) return fail(401, 'bad_jwt', 'invalid JWT');
      if (req.method === 'PUT' && body.password) { u.password = hash(body.password); save(); }
      return send(200, view(u));
    }
    if (path.startsWith('/admin/users')) {
      if (bearer !== SERVICE_KEY) return fail(403, 'not_admin', 'User not allowed');
      const id = path.split('/')[3];
      if (req.method === 'GET') return send(200, { users: state.users.map(view), aud: 'authenticated' });
      if (req.method === 'POST') {
        const email = body.email.toLowerCase();
        if (state.users.some((u) => u.email === email)) return fail(422, 'email_exists', 'A user with this email address has already been registered');
        const u = { id: randomUUID(), email, password: hash(body.password), created_at: new Date().toISOString() };
        state.users.push(u); save();
        return send(200, view(u));
      }
      const u = state.users.find((x) => x.id === id);
      if (!u) return fail(404, 'user_not_found', 'User not found');
      if (req.method === 'DELETE') state.users = state.users.filter((x) => x !== u);
      else if (body.password) u.password = hash(body.password);
      save();
      return send(200, view(u));
    }
    fail(404, 'not_found', 'Not found');
  } catch (e) {
    console.error(e);
    fail(500, 'unexpected_failure', 'Local auth error');
  }
});
server.listen(PORT, 'localhost', () => console.log(`Local auth ready on http://localhost:${PORT}`));
