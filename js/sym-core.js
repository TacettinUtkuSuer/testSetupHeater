// 120° simetrik otomatik yerleşim — saf fonksiyonlar, tohumlu rastgelelik.
//
// Model
// - Bacak merkezleri altıgen ızgarada. Izgaranın merkezi ya bir noktada (nokta kullanılmaz) ya da
//   bir üçgen gözün ortasında; ikisi de 120° dönmeye göre simetriktir.
// - L1 fazının rezistansları (şablonlar) seçilir; L2 ve L3 bunların 120° ve 240° döndürülmüş
//   kopyalarıdır. Rezistans sayısı her zaman 3'ün katı, fazlar geometrik olarak simetrik.
// - Her rezistans N = büküm + 1 bacaktan geçen yol; ardışık bacaklar arası tam 2R.
// - Sert kısıtlar: kovana sığma, bacaklar arası boşluk, faz uçları arası ≥ s_kaynak,
//   3B girişim yok (kat sırası çözülebilir; flanş bükümü terminal üstünden geçmez).
// - Amaç (puan): önce rezistans sayısı, sonra üst üste binen büküm en az, sonra düzen.

import { mulberry32, centerRadius, usableRadii, gridPoints, analyze3D } from './auto-core.js';

export const SYM_DEFAULTS = Object.freeze({
  Dk: 120,        // kovan iç çapı
  d: 8.5,         // rezistans boru çapı
  R: [14, 16, 18, 20, 25], // büküm yarıçapları (kalıplar)
  bends: 3,       // rezistans başına büküm sayısı (tek: 1 = U, 3 = W …)
  sKaynak: 15,    // faz uçları arası min mesafe
  stack: 'min',   // 'min': üst üste binmeye izin ver ama en aza indir · 'none': hiç olmasın
  gw: 2,          // boru – kovan duvarı boşluğu
  gmin: 1,        // borular arası min boşluk
  kmin: 1.5,      // min R/d
  seed: 1,
});

// Puan ağırlıkları (arayüzde de açıklanır)
export const W = Object.freeze({ count: 1000, hard: 3000, stack: 10, messy: 2, spacing: 0.01 });

const EPS = 1e-6;
const SQ3 = Math.sqrt(3);
const DIVS = [1, SQ3, 2, Math.sqrt(7), 3, 2 * SQ3, 4];
export const CENTER_NAMES = { point: 'merkez boş nokta', tri: 'merkez göz ortası' };

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

export function validateSym(p) {
  const errors = {};
  const warnings = {};
  const num = (key, test, msg) => {
    if (!isNum(p[key])) errors[key] = 'Sayı girin';
    else if (!test(p[key])) errors[key] = msg;
  };
  num('d', (v) => v > 0, '> 0 olmalı');
  num('gw', (v) => v >= 0, '≥ 0 olmalı');
  num('gmin', (v) => v >= 0, '≥ 0 olmalı');
  num('kmin', (v) => v > 0, '> 0 olmalı');
  num('sKaynak', (v) => v >= 0, '≥ 0 olmalı');
  num('seed', (v) => Number.isInteger(v) && v >= 0, '0 veya pozitif tam sayı');
  num('bends', (v) => Number.isInteger(v) && v >= 1 && v % 2 === 1 && v <= 15,
    'Tek sayı olmalı (1 = U, 3 = W, 5 …); çift büküm sayısında uçlar zıt tarafa düşer');
  if (!isNum(p.Dk)) errors.Dk = 'Sayı girin';
  else if (isNum(p.d) && isNum(p.gw) && !(p.Dk > p.d + 2 * p.gw)) errors.Dk = 'Kovan boru çapından büyük olmalı';
  if (!['min', 'none'].includes(p.stack)) errors.stack = 'Geçersiz seçim';
  if (!Array.isArray(p.R) || p.R.length === 0) errors.R = 'En az bir değer girin';
  else if (p.R.some((v) => !isNum(v) || v <= 0)) errors.R = 'Virgülle ayrılmış pozitif sayılar girin';
  if (!errors.R && !errors.d && !errors.kmin && !errors.gmin && !errors.Dk && !errors.gw) {
    const { ok, dropped } = usableRadii(p);
    if (ok.length === 0) errors.R = 'Kullanılabilir R yok: ' + dropped.map((x) => `R${x.R} (${x.why})`).join(', ');
    else if (dropped.length) warnings.R = 'Kullanılmıyor: ' + dropped.map((x) => `R${x.R} (${x.why})`).join(', ');
  }
  return { errors, warnings, ok: Object.keys(errors).length === 0 };
}

// ---------- Izgaralar ----------

/** Denenecek ızgaralar: adım = 2R / bölen, iki simetrik merkez. */
export function symGridSpecs(p) {
  const { ok: radii } = usableRadii(p);
  const out = [];
  const seen = new Set();
  for (const R of radii) {
    for (const div of DIVS) {
      const pitch = (2 * R) / div;
      if (pitch < p.d + p.gmin - EPS) continue;
      const k = pitch.toFixed(6);
      if (seen.has(k)) continue;
      seen.add(k);
      for (const center of ['point', 'tri']) out.push({ pitch, center, key: `${k}:${center}` });
    }
  }
  return out;
}

const ROT = [[1, 0], [-0.5, SQ3 / 2], [-0.5, -SQ3 / 2]]; // cos, sin: 0°, 120°, 240°

export function buildSymGrid(p, spec) {
  const rc = centerRadius(p);
  const all = gridPoints('hex', spec.pitch, spec.center === 'point' ? 0 : 2, rc)
    .filter((q) => Math.hypot(q.x, q.y) > EPS); // merkez noktası simetrik eşleşemez
  const key = (x, y) => `${Math.round(x * 1e4)},${Math.round(y * 1e4)}`;
  const index = new Map(all.map((q, i) => [key(q.x, q.y), i]));
  const rot1 = all.map((q) => index.get(key(q.x * ROT[1][0] - q.y * ROT[1][1], q.x * ROT[1][1] + q.y * ROT[1][0])));
  // Eşi olmayan nokta olmamalı (ızgara + daire simetrik); yine de güvenli tarafta kal
  const okIdx = all.map((_, i) => rot1[i] !== undefined && rot1[rot1[i]] !== undefined);
  const pts = all;
  const rot = [all.map((_, i) => i), rot1, rot1.map((j) => (j === undefined ? undefined : rot1[j]))];
  const { ok: radii } = usableRadii(p);
  const adj = pts.map(() => []);
  for (let i = 0; i < pts.length; i++) {
    if (!okIdx[i]) continue;
    for (let k = i + 1; k < pts.length; k++) {
      if (!okIdx[k]) continue;
      const dist = Math.hypot(pts[i].x - pts[k].x, pts[i].y - pts[k].y);
      const Rb = radii.find((r) => Math.abs(dist - 2 * r) < EPS);
      if (Rb !== undefined) {
        adj[i].push({ to: k, R: Rb });
        adj[k].push({ to: i, R: Rb });
      }
    }
  }
  return { ...spec, pts, rot, adj, usable: okIdx };
}

// ---------- Değerlendirme ----------

const rOf = (grid) => (bd) => grid.adj[bd.a].find((e) => e.to === bd.b).R;

/** Şablonlardan tam yerleşim: önce L1 (şablonlar), sonra L2, L3 kopyaları. */
export function expand(grid, tpl) {
  const full = [];
  for (let r = 0; r < 3; r++) for (const path of tpl) full.push(path.map((v) => grid.rot[r][v]));
  return full;
}

function dirsOf(grid, path, dirs = new Set()) {
  for (let k = 1; k < path.length; k++) {
    const a = grid.pts[path[k - 1]];
    const b = grid.pts[path[k]];
    let ang = Math.atan2(b.y - a.y, b.x - a.x);
    if (ang < 0) ang += Math.PI;
    if (ang >= Math.PI - 1e-6) ang -= Math.PI;
    dirs.add(Math.round(ang * 1000));
  }
  return dirs;
}

/** Bir yolun büküm yönlerinin (yönsüz) farklı sayısı − 1: düz tarak 0, U/kare 1, dağınık daha çok. */
function messyOf(grid, path) {
  return dirsOf(grid, path).size - 1;
}

/**
 * Düzensizlik: her rezistansın kendi yön çeşitliliği + L1 rezistanslarının hepsinde kullanılan
 * farklı yön sayısı − 1 (bütün rezistanslar aynı yönlerde bükülürse düzenli görünür).
 */
export function messyAll(grid, tpl) {
  let m = 0;
  const all = new Set();
  for (const path of tpl) { m += messyOf(grid, path); dirsOf(grid, path, all); }
  return m + Math.max(0, all.size - 1);
}

export function evaluateSym(p, grid, tpl) {
  const full = expand(grid, tpl);
  const pts = grid.pts;
  const T = [];
  for (const path of full) T.push(path[0], path.at(-1));
  let minD = Infinity;
  let close = 0;
  for (let i = 0; i < T.length; i++) {
    const a = pts[T[i]];
    for (let k = i + 1; k < T.length; k++) {
      const b = pts[T[k]];
      const dd = Math.hypot(a.x - b.x, a.y - b.y);
      if (dd < minD) minD = dd;
      if (dd < p.sKaynak - EPS) close++;
    }
  }
  if (!Number.isFinite(minD)) minD = 0;
  const c = p.d + p.gmin;
  const z = analyze3D(grid, full, c, rOf(grid));
  const messy = messyAll(grid, tpl);
  const hard = close + z.viol + (p.stack === 'none' ? z.conf : 0);
  const count = 3 * tpl.length;
  const score = W.count * count - W.hard * hard - W.stack * z.conf - W.messy * messy + W.spacing * Math.min(minD, 500);
  return { count, close, viol: z.viol, conf: z.conf, messy, minD, hard, feasible: hard === 0 && count > 0, score };
}

// ---------- Arama ----------

function orbitFree(grid, used, v, inPath) {
  if (!grid.usable[v] || used[v]) return false;
  for (let r = 0; r < 3; r++) if (inPath.has(grid.rot[r][v])) return false;
  return true;
}

function mark(grid, used, path, val) {
  for (const v of path) for (let r = 0; r < 3; r++) used[grid.rot[r][v]] = val;
}

function randomPath(grid, N, used, rng, start) {
  const n = grid.pts.length;
  let s = start;
  if (s === undefined || !orbitFree(grid, used, s, new Set())) {
    s = undefined;
    for (let t = 0; t < 40; t++) {
      const c = Math.floor(rng() * n);
      if (grid.adj[c].length && orbitFree(grid, used, c, new Set())) { s = c; break; }
    }
    if (s === undefined) return null;
  }
  const path = [s];
  const inPath = new Set([0, 1, 2].map((r) => grid.rot[r][s]));
  const options = [];
  let budget = 80 * N;
  const next = (v) => {
    const list = grid.adj[v].map((e) => e.to).filter((w) => orbitFree(grid, used, w, inPath));
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  };
  options.push(next(s));
  while (path.length < N) {
    if (--budget < 0) return null;
    const opts = options.at(-1);
    if (opts.length === 0) {
      options.pop();
      const v = path.pop();
      for (let r = 0; r < 3; r++) inPath.delete(grid.rot[r][v]);
      if (path.length === 0) return null;
      continue;
    }
    const v = opts.pop();
    path.push(v);
    for (let r = 0; r < 3; r++) inPath.add(grid.rot[r][v]);
    options.push(next(v));
  }
  return path;
}

/** Aday yolun uçlarının (3 kopya) mevcut uçlara ve birbirine en yakın mesafesi. */
function localClearance(grid, tpl, skip, path) {
  const pts = grid.pts;
  const mine = [];
  for (let r = 0; r < 3; r++) mine.push(grid.rot[r][path[0]], grid.rot[r][path.at(-1)]);
  let min = Infinity;
  for (let i = 0; i < mine.length; i++) {
    for (let k = i + 1; k < mine.length; k++) {
      const a = pts[mine[i]];
      const b = pts[mine[k]];
      min = Math.min(min, Math.hypot(a.x - b.x, a.y - b.y));
    }
  }
  tpl.forEach((other, j) => {
    if (j === skip) return;
    for (let r = 0; r < 3; r++) {
      for (const t of [other[0], other.at(-1)]) {
        const b = pts[grid.rot[r][t]];
        for (const m of mine) {
          const a = pts[m];
          min = Math.min(min, Math.hypot(a.x - b.x, a.y - b.y));
        }
      }
    }
  });
  return min;
}

function propose(p, grid, N, used, rng, tpl, skip, tries, start) {
  let best = null;
  let bestS = -Infinity;
  for (let t = 0; t < tries; t++) {
    const path = randomPath(grid, N, used, rng, t === 0 ? start : undefined);
    if (!path) continue;
    const clr = localClearance(grid, tpl, skip, path);
    const s = Math.min(clr, p.sKaynak * 1.3) - 4 * messyOf(grid, path) + (clr >= p.sKaynak ? 50 : 0);
    if (s > bestS) { bestS = s; best = path; }
  }
  return best;
}

/**
 * Tek ızgarada benzetimli tavlama. init: başlangıç şablonları (devam için).
 * @returns {{tpl: number[][], ev: object}} bulunan en iyi uygun (feasible) çözüm; yoksa en iyi durum
 */
export function optimizeSym(p, grid, { iters, seed, init = null, T0 = 400 }) {
  const N = p.bends + 1;
  const rng = mulberry32(seed >>> 0);
  const used = new Uint8Array(grid.pts.length);
  let tpl = [];
  if (init) {
    for (const path of init) {
      if (path.length === N && path.every((v) => v < grid.pts.length)) { tpl.push([...path]); mark(grid, used, path, 1); }
    }
  } else {
    for (;;) {
      const path = propose(p, grid, N, used, rng, tpl, -1, 20);
      if (!path) break;
      const trial = [...tpl, path];
      if (!evaluateSym(p, grid, trial).feasible && tpl.length > 0) break;
      tpl = trial;
      mark(grid, used, path, 1);
    }
  }
  let cur = evaluateSym(p, grid, tpl);
  let best = cur.feasible ? { tpl: tpl.map((x) => [...x]), ev: cur } : null;
  let bestAny = { tpl: tpl.map((x) => [...x]), ev: cur };
  // Her rezistans sayısı için en iyi uygun çözüm (sayı ↔ üst üste binme ödünleşimi)
  const byCount = new Map();
  const keepCount = (t, ev) => {
    if (!ev.feasible || ev.count === 0) return;
    const old = byCount.get(ev.count);
    if (!old || ev.score > old.ev.score + 1e-9) byCount.set(ev.count, { tpl: t.map((x) => [...x]), ev });
  };
  keepCount(tpl, cur);
  const T1 = 0.5;

  for (let it = 0; it < iters; it++) {
    const temp = T0 * (T1 / T0) ** (it / iters);
    const u = rng();
    const removed = [];
    const added = [];
    let next = tpl;
    if (u < 0.3 || tpl.length === 0) {
      // ekle
      const path = propose(p, grid, N, used, rng, tpl, -1, 6);
      if (!path) continue;
      next = [...tpl, path];
      added.push(path);
      mark(grid, used, path, 1);
    } else if (u < 0.4) {
      // çıkar
      const j = Math.floor(rng() * tpl.length);
      removed.push(tpl[j]);
      mark(grid, used, tpl[j], 0);
      next = tpl.filter((_, i) => i !== j);
    } else {
      // yeniden yerleştir (yakın başlangıçla yerel hareket)
      const j = Math.floor(rng() * tpl.length);
      const old = tpl[j];
      removed.push(old);
      mark(grid, used, old, 0);
      const start = rng() < 0.6 ? old[Math.floor(rng() * old.length)] : undefined;
      const rest = tpl.filter((_, i) => i !== j);
      const path = propose(p, grid, N, used, rng, rest, -1, 5, start);
      if (!path) { mark(grid, used, old, 1); continue; }
      next = [...rest, path];
      added.push(path);
      mark(grid, used, path, 1);
    }
    const ev = evaluateSym(p, grid, next);
    if (ev.score >= cur.score || rng() < Math.exp((ev.score - cur.score) / temp)) {
      tpl = next;
      cur = ev;
      if (ev.feasible && (!best || ev.score > best.ev.score + 1e-9)) best = { tpl: tpl.map((x) => [...x]), ev };
      keepCount(tpl, ev);
      if (ev.score > bestAny.ev.score + 1e-9) bestAny = { tpl: tpl.map((x) => [...x]), ev };
    } else {
      for (const a of added) mark(grid, used, a, 0);
      for (const r of removed) mark(grid, used, r, 1);
    }
  }
  const out = best ?? bestAny;
  return { ...out, byCount: [...byCount.values()].sort((a, b) => b.ev.count - a.ev.count) };
}

// ---------- Çıktı ----------

/** Çizim/tablo için açık geometri. Eleman numarası: L1'ler, sonra L2'ler, sonra L3'ler. */
export function describeSym(p, grid, tplIn) {
  const N = p.bends + 1;
  const pts = grid.pts;
  const tpl = [...tplIn].sort((a, b) => {
    const ang = (path) => {
      const s = pts[path[0]];
      const e = pts[path.at(-1)];
      return Math.atan2(s.y + e.y, s.x + e.x);
    };
    return ang(a) - ang(b);
  });
  const k = tpl.length;
  const full = expand(grid, tpl);
  const legs = [];
  const elements = full.map((path, idx) => {
    const phase = Math.floor(idx / k) + 1;
    const bends = [];
    path.forEach((v, i) => {
      legs.push({ id: legs.length, element: idx, index: i, phase, terminal: i === 0 || i === N - 1, x: pts[v].x, y: pts[v].y });
      if (i > 0) bends.push(grid.adj[path[i - 1]].find((e) => e.to === v).R);
    });
    return { index: idx, phase, bends };
  });
  const c = p.d + p.gmin;
  const z = analyze3D(grid, full, c, rOf(grid), true);
  const bendList = z.bends.map((bd, i) => {
    const A = pts[bd.a];
    const B = pts[bd.b];
    return {
      element: bd.el, k: bd.k, side: bd.side, phase: elements[bd.el].phase,
      R: elements[bd.el].bends[bd.k], x1: A.x, y1: A.y, x2: B.x, y2: B.y,
      level: z.level[i], extra: z.height[i],
    };
  });
  const terminals = legs.filter((l) => l.terminal);
  let sUc = Infinity;
  let sInter = Infinity;
  let pair = null;
  for (let i = 0; i < terminals.length; i++) {
    for (let j = i + 1; j < terminals.length; j++) {
      const a = terminals[i];
      const b = terminals[j];
      const dd = Math.hypot(a.x - b.x, a.y - b.y);
      if (dd < sUc - EPS) { sUc = dd; pair = [a, b]; }
      if (a.element !== b.element && dd < sInter) sInter = dd;
    }
  }
  const ev = evaluateSym(p, grid, tpl);
  const usedR = [...new Set(elements.flatMap((e) => e.bends))].sort((a, b) => a - b);
  const side = (s) => bendList.filter((b) => b.side === s);
  return {
    m: full.length, N,
    grid: { type: 'hex', pitch: grid.pitch, center: grid.center, points: pts.length },
    legs, elements, terminals, bends: bendList, pair,
    sUc: Number.isFinite(sUc) ? sUc : 0,
    sInter: Number.isFinite(sInter) ? sInter : null,
    usedR,
    rd: Math.min(...usedR) / p.d,
    wall: p.Dk / 2 - Math.max(...legs.map((l) => Math.hypot(l.x, l.y))) - p.d / 2,
    legGap: grid.pitch - p.d,
    viol: z.viol,
    conf: z.conf,
    messy: ev.messy,
    score: ev.score,
    feasible: ev.feasible,
    levelsFar: 1 + Math.max(0, ...side('far').map((b) => b.level)),
    levelsFlange: 1 + Math.max(0, ...side('flange').map((b) => b.level)),
    extraFar: Math.max(0, ...side('far').map((b) => b.extra)),
    extraFlange: Math.max(0, ...side('flange').map((b) => b.extra)),
    tpl,
  };
}

/** Node / worker'sız: bütün ızgaralarda kısa tur, en iyi birkaçında uzun tur. */
export function searchSym(p, { quick = 1500, deep = 6000, keep = 6 } = {}) {
  const specs = symGridSpecs(p);
  const runs = specs.map((spec, i) => {
    const grid = buildSymGrid(p, spec);
    const r = optimizeSym(p, grid, { iters: quick, seed: p.seed * 7919 + i });
    return { spec, grid, ...r };
  });
  runs.sort((a, b) => b.ev.score - a.ev.score);
  for (const [i, run] of runs.slice(0, keep).entries()) {
    const r = optimizeSym(p, run.grid, { iters: deep, seed: p.seed * 104729 + i, init: run.tpl, T0: 150 });
    if (r.ev.score > run.ev.score) Object.assign(run, r);
  }
  runs.sort((a, b) => b.ev.score - a.ev.score);
  return runs.map((r) => ({ spec: r.spec, tpl: r.tpl, ev: r.ev, layout: r.ev.feasible ? describeSym(p, r.grid, r.tpl) : null }));
}
