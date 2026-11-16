// API (accounts, codes, sync) + gated access to paid episode data and videos.
const PERMANENT = 4102444800000;          // 2100-01-01
const ITER = 30000;                        // PBKDF2 iterations (kept low for the Workers CPU limit)
const SESSION_MS = 30 * 864e5;
const MAX_DEVICES = 2;                     // logging in on a 3rd device signs out the oldest one
const enc = new TextEncoder();
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const sha = async s => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data),
  { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
const fail = (msg, status = 400) => json({ error: msg }, status);

async function hashPw(pw, salt = crypto.getRandomValues(new Uint8Array(16)), it = ITER) {
  const key = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: it }, key, 256);
  return `pbkdf2$${it}$${b64(salt)}$${b64(bits)}`;
}
async function checkPw(pw, stored) {
  const [, it, salt] = stored.split('$');
  return (await hashPw(pw, unb64(salt), +it)) === stored;
}

const cookie = (token, maxAge) =>
  `ec_sid=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
async function newSession(env, userId) {
  const token = hex(crypto.getRandomValues(new Uint8Array(32))), now = Date.now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now),
    env.DB.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').bind(await sha(token), userId, now + SESSION_MS),
    env.DB.prepare(`DELETE FROM sessions WHERE user_id = ?1 AND token NOT IN
      (SELECT token FROM sessions WHERE user_id = ?1 ORDER BY expires_at DESC LIMIT ?2)`).bind(userId, MAX_DEVICES),
  ]);
  return { 'set-cookie': cookie(token, SESSION_MS / 1000) };
}
async function currentUser(req, env) {
  const m = /(?:^|;\s*)ec_sid=([0-9a-f]{64})/.exec(req.headers.get('cookie') || '');
  if (!m) return null;
  return env.DB.prepare(`SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token = ? AND s.expires_at > ?`).bind(await sha(m[1]), Date.now()).first();
}
// Failed-attempt counter (login / redeem). Returns minutes left if locked, else 0.
async function locked(env, key, max) {
  const r = await env.DB.prepare('SELECT n, until FROM login_fails WHERE key = ?').bind(key).first();
  return r && r.n >= max && r.until > Date.now() ? Math.ceil((r.until - Date.now()) / 60000) : 0;
}
async function bump(env, key, ms) {
  const now = Date.now();
  await env.DB.prepare(`INSERT INTO login_fails (key, n, until) VALUES (?1, 1, ?2)
    ON CONFLICT(key) DO UPDATE SET n = CASE WHEN until > ?3 THEN n + 1 ELSE 1 END, until = ?2`).bind(key, now + ms, now).run();
}
const pub = u => ({ username: u.username, email: u.email, phone: u.phone, access_until: u.access_until, created_at: u.created_at });

const USERNAME = /^[\w一-龥.-]{2,20}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^\+?\d{6,15}$/;

const api = {
  async 'POST register'(req, env, body) {
    const username = String(body.username || '').trim(), password = String(body.password || '');
    const email = String(body.email || '').trim() || null;
    if (!USERNAME.test(username)) return fail('用户名需 2–20 位，可用中文、字母、数字、下划线');
    if (password.length < 6) return fail('密码至少 6 位');
    if (email && !EMAIL.test(email)) return fail('邮箱格式不对');
    try {
      const r = await env.DB.prepare('INSERT INTO users (username, email, pw, created_at) VALUES (?, ?, ?, ?)')
        .bind(username, email, await hashPw(password), Date.now()).run();
      return json({ ok: true }, 200, await newSession(env, r.meta.last_row_id));
    } catch (e) {
      if (/UNIQUE.*email/.test(e.message)) return fail('这个邮箱已被使用');
      if (/UNIQUE/.test(e.message)) return fail('用户名已被注册');
      throw e;
    }
  },
  async 'POST login'(req, env, body) {
    const login = String(body.login || '').trim(), password = String(body.password || '');
    if (!login || !password) return fail('请输入账号和密码');
    const key = login.toLowerCase();
    const wait = await locked(env, key, 5);
    if (wait) return fail(`尝试次数过多，请 ${wait} 分钟后再试`, 429);
    const u = await env.DB.prepare('SELECT * FROM users WHERE username = ? OR email = ? OR phone = ?').bind(login, login, login).first();
    if (!u || !(await checkPw(password, u.pw))) {
      await bump(env, key, 10 * 60000);
      return fail('账号或密码错误', 401);
    }
    await env.DB.prepare('DELETE FROM login_fails WHERE key = ?').bind(key).run();
    return json({ ok: true }, 200, await newSession(env, u.id));
  },
  async 'POST logout'(req, env) {
    const m = /(?:^|;\s*)ec_sid=([0-9a-f]{64})/.exec(req.headers.get('cookie') || '');
    if (m) await env.DB.prepare('DELETE FROM sessions WHERE token = ?').bind(await sha(m[1])).run();
    return json({ ok: true }, 200, { 'set-cookie': cookie('', 0) });
  },
  async 'GET me'(req, env, body, u) {
    if (!u) return json({ user: null });
    return json({ user: pub(u), state: u.state ? JSON.parse(u.state) : null, state_t: u.state_t });
  },
  async 'PUT state'(req, env, body, u) {
    if (!u) return fail('请先登录', 401);
    const s = JSON.stringify(body.state || {});
    if (s.length > 300000) return fail('数据太大');
    await env.DB.prepare('UPDATE users SET state = ?, state_t = ? WHERE id = ?').bind(s, +body.t || Date.now(), u.id).run();
    return json({ ok: true });
  },
  async 'POST redeem'(req, env, body, u) {
    if (!u) return fail('请先登录', 401);
    const code = String(body.code || '').trim().toUpperCase();
    if (!code) return fail('请输入兑换码');
    const key = 'redeem:' + u.id, wait = await locked(env, key, 10);
    if (wait) return fail(`输错次数太多，请 ${wait} 分钟后再试`, 429);
    const h = await sha(code);
    const c = await env.DB.prepare('SELECT * FROM codes WHERE hash = ?').bind(h).first();
    if (!c) { await bump(env, key, 60 * 60000); return fail('兑换码无效'); }
    if (c.used_by) return fail(c.used_by === u.id ? '你已经用过这个兑换码了' : '兑换码已被使用');
    const now = Date.now();
    const r = await env.DB.prepare('UPDATE codes SET used_by = ?, used_at = ? WHERE hash = ? AND used_by IS NULL').bind(u.id, now, h).run();
    if (!r.meta.changes) return fail('兑换码已被使用');
    const until = c.days == null ? PERMANENT : Math.max(now, u.access_until) + c.days * 864e5;
    await env.DB.prepare('UPDATE users SET access_until = ? WHERE id = ?').bind(Math.max(until, u.access_until), u.id).run();
    return json({ ok: true, access_until: Math.max(until, u.access_until) });
  },
  async 'POST profile'(req, env, body, u) {
    if (!u) return fail('请先登录', 401);
    const phone = body.phone === undefined ? u.phone : String(body.phone).replace(/[\s-]/g, '') || null;
    const email = body.email === undefined ? u.email : String(body.email).trim() || null;
    if (phone && !PHONE.test(phone)) return fail('手机号格式不对');
    if (email && !EMAIL.test(email)) return fail('邮箱格式不对');
    try {
      await env.DB.prepare('UPDATE users SET phone = ?, email = ? WHERE id = ?').bind(phone, email, u.id).run();
    } catch (e) {
      if (/UNIQUE.*phone/.test(e.message)) return fail('这个手机号已绑定其他账号');
      if (/UNIQUE.*email/.test(e.message)) return fail('这个邮箱已绑定其他账号');
      throw e;
    }
    return json({ ok: true });
  },
  async 'POST password'(req, env, body, u) {
    if (!u) return fail('请先登录', 401);
    if (!(await checkPw(String(body.old || ''), u.pw))) return fail('原密码不对');
    if (String(body.new || '').length < 6) return fail('新密码至少 6 位');
    await env.DB.prepare('UPDATE users SET pw = ? WHERE id = ?').bind(await hashPw(String(body.new)), u.id).run();
    return json({ ok: true });
  },
};

// Paid episodes: data JSON and video need a logged-in user with access.
async function gate(req, env, slug) {
  const eps = await (await env.ASSETS.fetch(new URL('/data/episodes.json', req.url))).json();
  const ep = eps.find(e => e.slug === slug);
  if (!ep || ep.free) return null;
  const u = await currentUser(req, env);
  if (!u) return fail('login', 401);
  if (u.access_until <= Date.now()) return fail('locked', 403);
  return null;
}

const TYPES = { mp4: 'video/mp4', m4a: 'audio/mp4', mp3: 'audio/mpeg', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
async function media(req, env, key, priv) {
  const range = req.headers.get('range');
  let opts = {};
  const m = range && /bytes=(\d*)-(\d*)/.exec(range);
  if (m) opts.range = m[1] === '' ? { suffix: +m[2] } : m[2] === '' ? { offset: +m[1] } : { offset: +m[1], length: +m[2] - +m[1] + 1 };
  const obj = req.method === 'HEAD' ? await env.MEDIA.head(key) : await env.MEDIA.get(key, opts);
  if (!obj) return new Response('Not found', { status: 404 });
  const h = new Headers();
  obj.writeHttpMetadata(h);
  if (!h.has('content-type')) h.set('content-type', TYPES[key.split('.').pop()] || 'application/octet-stream');
  h.set('etag', obj.httpEtag);
  h.set('accept-ranges', 'bytes');
  h.set('cache-control', priv ? 'private, max-age=3600' : 'public, max-age=86400');
  if (m && obj.range) {
    const off = obj.range.offset ?? obj.size - obj.range.suffix;
    const len = obj.range.length ?? obj.size - off;
    h.set('content-range', `bytes ${off}-${off + len - 1}/${obj.size}`);
    h.set('content-length', len);
    return new Response(obj.body, { status: 206, headers: h });
  }
  h.set('content-length', obj.size);
  return new Response(req.method === 'HEAD' ? null : obj.body, { headers: h });
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url), p = url.pathname;
    try {
      if (p.startsWith('/api/')) {
        const fn = api[`${req.method} ${p.slice(5)}`];
        if (!fn) return fail('not found', 404);
        if (req.method !== 'GET') {
          const origin = req.headers.get('origin');
          if (origin && origin !== url.origin) return fail('forbidden', 403);
        }
        const body = req.method === 'GET' ? {} : await req.json().catch(() => ({}));
        const u = p === '/api/register' || p === '/api/login' ? null : await currentUser(req, env);
        return await fn(req, env, body, u);
      }
      let m = /^\/data\/([\w-]+)\.json$/.exec(p);
      if (m && m[1] !== 'episodes') {
        if (m[1] === 'codes') return new Response('Not found', { status: 404 });
        return (await gate(req, env, m[1])) || env.ASSETS.fetch(req);
      }
      m = /^\/media\/([\w-]+)\/([\w.-]+)$/.exec(p);
      if (m) {
        const priv = !/^cover\./.test(m[2]);
        if (priv) { const g = await gate(req, env, m[1]); if (g) return g; }
        return media(req, env, p.slice(1), priv);
      }
      return env.ASSETS.fetch(req);
    } catch (e) {
      console.error(e);
      return fail('服务器出错了，请稍后再试', 500);
    }
  },
};
