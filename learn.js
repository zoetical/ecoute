const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const norm = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’`]/g, "'").replace(/[^a-z0-9' ]/g, ' ').replace(/\s+/g, ' ').trim();
const fmt = t => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const LS = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set: (k, val) => localStorage.setItem(k, JSON.stringify(val)),
};
const toggleIn = (k, x) => { const a = LS.get(k, []), n = a.indexOf(x); n >= 0 ? a.splice(n, 1) : a.push(x); LS.set(k, a); return n < 0; };

const slug = new URLSearchParams(location.search).get('ep');
const v = $('v'), seek = $('seek');
let ep, S = [], EPS = [], cur = 0, mode = 'bi';
let loop = false, blind = false, ab = null, onceEnd = null, seeking = false;
const prefs = Object.assign({ font: 1, theme: 0, zh: true, cont: true, rate: 1 }, LS.get('ec_prefs', {}));
const FONTS = [15, 17, 20, 23], THEME_NAMES = ['暖杏', '夜间', '薄荷'], RATES = [0.5, 0.75, 1, 1.25, 1.5];
const POS = { 'n.m.': '阳性名词', 'n.f.': '阴性名词', 'v.': '动词', 'adj.': '形容词', 'adv.': '副词', 'loc.': '短语' };
const shown = new Set();      // sentences revealed in blind/dict mode
const recs = {};              // sentence index -> blob url of user's recording
let book = LS.get('ec_wb', []);
const sfav = LS.get('ec_sfav', {});
const pausing = () => mode === 'dict' || mode === 'shadow' || !prefs.cont;
const rl = r => (Number.isInteger(r) ? r.toFixed(1) : String(r)) + 'x';
const setOn = (a, on) => document.querySelectorAll(`[data-act="${a}"]`).forEach(b => b.classList.toggle('on', !!on));

let tt;
function toast(m) {
  const t = $('toast');
  t.textContent = m; t.classList.add('show');
  clearTimeout(tt); tt = setTimeout(() => t.classList.remove('show'), 1600);
}
const copy = x => navigator.clipboard?.writeText(x).then(() => toast('已复制'), () => toast('复制失败'));

function applyPrefs() {
  document.documentElement.dataset.theme = THEMES[prefs.theme];
  document.documentElement.style.setProperty('--fs', FONTS[prefs.font] + 'px');
  document.body.classList.toggle('no-zh', !prefs.zh);
  v.playbackRate = prefs.rate;
  $('rateLbl').textContent = $('rateBtn').textContent = rl(prefs.rate);
  $('abLbl').textContent = !ab ? 'AB' : ab.b == null ? 'A–' : 'A–B';
  setOn('zh', prefs.zh); setOn('cont', prefs.cont); setOn('loop', loop); setOn('blind', blind); setOn('ab', ab);
  setOn('rate', prefs.rate !== 1);
  LS.set('ec_prefs', prefs);
}
function syncEp() {
  setOn('learned', LS.get('ec_learned', []).includes(slug));
  setOn('fav', LS.get('ec_fav', []).includes(slug));
  $('nVocab').textContent = uniqWords().length;
  $('nBook').textContent = book.length;
}

// ---------- markup ----------
function markup(s, kind) {
  const low = s.fr.toLowerCase();
  const hits = [];
  s.words.forEach((w, k) => {
    const at = low.indexOf(w.w.toLowerCase());
    if (at >= 0 && !hits.some(h => at < h.at + h.len && h.at < at + w.w.length)) hits.push({ at, len: w.w.length, k });
  });
  hits.sort((a, b) => a.at - b.at);
  let out = '', pos = 0;
  for (const h of hits) {
    const text = s.fr.slice(h.at, h.at + h.len);
    out += esc(s.fr.slice(pos, h.at));
    if (kind === 'blank') out += '<span class="blank">____</span>';
    else if (kind === 'gap') out += `<input class="gap" data-a="${esc(text)}" size="${Math.max(3, h.len)}" autocapitalize="off" autocomplete="off" spellcheck="false">`;
    else out += `<span class="w${inBook(s.words[h.k]) ? ' saved' : ''}" data-s="${s.i}" data-k="${h.k}">${esc(text)}</span>`;
    pos = h.at + h.len;
  }
  return out + esc(s.fr.slice(pos));
}

function renderList(force) {
  const list = $('list'), fav = sfav[slug] || [];
  list.classList.toggle('blind', !force && (blind || mode === 'dict'));
  list.innerHTML = S.map(s => `
    <div class="s${s.i === cur ? ' active' : ''}${shown.has(s.i) ? ' shown' : ''}" data-i="${s.i}">
      <div class="fr">${markup(s, force || (mode === 'cloze' ? 'blank' : 'hl'))}</div>
      <div class="zh">${esc(s.zh)}</div>
      <div class="foot"><span>#${s.i + 1}</span><span>${fmt(s.start)} – ${fmt(s.end)}</span>
        <span class="acts">
          <button data-a="fav" class="${fav.includes(s.i) ? 'on' : ''}" title="收藏句子">${ic('star')}</button>
          <button data-a="copy" title="复制">${ic('copy')}</button>
          <button data-a="once" title="只播这一句">${ic('music')}</button>
          <button data-a="rec" class="${s.i === recI ? 'rec' : ''}" title="录音跟读">${ic('mic')}</button>
          <button data-a="mine" title="听我的录音" ${recs[s.i] ? '' : 'disabled'}>${ic('head')}</button>
        </span></div>
    </div>`).join('');
}

function renderCur() {
  const s = S[cur], c = $('cur');
  if (!s) return;
  c.dataset.m = mode;
  const zh = `<div class="zh">${esc(s.zh)}</div>`;
  const hidden = blind && !shown.has(cur);
  let body;
  if (mode === 'dict') {
    body = `<textarea id="dict" placeholder="听完这一句，把听到的法语写下来，回车检查" autocapitalize="off" spellcheck="false"></textarea>
      <div class="row"><button class="btn primary" id="check">检查</button><button class="btn" data-act="replay">重听</button><span id="score"></span></div><div id="result"></div>`;
  } else if (hidden) {
    body = `<div class="fr hid">${esc(s.fr)}</div><div class="zh hid">${esc(s.zh)}</div>
      <div class="row"><button class="btn" id="reveal">显示原文</button></div>`;
  } else if (mode === 'cloze') {
    body = `<div class="fr">${markup(s, 'gap')}</div>${zh}
      <div class="row">${s.words.length ? '<button class="btn" id="answer">显示答案</button>' : '<span class="muted small">这一句没有挖空词</span>'}</div>`;
  } else {
    body = `<div class="fr">${markup(s, 'hl')}</div>${zh}`;
    if (mode === 'shadow') body += `<div class="row">
      <button class="btn primary${recI === cur ? ' rec' : ''}" id="rec2">${ic('mic')}${recI === cur ? '停止' : '录音'}</button>
      <button class="btn" id="mine2" ${recs[cur] ? '' : 'disabled'}>${ic('head')}听我的</button>
      <button class="btn" data-act="replay">${ic('music')}听原声</button></div>`;
    if (blind) body += `<div class="row"><button class="btn" id="reveal">隐藏原文</button></div>`;
  }
  c.innerHTML = `<div class="cbody">${body}</div>
    <div class="cfoot"><span class="tag">当前句</span>#${cur + 1} / ${S.length}<span>${fmt(s.start)} – ${fmt(s.end)}</span></div>`;
  const on = (id, f) => $(id) && ($(id).onclick = f);
  on('reveal', () => { shown.has(cur) ? shown.delete(cur) : shown.add(cur); syncShown(); renderCur(); });
  on('answer', () => c.querySelectorAll('.gap').forEach(g => { g.value = g.dataset.a; g.classList.add('ok'); }));
  on('check', checkDict);
  on('rec2', () => toggleRec(cur));
  on('mine2', () => playMine(cur));
  c.querySelectorAll('.gap').forEach(g => g.oninput = () => g.classList.toggle('ok', norm(g.value) === norm(g.dataset.a)));
  if ($('dict')) $('dict').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); checkDict(); } };
}

function checkDict() {
  const s = S[cur];
  const a = s.fr.split(/\s+/), an = a.map(norm), b = norm($('dict').value).split(' ').filter(Boolean);
  // LCS between original words and typed words
  const dp = Array.from({ length: an.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = an.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--)
    dp[i][j] = an[i] && an[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const ok = new Array(a.length).fill(false);
  for (let i = 0, j = 0; i < an.length && j < b.length;) {
    if (an[i] && an[i] === b[j]) { ok[i] = true; i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) i++; else j++;
  }
  const real = an.filter(Boolean).length, hit = ok.filter(Boolean).length;
  $('score').textContent = `${hit} / ${real} 词正确`;
  $('result').innerHTML = `<div class="fr">${a.map((w, i) => `<span class="${ok[i] || !an[i] ? 'ok' : 'bad'}">${esc(w)}</span>`).join(' ')}</div><div class="zh">${esc(s.zh)}</div>`;
  shown.add(cur); syncShown();
}
function syncShown() {
  document.querySelectorAll('.s').forEach(el => el.classList.toggle('shown', shown.has(+el.dataset.i)));
}

// ---------- recording ----------
let recorder, recI = -1;
async function toggleRec(i) {
  if (recorder?.state === 'recording') return recorder.stop();
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const chunks = [];
    v.pause(); recI = i;
    recorder = new MediaRecorder(stream);
    recorder.ondataavailable = e => chunks.push(e.data);
    recorder.onstop = () => {
      stream.getTracks().forEach(t => t.stop());
      recs[i] = URL.createObjectURL(new Blob(chunks, { type: recorder.mimeType }));
      recI = -1; syncRec(); toast('录好了，点耳机图标听自己的');
    };
    recorder.start(); syncRec(); toast('录音中…再点一次停止');
  } catch { toast('无法使用麦克风'); }
}
function syncRec() {
  document.querySelectorAll('.s').forEach(el => {
    const i = +el.dataset.i;
    el.querySelector('[data-a=rec]').classList.toggle('rec', i === recI);
    el.querySelector('[data-a=mine]').disabled = !recs[i];
  });
  if (mode === 'shadow') renderCur();
}
const playMine = i => { if (!recs[i]) return; v.pause(); new Audio(recs[i]).play(); };

// ---------- playback ----------
function setCur(i) {
  cur = i;
  document.querySelectorAll('.s').forEach(el => el.classList.toggle('active', +el.dataset.i === i));
  document.querySelector('.s.active')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  renderCur();
  localStorage.setItem('ec_pos_' + slug, i);
}
function select(i, play) {
  onceEnd = null;
  i = Math.max(0, Math.min(S.length - 1, i));
  setCur(i);
  v.currentTime = S[i].start;
  if (play) v.play();
}
function follow(t) {
  const s = S[cur];
  if (t >= s.start && t < s.end) return;
  const i = S.findIndex(x => t >= x.start && t < x.end);
  if (i >= 0 && i !== cur) setCur(i);
}
const toggle = () => v.paused ? v.play() : v.pause();
setInterval(() => {
  if (!ep || v.paused) return;
  const t = v.currentTime, s = S[cur];
  if (ab && ab.b != null) {
    if (t >= ab.b || t < ab.a - 0.5) v.currentTime = ab.a;
    return follow(t);
  }
  if (onceEnd === cur && t >= s.end) { onceEnd = null; return v.pause(); }
  if (loop) { if (t >= s.end) v.currentTime = s.start; return; }
  if (pausing()) { if (t >= s.end) v.pause(); return; }
  follow(t);
}, 40);
v.addEventListener('play', () => {
  // resuming after an auto-pause at sentence end: move on to the next sentence
  if (pausing() && !loop && !ab && v.currentTime >= S[cur].end - 0.05) select(cur + 1, true);
});
['play', 'pause'].forEach(evt => v.addEventListener(evt, () => {
  $('player').classList.toggle('paused', v.paused);
  $('playIc').innerHTML = ic(v.paused ? 'play' : 'pause');
  $('playLbl').textContent = v.paused ? '播放' : '暂停';
}));
v.addEventListener('loadedmetadata', () => { seek.max = v.duration; $('tdur').textContent = fmt(v.duration); });
v.addEventListener('timeupdate', () => {
  $('tcur').textContent = fmt(v.currentTime);
  if (!seeking) seek.value = v.currentTime;
  seek.style.setProperty('--p', (v.currentTime / (v.duration || 1) * 100) + '%');
});
seek.addEventListener('pointerdown', () => seeking = true);
seek.addEventListener('change', () => seeking = false);
seek.oninput = () => {
  const t = +seek.value;
  v.currentTime = t;
  seek.style.setProperty('--p', (t / (v.duration || 1) * 100) + '%');
  const i = S.findIndex(x => t < x.end);
  if (i >= 0 && i !== cur) setCur(i);
};
$('player').onclick = e => { if (!e.target.closest('a,button')) toggle(); };

// ---------- actions ----------
const act = {
  play: toggle,
  prev: () => select(cur - 1, true),
  next: () => select(cur + 1, true),
  replay: () => select(cur, true),
  loop: () => { loop = !loop; if (loop) ab = null; applyPrefs(); toast(loop ? '单句循环：开' : '单句循环：关'); },
  blind: () => { blind = !blind; applyPrefs(); renderList(); renderCur(); toast(blind ? '盲听：原文已隐藏' : '盲听：关'); },
  ab: () => {
    const t = v.currentTime;
    if (!ab) { ab = { a: t }; toast(`A 点 ${fmt(t)}，到结束位置再点一次`); }
    else if (ab.b == null) {
      if (t <= ab.a + 0.3) return toast('B 点要在 A 点之后');
      ab.b = t; loop = false; v.currentTime = ab.a; v.play();
      toast(`AB 复读 ${fmt(ab.a)} – ${fmt(ab.b)}`);
    } else { ab = null; toast('已取消 AB 复读'); }
    applyPrefs();
  },
  rate: () => { prefs.rate = RATES[(RATES.indexOf(prefs.rate) + 1) % RATES.length]; applyPrefs(); toast('倍速 ' + rl(prefs.rate)); },
  zh: () => { prefs.zh = !prefs.zh; applyPrefs(); toast(prefs.zh ? '显示中文翻译' : '隐藏中文翻译'); },
  cont: () => { prefs.cont = !prefs.cont; applyPrefs(); toast(prefs.cont ? '连播：开' : '连播：关，每句播完暂停'); },
  font: () => { prefs.font = (prefs.font + 1) % FONTS.length; applyPrefs(); toast('字号 ' + FONTS[prefs.font]); },
  theme: () => { prefs.theme = (prefs.theme + 1) % THEMES.length; applyPrefs(); toast('主题：' + THEME_NAMES[prefs.theme]); },
  pdf: () => window.print(),
  pip: async () => {
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else if (v.requestPictureInPicture) await v.requestPictureInPicture();
      else if (v.webkitSetPresentationMode) v.webkitSetPresentationMode('picture-in-picture');
      else throw 0;
    } catch { toast('当前浏览器不支持小窗'); }
  },
  fs: () => v.requestFullscreen ? v.requestFullscreen() : v.webkitEnterFullscreen?.(),
  learned: () => { const on = toggleIn('ec_learned', slug); syncEp(); toast(on ? '已标记为学过' : '已取消学过'); },
  fav: () => { const on = toggleIn('ec_fav', slug); syncEp(); toast(on ? '已收藏本期' : '已取消收藏'); },
  fold: () => document.body.classList.toggle('folded'),
  vocab: () => openVocab(), book: () => openBook(), toc: () => openToc(), more: () => openMore(), help: () => openHelp(),
};
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (b) {
    e.preventDefault();
    if (b.closest('#sheet')) closeSheet();
    return act[b.dataset.act]?.();
  }
  const w = e.target.closest('.w');
  if (w) { hideHover(); openWord(S[+w.dataset.s].words[+w.dataset.k], +w.dataset.s); }
});

// hover a word (mouse only): floating card; click opens the bottom sheet
let hov = null, hovKey = '', hovT;
function hideHover() { hov?.remove(); hov = null; hovKey = ''; }
function showHover(el) {
  const si = +el.dataset.s, w = S[si].words[+el.dataset.k];
  hideHover();
  hov = document.createElement('div');
  hov.className = 'hov';
  hov.innerHTML = wcard(w, '', false, si);
  document.body.append(hov);
  hovKey = el.dataset.s + ':' + el.dataset.k;
  const r = el.getBoundingClientRect(), h = hov.offsetHeight, wd = hov.offsetWidth;
  hov.style.left = Math.max(8, Math.min(r.left, innerWidth - wd - 8)) + 'px';
  hov.style.top = (r.bottom + 6 + h < innerHeight ? r.bottom + 6 : Math.max(8, r.top - h - 6)) + 'px';
}
if (matchMedia('(hover: hover)').matches) document.addEventListener('mouseover', e => {
  const el = e.target.closest('.w');
  clearTimeout(hovT);
  if (el) { if (el.dataset.s + ':' + el.dataset.k !== hovKey) hovT = setTimeout(() => showHover(el), 200); }
  else if (!e.target.closest('.hov')) hovT = setTimeout(hideHover, 250);
});
$('modes').onclick = e => {
  const m = e.target.dataset.m;
  if (!m) return;
  mode = m;
  document.querySelectorAll('#modes button').forEach(b => b.classList.toggle('on', b === e.target));
  document.body.dataset.mode = m;
  renderList(); renderCur();
};
$('list').onclick = e => {
  if (e.target.closest('.w')) return;
  const el = e.target.closest('.s');
  if (!el) return;
  const i = +el.dataset.i, b = e.target.closest('[data-a]');
  if (!b) return select(i, true);
  const s = S[i];
  ({
    fav: () => {
      const arr = sfav[slug] ||= [], n = arr.indexOf(i);
      n >= 0 ? arr.splice(n, 1) : arr.push(i);
      LS.set('ec_sfav', sfav); b.classList.toggle('on', n < 0);
      toast(n < 0 ? '已收藏这句' : '已取消收藏');
    },
    copy: () => copy(`${s.fr}\n${s.zh}`),
    once: () => { select(i, true); onceEnd = i; },
    rec: () => toggleRec(i),
    mine: () => playMine(i),
  })[b.dataset.a]();
};
const KEYS = { ' ': 'play', ArrowLeft: 'prev', ArrowRight: 'next', r: 'replay', l: 'loop', b: 'blind', a: 'ab' };
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') return closeSheet();
  if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.metaKey || e.ctrlKey) return;
  if (KEYS[e.key]) { e.preventDefault(); act[KEYS[e.key]](); }
});
addEventListener('beforeprint', () => renderList('hl'));
addEventListener('afterprint', () => renderList());

// ---------- sheets ----------
let sheetBack = null;
function openSheet(html, view, back) {
  sheetBack = back || null;
  const sh = $('sheet');
  sh.dataset.view = view;
  sh.innerHTML = '<div class="grab"></div>' + html;
  $('sheetBg').hidden = false;
  applyPrefs();
}
const closeSheet = () => { $('sheetBg').hidden = true; };
const head = (title, chips = '') => `<div class="sh-head">
  ${sheetBackBtn()}<div class="sh-t"><h2>${title}</h2><div class="chips">${chips}</div></div>
  <button class="x" data-x>${ic('x')}</button></div>`;
const sheetBackBtn = () => '<button class="x bk" data-bk hidden>' + ic('back') + '</button>';
const chip = t => `<span class="chip">${t}</span>`;
const empty = t => `<p class="empty">${t}</p>`;
$('sheetBg').onclick = e => { if (e.target === $('sheetBg')) closeSheet(); };

const inBook = w => book.some(b => b.lemma === w.lemma);
function saveBook() { LS.set('ec_wb', book); syncEp(); }
function uniqWords() {
  const m = new Map();
  S.forEach(s => s.words.forEach(w => m.has(w.lemma) || m.set(w.lemma, { w, si: s.i })));
  return [...m.values()];
}
const findWord = lemma => uniqWords().find(x => x.w.lemma === lemma)?.w || book.find(b => b.lemma === lemma);

function wcard(w, src, inBookView, si) {
  return `<div class="wcard" data-lemma="${esc(w.lemma)}" data-si="${si ?? w.si ?? ''}">
    <div class="wc-top"><b>${esc(w.lemma || w.w)}</b><i>${esc(POS[w.pos] || w.pos)}</i></div>
    <div class="ipa">${w.ipa ? `[${esc(w.ipa)}]` : ''}<button class="ib" data-say title="朗读">${ic('vol')}</button></div>
    <hr>
    ${w.def ? `<div class="lab">MEANING</div><div class="def">${esc(w.def)}</div>` : ''}
    <div class="zhm">${esc(w.zh)}</div>
    ${w.ex_fr ? `<div class="ex"><div class="lab">EXAMPLE</div><div class="exf">${esc(w.ex_fr)}</div><div class="exz">${esc(w.ex_zh)}</div></div>` : ''}
    ${src ? `<div class="ex src"><div class="lab">原句</div><div class="exf">${esc(src)}</div></div>` : ''}
    ${w.cefr ? `<span class="cefr">CEFR-${esc(w.cefr)}</span>` : ''}
    <hr>
    <div class="wc-acts">
      ${inBookView && w.ep ? `<button data-go title="回到原句">${ic('link')}</button>` : ''}
      <button data-detail title="法语助手详解">详</button>
      <button data-save class="${inBook(w) ? 'on' : ''}" title="${inBook(w) ? '移出生词本' : '加入生词本'}">${ic('star')}</button>
      <button data-copyw title="复制">${ic('copy')}</button>
    </div>
  </div>`;
}
function openWord(w, si, back) {
  const n = S.filter(s => s.words.some(x => x.lemma === w.lemma)).length;
  openSheet(head(esc(w.lemma), chip(esc(POS[w.pos] || w.pos)) + (n ? chip(`本期出现 ${n} 次`) : '') + (w.cefr ? chip(esc(w.cefr)) : '')) +
    wcard(w, S[si]?.fr, false, si), 'word', back);
}
function openVocab() {
  const ws = uniqWords();
  openSheet(head('本期重点词', chip(`${ws.length} 个`) + chip('点开看详解')) + (ws.length ? `<div class="vgrid">${ws.map(({ w, si }) =>
    `<button class="vitem${inBook(w) ? ' saved' : ''}" data-lemma="${esc(w.lemma)}" data-si="${si}"><b>${esc(w.lemma)}</b><span>${esc(w.zh)}</span></button>`).join('')}</div>` : empty('这一期没有重点词')), 'vocab');
}
function openBook() {
  openSheet(head('生词本', chip(`${book.length} 个`)) + (book.length
    ? `<div class="bgrid">${[...book].reverse().map(w => wcard(w, w.fr, true)).join('')}</div>`
    : empty('点句子里高亮的词，再点 ☆ 加入生词本')), 'book');
}
function openToc() {
  const L = LS.get('ec_learned', []), F = LS.get('ec_fav', []), un = localStorage.getItem('ec_unlocked') === '1';
  openSheet(head('目录', chip(`${EPS.length} 期`)) + `<div class="toc">${EPS.map((e, n) => `
    <a class="ti${e.slug === slug ? ' here' : ''}" href="learn.html?ep=${encodeURIComponent(e.slug)}">
      <img src="${MEDIA_BASE + esc(e.cover)}" alt="">
      <div><small>第 ${n + 1} 期${L.includes(e.slug) ? ' · 已学习' : ''}${F.includes(e.slug) ? ' · ★' : ''}</small>
      <b>${esc(e.title)}</b><span>${esc(e.title_zh)}</span></div>
      ${e.free ? '<em>免费</em>' : un ? '' : '<em class="lock">需兑换码</em>'}
    </a>`).join('')}</div>`, 'toc');
}
function openMore() {
  const t = (a, i, l) => `<button data-act="${a}"><i>${ic(i)}</i>${l}</button>`;
  openSheet(head('更多') + `<div class="moregrid">${t('loop', 'repeat', '单句循环')}${t('cont', 'cont', '连播')}${t('zh', 'cc', '中文字幕')}
    ${t('font', 'type', '字号')}${t('theme', 'palette', '主题')}${t('fs', 'full', '全屏')}${t('pip', 'pip', '小窗')}${t('pdf', 'print', 'PDF')}${t('help', 'book', '使用教程')}</div>`, 'more');
}
function openHelp() {
  openSheet(head('使用教程') + `<div class="help">
    <p><b>双语</b> 看着原文和翻译跟着视频走，点高亮词看详解、加生词本。</p>
    <p><b>跟读</b> 每句播完自动暂停，点 🎤 录下自己的声音，点 🎧 对比原声。</p>
    <p><b>挖空</b> 重点词变成空格，在当前句卡片里填空，填对变绿。</p>
    <p><b>听写</b> 原文隐藏，每句播完暂停，写下听到的内容，回车检查。</p>
    <p><b>盲听</b> 任何模式下都能把原文模糊掉，先听再看。</p>
    <p><b>AB 复读</b> 点一次设 A 点，再点一次设 B 点，循环这一段；第三次取消。</p>
    <p><b>连播</b> 关掉后每句播完都会暂停。</p>
    <p class="muted">键盘：空格 播放/暂停 · ← → 上下句 · R 重听 · L 单句循环 · B 盲听 · A AB 复读</p></div>`, 'help');
}
$('sheet').addEventListener('click', e => {
  if (e.target.closest('[data-x]')) return closeSheet();
  if (e.target.closest('[data-bk]')) return sheetBack?.();
  const vi = e.target.closest('.vitem');
  if (vi) return openWord(findWord(vi.dataset.lemma), +vi.dataset.si, openVocab);
});
// word card buttons (bottom sheet and hover card)
document.addEventListener('click', e => {
  const card = e.target.closest('.wcard');
  if (!card) return;
  const w = findWord(card.dataset.lemma), b = e.target.closest('button');
  if (!w || !b) return;
  if (b.hasAttribute('data-say')) {
    const u = new SpeechSynthesisUtterance(w.lemma);
    u.lang = 'fr-FR'; u.rate = 0.85;
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  } else if (b.hasAttribute('data-detail')) {
    window.open('https://www.frdic.com/dicts/fr/' + encodeURIComponent(w.lemma), '_blank', 'noopener');
  } else if (b.hasAttribute('data-copyw')) {
    copy([w.lemma, w.ipa && `[${w.ipa}]`, w.zh, w.def].filter(Boolean).join('  '));
  } else if (b.hasAttribute('data-go')) {
    if (w.ep === slug) { closeSheet(); hideHover(); select(w.si, true); } else location.href = `learn.html?ep=${encodeURIComponent(w.ep)}`;
  } else if (b.hasAttribute('data-save')) {
    const add = !inBook(w);
    if (add) { const si = +card.dataset.si; book.push({ ...w, fr: S[si]?.fr || '', ep: slug, si }); }
    else book = book.filter(x => x.lemma !== w.lemma);
    saveBook(); renderList(); renderCur();
    toast(add ? '已加入生词本' : '已移出生词本');
    if (card.closest('#sheet') && $('sheet').dataset.view === 'book') openBook();
    else { b.classList.toggle('on', add); b.title = add ? '移出生词本' : '加入生词本'; }
  }
});
// show back button only when the sheet was opened from a list
new MutationObserver(() => { const bk = $('sheet').querySelector('[data-bk]'); if (bk) bk.hidden = !sheetBack; })
  .observe($('sheet'), { childList: true });

// ---------- access ----------
async function sha256(s) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}
$('redeem').onclick = async () => {
  const hashes = await fetch('data/codes.json').then(r => r.json()).catch(() => []);
  if (hashes.includes(await sha256($('code').value.trim().toUpperCase()))) {
    localStorage.setItem('ec_unlocked', '1'); location.reload();
  } else $('lockMsg').textContent = '兑换码无效';
};

// ---------- boot ----------
fillIcons();
applyPrefs();
document.body.dataset.mode = mode;
Promise.all([
  fetch(`data/${encodeURIComponent(slug)}.json`).then(r => r.json()),
  fetch('data/episodes.json').then(r => r.json()).catch(() => []),
]).then(([data, eps]) => {
  ep = data; S = data.sentences; EPS = eps;
  const n = eps.findIndex(e => e.slug === slug) + 1;
  $('epno').textContent = $('vtitle').textContent = n ? `第 ${n} 期` : '';
  $('title').textContent = `${data.title}${data.title_zh ? ' · ' + data.title_zh : ''}`;
  $('ptitle').textContent = data.title;
  document.title = `${data.title} · Écoute`;
  syncEp();
  const hist = LS.get('ec_hist', {}); hist[slug] = Date.now(); LS.set('ec_hist', hist);
  if (!data.free && localStorage.getItem('ec_unlocked') !== '1') return $('lock').hidden = false;
  v.src = MEDIA_BASE + data.video; v.poster = MEDIA_BASE + data.cover;
  renderList();
  const saved = +localStorage.getItem('ec_pos_' + slug) || 0;
  v.addEventListener('loadedmetadata', () => select(Math.min(saved, S.length - 1), false), { once: true });
  renderCur();
});
