// Otomatik yerleşim arayüzü: girdiler, paralel arama (Web Worker), tablo, çizim, dışa aktarım.
import {
  AUTO_DEFAULTS, validateAuto, combosOf, buildGrids, searchCombo, summarize, compareAuto, GRID_NAMES,
} from './auto-core.js';
import { parseList, fmt } from './core.js';
import { renderAutoSvg } from './auto-draw.js';

const FIELDS = [
  { key: 'Dk', label: 'Kovan iç çapı', sym: 'D_k', unit: 'mm' },
  { key: 'd', label: 'Boru dış çapı', sym: 'd', unit: 'mm' },
  { key: 'gw', label: 'Boru – kovan duvarı boşluğu', sym: 'g_w', unit: 'mm' },
  { key: 'gmin', label: 'Bacaklar / bükümler arası min boşluk', sym: 'g_min', unit: 'mm' },
  { key: 'kmin', label: 'Min büküm oranı (R/d)', sym: 'k_min', unit: '–', hint: 'Üretici değeri' },
  { key: 'sKaynak', label: 'Min terminal merkez mesafesi', sym: 's_kaynak', unit: 'mm', hint: 'Dışarı çıkan uçlar arası (kaynak erişimi)' },
  { key: 'R', label: 'Kullanılabilir büküm yarıçapları', sym: 'R', unit: 'mm', list: true, hint: 'Elindeki kalıplar; karışık kullanılabilir' },
  { key: 'm', label: 'Eleman sayıları', sym: 'm', unit: 'adet', list: true, hint: '3’ün katı (trifaze); her biri ayrı denenir' },
  { key: 'N', label: 'Eleman başına bacak sayıları', sym: 'N', unit: 'adet', list: true, hint: '2 = U, 4 = W, 6 …; çift olmalı' },
  { key: 'grid', label: 'Bacak dizilimi', sym: '', unit: '', select: [['auto', 'Otomatik (altıgen + kare)'], ['hex', 'Altıgen'], ['square', 'Kare']] },
  { key: 'effort', label: 'Arama derinliği', sym: '', unit: '', select: [['1', 'Hızlı'], ['2', 'Normal'], ['3', 'Kapsamlı (yavaş)']] },
  { key: 'seed', label: 'Rastgele tohum', sym: '', unit: '', hint: 'Farklı sayı = farklı deneme; aynı sayı = aynı sonuç' },
];
const KEYS = FIELDS.map((f) => f.key);
const STORE_KEY = 'isitici-otomatik:v1';
const NUMERIC_SORT = ['sUc', 'sInter', 'legs', 'levels', 'extra'];

const COLUMNS = [
  { key: 'm', label: 'm', get: (r) => r.m, fmt: (v) => v },
  { key: 'N', label: 'N', get: (r) => r.N, fmt: (v) => v },
  { key: 'legs', label: 'Bacak', get: (r) => r.legs, fmt: (v) => v },
  { key: 'sUc', label: 's_uç (mm)', get: (r) => r.sUc, fmt: (v) => fmt(v, 1) },
  { key: 'sInter', label: 'Elemanlar arası uç (mm)', get: (r) => r.sInter, fmt: (v) => fmt(v, 1) },
  { key: 'Rs', label: 'R (mm)', get: (r) => r.layout?.usedR.join(', ') ?? '', fmt: (v) => v || '–' },
  { key: 'gridName', label: 'Dizilim', get: (r) => (r.layout ? `${GRID_NAMES[r.layout.grid.type]} ${fmt(r.layout.grid.pitch, 2)}` : ''), fmt: (v) => v || '–' },
  { key: 'levels', label: 'Kat (karşı/flanş)', get: (r) => (r.layout ? r.layout.levelsFar * 100 + r.layout.levelsFlange : null), fmt: (v) => (v === null ? '–' : `${Math.floor(v / 100)} / ${v % 100}`) },
  { key: 'extra', label: 'Max ek boy (mm)', get: (r) => (r.layout ? Math.max(r.layout.extraFar, r.layout.extraFlange) : null), fmt: (v) => fmt(v, 0) },
  { key: 'status', label: 'Durum', get: (r) => (r.ok ? '' : r.reasons.join(', ')) },
];

const $ = (id) => document.getElementById(id);
const keyOf = (r) => `${r.m}-${r.N}`;

const state = {
  raw: {},
  params: null,
  result: null,
  selected: null,
  sort: null,
  showRejected: false,
  side: 'flange',
  runId: 0,
  workers: [],
};

// ---------- Parametre ↔ metin ----------

function toRaw(p) {
  return Object.fromEntries(KEYS.map((k) => [k, Array.isArray(p[k]) ? p[k].join(', ') : String(p[k])]));
}

function fromRaw(raw) {
  const p = {};
  for (const f of FIELDS) {
    const text = String(raw[f.key] ?? '').trim();
    if (f.key === 'grid') p.grid = text;
    else if (f.list) p[f.key] = parseList(text);
    else p[f.key] = text === '' ? NaN : Number(text.replace(',', '.'));
  }
  return p;
}

function sanitizeRaw(obj) {
  if (!obj || typeof obj !== 'object') return null;
  const base = toRaw(AUTO_DEFAULTS);
  for (const k of KEYS) {
    if (obj[k] === undefined || obj[k] === null) continue;
    base[k] = Array.isArray(obj[k]) ? obj[k].join(', ') : String(obj[k]).slice(0, 200);
  }
  return base;
}

function readHash() {
  const h = location.hash.replace(/^#/, '');
  if (!h) return null;
  const sp = new URLSearchParams(h);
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
  const form = $('form');
  form.innerHTML = '';
  for (const f of FIELDS) {
    const wrap = document.createElement('div');
    wrap.className = 'field';
    wrap.dataset.key = f.key;
    const id = `in-${f.key}`;
    const control = f.select
      ? `<select id="${id}" name="${f.key}" aria-describedby="${id}-msg">${f.select.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select>`
      : `<input id="${id}" name="${f.key}" type="text" inputmode="${f.list ? 'text' : 'decimal'}" spellcheck="false" aria-describedby="${id}-msg">`;
    wrap.innerHTML = `
      <label for="${id}"><span>${f.label}</span><span class="sym">${f.sym ? `${f.sym} [${f.unit}]` : ''}</span></label>
      ${control}
      ${f.hint ? `<div class="hint">${f.hint}</div>` : ''}
      <div class="msg" id="${id}-msg"></div>`;
    form.appendChild(wrap);
  }
  const onChange = (e) => {
    const key = e.target.name;
    if (!key) return;
    state.raw[key] = e.target.value;
    scheduleRun();
  };
  form.addEventListener('input', onChange);
  form.addEventListener('change', onChange);
  form.addEventListener('submit', (e) => e.preventDefault());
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
  }
}

// ---------- Arama (Web Worker havuzu) ----------

let timer = null;
function scheduleRun() {
  clearTimeout(timer);
  timer = setTimeout(run, 300);
}

function stopWorkers() {
  for (const w of state.workers) w.terminate();
  state.workers = [];
}

function setProgress(done, total) {
  const bar = $('progress');
  bar.hidden = done >= total;
  bar.firstElementChild.style.width = `${total ? (100 * done) / total : 0}%`;
}

function run() {
  const p = fromRaw(state.raw);
  const v = validateAuto(p);
  showValidation(v);
  stopWorkers();
  const id = ++state.runId;
  if (!v.ok) {
    state.params = null;
    state.result = null;
    setProgress(1, 1);
    setStatus('Geçersiz girdi var; hesap çalışmadı.');
    render();
    return;
  }
  state.params = p;
  writeHash(state.raw);
  saveStore(state.raw);

  const combos = combosOf(p);
  const results = [];
  const t0 = performance.now();
  setProgress(0, combos.length);
  setStatus(`Aranıyor… 0 / ${combos.length}`);

  const done = () => {
    if (id !== state.runId) return;
    stopWorkers();
    state.result = summarize(results);
    const keys = new Set(state.result.all.map(keyOf));
    const okSel = state.selected && keys.has(state.selected)
      && (state.showRejected || state.result.passed.some((r) => keyOf(r) === state.selected));
    if (!okSel) {
      const first = state.result.passed[0] ?? state.result.all.find((r) => r.layout);
      state.selected = first ? keyOf(first) : null;
    }
    setProgress(1, 1);
    setStatus(`${combos.length} kombinasyon arandı · ${((performance.now() - t0) / 1000).toFixed(1)} s`);
    render();
  };
  const onResult = (r) => {
    if (id !== state.runId) return;
    results.push(r);
    setProgress(results.length, combos.length);
    setStatus(`Aranıyor… ${results.length} / ${combos.length}`);
    if (results.length === combos.length) done();
  };

  // Web Worker havuzu; desteklenmezse ana iş parçacığında sırayla (arada nefes alarak)
  let workerOk = true;
  const nWorkers = Math.max(1, Math.min(combos.length, (navigator.hardwareConcurrency || 2) - 1, 6));
  const queue = [...combos];
  try {
    for (let i = 0; i < nWorkers; i++) {
      const w = new Worker(new URL('./auto-worker.js', import.meta.url), { type: 'module' });
      const feed = () => {
        const c = queue.shift();
        if (c) w.postMessage({ id, params: p, m: c.m, N: c.N });
      };
      w.onmessage = (e) => {
        if (e.data.error) { setStatus(`Hata: ${e.data.error}`); return; }
        onResult(e.data.result);
        feed();
      };
      w.onerror = (e) => {
        e.preventDefault();
        if (id !== state.runId) return;
        // Modül worker açılamadıysa ana iş parçacığına dön
        if (results.length === 0 && state.workers.length) { stopWorkers(); fallback(); }
      };
      state.workers.push(w);
      feed();
    }
  } catch {
    workerOk = false;
  }
  function fallback() {
    const grids = buildGrids(p);
    const rest = combos.filter((c) => !results.some((r) => r.m === c.m && r.N === c.N));
    const step = () => {
      if (id !== state.runId) return;
      const c = rest.shift();
      if (!c) return;
      onResult(searchCombo(p, grids, c.m, c.N));
      setTimeout(step, 0);
    };
    setTimeout(step, 0);
  }
  if (!workerOk) { stopWorkers(); fallback(); }
}

function setStatus(text) { $('status-msg').textContent = text; }

// ---------- Görünüm ----------

function rows() {
  if (!state.result) return [];
  const list = state.showRejected ? [...state.result.all] : [...state.result.passed];
  if (!state.sort) return list.sort(compareAuto);
  const col = COLUMNS.find((c) => c.key === state.sort.key);
  const dir = state.sort.dir;
  return list.sort((a, b) => {
    const va = col.get(a);
    const vb = col.get(b);
    if (va === vb) return compareAuto(a, b);
    if (va === null || va === undefined || va === '') return 1;
    if (vb === null || vb === undefined || vb === '') return -1;
    return (typeof va === 'string' ? va.localeCompare(vb, 'tr', { numeric: true }) : va - vb) * dir;
  });
}

function renderTable() {
  const thead = $('table').tHead;
  thead.innerHTML = '';
  const tr = thead.insertRow();
  for (const c of COLUMNS) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = c.label;
    th.tabIndex = 0;
    if (state.sort?.key === c.key) th.setAttribute('aria-sort', state.sort.dir > 0 ? 'ascending' : 'descending');
    const first = NUMERIC_SORT.includes(c.key) ? -1 : 1;
    const toggle = () => {
      if (state.sort?.key !== c.key) state.sort = { key: c.key, dir: first };
      else if (state.sort.dir === first) state.sort.dir = -first;
      else state.sort = null;
      renderTable();
    };
    th.addEventListener('click', toggle);
    th.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
    tr.appendChild(th);
  }
  const tbody = $('table').tBodies[0];
  tbody.innerHTML = '';
  for (const r of rows()) {
    const row = tbody.insertRow();
    row.dataset.key = keyOf(r);
    row.tabIndex = 0;
    row.classList.toggle('rejected', !r.ok);
    row.classList.toggle('selected', keyOf(r) === state.selected);
    for (const c of COLUMNS) {
      const td = row.insertCell();
      if (c.key === 'status') {
        const b = document.createElement('span');
        b.className = `badge ${r.ok ? 'ok' : 'bad'}`;
        b.textContent = r.ok ? 'Uygun' : r.reasons.join(', ');
        td.appendChild(b);
      } else {
        td.textContent = c.fmt(c.get(r));
      }
    }
  }
}

function selectedRow() {
  return state.result?.all.find((r) => keyOf(r) === state.selected) ?? null;
}

function renderDrawing() {
  const host = $('svg-host');
  const detail = $('detail');
  const r = selectedRow();
  const L = r?.layout;
  for (const id of ['btn-svg', 'btn-png', 'btn-legs', 'btn-bends']) $(id).disabled = !L;
  $('view-flange').setAttribute('aria-pressed', String(state.side === 'flange'));
  $('view-far').setAttribute('aria-pressed', String(state.side === 'far'));
  const etb = $('elements');
  if (!L) {
    host.innerHTML = `<div class="placeholder">${!state.result ? (state.params ? 'Aranıyor…' : 'Girdileri düzeltin.')
      : r ? `Bu kombinasyon için yerleşim bulunamadı (${r.reasons.join(', ')}).`
        : 'Çizim için tablodan bir satır seçin.'}</div>`;
    detail.innerHTML = '';
    etb.tHead.innerHTML = '';
    etb.tBodies[0].innerHTML = '';
    return;
  }
  const p = state.params;
  const title = `${r.m} eleman × ${r.N} bacak = ${r.legs} bacak · s_uç ${fmt(L.sUc, 1)} mm${r.ok ? '' : ` · ELENDİ: ${r.reasons.join(', ')}`}`;
  host.innerHTML = renderAutoSvg(L, p, { side: state.side, title });

  const items = [
    ['Terminal (dışarı çıkan uç)', `${L.terminals.length}`],
    ['s_uç (en yakın uçlar)', `${fmt(L.sUc, 2)} mm`],
    ['Elemanlar arası en yakın uç', `${fmt(L.sInter, 2)} mm`],
    ['Bacak dizilimi', `${GRID_NAMES[L.grid.type]}, adım ${fmt(L.grid.pitch, 2)} mm`],
    ['Komşu bacak boşluğu', `${fmt(L.legGap, 2)} mm`],
    ['En dar duvar boşluğu', `${fmt(L.wall, 2)} mm`],
    ['Kullanılan R', `${L.usedR.join(', ')} mm (min R/d ${fmt(L.rd, 2)})`],
    ['Büküm katı karşı / flanş', `${L.levelsFar} / ${L.levelsFlange}`],
    ['Max ek boy karşı / flanş', `${fmt(L.extraFar, 0)} / ${fmt(L.extraFlange, 0)} mm`],
  ];
  detail.innerHTML = items.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');

  // Eleman listesi
  etb.tHead.innerHTML = '<tr><th>Eleman</th><th>Faz</th><th>Büküm R (sırayla)</th><th>Karşı uç katları</th><th>Flanş tarafı katları</th><th>Terminaller (x, y)</th></tr>';
  const tb = etb.tBodies[0];
  tb.innerHTML = '';
  for (const el of L.elements) {
    const bends = L.bends.filter((b) => b.element === el.index).sort((a, b) => a.k - b.k);
    const terms = L.legs.filter((l) => l.element === el.index && l.terminal);
    const row = tb.insertRow();
    const cells = [
      `E${el.index + 1}`,
      `L${el.phase}`,
      el.bends.join(' – '),
      bends.filter((b) => b.side === 'far').map((b) => `K${b.level + 1}`).join(', ') || '–',
      bends.filter((b) => b.side === 'flange').map((b) => `K${b.level + 1}`).join(', ') || '–',
      terms.map((t) => `(${fmt(t.x, 1)}, ${fmt(t.y, 1)})`).join('  '),
    ];
    for (const c of cells) row.insertCell().textContent = c;
  }
}

function renderEmpty() {
  const box = $('empty');
  const res = state.result;
  if (!res || res.passed.length > 0) { box.hidden = true; return; }
  const list = Object.entries(res.rejectCounts).sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `<li>${k}: ${v} kombinasyon</li>`).join('');
  box.innerHTML = `<strong>Uygun yerleşim bulunamadı.</strong> En çok eleyen kısıt: <strong>${res.topReason.reason}</strong> (${res.topReason.count} / ${res.all.length}).<ul>${list}</ul>Elenenleri göstererek en yakın sonucu inceleyebilir, arama derinliğini artırabilir ya da tohumu değiştirebilirsiniz.`;
  box.hidden = false;
}

function render() {
  const res = state.result;
  $('count').textContent = res ? `· ${res.passed.length} uygun / ${res.all.length} kombinasyon` : '';
  $('btn-csv').disabled = !res;
  renderEmpty();
  renderTable();
  renderDrawing();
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
  const r = selectedRow();
  return r ? `isitici_m${r.m}_N${r.N}` : 'isitici';
};

function exportCsv() {
  if (!state.result) return;
  const lines = [['m', 'N', 'Bacak', 's_uç (mm)', 'Elemanlar arası uç (mm)', 'R (mm)', 'Dizilim', 'Adım (mm)', 'Kat karşı', 'Kat flanş', 'Max ek boy (mm)', 'Durum'].join(';')];
  for (const r of rows()) {
    const L = r.layout;
    lines.push([r.m, r.N, r.legs, dec(r.sUc, 2), dec(r.sInter, 2), L ? `"${L.usedR.join(', ')}"` : '',
      L ? GRID_NAMES[L.grid.type] : '', L ? dec(L.grid.pitch, 3) : '', L?.levelsFar ?? '', L?.levelsFlange ?? '',
      L ? dec(Math.max(L.extraFar, L.extraFlange), 1) : '', r.ok ? 'Uygun' : `"${r.reasons.join(', ')}"`].join(';'));
  }
  download('isitici_sonuclar.csv', csvBlob(lines));
}

function exportLegs() {
  const L = selectedRow()?.layout;
  if (!L) return;
  const lines = [['Eleman', 'Faz', 'Bacak sırası', 'x (mm)', 'y (mm)', 'Terminal'].join(';')];
  for (const l of L.legs) {
    lines.push([`E${l.element + 1}`, `L${l.phase}`, l.index + 1, dec(l.x, 3), dec(l.y, 3), l.terminal ? 'Evet' : ''].join(';'));
  }
  download(`${baseName()}_bacaklar.csv`, csvBlob(lines));
}

function exportBends() {
  const L = selectedRow()?.layout;
  if (!L) return;
  const lines = [['Eleman', 'Faz', 'Büküm', 'Bacaklar', 'Uç', 'R (mm)', 'Kat', 'Ek boy (mm)'].join(';')];
  for (const b of [...L.bends].sort((x, y) => x.element - y.element || x.k - y.k)) {
    lines.push([`E${b.element + 1}`, `L${b.phase}`, b.k + 1, `${b.k + 1}-${b.k + 2}`,
      b.side === 'far' ? 'Karşı uç' : 'Flanş tarafı', dec(b.R, 2), `K${b.level + 1}`, dec(b.extra, 1)].join(';'));
  }
  download(`${baseName()}_bukumler.csv`, csvBlob(lines));
}

function currentSvg() {
  const svg = $('svg-host').querySelector('svg');
  return svg ? `<?xml version="1.0" encoding="UTF-8"?>\n${svg.outerHTML}` : null;
}

function exportSvg() {
  const s = currentSvg();
  if (s) download(`${baseName()}_${state.side === 'far' ? 'karsi_uc' : 'flans'}.svg`, new Blob([s], { type: 'image/svg+xml' }));
}

function exportPng() {
  const s = currentSvg();
  if (!s) return;
  const svgEl = $('svg-host').querySelector('svg');
  const [, , w, h] = svgEl.getAttribute('viewBox').split(' ').map(Number);
  const W = 1800;
  const H = Math.round((W * h) / w);
  const img = new Image();
  const url = URL.createObjectURL(new Blob([s], { type: 'image/svg+xml' }));
  img.onload = () => {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, W, H);
    ctx.drawImage(img, 0, 0, W, H);
    URL.revokeObjectURL(url);
    c.toBlob((b) => (b ? download(`${baseName()}_${state.side === 'far' ? 'karsi_uc' : 'flans'}.png`, b) : setStatus('PNG oluşturulamadı.')), 'image/png');
  };
  img.onerror = () => { URL.revokeObjectURL(url); setStatus('PNG oluşturulamadı.'); };
  img.src = url;
}

function exportJson() {
  const p = fromRaw(state.raw);
  const out = { arac: 'isitici-otomatik-yerlesim', surum: 1, parametreler: Object.fromEntries(KEYS.map((k) => [k, p[k]])) };
  download('isitici_parametreler.json', new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }));
}

async function importJson(file) {
  try {
    const obj = JSON.parse(await file.text());
    const raw = sanitizeRaw(obj.parametreler ?? obj);
    if (!raw) throw new Error();
    state.raw = raw;
    fillForm();
    run();
    setStatus(`"${file.name}" yüklendi.`);
  } catch {
    setStatus('JSON dosyası okunamadı.');
  }
}

// ---------- Olaylar ----------

function selectRow(key) {
  state.selected = key;
  for (const tr of $('table').tBodies[0].rows) tr.classList.toggle('selected', tr.dataset.key === key);
  renderDrawing();
}

function init() {
  buildForm();
  state.raw = readHash() ?? loadStore() ?? toRaw(AUTO_DEFAULTS);
  fillForm();

  const tbody = $('table').tBodies[0];
  tbody.addEventListener('click', (e) => {
    const tr = e.target.closest('tr');
    if (tr) selectRow(tr.dataset.key);
  });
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
  $('show-rejected').addEventListener('change', (e) => {
    state.showRejected = e.target.checked;
    const passed = state.result?.passed ?? [];
    if (!state.showRejected && passed.length && !passed.some((r) => keyOf(r) === state.selected)) {
      state.selected = keyOf(passed[0]);
    }
    render();
  });
  $('view-flange').addEventListener('click', () => { state.side = 'flange'; renderDrawing(); });
  $('view-far').addEventListener('click', () => { state.side = 'far'; renderDrawing(); });
  $('btn-reset').addEventListener('click', () => {
    state.raw = toRaw(AUTO_DEFAULTS);
    state.sort = null;
    fillForm();
    run();
  });
  $('btn-csv').addEventListener('click', exportCsv);
  $('btn-legs').addEventListener('click', exportLegs);
  $('btn-bends').addEventListener('click', exportBends);
  $('btn-svg').addEventListener('click', exportSvg);
  $('btn-png').addEventListener('click', exportPng);
  $('btn-json-save').addEventListener('click', exportJson);
  $('file-json').addEventListener('change', (e) => {
    const f = e.target.files?.[0];
    if (f) importJson(f);
    e.target.value = '';
  });
  $('btn-link').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(location.href); setStatus('Link kopyalandı.'); } catch { setStatus('Kopyalanamadı; adres çubuğundaki linki kullanın.'); }
  });
  window.addEventListener('hashchange', () => {
    const raw = readHash();
    if (!raw || KEYS.every((k) => raw[k].replace(/\s+/g, '') === state.raw[k].replace(/\s+/g, ''))) return;
    state.raw = raw;
    fillForm();
    run();
  });

  run();
}

init();
