// 120° simetrik otomatik yerleşim — saf fonksiyonlar, tohumlu rastgelelik.
//
// Model
// - Bacak merkezleri altıgen ızgarada. Izgaranın merkezi ya bir noktada (nokta kullanılmaz) ya da
//   bir üçgen gözün ortasında; ikisi de 120° dönmeye göre simetriktir.
// - L1 fazının rezistansları (şablonlar) seçilir; L2 ve L3 bunların 120° ve 240° döndürülmüş
//   kopyalarıdır. Rezistans sayısı her zaman 3'ün katı, fazlar geometrik olarak simetrik.
// - Her rezistans N = büküm + 1 bacaktan geçen yol. Ardışık iki bacak arası 2R; R ≥ R_min ve
//   ızgarada en kısa birkaç uygun mesafeden biri (bükümler kısa ve düzenli kalsın).
// - Rezistans tipi: bükümlerin R'leri ve aralarındaki açılar (döndürme/ayna/ters çevirme hariç).
//   Bir fazdaki farklı tip sayısı kullanıcı sınırını aşamaz.
// - Sert kısıtlar: kovana sığma, bacaklar arası boşluk, faz uçları arası ≥ s_kaynak,
//   3B girişim yok (kat sırası çözülebilir; flanş bükümü terminal üstünden geçmez), tip sınırı.
// - Amaç (puan): önce rezistans sayısı, sonra üst üste binen büküm en az, sonra az tip ve düzen.

import { mulberry32, centerRadius, gridPoints, analyze3D } from './auto-core.js';

export const SYM_DEFAULTS = Object.freeze({
  Dk: 120,        // kovan iç çapı
  d: 8.5,         // rezistans boru çapı
  Rmin: 13,       // min büküm yarıçapı (eksen)
  bends: 3,       // rezistans başına büküm sayısı (tek: 1 = U, 3 = W …)
  types: 2,       // faz başına en fazla farklı rezistans tipi
  sKaynak: 15,    // faz uçları arası min mesafe
  stack: 'min',   // 'min': üst üste binmeye izin ver ama en aza indir · 'none': hiç olmasın
  fine: 0,        // 0: ızgara adımı ≥ d + g_min · 1: ince ızgara (bacaklar ızgara arasına da konabilir)
  gw: 2,          // boru – kovan duvarı boşluğu
  gmin: 1,        // borular arası min boşluk
  seed: 1,
});

// Puan ağırlıkları (arayüzde de açıklanır)
export const W = Object.freeze({ count: 1000, hard: 3000, stack: 10, types: 5, messy: 2, spacing: 0.01 });

const EPS = 1e-6;
const SQ3 = Math.sqrt(3);
// Altıgen ızgarada iki nokta arası mesafenin karesi / adım² değerleri (a² + ab + b²)
const NORMS = (() => {
  const set = new Set();
  for (let a = 0; a <= 30; a++) for (let b = 0; b <= 30; b++) { const n = a * a + a * b + b * b; if (n > 0 && n <= 900) set.add(n); }
  return [...set].sort((x, y) => x - y);
})();
const BEND_CHOICES = 2; // her ızgarada kullanılacak en kısa uygun büküm mesafesi sayısı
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
  num('Rmin', (v) => v > 0, '> 0 olmalı');
  num('sKaynak', (v) => v >= 0, '≥ 0 olmalı');
  num('seed', (v) => Number.isInteger(v) && v >= 0, '0 veya pozitif tam sayı');
  num('types', (v) => Number.isInteger(v) && v >= 1 && v <= 10, '1 – 10 arası tam sayı');
  num('bends', (v) => Number.isInteger(v) && v >= 1 && v % 2 === 1 && v <= 15,
    'Tek sayı olmalı (1 = U, 3 = W, 5 …); çift büküm sayısında uçlar zıt tarafa düşer');
  if (!isNum(p.Dk)) errors.Dk = 'Sayı girin';
  else if (isNum(p.d) && isNum(p.gw) && !(p.Dk > p.d + 2 * p.gw)) errors.Dk = 'Kovan boru çapından büyük olmalı';
  if (!['min', 'none'].includes(p.stack)) errors.stack = 'Geçersiz seçim';
  if (![0, 1].includes(p.fine)) errors.fine = 'Geçersiz seçim';
  if (!errors.Rmin && !errors.d && !errors.Dk && !errors.gw && 2 * p.Rmin > 2 * centerRadius(p)) {
    errors.Rmin = 'Büküm kovana sığmıyor';
  }
  if (!errors.Rmin && !errors.d && p.Rmin < 1.5 * p.d) {
    warnings.Rmin = `R/d = ${(p.Rmin / p.d).toFixed(2)}; üretici sınırınızı kontrol edin`;
  }
  return { errors, warnings, ok: Object.keys(errors).length === 0 };
}

// ---------- Izgaralar ----------

/**
 * Denenecek ızgara adımları: en sık dizilim (d + g_min) ile 2·R_min arası, büküm mesafesi
 * tam 2·R_min'e denk gelen adımlar ve 1 mm aralıklı ara değerler; iki simetrik merkez.
 */
export function symGridSpecs(p) {
  const pmin = p.d + p.gmin;
  const pmax = Math.max(pmin, 2 * p.Rmin);
  const cand = [pmin];
  for (const n of NORMS.slice(0, 12)) cand.push((2 * p.Rmin) / Math.sqrt(n));
  if (!p.fine) {
    for (let q = pmin + 1; q < pmax; q += 1) cand.push(q);
    cand.push(pmax);
  }
  const pitches = [];
  for (const q of cand.filter((x) => x >= pmin - EPS && x <= pmax + EPS).sort((a, b) => a - b)) {
    if (!pitches.some((x) => Math.abs(x - q) < 0.05)) pitches.push(q);
  }
  const out = [];
  for (const base of pitches) {
    // İnce ızgara: aynı dizilimin yarım adımlısı; bacak boşluğu ayrıca denetlenir
    const pitch = p.fine ? base / 2 : base;
    for (const center of ['point', 'tri']) out.push({ pitch, center, fine: Boolean(p.fine), key: `${p.fine ? 'f' : ''}${pitch.toFixed(4)}:${center}` });
  }
  return out;
}

/** Bu adımda izin verilen büküm mesafeleri (2R): ≥ 2·R_min olan en kısa birkaç ızgara mesafesi. */
export function bendLengths(p, pitch) {
  return NORMS.map((n) => pitch * Math.sqrt(n)).filter((L) => L >= 2 * p.Rmin - EPS).slice(0, BEND_CHOICES);
}

const ROT = [[1, 0], [-0.5, SQ3 / 2], [-0.5, -SQ3 / 2]]; // cos, sin: 0°, 120°, 240°
const ckey = (x, y) => `${Math.round(x * 1e4)},${Math.round(y * 1e4)}`;

export function buildSymGrid(p, spec) {
  const rc = centerRadius(p);
  const all = gridPoints('hex', spec.pitch, spec.center === 'point' ? 0 : 2, rc)
    .filter((q) => Math.hypot(q.x, q.y) > EPS); // merkez noktası simetrik eşleşemez
  const index = new Map(all.map((q, i) => [ckey(q.x, q.y), i]));
  const rot1 = all.map((q) => index.get(ckey(q.x * ROT[1][0] - q.y * ROT[1][1], q.x * ROT[1][1] + q.y * ROT[1][0])));
  const okIdx = all.map((_, i) => rot1[i] !== undefined && rot1[rot1[i]] !== undefined);
  const pts = all;
  const rot = [all.map((_, i) => i), rot1, rot1.map((j) => (j === undefined ? undefined : rot1[j]))];
  const lengths = bendLengths(p, spec.pitch);
  const c = p.d + p.gmin;
  const adj = pts.map(() => []);
  // block[i]: i'ye bacak konunca kullanılamaz hale gelen noktalar (mesafe < d + g_min, kendisi dahil)
  const block = pts.map((_, i) => [i]);
  for (let i = 0; i < pts.length; i++) {
    if (!okIdx[i]) continue;
    for (let k = i + 1; k < pts.length; k++) {
      if (!okIdx[k]) continue;
      const dist = Math.hypot(pts[i].x - pts[k].x, pts[i].y - pts[k].y);
      if (dist < c - EPS) { block[i].push(k); block[k].push(i); }
      const L = lengths.find((x) => Math.abs(dist - x) < EPS);
      if (L !== undefined) {
        adj[i].push({ to: k, R: L / 2 });
        adj[k].push({ to: i, R: L / 2 });
      }
    }
  }
  // Merkeze çok yakın noktada bacağın kendi 120° kopyalarına çarpması
  const usable = okIdx.map((ok, i) => ok && Math.hypot(pts[i].x - pts[rot1[i]].x, pts[i].y - pts[rot1[i]].y) >= c - EPS);
  return { ...spec, pts, rot, adj, usable, index, lengths, block, c };
}

// ---------- Rezistans tipi ----------

/**
 * Tip imzası: büküm uzunlukları ve ardışık bükümler arası dönüş açıları; döndürme, ayna ve
 * ters çevirmeden bağımsız. Aynı imza = aynı büküm programı.
 */
export function typeSig(grid, path) {
  const pts = grid.pts;
  const v = [];
  for (let k = 1; k < path.length; k++) v.push([pts[path[k]].x - pts[path[k - 1]].x, pts[path[k]].y - pts[path[k - 1]].y]);
  const L = v.map(([x, y]) => Math.round(Math.hypot(x, y) * 100));
  const A = [];
  for (let k = 1; k < v.length; k++) {
    const [ax, ay] = v[k - 1];
    const [bx, by] = v[k];
    A.push(Math.round((Math.atan2(ax * by - ay * bx, ax * bx + ay * by) * 180) / Math.PI));
  }
  const fmtSig = (l, a) => `${l.join(',')}|${a.join(',')}`;
  const rl = [...L].reverse();
  const ra = [...A].reverse();
  const neg = (a) => a.map((x) => (x === 180 ? 180 : -x || 0));
  return [fmtSig(L, A), fmtSig(L, neg(A)), fmtSig(rl, ra), fmtSig(rl, neg(ra))].sort()[0];
}

// ---------- Değerlendirme ----------

export const rOf = (grid) => (bd) => grid.adj[bd.a].find((e) => e.to === bd.b).R;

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
  const types = new Set(tpl.map((path) => typeSig(grid, path))).size;
  const typeExcess = Math.max(0, types - p.types);
  const hard = close + z.viol + typeExcess + (p.stack === 'none' ? z.conf : 0);
  const count = 3 * tpl.length;
  const score = W.count * count - W.hard * hard - W.stack * z.conf - W.types * Math.max(0, types - 1)
    - W.messy * messy + W.spacing * Math.min(minD, 500);
  return { count, close, viol: z.viol, conf: z.conf, messy, types, minD, hard, feasible: hard === 0 && count > 0, score };
}

// ---------- Doluluk (bacak boşluğu) ----------
//
// cnt[i] > 0: i noktası bir bacak tarafından kapatılmış (dolu ya da d + g_min'den yakın).
// Bir bacak konunca 3 kopyası ve her birinin engel listesi işaretlenir.

export function occupy(grid, cnt, path, val) {
  for (const v of path) for (let r = 0; r < 3; r++) for (const w of grid.block[grid.rot[r][v]]) cnt[w] += val;
}

export function occupancy(grid, tpl) {
  const cnt = new Int16Array(grid.pts.length);
  for (const path of tpl) occupy(grid, cnt, path, 1);
  return cnt;
}

/** v, mevcut doluluk ve yolun kendi bacakları (local) açısından kullanılabilir mi? */
function freeAt(grid, cnt, v, local) {
  return v !== undefined && grid.usable[v] && cnt[v] === 0 && local[v] === 0;
}

/** Yolun tamamı (3 kopyasıyla) boş noktalara oturuyor ve kendi içinde çakışmıyor mu? */
export function pathFree(grid, cnt, path) {
  const local = new Int16Array(grid.pts.length);
  for (const v of path) {
    if (!freeAt(grid, cnt, v, local)) return false;
    occupy(grid, local, [v], 1);
  }
  return true;
}

// ---------- Arama ----------

function randomPath(grid, N, used, rng, start) {
  const n = grid.pts.length;
  const local = new Int16Array(n);
  let s = start;
  if (s === undefined || !freeAt(grid, used, s, local)) {
    s = undefined;
    for (let t = 0; t < 40; t++) {
      const c = Math.floor(rng() * n);
      if (grid.adj[c].length && freeAt(grid, used, c, local)) { s = c; break; }
    }
    if (s === undefined) return null;
  }
  const path = [s];
  occupy(grid, local, [s], 1);
  const options = [];
  let budget = 80 * N;
  const next = (v) => {
    const list = grid.adj[v].map((e) => e.to).filter((w) => freeAt(grid, used, w, local));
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
      occupy(grid, local, [path.pop()], -1);
      if (path.length === 0) return null;
      continue;
    }
    const v = opts.pop();
    if (!freeAt(grid, used, v, local)) continue;
    path.push(v);
    occupy(grid, local, [v], 1);
    options.push(next(v));
  }
  return path;
}

/** Aday yolun uçlarının (3 kopya) mevcut uçlara ve birbirine en yakın mesafesi. */
export function localClearance(grid, tpl, skip, path) {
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

// ---------- Şekiller ve yerleştirme ----------
//
// Altıgen ızgara vektörleri 60° dönme ve aynaya göre kapalıdır: bir rezistans şekli (büküm
// vektörleri) her noktaya 12 yönelimde (6 dönme × ayna) aynen yerleştirilebilir (aynı tip).

export const ORIENTS = [];
for (let k = 0; k < 6; k++) for (const m of [1, -1]) ORIENTS.push([Math.cos((k * Math.PI) / 3), Math.sin((k * Math.PI) / 3), m]);

/** Yolun büküm vektörleri. */
export function shapeOf(grid, path) {
  const out = [];
  for (let k = 1; k < path.length; k++) {
    out.push([grid.pts[path[k]].x - grid.pts[path[k - 1]].x, grid.pts[path[k]].y - grid.pts[path[k - 1]].y]);
  }
  return out;
}

/** Şekli, leg numaralı bacağı `at` noktasına gelecek biçimde o yönelimde kurar; ızgara dışıysa null. */
export function placeShape(grid, vecs, at, orient, leg = 0) {
  const [c, s, m] = ORIENTS[orient];
  const tv = vecs.map(([x, y]) => [x * c - y * m * s, x * s + y * m * c]);
  let x = grid.pts[at].x;
  let y = grid.pts[at].y;
  for (let k = leg - 1; k >= 0; k--) { x -= tv[k][0]; y -= tv[k][1]; }
  const path = [];
  for (let k = 0; k <= tv.length; k++) {
    const idx = grid.index.get(ckey(x, y));
    if (idx === undefined || !grid.usable[idx]) return null;
    path.push(idx);
    if (k < tv.length) { x += tv[k][0]; y += tv[k][1]; }
  }
  return path;
}

/** Aynı tam yerleşimi veren yollar (3 kopya, ters yön) için tek anahtar. */
export function placementKey(grid, path) {
  let best = null;
  for (let r = 0; r < 3; r++) {
    const q = path.map((v) => grid.rot[r][v]);
    for (const cand of [q.join(','), [...q].reverse().join(',')]) if (best === null || cand < best) best = cand;
  }
  return best;
}

function clonePath(grid, src, used, rng, start) {
  const vecs = shapeOf(grid, src);
  let at = start;
  if (at === undefined) at = Math.floor(rng() * grid.pts.length);
  const path = placeShape(grid, vecs, at, Math.floor(rng() * 12), 0);
  return path && pathFree(grid, used, path) ? path : null;
}

function propose(p, grid, N, used, rng, tpl, skip, tries, start) {
  let best = null;
  let bestS = -Infinity;
  const sigs = new Set(tpl.map((x) => typeSig(grid, x)));
  for (let t = 0; t < tries; t++) {
    // Var olan bir tipin kopyası (tip sınırı ve düzen için) ya da yeni rastgele rezistans
    const cloneIt = tpl.length > 0 && rng() < (sigs.size >= p.types ? 0.9 : 0.6);
    const path = cloneIt
      ? clonePath(grid, tpl[Math.floor(rng() * tpl.length)], used, rng, t === 0 ? start : undefined)
      : randomPath(grid, N, used, rng, t === 0 ? start : undefined);
    if (!path) continue;
    const clr = localClearance(grid, tpl, skip, path);
    const newType = !sigs.has(typeSig(grid, path));
    const s = Math.min(clr, p.sKaynak * 1.3) - 4 * messyOf(grid, path) + (clr >= p.sKaynak ? 50 : 0)
      - (newType ? (sigs.size >= p.types ? 100 : 5) : 0);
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
  const used = new Int16Array(grid.pts.length);
  let tpl = [];
  if (init) {
    for (const path of init) {
      if (path.length === N && path.every((v) => v < grid.pts.length) && pathFree(grid, used, path)) {
        tpl.push([...path]);
        occupy(grid, used, path, 1);
      }
    }
  } else {
    for (;;) {
      const path = propose(p, grid, N, used, rng, tpl, -1, 20);
      if (!path) break;
      const trial = [...tpl, path];
      if (!evaluateSym(p, grid, trial).feasible && tpl.length > 0) break;
      tpl = trial;
      occupy(grid, used, path, 1);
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
      occupy(grid, used, path, 1);
    } else if (u < 0.4) {
      // çıkar
      const j = Math.floor(rng() * tpl.length);
      removed.push(tpl[j]);
      occupy(grid, used, tpl[j], -1);
      next = tpl.filter((_, i) => i !== j);
    } else {
      // yeniden yerleştir (yakın başlangıçla yerel hareket)
      const j = Math.floor(rng() * tpl.length);
      const old = tpl[j];
      removed.push(old);
      occupy(grid, used, old, -1);
      const start = rng() < 0.6 ? old[Math.floor(rng() * old.length)] : undefined;
      const rest = tpl.filter((_, i) => i !== j);
      const path = propose(p, grid, N, used, rng, rest, -1, 5, start);
      if (!path) { occupy(grid, used, old, 1); continue; }
      next = [...rest, path];
      added.push(path);
      occupy(grid, used, path, 1);
    }
    const ev = evaluateSym(p, grid, next);
    if (ev.score >= cur.score || rng() < Math.exp((ev.score - cur.score) / temp)) {
      tpl = next;
      cur = ev;
      if (ev.feasible && (!best || ev.score > best.ev.score + 1e-9)) best = { tpl: tpl.map((x) => [...x]), ev };
      keepCount(tpl, ev);
      if (ev.score > bestAny.ev.score + 1e-9) bestAny = { tpl: tpl.map((x) => [...x]), ev };
    } else {
      for (const a of added) occupy(grid, used, a, -1);
      for (const r of removed) occupy(grid, used, r, 1);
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
  const letters = new Map();
  const typeOfTpl = tpl.map((path) => {
    const sig = typeSig(grid, path);
    if (!letters.has(sig)) letters.set(sig, String.fromCharCode(65 + letters.size));
    return letters.get(sig);
  });
  const legs = [];
  const elements = full.map((path, idx) => {
    const phase = Math.floor(idx / k) + 1;
    const type = typeOfTpl[idx % k];
    const bends = [];
    path.forEach((v, i) => {
      legs.push({ id: legs.length, element: idx, index: i, phase, terminal: i === 0 || i === N - 1, x: pts[v].x, y: pts[v].y });
      if (i > 0) bends.push(grid.adj[path[i - 1]].find((e) => e.to === v).R);
    });
    return { index: idx, phase, bends, type };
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
    types: letters.size,
    rd: Math.min(...usedR) / p.d,
    wall: p.Dk / 2 - Math.max(...legs.map((l) => Math.hypot(l.x, l.y))) - p.d / 2,
    legGap: minLegGap(p, legs),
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

function minLegGap(p, legs) {
  let m = Infinity;
  for (let i = 0; i < legs.length; i++) {
    for (let j = i + 1; j < legs.length; j++) m = Math.min(m, Math.hypot(legs[i].x - legs[j].x, legs[i].y - legs[j].y));
  }
  return Number.isFinite(m) ? m - p.d : 0;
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
