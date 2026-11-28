const $ = id => document.getElementById(id);
const $$ = s => document.querySelectorAll(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const norm = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’`]/g, "'").replace(/[^a-z0-9' ]/g, ' ').replace(/\s+/g, ' ').trim();
const fmt = t => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const LS = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set: (k, val) => localStorage.setItem(k, JSON.stringify(val)),
};
const toggleIn = (k, x) => { const a = LS.get(k, []), n = a.indexOf(x); n >= 0 ? a.splice(n, 1) : a.push(x); LS.set(k, a); return n < 0; };

const slug = new URLSearchParams(location.search).get('ep');
const v = $('v'), seeks = [$('seek'), $('imseek')];
let ep, S = [], EPS = [], cur = 0;
// parts: a long episode is split into chapters; ?p=N plays only part N, ?p=all the whole episode
const pq = new URLSearchParams(location.search).get('p'), pk = +pq || 0;
let parts = [], part = null, V = [];      // V = sentences of the current part (or all)
const inView = i => V.length && i >= V[0].i && i <= V.at(-1).i;
const T0 = () => part ? S[part.a].start : 0;
const T1 = () => part ? S[part.b].end : v.duration || 0;
const partUrl = k => `learn.html?ep=${encodeURIComponent(slug)}&p=${k}`;
const partProg = () => LS.get('ec_pprog', {})[slug] || {};
let mode = 'bi', biSub = 'bi', dictSub = 'word';    // biSub: bi | fr ; dictSub: word | sent
let blind = false, seg = null, onceEnd = null, seeking = false, reps = 0, immersive = false;
const prefs = Object.assign({ fs: 17, theme: 0, cont: true, rate: 1, loopN: 1, loopAudio: false, osd: false, pin: false, autoNext: false, imSub: 'bi' },
  LS.get('ec_prefs', {}));
if (typeof prefs.fs !== 'number' || prefs.fs < 12) prefs.fs = 17;
const RATES = [0.5, 0.75, 1, 1.25, 1.5];
const THEME_INFO = [
  ['Warm Ivory', '纸感明亮，适合阅读式学习。'],
  ['Midnight Indigo', '冷静深色，适合长时间沉浸精听。'],
  ['Mint Paper', '清爽护眼，适合白天长时间学习。'],
];
const POS = { 'n.m.': '阳性名词', 'n.f.': '阴性名词', 'v.': '动词', 'adj.': '形容词', 'adv.': '副词', 'loc.': '短语' };
const CATS = { vocab: '单词', colloc: '搭配', pattern: '句型', slang: '口语', term: '专有/外来', interj: '语气词', grammar: '语法' };
const GROUP = { vocab: '词汇', slang: '词汇', term: '词汇', interj: '词汇', colloc: '表达', pattern: '表达', grammar: '表达' };
const cat = w => CATS[w.cat] ? w.cat : 'vocab';
const shown = new Set();      // sentences revealed (blind / dictation)
const recs = {};              // sentence index -> blob url of user's recording
let book = LS.get('ec_wb', []);
let sfav = LS.get('ec_sfav', {});
const pausing = () => !immersive && (!prefs.cont || mode === 'dict' || mode === 'shadow');
const rl = r => (Number.isInteger(r) ? r.toFixed(1) : String(r)) + 'x';
const setOn = (a, on) => $$(`[data-act="${a}"]`).forEach(b => b.classList.toggle('on', !!on));
const hideText = () => blind || mode === 'dict';

let tt;
function toast(m) {
  const t = $('toast');
  t.textContent = m; t.classList.add('show');
  clearTimeout(tt); tt = setTimeout(() => t.classList.remove('show'), 1600);
}
const copy = x => navigator.clipboard?.writeText(x).then(() => toast('已复制'), () => toast('复制失败'));

function applyPrefs() {
  document.documentElement.dataset.theme = THEMES[prefs.theme];
  document.documentElement.style.setProperty('--fs', prefs.fs + 'px');
  document.body.classList.toggle('fr-only', mode === 'bi' && biSub === 'fr');
  document.body.classList.toggle('pin', prefs.pin);
  v.playbackRate = prefs.rate;
  $('rateLbl').textContent = rl(prefs.rate);
  $$('.rateTxt').forEach(e => e.textContent = rl(prefs.rate));
  $$('.loopTxt').forEach(e => e.textContent = prefs.loopN === 1 ? '循环' : `循环×${prefs.loopN === 0 ? '∞' : prefs.loopN}`);
  $('biLbl').textContent = biSub === 'fr' ? 'FR' : '双语';
  $('dictLbl').textContent = dictSub === 'word' ? '听写词' : '听写句子';
  setOn('cont', !pausing()); setOn('loop', prefs.loopN !== 1); setOn('blind', blind); setOn('seg', seg);
  setOn('rate', prefs.rate !== 1); setOn('osd', prefs.osd); setOn('pin', prefs.pin);
  $$('[data-ims]').forEach(b => b.classList.toggle('on', b.dataset.ims === prefs.imSub));
  LS.set('ec_prefs', prefs);
}
function syncEp() {
  setOn('learned', LS.get('ec_learned', []).includes(slug));
  setOn('fav', LS.get('ec_fav', []).includes(slug));
  $('nVocab').textContent = uniqWords().length;
  $('nBook').textContent = book.length;
}

// ---------- markup ----------
// kind: hl (colored chips) | cloze (hidden chips, tap to reveal) | dict (inputs)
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
    const text = s.fr.slice(h.at, h.at + h.len), w = s.words[h.k], c = 'c-' + cat(w);
    out += esc(s.fr.slice(pos, h.at));
    if (kind === 'cloze') out += `<button class="cz ${c}" data-t="${esc(text)}">????</button>`;
    else if (kind === 'dict') out += `<input class="dz ${c}" data-a="${esc(text)}" style="width:${Math.max(4, text.length + 2)}ch" autocapitalize="off" autocomplete="off" spellcheck="false">`;
    else out += `<span class="w ${c}${inBook(w) ? ' saved' : ''}" data-s="${s.i}" data-k="${h.k}">${esc(text)}</span>`;
    pos = h.at + h.len;
  }
  return out + esc(s.fr.slice(pos));
}

const acts = (s, fav) => `<span class="acts">
  ${hideText() ? `<button data-a="eye" title="显示原文">${ic('eye')}</button>` : ''}
  <button data-a="fav" class="${fav.includes(s.i) ? 'on' : ''}" title="收藏句子">${ic('star')}</button>
  <button data-a="copy" title="复制">${ic('copy')}</button>
  <button data-a="once" title="播放原音">${ic('music')}</button>
  <button data-a="rec" class="${s.i === recI ? 'rec' : ''}" title="录音">${ic('mic')}</button>
  <button data-a="mine" title="播放录音" ${recs[s.i] ? '' : 'disabled'}>${ic('head')}</button>
</span>`;

function sentBody(s) {
  if (mode === 'cloze') return `<div class="fr">${markup(s, 'cloze')}</div>`;
  if (mode === 'dict' && dictSub === 'word') return `<div class="fr">${markup(s, 'dict')}</div><div class="ans fr">${esc(s.fr)}</div>`;
  if (mode === 'dict') return `<textarea class="fd" placeholder="输入第 ${s.i + 1} 句完整听写，回车检查" autocapitalize="off" spellcheck="false"></textarea><div class="dres"></div><div class="ans fr">${esc(s.fr)}</div>`;
  return `<div class="fr">${markup(s, 'hl')}</div><div class="zh">${esc(s.zh)}</div>`;
}

function renderList(force) {
  const list = $('list'), fav = sfav[slug] || [];
  list.className = 'list' + (!force && blind && mode !== 'dict' ? ' blind' : '');
  if (!force && mode === 'shadow') return renderStage();
  list.innerHTML = V.map(s => `
    <div class="s${s.i === cur ? ' active' : ''}${shown.has(s.i) ? ' shown' : ''}" data-i="${s.i}">
      ${force ? `<div class="fr">${esc(s.fr)}</div><div class="zh">${esc(s.zh)}</div>` : sentBody(s)}
      <div class="foot"><span>#${s.i + 1}</span><span>${fmt(s.start)} – ${fmt(s.end)}</span>${acts(s, fav)}</div>
    </div>`).join('');
}
function renderStage() {
  const s = S[cur];
  if (!s) return;
  $('list').innerHTML = `<div class="stage-card${blind && !shown.has(cur) ? ' hidden' : ''}">
    <div class="fr">${markup(s, 'hl')}</div><div class="zh">${esc(s.zh)}</div>
    <div class="tchips"><span>#${s.i + 1}</span><span>${fmt(s.start)} – ${fmt(s.end)}</span><span>${(s.end - s.start).toFixed(1)}s</span></div>
    ${blind ? `<button class="btn" data-a="eye">${shown.has(cur) ? '隐藏原文' : '显示原文'}</button>` : ''}
    <p class="muted small">听原音 → 点「录音」跟读 → 点「回放」对比</p></div>`;
}

function renderCur() {
  const s = S[cur], c = $('cur');
  if (!s) return;
  c.dataset.m = mode;
  let body;
  if (hideText() && !shown.has(cur)) {
    body = `<div class="fr hid">${esc(s.fr)}</div><div class="zh hid">${esc(s.zh)}</div>
      <div class="row"><button class="btn" id="reveal">${ic('eye')}显示原文</button><button class="btn" data-act="replay">${ic('music')}重听</button></div>`;
  } else {
    body = `<div class="fr">${markup(s, mode === 'cloze' ? 'cloze' : 'hl')}</div>${mode === 'cloze' ? '' : `<div class="zh">${esc(s.zh)}</div>`}`;
    if (hideText()) body += `<div class="row"><button class="btn" id="reveal">隐藏原文</button></div>`;
  }
  c.innerHTML = `<div class="cbody">${body}</div>
    <div class="cfoot"><span class="tag">当前句</span>#${cur - V[0].i + 1} / ${V.length}<span>${fmt(s.start)} – ${fmt(s.end)}</span></div>`;
  if ($('reveal')) $('reveal').onclick = () => reveal(cur);
  renderOsd();
}
function renderOsd() {
  const s = S[cur], o = $('osd'), im = $('imsub');
  o.hidden = immersive || !prefs.osd || !s || (hideText() && !shown.has(cur));
  if (!o.hidden) o.innerHTML = `<b>${esc(s.fr)}</b>${biSub === 'fr' ? '' : `<span>${esc(s.zh)}</span>`}`;
  im.hidden = !immersive || !s || prefs.imSub === 'none';
  if (!im.hidden) im.innerHTML = (prefs.imSub === 'zh' ? '' : `<b>${esc(s.fr)}</b>`) + (prefs.imSub === 'fr' ? '' : `<span>${esc(s.zh)}</span>`);
}
function reveal(i) {
  shown.has(i) ? shown.delete(i) : shown.add(i);
  const el = document.querySelector(`.s[data-i="${i}"]`);
  el?.classList.toggle('shown', shown.has(i));
  if (mode === 'dict' && dictSub === 'word' && el && shown.has(i))
    el.querySelectorAll('.dz').forEach(d => { if (!d.classList.contains('ok')) { d.value = d.dataset.a; d.classList.add('given'); } });
  if (i === cur) renderCur();
  if (mode === 'shadow') renderStage();
}

function diff(orig, typed) {
  const a = orig.split(/\s+/), an = a.map(norm), b = norm(typed).split(' ').filter(Boolean);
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
  return `<div class="score">${hit} / ${real} 词正确</div><div class="fr">${a.map((w, i) => `<span class="${ok[i] || !an[i] ? 'ok' : 'bad'}">${esc(w)}</span>`).join(' ')}</div>`;
}
$('list').addEventListener('input', e => {
  const d = e.target.closest('.dz');
  if (d) d.classList.toggle('ok', norm(d.value) === norm(d.dataset.a));
});
$('list').addEventListener('keydown', e => {
  const t = e.target.closest('.fd');
  if (t && e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    const i = +t.closest('.s').dataset.i;
    t.nextElementSibling.innerHTML = diff(S[i].fr, t.value);
  }
});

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
      recI = -1; syncRec(); toast('录好了，点「回放」听自己的');
    };
    recorder.start(); syncRec(); toast('录音中…再点一次停止');
  } catch { toast('无法使用麦克风'); }
}
function syncRec() {
  $$('.s').forEach(el => {
    const i = +el.dataset.i;
    el.querySelector('[data-a=rec]')?.classList.toggle('rec', i === recI);
    const m = el.querySelector('[data-a=mine]');
    if (m) m.disabled = !recs[i];
  });
  setOn('rec', recI >= 0);
  $$('.recTxt').forEach(e => e.textContent = recI >= 0 ? '停止' : '录音');
}
const playMine = i => { if (!recs[i]) return toast('这一句还没有录音'); v.pause(); new Audio(recs[i]).play(); };

// ---------- playback ----------
function setCur(i) {
  cur = i; reps = 0;
  $('player').classList.remove('audio');
  $$('.s').forEach(el => el.classList.toggle('active', +el.dataset.i === i));
  document.querySelector('.s.active')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  if (mode === 'shadow') renderStage();
  renderCur();
  localStorage.setItem('ec_pos_' + slug, i);
  const prog = LS.get('ec_prog', {}), p = Math.round((i + 1) / S.length * 100);
  if (p > (prog[slug] || 0)) { prog[slug] = p; LS.set('ec_prog', prog); }
  if (part) {
    const pp = LS.get('ec_pprog', {}), m = pp[slug] ||= {}, q = Math.round((i - part.a + 1) / V.length * 100);
    if (q > (m[pk] || 0)) { m[pk] = q; LS.set('ec_pprog', pp); }
  }
}
function select(i, play) {
  onceEnd = null;
  i = Math.max(V[0].i, Math.min(V.at(-1).i, i));
  setCur(i);
  v.currentTime = S[i].start;
  if (play) v.play();
}
function follow(t) {
  const s = S[cur];
  if (t >= s.start && t < s.end) return;
  const i = S.findIndex(x => t >= x.start && t < x.end);
  if (i >= 0 && i !== cur && inView(i)) setCur(i);
}
const toggle = () => v.paused ? v.play() : v.pause();
setInterval(() => {
  if (!ep || v.paused) return;
  const t = v.currentTime, s = S[cur];
  if (part && t >= S[part.b].end - 0.05) { v.pause(); return showParts(true); }
  if (immersive) $('imsub').classList.toggle('gap', t < s.start - 0.3 || t > s.end + 0.5);
  if (seg) {
    if (t >= S[seg.b].end || t < S[seg.a].start - 0.5) v.currentTime = S[seg.a].start;
    return follow(t);
  }
  if (t >= s.end && t < s.end + 0.6) {
    if (onceEnd === cur) { onceEnd = null; return v.pause(); }
    if (!immersive && (prefs.loopN === 0 || reps < prefs.loopN - 1)) {
      reps++; v.currentTime = s.start;
      $('player').classList.toggle('audio', prefs.loopAudio);
      return;
    }
    if (pausing()) return v.pause();
  }
  follow(t);
}, 40);
v.addEventListener('play', () => {
  // resuming after an auto-pause at sentence end: move on to the next sentence
  if (part && v.currentTime >= S[part.b].end - 0.1) return select(part.a, true);   // replay the part
  if (part && cur >= part.b && pausing() && v.currentTime >= S[cur].end - 0.05) { v.pause(); return showParts(true); }
  if (pausing() && !seg && v.currentTime >= S[cur].end - 0.05) select(cur + 1, true);
});
['play', 'pause'].forEach(evt => v.addEventListener(evt, () => {
  $('player').classList.toggle('paused', v.paused);
  document.body.classList.toggle('playing', !v.paused);
  $$('.pi').forEach(e => e.innerHTML = ic(v.paused ? 'play' : 'pause'));
  $$('.pl').forEach(e => e.textContent = v.paused ? '播放' : '暂停');
  if (immersive) imPoke();
}));
v.addEventListener('ended', () => {
  if (!prefs.autoNext) return;
  const n = EPS.findIndex(e => e.slug === slug);
  if (EPS[n + 1]) location.href = `learn.html?ep=${encodeURIComponent(EPS[n + 1].slug)}&autoplay=1`;
});
v.addEventListener('loadedmetadata', () => {
  seeks.forEach(k => { k.min = T0(); k.max = T1(); });
  $('tdur').textContent = $('imdur').textContent = fmt(T1() - T0());
});
v.addEventListener('timeupdate', () => {
  $('tcur').textContent = $('imcur').textContent = fmt(Math.max(0, v.currentTime - T0()));
  seeks.forEach(k => {
    if (!seeking) k.value = v.currentTime;
    k.style.setProperty('--p', ((v.currentTime - T0()) / (T1() - T0() || 1) * 100) + '%');
  });
});
seeks.forEach(k => {
  k.addEventListener('pointerdown', () => seeking = true);
  k.addEventListener('change', () => seeking = false);
  k.oninput = () => {
    const t = +k.value;
    v.currentTime = t;
    seeks.forEach(x => x.style.setProperty('--p', ((t - T0()) / (T1() - T0() || 1) * 100) + '%'));
    const i = S.findIndex(x => t < x.end);
    if (i >= 0 && i !== cur && inView(i)) setCur(i);
  };
});
let lastPointer = 'mouse';
$('player').addEventListener('pointerdown', e => lastPointer = e.pointerType);
$('player').addEventListener('pointermove', e => { if (immersive && e.pointerType === 'mouse') imPoke(); });
$('player').onclick = e => {
  if (e.target.closest('a,button,input,.imtop,.imbot')) return;
  // touch: first tap only brings the controls back
  if (immersive && lastPointer !== 'mouse' && !document.body.classList.contains('imshow')) return imPoke();
  toggle();
};

// ---------- immersive (看剧) ----------
let imT;
function imPoke() {
  document.body.classList.add('imshow');
  clearTimeout(imT);
  imT = setTimeout(() => { if (!v.paused) document.body.classList.toggle('imshow', false); }, 2500);
}
const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement;
function setImmersive(on) {
  immersive = on;
  document.body.classList.toggle('immersive', on);
  if (on) {
    seg = null; reps = 0; $('player').classList.toggle('audio', false);
    $('imtitle').textContent = $('title').textContent;
    document.querySelector('.imtip').hidden = !(Install.ios && Install.canInstall());
    const el = document.documentElement;
    (el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen?.())?.then?.(() => screen.orientation?.lock?.('landscape').catch(() => {}), () => {});
    imPoke();
  } else if (fsEl()) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
  applyPrefs(); renderOsd();
}
['fullscreenchange', 'webkitfullscreenchange'].forEach(t => document.addEventListener(t, () => { if (!fsEl() && immersive) setImmersive(false); }));
document.querySelector('.imsubs').onclick = e => {
  const b = e.target.closest('[data-ims]');
  if (!b) return;
  prefs.imSub = b.dataset.ims; applyPrefs(); renderOsd(); imPoke();
};

// ---------- actions ----------
const act = {
  play: toggle,
  prev: () => select(cur - 1, true),
  next: () => select(cur + 1, true),
  replay: () => select(cur, true),
  orig: () => { select(cur, true); onceEnd = cur; },
  seg1: () => v.paused ? select(cur, true) : v.pause(),
  rec: () => toggleRec(cur),
  mine: () => playMine(cur),
  blind: () => { blind = !blind; applyPrefs(); renderList(); renderCur(); toast(blind ? '盲听：原文已隐藏' : '盲听：关'); },
  rate: () => { prefs.rate = RATES[(RATES.indexOf(prefs.rate) + 1) % RATES.length]; applyPrefs(); toast('倍速 ' + rl(prefs.rate)); },
  osd: () => { prefs.osd = !prefs.osd; applyPrefs(); renderOsd(); toast(prefs.osd ? '视频内字幕：开' : '视频内字幕：关'); },
  pin: () => { prefs.pin = !prefs.pin; applyPrefs(); toast(prefs.pin ? '标题常驻：开' : '标题常驻：关，播放时自动隐藏'); },
  cont: () => {
    if (mode === 'dict' || mode === 'shadow') return toast('听写和跟读模式固定为逐句暂停');
    prefs.cont = !prefs.cont; applyPrefs(); toast(prefs.cont ? '连播：自动继续' : '逐句暂停：每句播完暂停');
  },
  loop: () => openLoop(), font: () => openFont(), theme: () => openTheme(), seg: () => openSeg(),
  pdf: () => window.print(),
  pip: async () => {
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else if (v.requestPictureInPicture) await v.requestPictureInPicture();
      else if (v.webkitSetPresentationMode) v.webkitSetPresentationMode('picture-in-picture');
      else throw 0;
    } catch { toast('当前浏览器不支持小窗'); }
  },
  immersive: () => setImmersive(!immersive),
  learned: () => { const on = toggleIn('ec_learned', slug); syncEp(); toast(on ? '已标记为学过' : '已取消学过'); },
  fav: () => { const on = toggleIn('ec_fav', slug); syncEp(); toast(on ? '已收藏本期' : '已取消收藏'); },
  fold: () => document.body.classList.toggle('folded'),
  vocab: () => openVocab(), book: () => openBook(), toc: () => openToc(), more: () => openMore(), help: () => openHelp(), install: () => Install.open(),
  account: () => Auth.menu(),
};
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (b) {
    e.preventDefault();
    if (b.closest('#sheet') && !b.closest('.keep')) closeSheet();
    return act[b.dataset.act]?.();
  }
  const w = e.target.closest('.w');
  if (w) { hideHover(); openWord(S[+w.dataset.s].words[+w.dataset.k], +w.dataset.s); }
});
$('modes').onclick = e => {
  const b = e.target.closest('button[data-m]');
  if (!b) return;
  const m = b.dataset.m;
  if (m === mode && m === 'bi') biSub = biSub === 'bi' ? 'fr' : 'bi';
  if (m === mode && m === 'dict') dictSub = dictSub === 'word' ? 'sent' : 'word';
  mode = m;
  $$('#modes button').forEach(x => x.classList.toggle('on', x === b));
  document.body.dataset.mode = m;
  applyPrefs(); renderList(); renderCur();
  document.querySelector('.s.active')?.scrollIntoView({ block: 'nearest' });
};
$('list').onclick = e => {
  if (e.target.closest('.w')) return;
  const cz = e.target.closest('.cz');
  if (cz) { cz.classList.toggle('rev'); cz.textContent = cz.classList.contains('rev') ? cz.dataset.t : '????'; return; }
  if (e.target.closest('.dz,.fd')) return;
  const b = e.target.closest('[data-a]');
  if (b && mode === 'shadow') return b.dataset.a === 'eye' && reveal(cur);
  const el = e.target.closest('.s');
  if (!el) return;
  const i = +el.dataset.i, s = S[i];
  if (!b) return select(i, true);
  ({
    eye: () => reveal(i),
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
const KEYS = { ' ': 'play', ArrowLeft: 'prev', ArrowRight: 'next', r: 'replay', b: 'blind', f: 'immersive' };
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') return immersive ? setImmersive(false) : closeSheet();
  if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.metaKey || e.ctrlKey) return;
  if (KEYS[e.key]) { e.preventDefault(); act[KEYS[e.key]](); }
});
addEventListener('beforeprint', () => renderList('print'));
addEventListener('afterprint', () => renderList());

// ---------- sheets ----------
let sheetBack = null, sheetRender = null;
function openSheet(html, view, back) {
  sheetBack = back || null;
  const sh = $('sheet');
  sh.dataset.view = view;
  sh.innerHTML = '<div class="grab"></div>' + html;
  sh.querySelector('[data-bk]')?.toggleAttribute('hidden', !sheetBack);
  $('sheetBg').hidden = false;
  applyPrefs();
}
const closeSheet = () => { $('sheetBg').hidden = true; sheetRender = null; };
const head = (title, chips = '') => `<div class="sh-head">
  <button class="x bk" data-bk hidden>${ic('back')}</button><div class="sh-t"><h2>${title}</h2><div class="chips">${chips}</div></div>
  <button class="x" data-x>${ic('x')}</button></div>`;
const chip = (t, c = '') => `<span class="chip ${c}">${t}</span>`;
const empty = t => `<p class="empty">${t}</p>`;
const doneBtn = '<button class="btn primary done" data-x>完成</button>';
$('sheetBg').onclick = e => { if (e.target === $('sheetBg')) closeSheet(); };

const inBook = w => book.some(b => b.lemma === w.lemma);
function saveBook() { LS.set('ec_wb', book); syncEp(); }
function uniqWords(list = V) {
  const m = new Map();
  list.forEach(s => s.words.forEach(w => m.has(w.lemma) || m.set(w.lemma, { w, si: s.i })));
  return [...m.values()];
}
const findWord = lemma => uniqWords().find(x => x.w.lemma === lemma)?.w || book.find(b => b.lemma === lemma);
const countIn = w => S.filter(s => s.words.some(x => x.lemma === w.lemma)).length;

// opts: { src, si, go, ep, hideW, hideZ }
function wcard(w, o = {}) {
  const c = 'c-' + cat(w);
  const q = (hide, html) => hide ? `<span class="qm" data-qm>${html.replace(/./g, '?').slice(0, 8)}</span><span class="qa" hidden>${html}</span>` : html;
  return `<div class="wcard ${c}" data-lemma="${esc(w.lemma)}" data-si="${o.si ?? ''}" data-ep="${esc(o.ep || slug)}">
    <div class="wc-top"><b>${q(o.hideW, esc(w.lemma || w.w))}</b><i>${esc(POS[w.pos] || w.pos)}</i><span class="cat">${CATS[cat(w)]}</span></div>
    <div class="ipa">${w.ipa ? `[${esc(w.ipa)}]` : ''}<button class="ib" data-say title="朗读">${ic('vol')}</button></div>
    <hr>
    ${w.def ? `<div class="lab">MEANING</div><div class="def">${esc(w.def)}</div>` : ''}
    <div class="zhm">${q(o.hideZ, esc(w.zh))}</div>
    ${w.ex_fr ? `<div class="ex"><div class="lab">EXAMPLE</div><div class="exf">${esc(w.ex_fr)}</div><div class="exz">${q(o.hideZ, esc(w.ex_zh))}</div></div>` : ''}
    ${o.src ? `<div class="ex src"><div class="lab">原句</div><div class="exf">${esc(o.src)}</div></div>` : ''}
    <div class="wc-meta">${w.cefr ? `<span class="cefr">CEFR-${esc(w.cefr)}</span>` : ''}${o.count ? `<span class="muted small">本期出现 ${o.count} 次</span>` : ''}</div>
    <hr>
    <div class="wc-acts">
      ${o.go ? `<button data-go title="回到原句">${ic('link')}</button>` : ''}
      <button data-detail title="法语助手详解">详</button>
      <button data-save class="${inBook(w) ? 'on' : ''}" title="${inBook(w) ? '移出生词本' : '加入生词本'}">${ic('star')}</button>
      <button data-copyw title="复制">${ic('copy')}</button>
    </div>
  </div>`;
}
function openWord(w, si, back) {
  const n = countIn(w);
  openSheet(head(esc(w.lemma), chip(esc(POS[w.pos] || w.pos)) + chip(CATS[cat(w)], 'c-' + cat(w)) + (n ? chip(`本期出现 ${n} 次`) : '') + (w.cefr ? chip(esc(w.cefr)) : '')) +
    wcard(w, { src: S[si]?.fr, si }), 'word', back);
}

const vs = { scope: 'all', showW: true, showZ: true, grp: '全部' };
function openVocab() {
  const all = uniqWords(vs.scope === 'cur' ? [S[cur]] : V);
  const cnt = g => g === '全部' ? all.length : all.filter(x => (GROUP[x.w.cat] || '其他') === g).length;
  const ws = vs.grp === '全部' ? all : all.filter(x => (GROUP[x.w.cat] || '其他') === vs.grp);
  const seg = (k, val, label) => `<button class="pb${vs[k] === val ? ' on' : ''}" data-vs="${k}:${val}">${label}</button>`;
  const tog = (k, label) => `<button class="pb tg${vs[k] ? ' on' : ''}" data-vt="${k}">${label}</button>`;
  openSheet(head('重点词汇', chip(`共 ${uniqWords().length} 条`)) + `
    <div class="vctl"><div class="pg">${seg('scope', 'all', '全部')}${seg('scope', 'cur', '当前句')}</div>
      <div class="pg">${tog('showW', '单词')}${tog('showZ', '释义')}</div></div>
    <div class="vtabs">${['全部', '词汇', '表达', '其他'].map(g => `<button class="${vs.grp === g ? 'on' : ''}" data-vg="${g}">${g} <small>${cnt(g)}</small></button>`).join('')}</div>
    ${ws.length ? `<div class="bgrid">${ws.map(({ w, si }) => wcard(w, { src: S[si].fr, si, go: true, hideW: !vs.showW, hideZ: !vs.showZ, count: countIn(w) })).join('')}</div>`
      : empty(vs.scope === 'cur' ? '当前句暂无重点词汇' : '这里还没有词')}`, 'vocab');
  sheetRender = openVocab;
}
function openBook() {
  openSheet(head('生词本', chip(`${book.length} 个`)) + (book.length
    ? `<div class="bgrid">${[...book].reverse().map(w => wcard(w, { src: w.fr, si: w.si, ep: w.ep, go: true })).join('')}</div>`
    : empty('点句子里的彩色词，再点 ☆ 加入生词本')), 'book');
  sheetRender = openBook;
}
const tocState = { f: 'all' };
function openToc() {
  const L = LS.get('ec_learned', []), F = LS.get('ec_fav', []), P = LS.get('ec_prog', {}), un = Auth.hasAccess();
  const n = EPS.findIndex(e => e.slug === slug) + 1;
  let list = EPS.map((e, k) => ({ ...e, n: k + 1, p: L.includes(e.slug) ? 100 : P[e.slug] || 0 }));
  if (tocState.f === 'free') list = list.filter(e => e.free);
  if (tocState.f === 'new') list = list.filter(e => !e.p);
  openSheet(`<div class="sh-head"><div class="sh-t"><h2>当前资料库目录</h2><div class="muted small">共 ${EPS.length} 期 · 当前第 ${n} 期</div></div>
      <label class="sw keep"><input type="checkbox" id="autoNext" ${prefs.autoNext ? 'checked' : ''}><span></span>自动播放</label>
      <button class="x" data-x>${ic('x')}</button></div>
    ${parts.length ? `<h3 class="toch">本期分段</h3><div class="toc">${partItems()}</div><h3 class="toch">全部期</h3>` : ''}
    <div class="pg tocf">${[['all', '全部'], ['free', '免费'], ['new', '未学']].map(([k, l]) => `<button class="pb${tocState.f === k ? ' on' : ''}" data-tf="${k}">${l}</button>`).join('')}</div>
    <div class="toc">${list.map(e => `
    <a class="ti${e.slug === slug ? ' here' : ''}" href="learn.html?ep=${encodeURIComponent(e.slug)}">
      <span class="no">${e.n}</span>
      <div><b>${esc(e.title)}</b><small>第 ${e.n} 期 · ${fmt(e.duration)}${F.includes(e.slug) ? ' · ★' : ''}</small></div>
      ${!e.free && !un ? '<em class="lock">需兑换码</em>' : `<em class="${e.p >= 100 ? 'done' : ''}">${e.p}%</em>`}
    </a>`).join('') || empty('没有符合条件的期')}</div>`, 'toc');
  $('autoNext').onchange = e => { prefs.autoNext = e.target.checked; applyPrefs(); toast(prefs.autoNext ? '本期播完自动播放下一期' : '已关闭自动播放'); };
  sheetRender = openToc;
}
function openMore() {
  const t = (a, i, l) => `<button data-act="${a}"><i>${ic(i)}</i>${l}</button>`;
  openSheet(head('更多') + `<div class="moregrid">${t('loop', 'repeat', '循环')}${t('cont', 'cont', '连播')}${t('pin', 'pin', '标题常驻')}${t('osd', 'cc', '字幕')}
    ${t('immersive', 'full', '看剧')}${t('font', 'type', '字号')}${t('theme', 'palette', '主题')}${t('pdf', 'print', 'PDF')}${t('pip', 'pip', '小窗')}${t('help', 'book', '使用教程')}${Install.canInstall() ? t('install', 'download', '添加到桌面') : ''}${t('account', 'user', Auth.me ? '账号' : '登录')}</div>`, 'more');
}
function openLoop() {
  const opts = [[1, '单次'], [2, '2 次'], [3, '3 次'], [5, '5 次'], [10, '10 次'], [0, '∞']];
  openSheet(head('循环次数') + `<div class="setbox">
    <div class="big-val">${prefs.loopN === 1 ? '单次播放' : prefs.loopN === 0 ? '无限循环' : `每句 ${prefs.loopN} 遍`}</div>
    <p class="muted small">默认播放 1 遍；大于 1 才会对当前句自动循环，循环完再按连播设置继续。</p>
    <div class="pg wrap">${opts.map(([n, l]) => `<button class="pb${prefs.loopN === n ? ' on' : ''}" data-loop="${n}">${l}</button>`).join('')}</div>
    <label class="sw row-sw"><input type="checkbox" id="loopAudio" ${prefs.loopAudio ? 'checked' : ''}><span></span><div><b>仅播放音频</b><div class="muted small">循环从第二遍开始遮住画面，只听声音。</div></div></label>
    </div>${doneBtn}`, 'loop');
  $('loopAudio').onchange = e => { prefs.loopAudio = e.target.checked; applyPrefs(); };
  sheetRender = openLoop;
}
function openFont() {
  openSheet(head('字幕字体大小') + `<div class="setbox">
    <div class="fprev"><b id="fval">${prefs.fs}px</b><span style="font-size:${prefs.fs}px" id="fsample">Bonjour, ça va ? 字幕示例</span></div>
    <input type="range" id="fsr" min="12" max="32" step="1" value="${prefs.fs}">
    <div class="pg wrap">${[[12, '小'], [16, '中'], [20, '大'], [24, '超大']].map(([n, l]) => `<button class="pb${prefs.fs === n ? ' on' : ''}" data-fs="${n}">${l} ${n}px</button>`).join('')}</div>
    </div>${doneBtn}`, 'font');
  const set = n => { prefs.fs = n; applyPrefs(); $('fval').textContent = n + 'px'; $('fsample').style.fontSize = n + 'px'; $('fsr').value = n;
    $$('[data-fs]').forEach(b => b.classList.toggle('on', +b.dataset.fs === n)); };
  $('fsr').oninput = e => set(+e.target.value);
  $('sheet').querySelectorAll('[data-fs]').forEach(b => b.onclick = () => set(+b.dataset.fs));
}
function openTheme() {
  openSheet(head('主题切换', chip(`共 ${THEMES.length} 款`)) + `<div class="themes">${THEMES.map((t, k) => `
    <button class="thm${prefs.theme === k ? ' on' : ''}" data-theme-pick="${k}">
      <div class="tprev" data-theme="${t}"><div class="tb"></div><div class="tc"><div></div><div></div><span></span></div></div>
      <div class="tname"><b>${THEME_INFO[k][0]}</b>${prefs.theme === k ? '<span class="chip">当前</span>' : ''}</div>
      <div class="muted small">${THEME_INFO[k][1]}</div>
    </button>`).join('')}</div>${doneBtn}`, 'theme');
  $('sheet').querySelectorAll('[data-theme-pick]').forEach(b => b.onclick = () => { prefs.theme = +b.dataset.themePick; applyPrefs(); openTheme(); });
}
let segPick = null;
function openSeg() {
  const r = segPick || seg;
  const label = r ? `#${r.a + 1} – #${r.b + 1}（${fmt(S[r.a].start)} – ${fmt(S[r.b].end)}）` : '未设置区间';
  openSheet(head('片段复读') + `
    <div class="segbar">已选择复读范围：<b>${label}</b></div>
    <p class="muted small">点一句设为起点，再点一句设为终点，然后开始复读。</p>
    <button class="btn primary wide" id="segGo" ${r || seg ? '' : 'disabled'}>${seg && !segPick ? '停止复读' : '开始复读'}</button>
    <div class="seglist">${V.map(s => `<button class="segi${r && s.i >= r.a && s.i <= r.b ? ' in' : ''}" data-seg="${s.i}"><span>${fmt(s.start)}</span>${esc(s.fr)}</button>`).join('')}</div>`, 'seg');
  $('segGo').onclick = () => {
    if (seg && !segPick) { seg = null; toast('已停止复读'); }
    else if (segPick) { seg = segPick; segPick = null; select(seg.a, true); toast(`复读 #${seg.a + 1} – #${seg.b + 1}`); }
    closeSheet(); applyPrefs();
  };
  $('sheet').querySelectorAll('[data-seg]').forEach(b => b.onclick = () => {
    const i = +b.dataset.seg;
    if (!segPick || segPick.fixed) segPick = { a: i, b: i };
    else { segPick = { a: Math.min(segPick.a, i), b: Math.max(segPick.a, i), fixed: true }; }
    const top = $('sheet').scrollTop; openSeg(); $('sheet').scrollTop = top;
  });
  const first = $('sheet').querySelector('.segi.in');
  if (first && !segPick) first.scrollIntoView({ block: 'center' });
}
function openHelp() {
  openSheet(head('使用教程') + `<div class="help">
    <p><b>双语</b> 原文 + 翻译跟着视频走；再点一次「双语」切换为只看法语（FR）。</p>
    <p><b>彩色词</b> 鼠标悬停看词卡，点一下打开完整词卡。颜色代表类型：${Object.entries(CATS).map(([k, l]) => `<span class="w c-${k}">${l}</span>`).join(' ')}</p>
    <p><b>跟读</b> 每句播完自动暂停。「原音」听这一句，「录音」录下自己，「回放」对比。</p>
    <p><b>挖空</b> 重点词被遮住，先听再点开看答案。</p>
    <p><b>听写词 / 听写句子</b> 再点一次标签切换。听写词：在空格里填重点词，填对变色；听写句子：整句写下来，回车检查。👁 显示原文。</p>
    <p><b>盲听</b> 任何模式下都能把原文模糊掉，先听再看。</p>
    <p><b>复读</b> 选起点句和终点句，循环这一段。<b>循环</b> 设置每句播几遍，可以从第二遍开始只听声音。</p>
    <p><b>连播 / 逐句暂停</b> 关掉连播后每句播完都会暂停。</p>
    <p class="muted">键盘：空格 播放/暂停 · ← → 上下句 · R 重听 · B 盲听</p></div>`, 'help');
}
$('sheet').addEventListener('click', e => {
  if (e.target.closest('[data-x]')) return closeSheet();
  if (e.target.closest('[data-bk]')) return sheetBack?.();
  const qm = e.target.closest('[data-qm]');
  if (qm) { qm.hidden = true; qm.nextElementSibling.hidden = false; return; }
  const d = e.target.closest('[data-vs],[data-vt],[data-vg],[data-tf],[data-loop]');
  if (d) {
    if (d.dataset.vs) { const [k, val] = d.dataset.vs.split(':'); vs[k] = val; }
    if (d.dataset.vt) vs[d.dataset.vt] = !vs[d.dataset.vt];
    if (d.dataset.vg) vs.grp = d.dataset.vg;
    if (d.dataset.tf) tocState.f = d.dataset.tf;
    if (d.dataset.loop) { prefs.loopN = +d.dataset.loop; applyPrefs(); }
    return sheetRender?.();
  }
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
    if (card.dataset.ep !== slug) location.href = `learn.html?ep=${encodeURIComponent(card.dataset.ep)}`;
    else if (!inView(+card.dataset.si)) { localStorage.setItem('ec_pos_' + slug, card.dataset.si); location.href = partUrl(parts.findIndex(p => +card.dataset.si <= p.b) + 1); }
    else { closeSheet(); hideHover(); select(+card.dataset.si, true); }
  } else if (b.hasAttribute('data-save')) {
    const add = !inBook(w);
    if (add) { const si = +card.dataset.si; book.push({ ...w, fr: S[si]?.fr || '', ep: slug, si }); }
    else book = book.filter(x => x.lemma !== w.lemma);
    saveBook(); if (mode !== 'shadow') renderList(); renderCur();
    toast(add ? '已加入生词本' : '已移出生词本');
    if (card.closest('#sheet') && $('sheet').dataset.view === 'book') openBook();
    else { b.classList.toggle('on', add); b.title = add ? '移出生词本' : '加入生词本'; }
  }
});

// hover a word (mouse only): floating card; click opens the bottom sheet
let hov = null, hovKey = '', hovT;
function hideHover() { hov?.remove(); hov = null; hovKey = ''; }
function showHover(el) {
  const si = +el.dataset.s, w = S[si].words[+el.dataset.k];
  hideHover();
  hov = document.createElement('div');
  hov.className = 'hov';
  hov.innerHTML = wcard(w, { si });
  document.body.append(hov);
  hovKey = el.dataset.s + ':' + el.dataset.k;
  const r = el.getBoundingClientRect(), h = hov.offsetHeight, wd = hov.offsetWidth;
  hov.style.left = Math.max(8, Math.min(r.left, innerWidth - wd - 8)) + 'px';
  hov.style.top = (r.bottom + 6 + h < innerHeight ? r.bottom + 6 : Math.max(8, r.top - h - 6)) + 'px';
}
if (matchMedia('(hover: hover)').matches) document.addEventListener('mouseover', e => {
  const el = e.target.closest('.w');
  clearTimeout(hovT);
  if (el && !el.closest('.help')) { if (el.dataset.s + ':' + el.dataset.k !== hovKey) hovT = setTimeout(() => showHover(el), 200); }
  else if (!e.target.closest('.hov')) hovT = setTimeout(hideHover, 250);
});

// ---------- parts ----------
function partItems() {
  const pp = partProg();
  return parts.map((p, k) => `
    <a class="ti${k + 1 === pk ? ' here' : ''}" href="${partUrl(k + 1)}">
      <span class="no">${k + 1}</span>
      <div><b>${esc(p.title)}</b><small>${fmt(p.end - p.start)}${p.ad ? ' · 广告，可跳过' : ''}</small></div>
      <em class="${(pp[k + 1] || 0) >= 100 ? 'done' : ''}">${pp[k + 1] || 0}%</em>
    </a>`).join('') + `<a class="ti${pq === 'all' ? ' here' : ''}" href="learn.html?ep=${encodeURIComponent(slug)}&p=all">
      <span class="no">${ic('play')}</span><div><b>从头看整期</b><small>${fmt(S.at(-1)?.end || 0)}</small></div></a>`;
}
function showParts(done) {
  const next = done && parts[pk] && !parts[pk].ad ? pk + 1 : done && parts[pk + 1] ? pk + 2 : 0;
  $('parts').innerHTML = `<div>
    <button class="x" data-px>${ic('x')}</button>
    <h2>${done ? '这一段看完了' : esc(ep.title_zh || ep.title)}</h2>
    <p class="muted small">${done ? esc(ep.title_zh || ep.title) + ' · ' : ''}共 ${parts.length} 段 · ${fmt(S.at(-1).end)}</p>
    ${next ? `<a class="btn primary wide" href="${partUrl(next)}">下一段：${esc(parts[next - 1].title)}</a>` : done ? '<p>整期都看完了 🎉</p>' : ''}
    <div class="toc">${partItems()}</div>
    <a href="index.html" class="muted small">返回资料库</a></div>`;
  $('parts').hidden = false;
  const x = $('parts').querySelector('[data-px]');
  if (x) x.onclick = () => $('parts').hidden = true;
  if (!part && !done && x) x.remove();      // overview before choosing: must pick a part
}

// ---------- access ----------
function showLock(login) {
  $('lockT').textContent = login ? '登录后学习这一期' : '这一期需要兑换码';
  $('lockP').textContent = login ? '这一期属于付费资料库，登录并兑换后就能学习' : '输入兑换码，解锁整个资料库';
  $('lockLogin').hidden = !login; $('lockRedeem').hidden = login;
  $('lockLogin').href = Auth.loginUrl();
  $('lock').hidden = false;
}
$('redeem').onclick = async () => {
  $('lockMsg').textContent = '';
  try { await Auth.api('redeem', { code: $('code').value }); location.reload(); }
  catch (e) { $('lockMsg').textContent = e.message; }
};
$('code').onkeydown = e => { if (e.key === 'Enter') $('redeem').click(); };

// ---------- boot ----------
fillIcons();
document.body.dataset.mode = mode;
applyPrefs();
Promise.all([
  fetch(`data/${encodeURIComponent(slug)}.json`),
  fetch('data/episodes.json').then(r => r.json()).catch(() => []),
  Auth.ready,
]).then(async ([res, eps]) => {
  EPS = eps; book = LS.get('ec_wb', []); sfav = LS.get('ec_sfav', {});
  const n = eps.findIndex(e => e.slug === slug) + 1, info = eps[n - 1] || {};
  $('epno').textContent = $('vtitle').textContent = n ? `第 ${n} 期` : '';
  const data = res.ok ? await res.json() : info;
  ep = data; S = data.sentences || []; parts = data.parts || [];
  part = pk && parts[pk - 1] || null; V = part ? S.slice(part.a, part.b + 1) : S;
  $('title').textContent = data.title ? `${data.title}${data.title_zh ? ' · ' + data.title_zh : ''}` : '找不到这一期';
  if (part) { $('epno').textContent = `第 ${n} 期 · ${pk}/${parts.length} 段`; $('title').textContent = `${part.title} · ${data.title_zh || data.title}`; }
  $('ptitle').textContent = data.title || '';
  document.title = `${data.title || 'Écoute'} · Écoute`;
  syncEp();
  if (res.status === 401 || res.status === 403) return showLock(res.status === 401);
  if (!res.ok) return;
  const hist = LS.get('ec_hist', {}); hist[slug] = Date.now(); LS.set('ec_hist', hist);
  v.src = MEDIA_BASE + data.video; v.poster = MEDIA_BASE + data.cover;
  renderList();
  if (parts.length && !part && pq !== 'all') showParts();
  const auto = new URLSearchParams(location.search).has('autoplay');
  const saved = +localStorage.getItem('ec_pos_' + slug) || 0, start = !auto && inView(saved) ? saved : V[0].i;
  v.addEventListener('loadedmetadata', () => select(start, auto), { once: true });
  renderCur();
});
