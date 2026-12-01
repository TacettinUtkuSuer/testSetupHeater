// 120° simetrik otomatik yerleşim arayüzü: girdiler, sürekli optimizasyon (Web Worker), sıralama, çizim.
import {
  SYM_DEFAULTS, W, validateSym, symGridSpecs, buildSymGrid, describeSym, evaluateSym, CENTER_NAMES,
} from './sym-core.js';
import { runJob, diagnose } from './sym-search.js';
import { parseList, fmt } from './core.js';
import { renderAutoSvg } from './auto-draw.js';

const FIELDS = [
  { key: 'Dk', label: 'Kovan iç çapı', unit: 'mm' },
  { key: 'd', label: 'Rezistans boru çapı', unit: 'mm' },
  { key: 'Rmin', label: 'Min büküm yarıçapı', unit: 'mm', hint: 'Boru ekseninden. Araç bunun altına inmez; bacak eksenleri arası en az 2R.' },
  { key: 'bends', label: 'Rezistans başına büküm sayısı', unit: 'adet', hint: '1 = U (2 bacak), 3 = W (4 bacak), 5 … · tek sayı' },
  { key: 'types', label: 'Faz başına en fazla rezistans tipi', unit: 'adet', hint: 'Tip = aynı büküm R’leri ve açıları (aynı büküm programı). 1 = hepsi aynı.' },
  { key: 'sKaynak', label: 'Faz uçları arası min mesafe', unit: 'mm', hint: 'Flanştan çıkan bağlantı çubukları, merkezden merkeze' },
  { key: 'stack', label: 'Üst üste binen büküm', unit: '', select: [['min', 'İzin ver, en aza indir'], ['none', 'Hiç olmasın']] },
  { key: 'fine', label: 'Bacak konumları', unit: '', adv: true, select: [['0', 'Izgara (hızlı)'], ['1', 'İnce ızgara (yavaş, ara konumlar da)']], hint: 'İnce ızgarada bacaklar ızgara noktalarının arasına da konabilir; boşluk ayrıca denetlenir.' },
  { key: 'gw', label: 'Boru – kovan duvarı boşluğu', unit: 'mm', adv: true },
  { key: 'gmin', label: 'Borular arası min boşluk', unit: 'mm', adv: true },
  { key: 'seed', label: 'Rastgele tohum', unit: '', adv: true, hint: 'Aynı sayı = aynı sonuç' },
];
const KEYS = FIELDS.map((f) => f.key);
const STORE_KEY = 'isitici-simetrik:v2';

const COLUMNS = [
  { key: 'rank', label: 'Sıra' },
  { key: 'score', label: 'Puan', get: (c) => c.ev.score, fmt: (v) => fmt(v, 1) },
  { key: 'm', label: 'Rezistans', get: (c) => c.ev.count, fmt: (v) => v },
  { key: 'legs', label: 'Bacak', get: (c) => c.layout.legs.length, fmt: (v) => v },
  { key: 'sUc', label: 'Faz uçları arası (mm)', get: (c) => c.layout.sUc, fmt: (v) => fmt(v, 1) },
  { key: 'conf', label: 'Üst üste binen çift', get: (c) => c.ev.conf, fmt: (v) => v },
  { key: 'levels', label: 'Kat (karşı/flanş)', get: (c) => `${c.layout.levelsFar} / ${c.layout.levelsFlange}` },
  { key: 'types', label: 'Tip / faz', get: (c) => c.layout.types, fmt: (v) => v },
  { key: 'messy', label: 'Düzensizlik', get: (c) => c.ev.messy, fmt: (v) => v },
  { key: 'grid', label: 'Dizilim', get: (c) => `Altıgen ${fmt(c.spec.pitch, 2)}, ${CENTER_NAMES[c.spec.center]}` },
  { key: 'R', label: 'Büküm R (mm)', get: (c) => c.layout.usedR.map((r) => fmt(r, 1)).join(', ') },
  { key: 'proof', label: 'Kesin çözücü', get: (c) => (state.proven.get(c.spec.key) === c.ev.count ? '✓ bu dizilimde en çok' : '') },
  { key: 'rounds', label: 'Tur', get: (c) => state.cands.get(c.spec.key)?.rounds ?? 0, fmt: (v) => v },
];

const $ = (id) => document.getElementById(id);

const state = {
  raw: {},
  params: null,
  cands: new Map(),   // ızgara → { spec, tpl, ev, layout, rounds } (optimizasyonu sürdürmek için)
  entries: new Map(), // ızgara|rezistans sayısı → { key, spec, tpl, ev, layout } (sıralama)
  proven: new Map(),  // ızgara → kesin çözücünün kanıtladığı en çok rezistans (o tiplerle)
  exactDone: new Set(),
  grids: new Map(),   // ana iş parçacığındaki ızgaralar (teşhis için)
  diag: null,
  view: 'pareto',     // 'pareto': her rezistans sayısının en iyisi · 'all': tüm puan sıralaması
  selected: null,
  side: 'flange',
  gen: 0,
  running: false,
  round: 0,
  pool: null,
};

// ---------- Parametreler ----------

const toRaw = (p) => Object.fromEntries(KEYS.map((k) => [k, Array.isArray(p[k]) ? p[k].join(', ') : String(p[k])]));

function fromRaw(raw) {
  const p = {};
  for (const f of FIELDS) {
    const text = String(raw[f.key] ?? '').trim();
    if (f.select) p[f.key] = f.key === 'fine' ? Number(text) : text;
    else if (f.list) p[f.key] = parseList(text);
    else p[f.key] = text === '' ? NaN : Number(text.replace(',', '.'));
  }
  return p;
}

function sanitizeRaw(obj) {
  if (!obj || typeof obj !== 'object') return null;
  const base = toRaw(SYM_DEFAULTS);
  for (const k of KEYS) {
    if (obj[k] === undefined || obj[k] === null) continue;
    base[k] = Array.isArray(obj[k]) ? obj[k].join(', ') : String(obj[k]).slice(0, 200);
  }
  return base;
}

function readHash() {
  const sp = new URLSearchParams(location.hash.replace(/^#/, ''));
  if (!KEYS.some((k) => sp.has(k))) return null;
  return sanitizeRaw(Object.fromEntries(KEYS.filter((k) => sp.has(k)).map((k) => [k, sp.get(k)])));
}

function writeHash(raw) {
  const sp = new URLSearchParams();
  for (const k of KEYS) sp.set(k, raw[k].replace(/\s+/g, ''));
  history.replaceState(null, '', `#${sp.toString().replace(/%2C/g, ',')}`);
}

function loadStore() {
  try {
    const s = localStorage.getItem(STORE_KEY);
    return s ? sanitizeRaw(JSON.parse(s)) : null;
  } catch { return null; }
}

function saveStore(raw) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(raw)); } catch { /* erişim yok */ }
}

// ---------- Form ----------

function buildForm() {
  for (const f of FIELDS) {
    const wrap = document.createElement('div');
    wrap.className = 'field';
    wrap.dataset.key = f.key;
    const id = `in-${f.key}`;
    const control = f.select
      ? `<select id="${id}" name="${f.key}" aria-describedby="${id}-msg">${f.select.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select>`
      : `<input id="${id}" name="${f.key}" type="text" inputmode="${f.list ? 'text' : 'decimal'}" spellcheck="false" aria-describedby="${id}-msg">`;
    wrap.innerHTML = `
      <label for="${id}"><span>${f.label}</span><span class="sym">${f.unit && f.unit !== '–' ? f.unit : ''}</span></label>
      ${control}
      ${f.hint ? `<div class="hint">${f.hint}</div>` : ''}
      <div class="msg" id="${id}-msg"></div>`;
    $(f.adv ? 'adv-fields' : 'main-fields').appendChild(wrap);
  }
  const onChange = (e) => {
    const key = e.target.name;
    if (!key) return;
    state.raw[key] = e.target.value;
    scheduleRestart();
  };
  $('form').addEventListener('input', onChange);
  $('form').addEventListener('change', onChange);
  $('form').addEventListener('submit', (e) => e.preventDefault());
}

function fillForm() {
  for (const k of KEYS) $(`in-${k}`).value = state.raw[k];
}

function showValidation(v) {
  for (const f of FIELDS) {
    const wrap = document.querySelector(`.field[data-key="${f.key}"]`);
    const msg = wrap.querySelector('.msg');
    const err = v.errors[f.key];
    const warn = v.warnings[f.key];
    wrap.classList.toggle('invalid', Boolean(err));
    $(`in-${f.key}`).setAttribute('aria-invalid', err ? 'true' : 'false');
    msg.className = `msg ${err ? 'err' : warn ? 'warn' : ''}`;
    msg.textContent = err ?? warn ?? '';
    if (err && f.adv) wrap.closest('details').open = true;
  }
}

// ---------- İş havuzu ----------

class Pool {
  constructor(onResult) {
    this.onResult = onResult;
    this.queue = [];
    this.busy = 0;
    this.workers = [];
    this.fallback = false;
    const n = Math.max(1, Math.min((navigator.hardwareConcurrency || 2) - 1, 6));
    try {
      for (let i = 0; i < n; i++) {
        const w = new Worker(new URL('./sym-worker.js', import.meta.url), { type: 'module' });
        w.idle = true;
        w.onmessage = (e) => { w.idle = true; this.busy--; this.onResult(e.data); this.pump(); };
        w.onerror = (e) => { e.preventDefault(); this.toFallback(); };
        this.workers.push(w);
      }
    } catch { this.toFallback(); }
    this.grids = new Map();
  }

  toFallback() {
    if (this.fallback) return;
    this.fallback = true;
    for (const w of this.workers) w.terminate();
    this.workers = [];
    this.busy = 0;
    this.pump();
  }

  add(jobs) { this.queue.push(...jobs); this.pump(); }

  get idle() { return this.queue.length === 0 && this.busy === 0; }

  pump() {
    if (this.fallback) {
      if (this.busy || !this.queue.length) return;
      const job = this.queue.shift();
      this.busy = 1;
      setTimeout(() => {
        const k = `${JSON.stringify(job.params)}|${job.spec.key}`;
        let grid = this.grids.get(k);
        if (!grid) { grid = buildSymGrid(job.params, job.spec); this.grids.set(k, grid); }
        const r = runJob(job.params, grid, job);
        this.busy = 0;
        this.onResult({
          job: job.job, kind: job.kind, key: job.spec.key, tpl: r.tpl, ev: r.ev, optimal: r.optimal ?? false,
          layout: r.ev.feasible ? describeSym(job.params, grid, r.tpl) : null,
          byCount: (r.byCount ?? []).map((x) => ({ tpl: x.tpl, ev: x.ev, layout: describeSym(job.params, grid, x.tpl) })),
        });
        this.pump();
      }, 0);
      return;
    }
    for (const w of this.workers) {
      if (!w.idle || !this.queue.length) continue;
      const job = this.queue.shift();
      w.idle = false;
      this.busy++;
      w.postMessage(job);
    }
  }

  stop() { for (const w of this.workers) w.terminate(); this.workers = []; this.queue = []; this.busy = 0; }
}

// ---------- Optimizasyon akışı ----------

let timer = null;
function scheduleRestart() {
  clearTimeout(timer);
  timer = setTimeout(restart, 400);
}

function restart() {
  const p = fromRaw(state.raw);
  const v = validateSym(p);
  showValidation(v);
  state.pool?.stop();
  state.pool = null;
  state.gen++;
  state.cands = new Map();
  state.entries = new Map();
  state.proven = new Map();
  state.exactDone = new Set();
  state.grids = new Map();
  state.diag = null;
  state.round = 0;
  state.selected = null;
  state.userPicked = false;
  if (!v.ok) {
    state.params = null;
    state.running = false;
    setProgress(1, 1);
    setStatus('Geçersiz girdi var; hesap çalışmadı.');
    render();
    return;
  }
  state.params = p;
  writeHash(state.raw);
  saveStore(state.raw);
  const gen = state.gen;
  state.pool = new Pool((msg) => onResult(gen, msg));
  const specs = symGridSpecs(p);
  for (const spec of specs) state.cands.set(spec.key, { spec, tpl: null, ev: null, layout: null, rounds: 0 });
  // 1. tur: bütün ızgaralar kısa
  state.phase = { name: 'Ön tarama', total: specs.length, done: 0 };
  state.pool.add(specs.map((spec, i) => ({ job: `${gen}`, kind: 'sa', params: p, spec, iters: 1500, seed: p.seed * 7919 + i, init: null, T0: 400 })));
  state.running = true;
  state.autoStop = true; // ilk derin turdan sonra durur; "sürdür" ile devam
  updateStatus();
  render();
}

function topCands(n) {
  return [...state.cands.values()].filter((c) => c.ev).sort((a, b) => b.ev.score - a.ev.score).slice(0, n);
}

function nextRound() {
  const p = state.params;
  const gen = state.gen;
  state.round++;
  const first = state.round === 1;
  // İlk tur tekrarlanabilir (tohum); sonrakiler her seferinde yeni rastgele başlangıçlar
  const seed = (i) => (first ? p.seed * 104729 + i * 31 : Math.floor(Math.random() * 2 ** 31)) >>> 0;
  const ms = first ? 2500 : 3500;
  const jobs = [];
  const base = { job: `${gen}`, params: p };
  // 1) En iyi ızgaralarda yer açıp yeniden doldurma (LNS)
  for (const c of topCands(first ? 6 : 5)) jobs.push({ ...base, kind: 'lns', spec: c.spec, init: c.tpl, timeMs: ms, iters: 1e9, T0: 30 });
  // 2) Her rezistans sayısının en iyisinden LNS (daha az üst üste binme)
  if (!first) {
    for (const e of paretoEntries().slice(0, 3)) jobs.push({ ...base, kind: 'lns', spec: e.spec, init: e.tpl, timeMs: ms, iters: 1e9, T0: 10 });
  }
  // 3) Kesin çözücü: en iyi 3 ızgara, aynı ızgara + rezistans sayısı için bir kez
  for (const c of topCands(3)) {
    const k = `${c.spec.key}|${c.ev.count}`;
    if (state.exactDone.has(k)) continue;
    state.exactDone.add(k);
    jobs.push({ ...base, kind: 'exact', spec: c.spec, init: c.tpl, timeMs: first ? 3000 : 6000 });
  }
  // 4) Yeni başlangıçlar (çukurdan çıkmak için): rastgele ızgaralar, tavlama + LNS
  if (!first) {
    const all = [...state.cands.values()];
    for (let i = 0; i < 3 && all.length; i++) {
      const c = all[Math.floor(Math.random() * all.length)];
      jobs.push({ ...base, kind: 'fresh', spec: c.spec, saIters: 1500, timeMs: ms, iters: 1e9, T0: 30 });
    }
  }
  jobs.forEach((j, i) => { j.seed = seed(i); });
  state.phase = { name: `Tur ${state.round}`, total: jobs.length, done: 0 };
  state.pool.add(jobs);
}

function onResult(gen, msg) {
  if (gen !== state.gen) return;
  if (msg.error) { setStatus(`Hata: ${msg.error}`); return; }
  const c = state.cands.get(msg.key);
  c.rounds++;
  if (msg.kind === 'exact' && msg.optimal && msg.ev.feasible) {
    state.proven.set(msg.key, Math.max(state.proven.get(msg.key) ?? 0, msg.ev.count));
  }
  if (!c.ev || msg.ev.score > c.ev.score + 1e-9) {
    c.tpl = msg.tpl;
    c.ev = msg.ev;
    c.layout = msg.layout;
  }
  for (const x of msg.byCount ?? []) {
    const key = `${msg.key}|${x.ev.count}`;
    const old = state.entries.get(key);
    if (!old || x.ev.score > old.ev.score + 1e-9) state.entries.set(key, { key, spec: c.spec, tpl: x.tpl, ev: x.ev, layout: x.layout });
  }
  state.phase.done++;
  setProgress(state.phase.done, state.phase.total);
  if (state.pool.idle) {
    if (state.round === 0 || (state.running && !state.autoStop)) {
      nextRound();
    } else {
      state.running = false;
    }
  }
  updateStatus();
  render();
}

function toggleRun() {
  if (!state.params) return;
  if (state.running && !state.autoStop) {
    state.running = false;
    state.autoStop = true;
    setStatus('Durduruluyor (çalışan tur bitince)…');
    renderRunButton();
    return;
  }
  state.autoStop = false;
  if (!state.running) {
    state.running = true;
    nextRound();
  }
  updateStatus();
  renderRunButton();
}

function updateStatus() {
  const best = topCands(1)[0];
  const bestTxt = best?.layout ? ` · En iyi: ${best.ev.count} rezistans, puan ${fmt(best.ev.score, 1)}` : '';
  if (state.running) setStatus(`${state.phase.name}: ${state.phase.done} / ${state.phase.total}${bestTxt}`);
  else setStatus(`Hazır (${state.round} tur)${bestTxt}. Daha iyisini aramak için “Optimizasyonu sürdür”.`);
}

function setStatus(t) { $('status-msg').textContent = t; }

function setProgress(done, total) {
  const bar = $('progress');
  bar.hidden = !state.running && done >= total;
  bar.firstElementChild.style.width = `${total ? (100 * done) / total : 0}%`;
}

// ---------- Görünüm ----------

const SHOW = 20;

function allEntries() {
  return [...state.entries.values()].sort((a, b) => b.ev.score - a.ev.score);
}

/** Her rezistans sayısı için en iyi puanlı yerleşim; rezistans sayısına göre azalan. */
function paretoEntries() {
  const best = new Map();
  for (const e of state.entries.values()) {
    const old = best.get(e.ev.count);
    if (!old || e.ev.score > old.ev.score) best.set(e.ev.count, e);
  }
  return [...best.values()].sort((a, b) => b.ev.count - a.ev.count);
}

function ranked() {
  return state.view === 'pareto' ? paretoEntries() : allEntries();
}

function renderRunButton() {
  const b = $('btn-run');
  const continuous = state.running && !state.autoStop;
  b.textContent = continuous ? 'Durdur' : 'Optimizasyonu sürdür';
  b.disabled = !state.params;
}

function renderTable() {
  const thead = $('table').tHead;
  thead.innerHTML = `<tr>${COLUMNS.map((c) => `<th scope="col">${c.label}</th>`).join('')}</tr>`;
  const tbody = $('table').tBodies[0];
  tbody.innerHTML = '';
  const all = ranked();
  // Kullanıcı bir satır seçmediyse her zaman en iyi puanlı gösterilir
  if (!state.userPicked && all[0]) state.selected = all[0].key;
  const list = all.slice(0, SHOW);
  list.forEach((c, i) => {
    const row = tbody.insertRow();
    row.dataset.key = c.key;
    row.tabIndex = 0;
    row.classList.toggle('selected', c.key === state.selected);
    for (const col of COLUMNS) {
      const td = row.insertCell();
      if (col.key === 'rank') td.textContent = i + 1;
      else td.textContent = col.fmt ? col.fmt(col.get(c)) : col.get(c);
    }
  });
  $('count').textContent = all.length ? `· ${all.length} seçenek${all.length > SHOW ? `, ilk ${SHOW} gösteriliyor` : ''}` : '';
  const empty = $('empty');
  if (!all.length && state.params && !state.running) {
    empty.innerHTML = '<strong>Uygun yerleşim bulunamadı.</strong> Faz uçları arası mesafeyi küçültmeyi, başka büküm yarıçapı eklemeyi ya da “Optimizasyonu sürdür” ile aramayı uzatmayı deneyin.';
    empty.hidden = false;
  } else empty.hidden = true;
}

function selected() {
  return state.entries.get(state.selected) ?? null;
}

function renderDrawing() {
  const host = $('svg-host');
  const c = selected();
  const L = c?.layout;
  for (const id of ['btn-svg', 'btn-png', 'btn-legs', 'btn-bends']) $(id).disabled = !L;
  $('view-flange').setAttribute('aria-pressed', String(state.side === 'flange'));
  $('view-far').setAttribute('aria-pressed', String(state.side === 'far'));
  const etb = $('elements');
  if (!L) {
    host.innerHTML = `<div class="placeholder">${state.params ? 'Aranıyor…' : 'Girdileri düzeltin.'}</div>`;
    $('detail').innerHTML = '';
    etb.tHead.innerHTML = '';
    etb.tBodies[0].innerHTML = '';
    return;
  }
  const p = state.params;
  const title = `${L.m} rezistans (${L.m / 3} × 3 faz) × ${L.N} bacak · faz uçları arası ${fmt(L.sUc, 1)} mm · puan ${fmt(c.ev.score, 1)}`;
  const dg = state.diag && state.diag.entryKey === c.key ? state.diag : null;
  host.innerHTML = renderAutoSvg(L, p, { side: state.side, title, ghost: dg?.ghost ?? null, mark: dg?.mark ?? null });
  renderDiag();
  const items = [
    ['Rezistans sayısı', `${L.m} (her fazda ${L.m / 3})`],
    ['Toplam bacak', `${L.legs.length}`],
    ['Faz uçları arası en yakın', `${fmt(L.sUc, 2)} mm`],
    ['Üst üste binen büküm çifti', `${L.conf}`],
    ['Büküm katı karşı / flanş', `${L.levelsFar} / ${L.levelsFlange}`],
    ['Max ek boy karşı / flanş', `${fmt(L.extraFar, 0)} / ${fmt(L.extraFlange, 0)} mm`],
    ['Dizilim', `Altıgen, adım ${fmt(L.grid.pitch, 2)} mm`],
    ['Borular arası boşluk', `${fmt(L.legGap, 2)} mm`],
    ['En dar duvar boşluğu', `${fmt(L.wall, 2)} mm`],
    ['Büküm R', `${L.usedR.map((r) => fmt(r, 1)).join(', ')} mm`],
    ['Rezistans tipi (faz başına)', `${L.types}`],
  ];
  $('detail').innerHTML = items.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
  etb.tHead.innerHTML = '<tr><th>Rezistans</th><th>Faz</th><th>Tip</th><th>Büküm R (sırayla)</th><th>Karşı uç katları</th><th>Flanş tarafı katları</th><th>Faz uçları (x, y)</th></tr>';
  const tb = etb.tBodies[0];
  tb.innerHTML = '';
  for (const el of L.elements) {
    const bends = L.bends.filter((b) => b.element === el.index).sort((a, b) => a.k - b.k);
    const terms = L.legs.filter((l) => l.element === el.index && l.terminal);
    const row = tb.insertRow();
    for (const v of [
      `E${el.index + 1}`, `L${el.phase}`, el.type, el.bends.map((r) => fmt(r, 1)).join(' – '),
      bends.filter((b) => b.side === 'far').map((b) => `K${b.level + 1}`).join(', ') || '–',
      bends.filter((b) => b.side === 'flange').map((b) => `K${b.level + 1}`).join(', ') || '–',
      terms.map((t) => `(${fmt(t.x, 1)}, ${fmt(t.y, 1)})`).join('  '),
    ]) row.insertCell().textContent = v;
  }
}

// ---------- "Burası neden boş?" ----------

const DIAG_NAMES = {
  ok: 'Uygun', occupied: 'Başka rezistansa çarpıyor', self: 'Kendi 120° kopyasına çarpıyor',
  terminal: 'Faz ucu çok yakın', types: 'Tip sınırı', '3d': '3B büküm çakışması', stack: 'Üst üste binme yasak',
};

function gridFor(spec) {
  let g = state.grids.get(spec.key);
  if (!g) { g = buildSymGrid(state.params, spec); state.grids.set(spec.key, g); }
  return g;
}

function onDrawingClick(e) {
  try { diagAt(e); } catch (err) { setStatus(`Teşhis hatası: ${err.message}`); console.error(err); }
}

function diagAt(e) {
  const c = selected();
  const svg = $('svg-host').querySelector('svg');
  if (!c?.layout || !svg) return;
  const pt = svg.createSVGPoint();
  pt.x = e.clientX;
  pt.y = e.clientY;
  const q = pt.matrixTransform(svg.getScreenCTM().inverse());
  const x = q.x;
  const y = -q.y;
  const grid = gridFor(c.spec);
  const res = diagnose(state.params, grid, c.layout.tpl, x, y);
  const ghost = res.best ? {
    ok: res.feasible,
    copies: [0, 1, 2].map((r) => res.best.path.map((v) => grid.pts[grid.rot[r][v]])),
  } : null;
  state.diag = { entryKey: c.key, res, ghost, mark: { x, y } };
  renderDrawing();
}

function renderDiag() {
  const box = $('diag');
  const c = selected();
  const dg = state.diag && state.diag.entryKey === c?.key ? state.diag : null;
  if (!dg) { box.hidden = true; return; }
  const r = dg.res;
  box.hidden = false;
  box.className = `diag ${r.feasible ? 'ok' : 'bad'}`;
  const summary = Object.entries(r.summary).sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `${DIAG_NAMES[k] ?? k}: ${v}`).join(' · ');
  if (r.message) {
    box.innerHTML = `<strong>Sığmıyor.</strong> ${r.message} <div class="btn-row"><button type="button" id="diag-close">Kapat</button></div>`;
  } else if (r.feasible) {
    const ev = r.best.ev;
    box.innerHTML = `<strong>Buraya sığıyor.</strong> Yeşil kesikli rezistans 3 kopyasıyla eklenebilir: ${ev.count} rezistans, puan ${fmt(ev.score, 1)}`
      + ` (üst üste binen çift ${ev.conf}).<div class="note">Denenen ${r.tried} yerleşim · ${summary}</div>`
      + '<div class="btn-row"><button type="button" id="diag-add" class="primary">Ekle</button><button type="button" id="diag-close">Kapat</button></div>';
  } else {
    const issues = r.best ? `<ul>${r.best.issues.map((i) => `<li>${i.text}</li>`).join('')}</ul>` : '';
    box.innerHTML = `<strong>Buraya sığmıyor.</strong> Bu noktadan geçen ${r.tried} yerleşim (her şekil, yön ve bacak sırası) denendi. En yakın deneme (kırmızı kesikli):${issues}`
      + `<div class="note">${summary}</div><div class="btn-row"><button type="button" id="diag-close">Kapat</button></div>`;
  }
  $('diag-close')?.addEventListener('click', () => { state.diag = null; renderDrawing(); });
  $('diag-add')?.addEventListener('click', () => addFromDiag(c, r));
}

function addFromDiag(c, r) {
  const p = state.params;
  const grid = gridFor(c.spec);
  const tpl = [...c.layout.tpl, r.best.path];
  const ev = evaluateSym(p, grid, tpl);
  if (!ev.feasible) return;
  const layout = describeSym(p, grid, tpl);
  const key = `${c.spec.key}|${ev.count}`;
  const old = state.entries.get(key);
  if (!old || ev.score > old.ev.score) state.entries.set(key, { key, spec: c.spec, tpl, ev, layout });
  const cand = state.cands.get(c.spec.key);
  if (cand && ev.score > (cand.ev?.score ?? -Infinity)) Object.assign(cand, { tpl, ev, layout });
  state.selected = key;
  state.userPicked = true;
  state.diag = null;
  render();
}

function render() {
  renderRunButton();
  renderTable();
  renderDrawing();
  $('btn-csv').disabled = ranked().length === 0;
}

// ---------- Dışa aktarım ----------

function download(name, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const dec = (v, d) => (v === null || v === undefined || !Number.isFinite(v) ? '' : fmt(v, d).replace('.', ','));
const csvBlob = (lines) => new Blob(['﻿' + lines.join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' });
const baseName = () => {
  const L = selected()?.layout;
  return L ? `isitici_${L.m}rez_${L.N}bacak` : 'isitici';
};

function exportCsv() {
  const lines = [['Sıra', 'Puan', 'Rezistans', 'Bacak', 'Faz uçları arası (mm)', 'Üst üste binen çift', 'Kat karşı', 'Kat flanş', 'Tip / faz', 'Düzensizlik', 'Adım (mm)', 'Merkez', 'Büküm R (mm)'].join(';')];
  ranked().forEach((c, i) => {
    const L = c.layout;
    lines.push([i + 1, dec(c.ev.score, 1), L.m, L.legs.length, dec(L.sUc, 2), L.conf, L.levelsFar, L.levelsFlange, L.types, c.ev.messy,
      dec(c.spec.pitch, 3), CENTER_NAMES[c.spec.center], `"${L.usedR.map((r) => fmt(r, 2)).join(', ')}"`].join(';'));
  });
  download('isitici_siralama.csv', csvBlob(lines));
}

function exportLegs() {
  const L = selected()?.layout;
  if (!L) return;
  const lines = [['Rezistans', 'Faz', 'Tip', 'Bacak sırası', 'x (mm)', 'y (mm)', 'Faz ucu (flanştan çıkar)'].join(';')];
  for (const l of L.legs) lines.push([`E${l.element + 1}`, `L${l.phase}`, L.elements[l.element].type, l.index + 1, dec(l.x, 3), dec(l.y, 3), l.terminal ? 'Evet' : ''].join(';'));
  download(`${baseName()}_bacaklar.csv`, csvBlob(lines));
}

function exportBends() {
  const L = selected()?.layout;
  if (!L) return;
  const lines = [['Rezistans', 'Faz', 'Büküm', 'Bacaklar', 'Uç', 'R (mm)', 'Kat', 'Ek boy (mm)'].join(';')];
  for (const b of [...L.bends].sort((x, y) => x.element - y.element || x.k - y.k)) {
    lines.push([`E${b.element + 1}`, `L${b.phase}`, b.k + 1, `${b.k + 1}-${b.k + 2}`, b.side === 'far' ? 'Karşı uç' : 'Flanş tarafı',
      dec(b.R, 2), `K${b.level + 1}`, dec(b.extra, 1)].join(';'));
  }
  download(`${baseName()}_bukumler.csv`, csvBlob(lines));
}

function currentSvg() {
  const svg = $('svg-host').querySelector('svg');
  return svg ? `<?xml version="1.0" encoding="UTF-8"?>\n${svg.outerHTML}` : null;
}

const sideName = () => (state.side === 'far' ? 'karsi_uc' : 'flans');

function exportSvg() {
  const s = currentSvg();
  if (s) download(`${baseName()}_${sideName()}.svg`, new Blob([s], { type: 'image/svg+xml' }));
}

function exportPng() {
  const s = currentSvg();
  if (!s) return;
  const [, , w, h] = $('svg-host').querySelector('svg').getAttribute('viewBox').split(' ').map(Number);
  const Wd = 1800;
  const Hd = Math.round((Wd * h) / w);
  const img = new Image();
  const url = URL.createObjectURL(new Blob([s], { type: 'image/svg+xml' }));
  img.onload = () => {
    const c = document.createElement('canvas');
    c.width = Wd;
    c.height = Hd;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, Wd, Hd);
    ctx.drawImage(img, 0, 0, Wd, Hd);
    URL.revokeObjectURL(url);
    c.toBlob((b) => (b ? download(`${baseName()}_${sideName()}.png`, b) : setStatus('PNG oluşturulamadı.')), 'image/png');
  };
  img.onerror = () => { URL.revokeObjectURL(url); setStatus('PNG oluşturulamadı.'); };
  img.src = url;
}

function exportJson() {
  const p = fromRaw(state.raw);
  const out = { arac: 'isitici-simetrik-yerlesim', surum: 1, parametreler: Object.fromEntries(KEYS.map((k) => [k, p[k]])) };
  download('isitici_parametreler.json', new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }));
}

async function importJson(file) {
  try {
    const obj = JSON.parse(await file.text());
    const raw = sanitizeRaw(obj.parametreler ?? obj);
    if (!raw) throw new Error();
    state.raw = raw;
    fillForm();
    restart();
  } catch {
    setStatus('JSON dosyası okunamadı.');
  }
}

// ---------- Başlat ----------

function selectRow(key) {
  state.selected = key;
  state.diag = null;
  state.userPicked = key !== ranked()[0]?.key;
  for (const tr of $('table').tBodies[0].rows) tr.classList.toggle('selected', tr.dataset.key === key);
  renderDrawing();
}

function init() {
  buildForm();
  $('score-help').innerHTML = `Puan = ${W.count} × rezistans sayısı − ${W.stack} × üst üste binen büküm çifti − ${W.types} × (tip sayısı − 1) − ${W.messy} × düzensizlik + ${W.spacing} × faz uçları arası (mm).<br>`
    + 'Önce rezistans sayısı, sonra üst üste binme, sonra az tip ve düzen belirler. Düzensizlik: bükümlerin kaç farklı yöne baktığı. '
    + 'Kısıtları (kovana sığma, borular arası boşluk, min büküm yarıçapı, faz uçları arası min mesafe, tip sınırı, 3B çarpışma) sağlamayan yerleşim listeye girmez.';
  state.raw = readHash() ?? loadStore() ?? toRaw(SYM_DEFAULTS);
  fillForm();
  const tbody = $('table').tBodies[0];
  tbody.addEventListener('click', (e) => { const tr = e.target.closest('tr'); if (tr) selectRow(tr.dataset.key); });
  tbody.addEventListener('keydown', (e) => {
    const tr = e.target.closest('tr');
    if (!tr) return;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectRow(tr.dataset.key); }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = e.key === 'ArrowDown' ? tr.nextElementSibling : tr.previousElementSibling;
      if (next) { next.focus(); selectRow(next.dataset.key); }
    }
  });
  $('btn-run').addEventListener('click', toggleRun);
  $('rank-view').addEventListener('change', (e) => { state.view = e.target.value; state.userPicked = false; render(); });
  $('svg-host').addEventListener('click', onDrawingClick);
  $('view-flange').addEventListener('click', () => { state.side = 'flange'; renderDrawing(); });
  $('view-far').addEventListener('click', () => { state.side = 'far'; renderDrawing(); });
  $('btn-reset').addEventListener('click', () => { state.raw = toRaw(SYM_DEFAULTS); fillForm(); restart(); });
  $('btn-csv').addEventListener('click', exportCsv);
  $('btn-legs').addEventListener('click', exportLegs);
  $('btn-bends').addEventListener('click', exportBends);
  $('btn-svg').addEventListener('click', exportSvg);
  $('btn-png').addEventListener('click', exportPng);
  $('btn-json-save').addEventListener('click', exportJson);
  $('file-json').addEventListener('change', (e) => { const f = e.target.files?.[0]; if (f) importJson(f); e.target.value = ''; });
  $('btn-link').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(location.href); setStatus('Link kopyalandı.'); } catch { setStatus('Kopyalanamadı; adres çubuğundaki linki kullanın.'); }
  });
  window.addEventListener('hashchange', () => {
    const raw = readHash();
    if (!raw || KEYS.every((k) => raw[k].replace(/\s+/g, '') === state.raw[k].replace(/\s+/g, ''))) return;
    state.raw = raw;
    fillForm();
    restart();
  });
  restart();
}

init();
