const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const norm = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’`]/g, "'").replace(/[^a-z0-9' ]/g, ' ').replace(/\s+/g, ' ').trim();
const fmt = t => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

const slug = new URLSearchParams(location.search).get('ep');
const v = $('v');
let ep, S = [], cur = 0, mode = 'bi', loop = false;
const shown = new Set();      // sentences revealed in blind/dict mode
const recs = {};              // sentence index -> blob url of user's recording
let book = JSON.parse(localStorage.getItem('ec_wb') || '[]');
const pauseMode = () => mode === 'dict' || mode === 'shadow';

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

function renderList() {
  const list = $('list');
  list.classList.toggle('blind', mode === 'blind' || mode === 'dict');
  list.innerHTML = S.map(s => `
    <div class="s${s.i === cur ? ' active' : ''}${shown.has(s.i) ? ' shown' : ''}" data-i="${s.i}">
      <div class="fr">${markup(s, mode === 'cloze' ? 'blank' : 'hl')}</div>
      <div class="zh">${esc(s.zh)}</div>
      <div class="t">#${s.i + 1} · ${fmt(s.start)} – ${fmt(s.end)}</div>
    </div>`).join('');
}

function renderCur() {
  const s = S[cur], c = $('cur');
  c.dataset.m = mode;
  const meta = `<div class="meta">当前句 #${cur + 1} / ${S.length} · ${fmt(s.start)} – ${fmt(s.end)}</div>`;
  const zh = `<div class="zh">${esc(s.zh)}</div>`;
  if (mode === 'bi') c.innerHTML = `${meta}<div class="fr">${markup(s, 'hl')}</div>${zh}`;
  else if (mode === 'blind') {
    const hid = shown.has(cur) ? '' : ' hid';
    c.innerHTML = `${meta}<div class="fr${hid}">${markup(s, 'hl')}</div><div class="zh${hid}">${esc(s.zh)}</div>
      <div class="row"><button id="reveal">${hid ? '显示原文' : '隐藏原文'}</button></div>`;
    $('reveal').onclick = () => { shown.has(cur) ? shown.delete(cur) : shown.add(cur); syncShown(); renderCur(); };
  } else if (mode === 'cloze') {
    c.innerHTML = `${meta}<div class="fr">${markup(s, 'gap')}</div>${zh}
      <div class="row"><button id="answer">显示答案</button></div>`;
    c.querySelectorAll('.gap').forEach(g => g.oninput = () => g.classList.toggle('ok', norm(g.value) === norm(g.dataset.a)));
    $('answer').onclick = () => c.querySelectorAll('.gap').forEach(g => { g.value = g.dataset.a; g.classList.add('ok'); });
    if (!s.words.length) $('answer').hidden = true;
  } else if (mode === 'dict') {
    c.innerHTML = `${meta}<textarea id="dict" placeholder="听完这一句，把听到的法语写下来，回车检查" autocapitalize="off" spellcheck="false"></textarea>
      <div class="row"><button class="primary" id="check">检查</button><span id="score"></span></div><div id="result"></div>`;
    $('check').onclick = checkDict;
    $('dict').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); checkDict(); } };
  } else if (mode === 'shadow') {
    c.innerHTML = `${meta}<div class="fr">${markup(s, 'hl')}</div>${zh}
      <div class="row"><button class="primary" id="rec">● 录音</button><button id="mine" ${recs[cur] ? '' : 'disabled'}>听我的</button><button id="orig">听原声</button><span id="recMsg" style="color:var(--muted);font-size:13px"></span></div>`;
    $('rec').onclick = toggleRec;
    $('mine').onclick = () => { v.pause(); new Audio(recs[cur]).play(); };
    $('orig').onclick = () => select(cur, true);
  }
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
  $('result').innerHTML = `<div class="fr" style="margin-top:12px">${a.map((w, i) => `<span class="${ok[i] || !an[i] ? 'ok' : 'bad'}">${esc(w)}</span>`).join(' ')}</div><div class="zh">${esc(s.zh)}</div>`;
  shown.add(cur); syncShown();
}

function syncShown() {
  document.querySelectorAll('.s').forEach(el => el.classList.toggle('shown', shown.has(+el.dataset.i)));
}

// ---------- recording ----------
let recorder;
async function toggleRec() {
  if (recorder && recorder.state === 'recording') return recorder.stop();
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const chunks = [], i = cur;
    v.pause();
    recorder = new MediaRecorder(stream);
    recorder.ondataavailable = e => chunks.push(e.data);
    recorder.onstop = () => {
      stream.getTracks().forEach(t => t.stop());
      recs[i] = URL.createObjectURL(new Blob(chunks, { type: recorder.mimeType }));
      if (i === cur) renderCur();
    };
    recorder.start();
    $('rec').textContent = '■ 停止'; $('recMsg').textContent = '录音中…';
  } catch { $('recMsg').textContent = '无法使用麦克风'; }
}

// ---------- playback ----------
function setCur(i) {
  cur = i;
  document.querySelectorAll('.s').forEach(el => el.classList.toggle('active', +el.dataset.i === i));
  document.querySelector('.s.active')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  renderCur();
  localStorage.setItem('ec_pos_' + slug, i);
}
function select(i, play) {
  i = Math.max(0, Math.min(S.length - 1, i));
  setCur(i);
  v.currentTime = S[i].start;
  if (play) v.play();
}
setInterval(() => {
  if (!ep || v.paused) return;
  const t = v.currentTime, s = S[cur];
  if (loop || pauseMode()) {
    if (t >= s.end) loop ? (v.currentTime = s.start) : v.pause();
    return;
  }
  if (t >= s.start && t < s.end) return;
  const i = S.findIndex(x => t >= x.start && t < x.end);
  if (i >= 0 && i !== cur) setCur(i);
}, 40);
v.addEventListener('play', () => {
  $('play').textContent = '暂停';
  // resuming after an auto-pause at sentence end: move on to the next sentence
  if (pauseMode() && !loop && v.currentTime >= S[cur].end - 0.05) select(Math.min(cur + 1, S.length - 1), true);
});
v.addEventListener('pause', () => $('play').textContent = '播放');

// custom player: tap video to toggle, own seek bar
const toggle = () => v.paused ? v.play() : v.pause();
const seek = $('seek');
let seeking = false;
['play', 'pause'].forEach(ev => v.addEventListener(ev, () => $('player').classList.toggle('paused', v.paused)));
v.addEventListener('loadedmetadata', () => { seek.max = v.duration; $('tdur').textContent = fmt(v.duration); });
v.addEventListener('timeupdate', () => {
  $('tcur').textContent = fmt(v.currentTime);
  if (!seeking) seek.value = v.currentTime;
});
seek.addEventListener('pointerdown', () => seeking = true);
seek.addEventListener('change', () => seeking = false);
seek.oninput = () => {
  const t = +seek.value;
  v.currentTime = t;
  const i = S.findIndex(x => t < x.end);
  if (i >= 0 && i !== cur) setCur(i);
};
$('player').onclick = toggle;
$('fs').onclick = () => v.requestFullscreen ? v.requestFullscreen() : v.webkitEnterFullscreen?.();

$('play').onclick = toggle;
$('prev').onclick = () => select(cur - 1, true);
$('next').onclick = () => select(cur + 1, true);
$('replay').onclick = () => select(cur, true);
$('loop').onclick = e => { loop = !loop; e.target.classList.toggle('on', loop); };
$('rate').onchange = e => v.playbackRate = +e.target.value;
$('modes').onclick = e => {
  const m = e.target.dataset.m;
  if (!m) return;
  mode = m;
  document.querySelectorAll('#modes button').forEach(b => b.classList.toggle('on', b === e.target));
  renderList(); renderCur();
};
$('list').onclick = e => {
  if (e.target.closest('.w')) return;
  const el = e.target.closest('.s');
  if (el) select(+el.dataset.i, true);
};
document.addEventListener('keydown', e => {
  if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
  const k = { ' ': 'play', ArrowLeft: 'prev', ArrowRight: 'next', r: 'replay', l: 'loop' }[e.key];
  if (k) { e.preventDefault(); $(k).click(); }
});

// ---------- vocabulary ----------
const inBook = w => book.some(b => b.lemma === w.lemma);
function saveBook() { localStorage.setItem('ec_wb', JSON.stringify(book)); $('bookN').textContent = book.length; }
let pop;
document.addEventListener('click', e => {
  pop?.remove(); pop = null;
  const el = e.target.closest('.w');
  if (!el) return;
  const s = S[+el.dataset.s], w = s.words[+el.dataset.k];
  pop = document.createElement('div');
  pop.className = 'pop';
  pop.innerHTML = `<b>${esc(w.lemma || w.w)}</b><i>${esc(w.pos)}</i><div>${esc(w.zh)}</div><button>${inBook(w) ? '移出生词本' : '+ 加入生词本'}</button>`;
  document.body.append(pop);
  const r = el.getBoundingClientRect();
  pop.style.left = Math.max(8, Math.min(r.left, innerWidth - pop.offsetWidth - 8)) + 'px';
  pop.style.top = (r.bottom + 6 + pop.offsetHeight > innerHeight ? r.top - pop.offsetHeight - 6 : r.bottom + 6) + 'px';
  pop.onclick = ev => ev.stopPropagation();
  pop.querySelector('button').onclick = () => {
    book = inBook(w) ? book.filter(b => b.lemma !== w.lemma) : [...book, { ...w, fr: s.fr, ep: slug }];
    saveBook(); pop.remove(); pop = null; renderList(); renderCur();
  };
});

function drawer(title, items, onRemove) {
  const d = $('drawer');
  d.hidden = false;
  d.innerHTML = `<h2>${title}<button id="closeD">关闭</button></h2>` + (items.length ? items.map((w, n) => `
    <div class="item" data-n="${n}"><b>${esc(w.lemma || w.w)}</b><span>${esc(w.pos)} ${esc(w.zh)}</span>${onRemove ? '<button data-rm>移除</button>' : ''}</div>`).join('')
    : '<p style="color:var(--muted)">还没有内容</p>');
  $('closeD').onclick = () => d.hidden = true;
  d.querySelectorAll('.item').forEach(el => el.onclick = e => {
    const w = items[+el.dataset.n];
    if (e.target.dataset.rm !== undefined) return onRemove(w);
    if (w.si !== undefined) { d.hidden = true; select(w.si, true); }
  });
}
$('btnVocab').onclick = () => drawer('本期重点词', S.flatMap(s => s.words.map(w => ({ ...w, si: s.i }))));
$('btnBook').onclick = function open() {
  drawer('生词本', book, w => { book = book.filter(b => b.lemma !== w.lemma); saveBook(); renderList(); renderCur(); open(); });
};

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
fetch(`data/${encodeURIComponent(slug)}.json`).then(r => r.json()).then(data => {
  ep = data; S = data.sentences;
  $('title').textContent = `${data.title}${data.title_zh ? ' · ' + data.title_zh : ''}`;
  document.title = `${data.title} · Écoute`;
  saveBook();
  if (!data.free && localStorage.getItem('ec_unlocked') !== '1') return $('lock').hidden = false;
  v.src = MEDIA_BASE + data.video; v.poster = MEDIA_BASE + data.cover;
  renderList();
  const saved = +localStorage.getItem('ec_pos_' + slug) || 0;
  v.addEventListener('loadedmetadata', () => select(Math.min(saved, S.length - 1), false), { once: true });
  renderCur();
});
