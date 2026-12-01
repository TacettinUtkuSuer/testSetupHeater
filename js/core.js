// Isıtıcı yerleşim çekirdeği — saf fonksiyonlar, DOM/yan etki yok.
// Bütün uzunluklar mm, açılar radyan.

export const DEFAULTS = Object.freeze({
  Dk: 120,        // kovan iç çapı
  d: 8.5,         // boru dış çapı
  gw: 2,          // boru – kovan duvarı boşluğu
  gmin: 1,        // komşu bacaklar arası min boşluk
  kmin: 1.5,      // min büküm oranı R/d
  sKaynak: 15,    // min terminal merkez mesafesi
  R: [12, 14, 16, 18, 20, 25],
  m: [3, 6],
  N: [2, 4, 6],
  step: 0.5,      // D_p tarama adımı
});

// Kayan nokta toleransları: matematiksel eşitlikler (ör. θ_ara = θ) float
// gürültüsüyle elenmesin, s_uç eşitliği gürültüyle bozulmasın.
const ANG_EPS = 1e-9;
const LEN_EPS = 1e-6;

export const REASONS = Object.freeze({
  RD: 'R/d düşük',
  FIT: 'Büküm daireye sığmıyor',
  OVERLAP: 'Bacaklar çakışıyor',
  CLOSE: 'Elemanlar sığmıyor',
  WELD: 'Terminaller yakın',
  ODD: 'Tek pass sayısı',
});

/** "12, 14,16" → [12,14,16]; boş/sayı olmayan parça → NaN içerir. */
export function parseList(text) {
  if (Array.isArray(text)) return text.map(Number);
  const parts = String(text ?? '').split(/[;,\s]+/).filter((p) => p !== '');
  return parts.map((p) => Number(p.replace(',', '.')));
}

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/**
 * Girdileri doğrular. Hata varsa hesap çalışmamalı; uyarılar hesabı durdurmaz.
 * @returns {{errors: Record<string,string>, warnings: Record<string,string>, ok: boolean}}
 */
export function validate(p) {
  const errors = {};
  const warnings = {};
  const num = (key, test, msg) => {
    if (!isNum(p[key])) errors[key] = 'Sayı girin';
    else if (!test(p[key])) errors[key] = msg;
  };
  num('d', (v) => v > 0, 'd > 0 olmalı');
  num('gw', (v) => v >= 0, 'g_w ≥ 0 olmalı');
  num('gmin', (v) => v >= 0, 'g_min ≥ 0 olmalı');
  num('kmin', (v) => v > 0, 'k_min > 0 olmalı');
  num('sKaynak', (v) => v >= 0, 's_kaynak ≥ 0 olmalı');
  num('step', (v) => v > 0, 'Adım > 0 olmalı');
  if (!isNum(p.Dk)) errors.Dk = 'Sayı girin';
  else if (isNum(p.d) && isNum(p.gw) && !(p.Dk > p.d + 2 * p.gw)) {
    errors.Dk = `D_k > d + 2·g_w (${fmt(p.d + 2 * p.gw)}) olmalı`;
  }
  if (isNum(p.step) && p.step > 0 && isNum(p.Dk) && p.Dk / p.step > 1e6) {
    errors.step = 'Adım çok küçük';
  }

  const list = (key, test, msg) => {
    const arr = p[key];
    if (!Array.isArray(arr) || arr.length === 0) errors[key] = 'En az bir değer girin';
    else if (arr.some((v) => !isNum(v))) errors[key] = 'Virgülle ayrılmış sayılar girin';
    else if (!arr.every(test)) errors[key] = msg;
  };
  list('R', (v) => v > 0, 'R > 0 olmalı');
  list('m', (v) => Number.isInteger(v) && v > 0 && v % 3 === 0, 'Eleman sayısı 3’ün katı olmalı (trifaze)');
  list('N', (v) => Number.isInteger(v) && v >= 2, 'Pass sayısı ≥ 2 tam sayı olmalı');
  if (!errors.N && p.N.some((v) => v % 2 !== 0)) {
    warnings.N = 'Tek pass sayısında uçlar zıt tarafta kalır; bu adaylar elenir';
  }
  return { errors, warnings, ok: Object.keys(errors).length === 0 };
}

/** D_p,max = D_k − d − 2·g_w */
export function dpMax(p) {
  return p.Dk - p.d - 2 * p.gw;
}

/** Referansla aynı ızgara: 2R+1'den başlayıp adım adım D_p,max'a kadar. */
export function dpGrid(p, R) {
  const start = 2 * R + 1;
  const max = dpMax(p);
  const out = [];
  if (start > max + LEN_EPS) return out;
  const n = Math.floor((max - start) / p.step + 1e-9);
  // Toplama yerine çarpma: adım hatası birikmesin, değerler 0.5'in tam katı kalsın.
  for (let i = 0; i <= n; i++) out.push(round(start + i * p.step, 9));
  return out;
}

/**
 * Tek bir (m, N, R, D_p) için yerleşim geometrisi.
 * Bacaklar D_p dairesi üzerinde; eleman j'nin N bacağı θ aralıkla, elemanlar arası θ_ara.
 */
export function layout(m, N, R, Dp, d = DEFAULTS.d) {
  const r = Dp / 2;
  const ratio = (2 * R) / Dp;
  const theta = ratio <= 1 ? 2 * Math.asin(ratio) : NaN;
  const thetaAra = (2 * Math.PI - m * (N - 1) * theta) / m;
  const legs = [];
  for (let j = 0; j < m; j++) {
    const base = j * ((N - 1) * theta + thetaAra);
    for (let k = 0; k < N; k++) {
      const phi = base + k * theta;
      legs.push({
        element: j,
        index: k,
        phase: (j % 3) + 1,
        terminal: k === 0 || k === N - 1,
        phi,
        x: r * Math.cos(phi),
        y: r * Math.sin(phi),
      });
    }
  }
  const terminals = legs.filter((l) => l.terminal);
  let sUc = Infinity;
  let sInter = Infinity;
  let pair = null;
  let pairInter = null;
  for (let i = 0; i < terminals.length; i++) {
    for (let k = i + 1; k < terminals.length; k++) {
      const a = terminals[i];
      const b = terminals[k];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (dist < sUc - LEN_EPS) { sUc = dist; pair = [a, b]; }
      if (a.element !== b.element && dist < sInter - LEN_EPS) { sInter = dist; pairInter = [a, b]; }
    }
  }
  return { m, N, R, Dp, d, theta, thetaAra, legs, terminals, sUc, sInter, pair, pairInter };
}

/**
 * Bir (m, N, R) kombinasyonu için D_p taraması.
 * Kısıtları geçen D_p'ler arasından en büyük s_uç; eşitlikte küçük D_p.
 */
export function evaluateCombo(p, m, N, R) {
  const rd = R / p.d;
  const reasons = [];
  if (R < p.kmin * p.d - LEN_EPS) reasons.push(REASONS.RD);
  const grid = dpGrid(p, R);
  if (grid.length === 0) reasons.push(REASONS.FIT);
  if (2 * R < p.d + p.gmin - LEN_EPS) reasons.push(REASONS.OVERLAP);

  let best = null;       // tüm kısıtları geçen en iyi
  let bestClosed = null; // daire kapanan ama kaynak kısıtı bilinmeyen en iyi (bilgi için)
  for (const Dp of grid) {
    if (!(2 * R < Dp)) continue;
    const g = layout(m, N, R, Dp, p.d);
    if (!(g.thetaAra >= g.theta - ANG_EPS)) continue;
    if (!bestClosed || g.sUc > bestClosed.sUc + LEN_EPS) bestClosed = g;
    if (g.sUc < p.sKaynak - LEN_EPS) continue;
    if (!best || g.sUc > best.sUc + LEN_EPS) best = g;
  }
  if (grid.length > 0 && !bestClosed) reasons.push(REASONS.CLOSE);
  if (bestClosed && !best) reasons.push(REASONS.WELD);
  if (N % 2 !== 0) reasons.push(REASONS.ODD);

  const pick = best ?? bestClosed;
  return {
    m, N, R,
    rd,
    Dp: pick ? pick.Dp : null,
    sUc: pick ? pick.sUc : null,
    sInter: pick ? (Number.isFinite(pick.sInter) ? pick.sInter : null) : null,
    ok: reasons.length === 0,
    reasons,
    reason: reasons[0] ?? null,
  };
}

/** Sonuçların varsayılan sıralaması: s_uç azalan, eşitlikte R/d azalan. */
export function compareResults(a, b) {
  const sa = a.sUc ?? -Infinity;
  const sb = b.sUc ?? -Infinity;
  if (Math.abs(sa - sb) > LEN_EPS) return sb - sa;
  if (Math.abs(a.rd - b.rd) > 1e-12) return b.rd - a.rd;
  return a.m - b.m || a.N - b.N || a.R - b.R;
}

/**
 * Bütün kombinasyonları tarar.
 * @returns {{all: object[], passed: object[], rejectCounts: Record<string,number>, topReason: {reason:string,count:number}|null}}
 */
export function scan(p) {
  const uniq = (a) => [...new Set(a)].sort((x, y) => x - y);
  const all = [];
  for (const m of uniq(p.m)) {
    for (const N of uniq(p.N)) {
      for (const R of uniq(p.R)) all.push(evaluateCombo(p, m, N, R));
    }
  }
  const passed = all.filter((c) => c.ok).sort(compareResults);
  const rejected = all.filter((c) => !c.ok);
  const rejectCounts = {};
  for (const c of rejected) rejectCounts[c.reason] = (rejectCounts[c.reason] ?? 0) + 1;
  let topReason = null;
  for (const [reason, count] of Object.entries(rejectCounts)) {
    if (!topReason || count > topReason.count) topReason = { reason, count };
  }
  return { all, passed, rejected, rejectCounts, topReason };
}

export function round(v, digits = 2) {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

export function fmt(v, digits = 2) {
  if (v === null || v === undefined || !Number.isFinite(v)) return '–';
  return String(round(v, digits));
}
