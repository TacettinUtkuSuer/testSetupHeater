// Arayüz: girdiler, tablo, çizim, URL hash / localStorage, dışa aktarım.
import { DEFAULTS, validate, scan, layout, parseList, fmt, compareResults } from './core.js';
import { renderSvg } from './draw.js';

const FIELDS = [
  { key: 'Dk', label: 'Kovan iç çapı', sym: 'D_k', unit: 'mm' },
  { key: 'd', label: 'Boru dış çapı', sym: 'd', unit: 'mm' },
  { key: 'gw', label: 'Boru – kovan duvarı boşluğu', sym: 'g_w', unit: 'mm' },
  { key: 'gmin', label: 'Komşu bacaklar arası min boşluk', sym: 'g_min', unit: 'mm' },
  { key: 'kmin', label: 'Min büküm oranı (R/d)', sym: 'k_min', unit: '–', hint: 'Üretici değeri' },
  { key: 'sKaynak', label: 'Min terminal merkez mesafesi', sym: 's_kaynak', unit: 'mm', hint: 'Kaynak erişimi' },
  { key: 'R', label: 'Büküm kalıbı yarıçapları', sym: 'R', unit: 'mm', list: true, hint: 'Virgülle ayırın' },
  { key: 'm', label: 'Eleman sayıları', sym: 'm', unit: 'adet', list: true, hint: '3’ün katı (trifaze)' },
  { key: 'N', label: 'Pass (bacak) sayıları', sym: 'N', unit: 'adet', list: true, hint: 'Çift: uçlar aynı tarafta' },
  { key: 'step', label: 'D_p tarama adımı', sym: 'ΔD_p', unit: 'mm' },
];
const KEYS = FIELDS.map((f) => f.key);
const STORE_KEY = 'isitici-yerlesim:v1';

const COLUMNS = [
  { key: 'm', label: 'm', get: (r) => r.m, fmt: (v) => v },
  { key: 'N', label: 'N', get: (r) => r.N, fmt: (v) => v },
  { key: 'R', label: 'R (mm)', get: (r) => r.R, fmt: (v) => fmt(v, 2) },
  { key: 'Dp', label: 'D_p (mm)', get: (r) => r.Dp, fmt: (v) => fmt(v, 1) },
  { key: 'sUc', label: 's_uç (mm)', get: (r) => r.sUc, fmt: (v) => fmt(v, 1) },
  { key: 'rd', label: 'R/d', get: (r) => r.rd, fmt: (v) => fmt(v, 2) },
  { key: 'sInter', label: 'Elemanlar arası terminal (mm)', get: (r) => r.sInter, fmt: (v) => fmt(v, 1) },
  { key: 'status', label: 'Durum', get: (r) => (r.ok ? '' : r.reasons.join(', ')) },
];

const $ = (id) => document.getElementById(id);
const comboKey = (r) => `${r.m}-${r.N}-${r.R}`;

const state = {
  raw: {},            // alanlardaki metin
  params: null,       // son geçerli parametreler
  result: null,
  selected: null,     // comboKey
  sort: null,         // { key, dir: 1|-1 } — null: varsayılan sıralama
  showRejected: false,
};

// ---------- Parametre ↔ metin ----------

const toRaw = (p) => Object.fromEntries(KEYS.map((k) => [k, Array.isArray(p[k]) ? p[k].join(', ') : String(p[k])]));

function fromRaw(raw) {
  const p = {};
  for (const f of FIELDS) {
    const text = String(raw[f.key] ?? '').trim();
    p[f.key] = f.list ? parseList(text) : (text === '' ? NaN : Number(text.replace(',', '.')));
  }
  return p;
}

function sanitizeRaw(obj) {
  if (!obj || typeof obj !== 'object') return null;
  const base = toRaw(DEFAULTS);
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
  try { localStorage.setItem(STORE_KEY, JSON.stringify(raw)); } catch { /* erişim yok: yut */ }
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
    wrap.innerHTML = `
      <label for="${id}"><span>${f.label}</span><span class="sym">${f.sym} [${f.unit}]</span></label>
      <input id="${id}" name="${f.key}" type="text" inputmode="${f.list ? 'text' : 'decimal'}" spellcheck="false" aria-describedby="${id}-msg">
      ${f.hint ? `<div class="hint">${f.hint}</div>` : ''}
      <div class="msg" id="${id}-msg"></div>`;
    form.appendChild(wrap);
  }
  form.addEventListener('input', (e) => {
    const key = e.target.name;
    if (!key) return;
    state.raw[key] = e.target.value;
    scheduleRun();
  });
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

// ---------- Hesap ----------

let timer = null;
function scheduleRun() {
  clearTimeout(timer);
  timer = setTimeout(run, 200);
}

function run() {
  const p = fromRaw(state.raw);
  const v = validate(p);
  showValidation(v);
  if (!v.ok) {
    state.params = null;
    state.result = null;
    setStatus('Geçersiz girdi var; hesap çalışmadı.');
    render();
    return;
  }
  state.params = p;
  writeHash(state.raw);
  saveStore(state.raw);
  const t0 = performance.now();
  state.result = scan(p);
  const ms = performance.now() - t0;
  const keys = new Set(state.result.all.map(comboKey));
  const selectable = (k) => keys.has(k) && (state.showRejected || state.result.passed.some((r) => comboKey(r) === k));
  if (!state.selected || !selectable(state.selected)) {
    state.selected = state.result.passed[0] ? comboKey(state.result.passed[0]) : null;
  }
  setStatus(`${state.result.all.length} kombinasyon tarandı · ${ms.toFixed(0)} ms`);
  render();
}

function setStatus(text) { $('status-msg').textContent = text; }

// ---------- Görünüm ----------

function rows() {
  if (!state.result) return [];
  const list = state.showRejected ? [...state.result.all] : [...state.result.passed];
  if (!state.sort) {
    // Varsayılan: geçenler önce (s_uç ↓, R/d ↓), sonra elenenler
    return list.sort((a, b) => (b.ok - a.ok) || compareResults(a, b));
  }
  const col = COLUMNS.find((c) => c.key === state.sort.key);
  const dir = state.sort.dir;
  return list.sort((a, b) => {
    const va = col.get(a);
    const vb = col.get(b);
    if (va === vb) return compareResults(a, b);
    if (va === null || va === undefined || va === '') return 1;
    if (vb === null || vb === undefined || vb === '') return -1;
    return (typeof va === 'string' ? va.localeCompare(vb, 'tr') : va - vb) * dir;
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
    const toggle = () => {
      if (state.sort?.key !== c.key) state.sort = { key: c.key, dir: ['sUc', 'rd', 'Dp', 'sInter'].includes(c.key) ? -1 : 1 };
      else if (state.sort.dir === -1 && ['sUc', 'rd', 'Dp', 'sInter'].includes(c.key)) state.sort.dir = 1;
      else if (state.sort.dir === 1 && !['sUc', 'rd', 'Dp', 'sInter'].includes(c.key)) state.sort.dir = -1;
      else state.sort = null; // üçüncü tık: varsayılan sıralama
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
    row.dataset.key = comboKey(r);
    row.tabIndex = 0;
    row.classList.toggle('rejected', !r.ok);
    row.classList.toggle('selected', comboKey(r) === state.selected);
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
  return state.result?.all.find((r) => comboKey(r) === state.selected) ?? null;
}

function renderDrawing() {
  const host = $('svg-host');
  const detail = $('detail');
  const r = selectedRow();
  const enable = (on) => { $('btn-svg').disabled = !on; $('btn-png').disabled = !on; };
  if (!r || r.Dp === null) {
    host.innerHTML = `<div class="placeholder">${!state.result ? 'Girdileri düzeltin.'
      : r ? `Bu kombinasyon için çizilebilir yerleşim yok (${r.reasons.join(', ')}).`
        : 'Çizim için tablodan bir satır seçin.'}</div>`;
    detail.innerHTML = '';
    enable(false);
    return;
  }
  const p = state.params;
  const g = layout(r.m, r.N, r.R, r.Dp, p.d);
  const title = `m=${r.m} · N=${r.N} · R=${fmt(r.R)} · D_p=${fmt(r.Dp, 1)} mm${r.ok ? '' : ` · ELENDİ: ${r.reasons.join(', ')}`}`;
  host.innerHTML = renderSvg(g, p, { title });
  enable(true);
  const deg = (a) => `${fmt((a * 180) / Math.PI, 2)}°`;
  const items = [
    ['Terminal sayısı', `${g.terminals.length} (${r.m} eleman × 2)`],
    ['Toplam bacak', `${g.legs.length}`],
    ['s_uç (en yakın terminaller)', `${fmt(g.sUc, 2)} mm`],
    ['Elemanlar arası terminal', `${fmt(g.sInter, 2)} mm`],
    ['Bacak açısı θ', deg(g.theta)],
    ['Elemanlar arası açı θ_ara', deg(g.thetaAra)],
    ['Komşu bacak boşluğu (2R − d)', `${fmt(2 * r.R - p.d, 2)} mm`],
    ['Duvar boşluğu', `${fmt((p.Dk - r.Dp - p.d) / 2, 2)} mm`],
    ['R/d', fmt(r.rd, 2)],
  ];
  detail.innerHTML = items.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
}

function renderEmpty() {
  const box = $('empty');
  const res = state.result;
  if (!res || res.passed.length > 0) { box.hidden = true; return; }
  const list = Object.entries(res.rejectCounts).sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `<li>${k}: ${v} kombinasyon</li>`).join('');
  box.innerHTML = `<strong>Uygun aday yok.</strong> En çok eleyen kısıt: <strong>${res.topReason.reason}</strong> (${res.topReason.count} / ${res.all.length} kombinasyon).<ul>${list}</ul>`;
  box.hidden = false;
}

function render() {
  const res = state.result;
  $('count').textContent = res ? `· ${res.passed.length} uygun / ${res.all.length} kombinasyon` : '';
  $('btn-csv').disabled = !res;
  $('btn-json-save').disabled = false;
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

function baseName() {
  const r = selectedRow();
  return r ? `isitici_m${r.m}_N${r.N}_R${r.R}_Dp${r.Dp}` : 'isitici';
}

// Türkçe Excel uyumlu: ';' ayraç, ondalık virgül, UTF-8 BOM
function exportCsv() {
  const res = state.result;
  if (!res) return;
  const dec = (v, d) => (v === null || v === undefined || !Number.isFinite(v) ? '' : fmt(v, d).replace('.', ','));
  const head = ['m', 'N', 'R (mm)', 'D_p (mm)', 's_uç (mm)', 'R/d', 'Elemanlar arası terminal (mm)', 'Durum'];
  const lines = [head.join(';')];
  for (const r of rows()) {
    lines.push([r.m, r.N, dec(r.R, 2), dec(r.Dp, 1), dec(r.sUc, 2), dec(r.rd, 3), dec(r.sInter, 2),
      r.ok ? 'Uygun' : `"${r.reasons.join(', ')}"`].join(';'));
  }
  download('isitici_sonuclar.csv', new Blob(['﻿' + lines.join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' }));
}

function currentSvg() {
  const svg = $('svg-host').querySelector('svg');
  return svg ? `<?xml version="1.0" encoding="UTF-8"?>\n${svg.outerHTML}` : null;
}

function exportSvg() {
  const s = currentSvg();
  if (s) download(`${baseName()}.svg`, new Blob([s], { type: 'image/svg+xml' }));
}

function exportPng() {
  const s = currentSvg();
  if (!s) return;
  const svgEl = $('svg-host').querySelector('svg');
  const [, , w, h] = svgEl.getAttribute('viewBox').split(' ').map(Number);
  const W = 1600;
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
    c.toBlob((b) => (b ? download(`${baseName()}.png`, b) : setStatus('PNG oluşturulamadı.')), 'image/png');
  };
  img.onerror = () => { URL.revokeObjectURL(url); setStatus('PNG oluşturulamadı.'); };
  img.src = url;
}

function exportJson() {
  const p = fromRaw(state.raw);
  const out = { arac: 'isitici-yerlesim', surum: 1, parametreler: Object.fromEntries(KEYS.map((k) => [k, p[k]])) };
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
  state.raw = readHash() ?? loadStore() ?? toRaw(DEFAULTS);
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
    if (!state.showRejected && !passed.some((r) => comboKey(r) === state.selected)) {
      state.selected = passed[0] ? comboKey(passed[0]) : null;
    }
    render();
  });
  $('btn-reset').addEventListener('click', () => {
    state.raw = toRaw(DEFAULTS);
    state.sort = null;
    fillForm();
    run();
    setStatus('Varsayılanlar yüklendi.');
  });
  $('btn-csv').addEventListener('click', exportCsv);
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
