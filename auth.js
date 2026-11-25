// Accounts: session, nav account menu, redeem / phone / password dialogs, learning-data sync.
const Auth = (() => {
  const SYNC = ['ec_wb', 'ec_fav', 'ec_learned', 'ec_prog', 'ec_hist', 'ec_sfav'];
  const synced = k => SYNC.includes(k) || k.startsWith('ec_pos_');
  const h = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const day = t => new Date(t).toLocaleDateString('zh-CN');
  let me = null;

  const api = (path, body, method = body ? 'POST' : 'GET', extra = {}) => fetch('/api/' + path, {
    method, headers: body ? { 'content-type': 'application/json' } : {}, body: body && JSON.stringify(body), ...extra,
  }).then(async r => {
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(d.error || '网络出错了，请稍后再试'), { status: r.status });
    return d;
  });

  // ---------- sync ----------
  const proto = Storage.prototype, rawSet = proto.setItem, rawDel = proto.removeItem;
  const meta = () => { try { return JSON.parse(localStorage.getItem('ec_sync')) || {}; } catch { return {}; } };
  const setMeta = m => rawSet.call(localStorage, 'ec_sync', JSON.stringify(m));
  const keys = () => Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).filter(synced);
  const snapshot = () => Object.fromEntries(keys().map(k => { try { return [k, JSON.parse(localStorage.getItem(k))]; } catch { return [k, null]; } }));
  const clearLocal = () => keys().forEach(k => rawDel.call(localStorage, k));
  const apply = s => Object.entries(s || {}).forEach(([k, v]) => synced(k) && rawSet.call(localStorage, k, JSON.stringify(v)));
  function merge(a, b) {
    const out = { ...a };
    for (const [k, v] of Object.entries(b)) {
      const x = out[k];
      if (x == null) out[k] = v;
      else if (k === 'ec_wb') { const seen = new Set(x.map(w => w.lemma)); out[k] = [...x, ...v.filter(w => !seen.has(w.lemma))]; }
      else if (Array.isArray(x)) out[k] = [...new Set([...x, ...v])];
      else if (k === 'ec_sfav') { out[k] = { ...x }; for (const [s, l] of Object.entries(v)) out[k][s] = [...new Set([...(x[s] || []), ...l])]; }
      else if (k === 'ec_prog' || k === 'ec_hist') { out[k] = { ...x }; for (const [s, n] of Object.entries(v)) out[k][s] = Math.max(x[s] || 0, n); }
      else out[k] = v;
    }
    return out;
  }
  let timer;
  async function push(keepalive) {
    clearTimeout(timer);
    if (!me) return;
    const t = Date.now();
    try {
      await api('state', { state: snapshot(), t }, 'PUT', { keepalive });
      setMeta({ u: me.username, t, d: false });
    } catch {}
  }
  proto.setItem = function (k, v) {
    rawSet.call(this, k, v);
    if (this === localStorage && synced(k) && me) {
      setMeta({ ...meta(), d: true });
      clearTimeout(timer); timer = setTimeout(push, 2000);
    }
  };
  addEventListener('keydown', e => { if (e.key === 'Escape') document.querySelector('.amodal-bg')?.remove(); });
  addEventListener('visibilitychange', () => { if (document.hidden && me && meta().d) push(true); });

  const ready = api('me').catch(() => ({ user: null })).then(r => {
    me = r.user;
    if (!me) return null;
    const m = meta(), server = r.state || {};
    if (m.u !== me.username) {
      if (m.u) { clearLocal(); apply(server); setMeta({ u: me.username, t: r.state_t, d: false }); }
      else { apply(merge(server, snapshot())); setMeta({ u: me.username, t: r.state_t, d: true }); push(); }
    } else if (r.state_t > (m.t || 0)) {
      if (m.d) { apply(merge(server, snapshot())); push(); }
      else { clearLocal(); apply(server); setMeta({ u: me.username, t: r.state_t, d: false }); }
    } else if (m.d) push();
    return me;
  });

  // ---------- UI ----------
  const rights = () => !me ? '' : me.access_until > Date.now()
    ? `<div class="rights">已解锁全部资料库 · ${me.access_until >= 4102444800000 ? '永久有效' : '有效期至 ' + day(me.access_until)}</div>`
    : '<div class="rights no">还没有开通资料库 · 免费期可以直接学</div>';

  function modal(html) {
    document.querySelector('.amodal-bg')?.remove();
    const bg = document.createElement('div');
    bg.className = 'amodal-bg';
    bg.innerHTML = `<div class="amodal"><button class="x" data-close>${ic('x')}</button>${html}</div>`;
    bg.onclick = e => { if (e.target === bg || e.target.closest('[data-close]')) bg.remove(); };
    document.body.append(bg);
    bg.querySelector('input')?.focus();
    return bg;
  }
  function form(bg, fn) {
    const f = bg.querySelector('form'), msg = f.querySelector('.warn'), btn = f.querySelector('button.primary');
    f.onsubmit = async e => {
      e.preventDefault();
      msg.textContent = ''; btn.disabled = true;
      try { await fn(Object.fromEntries(new FormData(f)), msg); }
      catch (err) { msg.textContent = err.message; }
      btn.disabled = false;
    };
  }
  const field = (label, name, attrs = '') => `<label class="field">${label}<input name="${name}" ${attrs}></label>`;
  const done = (bg, text) => { bg.querySelector('.amodal').innerHTML = `<button class="x" data-close>${ic('x')}</button><div class="ok-big">${ic('check')}</div><h2 class="c">${text}</h2><button class="btn primary wide" data-close>好的</button>`; };

  const dialogs = {
    rights() {
      const bg = modal(`<h2>我的权益</h2>${rights()}
        <dl class="kv"><dt>用户名</dt><dd>${h(me.username)}</dd><dt>手机号</dt><dd>${h(me.phone) || '<span class="muted">未绑定</span>'}</dd>
        <dt>邮箱</dt><dd>${h(me.email) || '<span class="muted">未填写</span>'}</dd><dt>注册时间</dt><dd>${day(me.created_at)}</dd></dl>
        <button class="btn primary wide" data-d="redeem">${ic('gift')}兑换学习资源</button>`);
      bg.querySelector('[data-d]').onclick = () => dialogs.redeem();
    },
    redeem() {
      const bg = modal(`<h2>兑换学习资源</h2><p class="muted small">输入购买时拿到的兑换码，解锁全部资料库。</p>
        <form>${field('兑换码', 'code', 'class="code" placeholder="EC-XXXXXXXX" autocomplete="off" required')}<p class="warn"></p>
        <button class="btn primary wide">兑换</button></form>`);
      form(bg, async ({ code }) => {
        const r = await api('redeem', { code });
        me.access_until = r.access_until;
        done(bg, '兑换成功，资料库已解锁');
        bg.querySelector('.btn').onclick = () => location.reload();
      });
    },
    phone() {
      const bg = modal(`<h2>绑定手机号</h2><p class="muted small">绑定后可以直接用手机号登录。</p>
        <form>${field('手机号', 'phone', `type="tel" inputmode="tel" placeholder="例如 13800138000" value="${h(me.phone)}" autocomplete="tel" required`)}<p class="warn"></p>
        <button class="btn primary wide">保存</button></form>`);
      form(bg, async ({ phone }) => { await api('profile', { phone }); me.phone = phone.replace(/[\s-]/g, ''); document.querySelector('.banner')?.remove(); done(bg, '手机号已绑定'); });
    },
    password() {
      const bg = modal(`<h2>修改密码</h2>
        <form>${field('原密码', 'old', 'type="password" autocomplete="current-password" required')}
        ${field('新密码', 'new', 'type="password" placeholder="至少 6 位" autocomplete="new-password" required')}
        ${field('确认新密码', 'new2', 'type="password" autocomplete="new-password" required')}<p class="warn"></p>
        <button class="btn primary wide">确认修改</button></form>`);
      form(bg, async d => {
        if (d.new !== d.new2) throw new Error('两次输入的新密码不一样');
        await api('password', { old: d.old, new: d.new });
        done(bg, '密码已修改');
      });
    },
    async logout() {
      if (meta().d) await push();
      await api('logout', {}).catch(() => {});
      me = null; clearLocal(); rawDel.call(localStorage, 'ec_sync');
      location.href = 'index.html';
    },
  };
  const ITEMS = [['rights', 'award', '我的权益'], ['redeem', 'gift', '兑换学习资源'], ['phone', 'phone', '绑定手机号'], ['password', 'lock', '修改密码'], ['logout', 'logout', '退出登录']];
  const loginUrl = () => 'login.html?next=' + encodeURIComponent(location.pathname + location.search + location.hash);

  // Account sheet (used where the nav is hidden, e.g. phone learn page)
  function menu() {
    if (!me) return location.href = loginUrl();
    const bg = modal(`<div class="who"><b class="avb">${h(me.username[0].toUpperCase())}</b><div><h2>${h(me.username)}</h2></div></div>${rights()}
      <div class="mlist">${ITEMS.slice(1).map(([k, i, l]) => `<button data-d="${k}" class="${k === 'logout' ? 'out' : ''}">${ic(i)}${l}</button>`).join('')}</div>`);
    bg.querySelectorAll('[data-d]').forEach(b => b.onclick = () => dialogs[b.dataset.d]());
  }

  function mount() {
    const nav = document.querySelector('.nav');
    if (!nav) return;
    const box = document.createElement('div');
    box.className = 'acct';
    if (!me) {
      box.innerHTML = `<a class="btn primary" href="${loginUrl()}">登录</a>`;
      const m = meta();
      if (m.u && !m.n) {   // session gone: signed in elsewhere (device limit) or expired
        setMeta({ ...m, n: 1 });
        modal(`<h2>登录已失效</h2><p class="muted">同一个账号最多同时在 2 台设备登录，可能是在别的设备登录了，或者太久没用。</p>
          <a class="btn primary wide" href="${loginUrl()}">重新登录</a>`);
      }
    } else {
      box.innerHTML = `<button class="av" aria-haspopup="menu"><b>${h(me.username[0].toUpperCase())}</b><span>${h(me.username)}</span></button>
        <div class="amenu" hidden><div class="who"><b>${h(me.username)}</b><div class="muted small">${me.access_until > Date.now() ? '资料库已解锁' : '未开通资料库'}</div></div>
        ${ITEMS.map(([k, i, l]) => `<button data-d="${k}" class="${k === 'logout' ? 'out' : ''}">${ic(i)}${l}</button>`).join('')}</div>`;
      const m = box.querySelector('.amenu');
      box.querySelector('.av').onclick = e => { e.stopPropagation(); m.hidden = !m.hidden; };
      document.addEventListener('click', e => { if (!box.contains(e.target)) m.hidden = true; });
      m.querySelectorAll('[data-d]').forEach(b => b.onclick = () => { m.hidden = true; dialogs[b.dataset.d](); });
      // phone-binding reminder (library page only)
      if (!me.phone && !localStorage.getItem('ec_nophone') && document.querySelector('.lib')) {
        const ban = document.createElement('div');
        ban.className = 'banner';
        ban.innerHTML = `${ic('phone')}<span>建议绑定手机号，以后可以直接用手机号登录</span><button data-b="go">去绑定</button><button data-b="no" class="muted">不再提醒</button>`;
        ban.onclick = e => {
          const b = e.target.closest('[data-b]');
          if (!b) return;
          if (b.dataset.b === 'go') dialogs.phone(); else { localStorage.setItem('ec_nophone', '1'); ban.remove(); }
        };
        nav.after(ban);
      }
    }
    nav.append(box);
  }
  ready.then(() => document.readyState === 'loading' ? addEventListener('DOMContentLoaded', mount) : mount());

  return { ready, api, menu, modal, loginUrl, get me() { return me; }, hasAccess: () => !!me && me.access_until > Date.now() };
})();
