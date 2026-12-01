// Otomatik yerleşim çekirdeği — saf fonksiyonlar, DOM yok, tohumlu rastgelelik (tekrarlanabilir).
//
// Model
// - Bacak merkezleri kovan kesitinde bir ızgaranın (altıgen ya da kare) noktalarıdır.
//   Izgara adımı p ≥ d + g_min olduğundan hiçbir bacak birbirine değmez.
// - Bir eleman, ızgarada N noktadan geçen bir yoldur; ardışık iki bacak arasında bir U büküm
//   vardır ve merkez mesafesi tam 2R'dir (R izin verilen kalıplardan biri).
// - Bükümler kovan içinde serbesttir: birbirini üstten geçebilir, yakınlıkları kısıt değildir.
// - Yalnızca flanştan çıkan uçlar (her elemanın ilk ve son bacağı) arasındaki en küçük
//   mesafe (s_uç) en büyüklenir ve s_kaynak'tan küçük olamaz.

export const AUTO_DEFAULTS = Object.freeze({
  Dk: 120,
  d: 8.5,
  gw: 2,
  gmin: 1,
  kmin: 1.5,
  sKaynak: 15,
  R: [12, 14, 16, 18, 20, 25],
  m: [3, 6, 9, 12],
  N: [2, 4],
  grid: 'auto',   // 'auto' | 'hex' | 'square'
  effort: 2,      // 1 hızlı, 2 normal, 3 kapsamlı
  seed: 1,
});

export const AUTO_REASONS = Object.freeze({
  ODD: 'Tek pass sayısı',
  POINTS: 'Izgara noktası yetersiz',
  PATHS: 'Elemanlar yerleşemiyor',
  CLASH: '3B girişim',
  WELD: 'Terminaller yakın',
});

const EPS = 1e-6;

// ---------- Yardımcılar ----------

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** Bacak merkezlerinin sığabileceği daire yarıçapı. */
export function centerRadius(p) {
  return p.Dk / 2 - p.gw - p.d / 2;
}

/** k_min ve g_min'e göre kullanılabilir büküm yarıçapları + kullanılamayanlar için not. */
export function usableRadii(p) {
  const ok = [];
  const dropped = [];
  for (const R of [...new Set(p.R)].sort((a, b) => a - b)) {
    if (R < p.kmin * p.d - EPS) dropped.push({ R, why: `R/d = ${(R / p.d).toFixed(2)} < k_min` });
    else if (2 * R < p.d + p.gmin - EPS) dropped.push({ R, why: 'bacaklar çakışır (2R < d + g_min)' });
    else if (2 * R > 2 * centerRadius(p) + EPS) dropped.push({ R, why: 'büküm kovana sığmıyor' });
    else ok.push(R);
  }
  return { ok, dropped };
}

export function validateAuto(p) {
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
  num('seed', (v) => Number.isInteger(v) && v >= 0, '0 veya pozitif tam sayı');
  if (!isNum(p.Dk)) errors.Dk = 'Sayı girin';
  else if (isNum(p.d) && isNum(p.gw) && !(p.Dk > p.d + 2 * p.gw)) errors.Dk = 'D_k > d + 2·g_w olmalı';
  if (![1, 2, 3].includes(p.effort)) errors.effort = '1, 2 veya 3';
  if (!['auto', 'hex', 'square'].includes(p.grid)) errors.grid = 'Geçersiz ızgara';

  const list = (key, test, msg) => {
    const arr = p[key];
    if (!Array.isArray(arr) || arr.length === 0) errors[key] = 'En az bir değer girin';
    else if (arr.some((v) => !isNum(v))) errors[key] = 'Virgülle ayrılmış sayılar girin';
    else if (!arr.every(test)) errors[key] = msg;
  };
  list('R', (v) => v > 0, 'R > 0 olmalı');
  list('m', (v) => Number.isInteger(v) && v > 0 && v % 3 === 0, 'Eleman sayısı 3’ün katı olmalı (trifaze)');
  list('N', (v) => Number.isInteger(v) && v >= 2, 'Pass sayısı ≥ 2 tam sayı olmalı');
  if (!errors.m && p.m.length > 8) errors.m = 'En fazla 8 değer';
  if (!errors.N && p.N.length > 6) errors.N = 'En fazla 6 değer';
  if (!errors.N && p.N.some((v) => v % 2 !== 0)) {
    warnings.N = 'Tek pass sayısında uçlar zıt tarafta kalır; bu adaylar elenir';
  }
  if (!errors.R && !errors.d && !errors.kmin && !errors.gmin && !errors.Dk && !errors.gw) {
    const { ok, dropped } = usableRadii(p);
    if (ok.length === 0) errors.R = 'Kullanılabilir R yok: ' + dropped.map((x) => `R${x.R} (${x.why})`).join(', ');
    else if (dropped.length) warnings.R = 'Kullanılmıyor: ' + dropped.map((x) => `R${x.R} (${x.why})`).join(', ');
  }
  return { errors, warnings, ok: Object.keys(errors).length === 0 };
}

// ---------- Izgaralar ----------

const SQ3 = Math.sqrt(3);
// 2R'nin ızgarada hangi komşuluğa denk geleceği: p = 2R / bölen.
const DIVISORS = {
  hex: [1, 2, 3, 4, SQ3, Math.sqrt(7), 2 * SQ3],
  square: [1, 2, 3, 4, Math.SQRT2, Math.sqrt(5), 2 * Math.SQRT2],
};
const OFFSETS = {
  hex: [[0, 0], [0.5, 0], [0.5, SQ3 / 6]],
  square: [[0, 0], [0.5, 0], [0.5, 0.5]],
};
export const GRID_NAMES = { hex: 'Altıgen', square: 'Kare' };
export const OFFSET_NAMES = ['merkezde nokta', 'merkez kenar ortasında', 'merkez göz ortasında'];

export function gridPoints(type, pitch, offsetIndex, rc) {
  const [fx, fy] = OFFSETS[type][offsetIndex];
  const a1 = [pitch, 0];
  const a2 = type === 'hex' ? [pitch / 2, (pitch * SQ3) / 2] : [0, pitch];
  const ox = fx * pitch;
  const oy = fy * pitch;
  const n = Math.ceil((rc / pitch) * 1.3) + 2;
  const pts = [];
  for (let j = -n; j <= n; j++) {
    for (let i = -n; i <= n; i++) {
      const x = i * a1[0] + j * a2[0] - ox;
      const y = i * a1[1] + j * a2[1] - oy;
      if (Math.hypot(x, y) <= rc + EPS) pts.push({ x, y });
    }
  }
  // Kararlı sıra: açıya, sonra yarıçapa göre
  pts.sort((a, b) => Math.atan2(a.y, a.x) - Math.atan2(b.y, b.x) || Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y));
  return pts;
}

/** Bütün aday ızgaralar (tip × adım × öteleme), komşuluk (büküm) listeleriyle. */
export function buildGrids(p) {
  const rc = centerRadius(p);
  const { ok: radii } = usableRadii(p);
  const types = p.grid === 'auto' ? ['hex', 'square'] : [p.grid];
  const grids = [];
  const seen = new Set();
  for (const type of types) {
    for (const R of radii) {
      for (const div of DIVISORS[type]) {
        const pitch = (2 * R) / div;
        if (pitch < p.d + p.gmin - EPS) continue;
        const key = `${type}:${pitch.toFixed(6)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        for (let o = 0; o < OFFSETS[type].length; o++) {
          const pts = gridPoints(type, pitch, o, rc);
          const adj = pts.map(() => []);
          let edges = 0;
          for (let i = 0; i < pts.length; i++) {
            for (let k = i + 1; k < pts.length; k++) {
              const dist = Math.hypot(pts[i].x - pts[k].x, pts[i].y - pts[k].y);
              const Rb = radii.find((r) => Math.abs(dist - 2 * r) < EPS);
              if (Rb !== undefined) {
                adj[i].push({ to: k, R: Rb });
                adj[k].push({ to: i, R: Rb });
                edges++;
              }
            }
          }
          if (edges > 0) grids.push({ type, pitch, offset: o, pts, adj });
        }
      }
    }
  }
  return grids;
}

// ---------- Arama ----------

/**
 * Izgarada N noktalı serbest (çakışmayan) rastgele yol. Bulamazsa null.
 */
function randomPath(grid, N, used, rng, start) {
  const pts = grid.pts;
  let s = start;
  if (s === undefined) {
    for (let t = 0; t < 30; t++) {
      const c = Math.floor(rng() * pts.length);
      if (!used[c] && grid.adj[c].length) { s = c; break; }
    }
    if (s === undefined) return null;
  }
  if (used[s]) return null;
  const path = [s];
  const inPath = new Set(path);
  const options = [];
  let budget = 60 * N;
  const nextOptions = (v) => {
    const list = grid.adj[v].filter((e) => !used[e.to] && !inPath.has(e.to)).map((e) => e.to);
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  };
  options.push(nextOptions(s));
  while (path.length < N) {
    if (--budget < 0) return null;
    const opts = options.at(-1);
    if (opts.length === 0) {
      options.pop();
      inPath.delete(path.pop());
      if (path.length === 0) return null;
      continue;
    }
    const v = opts.pop();
    path.push(v);
    inPath.add(v);
    options.push(nextOptions(v));
  }
  return path;
}

// ---------- 3B girişim ----------
//
// Her elemanın bükümleri iki uca dağılır: k = 0-1, 2-3, ... karşı uçta; 1-2, 3-4, ... flanş
// tarafında. Terminaller (ilk ve son bacak) flanştan dışarı çıkar.
// Bir büküm, kendi düzleminde üstten bakınca iki bacak merkezi arasındaki doğru parçasıdır.
// - Büküm a başka bir bacağın (k) üstünden geçiyorsa (mesafe < d + g_min), k'nin bükümü a'dan
//   daha alçak kalmalı (k daha kısa). Flanş tarafında k terminalse bu imkânsızdır.
// - Üstten bakınca birbirine yaklaşan iki büküm farklı katlarda olmalıdır.
// Bu "alt/üst" ilişkileri döngü oluşturursa yerleşim üretilemez.

function segPointDist(ax, ay, bx, by, px, py) {
  const vx = bx - ax;
  const vy = by - ay;
  const L = vx * vx + vy * vy;
  let t = L > 0 ? ((px - ax) * vx + (py - ay) * vy) / L : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(ax + t * vx - px, ay + t * vy - py);
}

function segSegDist(a, b, c, d) {
  const cross = (o, p, q) => (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x);
  const d1 = cross(a, b, c);
  const d2 = cross(a, b, d);
  const d3 = cross(c, d, a);
  const d4 = cross(c, d, b);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return 0;
  return Math.min(
    segPointDist(a.x, a.y, b.x, b.y, c.x, c.y),
    segPointDist(a.x, a.y, b.x, b.y, d.x, d.y),
    segPointDist(c.x, c.y, d.x, d.y, a.x, a.y),
    segPointDist(c.x, c.y, d.x, d.y, b.x, b.y),
  );
}

// Önbellek: bir bükümün (a-b) üstünden geçtiği noktalar ve iki bükümün yakınlığı.
// Izgara nesnesine bağlıdır; aynı ızgarada tavlama boyunca tekrar tekrar kullanılır.
function coverOf(grid, a, b, c) {
  const n = grid.pts.length;
  const key = a < b ? a * n + b : b * n + a;
  grid.cover ??= new Map();
  let arr = grid.cover.get(key);
  if (!arr) {
    arr = new Uint8Array(n);
    const A = grid.pts[a];
    const B = grid.pts[b];
    for (let k = 0; k < n; k++) {
      if (k === a || k === b) continue;
      const P = grid.pts[k];
      if (segPointDist(A.x, A.y, B.x, B.y, P.x, P.y) < c - EPS) arr[k] = 1;
    }
    grid.cover.set(key, arr);
  }
  return arr;
}

function nearOf(grid, bi, bj, c) {
  const n = grid.pts.length;
  const ki = bi.a < bi.b ? bi.a * n + bi.b : bi.b * n + bi.a;
  const kj = bj.a < bj.b ? bj.a * n + bj.b : bj.b * n + bj.a;
  const key = ki < kj ? ki * n * n + kj : kj * n * n + ki;
  grid.near ??= new Map();
  let v = grid.near.get(key);
  if (v === undefined) {
    const P = grid.pts;
    v = segSegDist(P[bi.a], P[bi.b], P[bj.a], P[bj.b]) < c - EPS;
    grid.near.set(key, v);
  }
  return v;
}

/** Uçlara göre bükümler: [{ side:'far'|'flange', a, b, el, k }] (a, b nokta indeksleri). */
export function bendsOf(paths) {
  const out = [];
  paths.forEach((path, el) => {
    for (let k = 0; k + 1 < path.length; k++) {
      out.push({ side: k % 2 === 0 ? 'far' : 'flange', a: path[k], b: path[k + 1], el, k });
    }
  });
  return out;
}

/**
 * 3B girişim analizi. Dönen viol > 0 ise yerleşim üretilemez.
 * levels: her büküm için kat (0 = en kısa) ve ek boy (mm), aynı sıra ile bendsOf() çıktısı.
 */
export function analyze3D(grid, paths, c, Rof, withLevels = false) {
  const pts = grid.pts;
  const bends = bendsOf(paths);
  const terminals = new Set();
  for (const path of paths) { terminals.add(path[0]); terminals.add(path.at(-1)); }
  const ownerFar = new Map();
  const ownerFl = new Map();
  bends.forEach((bd, i) => {
    const m = bd.side === 'far' ? ownerFar : ownerFl;
    m.set(bd.a, i);
    m.set(bd.b, i);
  });
  let viol = 0;
  let conf = 0; // üst üste binen (kat gerektiren) büküm çifti sayısı
  const n = bends.length;
  const above = Array.from({ length: n }, () => []);  // above[i]: i'nin üstünde kalması gerekenler
  const near = [];                                   // sıra serbest çakışan çiftler
  const indeg = new Array(n).fill(0);
  const covers = (i, leg) => coverOf(grid, bends[i].a, bends[i].b, c)[leg] === 1;
  // Flanş bükümleri terminallerin üstünden geçemez
  for (let i = 0; i < n; i++) {
    if (bends[i].side !== 'flange') continue;
    for (const t of terminals) if (covers(i, t)) viol++;
  }
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (bends[i].side !== bends[j].side) continue;
      const bi = bends[i];
      const bj = bends[j];
      const iCoversJ = covers(i, bj.a) || covers(i, bj.b);
      const jCoversI = covers(j, bi.a) || covers(j, bi.b);
      if (iCoversJ && jCoversI) { viol++; continue; }
      if (iCoversJ) { above[j].push(i); indeg[i]++; conf++; continue; }
      if (jCoversI) { above[i].push(j); indeg[j]++; conf++; continue; }
      if (nearOf(grid, bi, bj, c)) { near.push([i, j]); conf++; }
    }
  }
  // Kahn: döngüde kalan bükümler girişimdir
  const order = [];
  const q = [];
  const deg = [...indeg];
  for (let i = 0; i < n; i++) if (deg[i] === 0) q.push(i);
  for (let h = 0; h < q.length; h++) {
    const v = q[h];
    order.push(v);
    for (const w of above[v]) if (--deg[w] === 0) q.push(w);
  }
  viol += n - order.length;
  if (!withLevels) return { viol, conf };

  // Katlar: sıra serbest çiftleri topolojik sıraya göre yönlendir, en uzun yol ile yükseklik
  const rank = new Array(n).fill(n);
  order.forEach((v, i) => { rank[v] = i; });
  const below = Array.from({ length: n }, () => []);
  for (let i = 0; i < n; i++) for (const w of above[i]) below[w].push(i);
  for (const [i, j] of near) {
    if (rank[i] < rank[j]) below[j].push(i); else below[i].push(j);
  }
  const height = new Array(n).fill(0);
  const level = new Array(n).fill(0);
  for (const v of [...order].sort((x, y) => rank[x] - rank[y])) {
    for (const u of below[v]) {
      const R = Rof(bends[u]);
      height[v] = Math.max(height[v], height[u] + R + c);
      level[v] = Math.max(level[v], level[u] + 1);
    }
  }
  return { viol, conf, bends, height, level };
}

function evaluate(grid, paths, c, Rof) {
  const T = [];
  for (const path of paths) T.push(path[0], path.at(-1));
  let min = Infinity;
  let nAt = 0;
  const pts = grid.pts;
  for (let i = 0; i < T.length; i++) {
    const a = pts[T[i]];
    for (let k = i + 1; k < T.length; k++) {
      const b = pts[T[k]];
      const dd = Math.hypot(a.x - b.x, a.y - b.y);
      if (dd < min - EPS) { min = dd; nAt = 1; } else if (dd < min + EPS) nAt++;
    }
  }
  if (!Number.isFinite(min)) min = 0;
  // c = null: hızlı ön tarama, 3B kontrol atlanır
  const viol = c === null ? 0 : analyze3D(grid, paths, c, Rof).viol;
  return { placed: paths.length, min, nAt, viol };
}

// Yerleşen eleman sayısı baskın; 3B girişim ağır ceza; sonra s_uç; sonra en yakın çift sayısı.
const scoreOf = (e, m) => Math.min(e.placed, m) * 1e4 - e.viol * 300 + e.min - 1e-3 * e.nAt;

/** Izgarada iki nokta arasındaki bükümün R'si. */
const rOfGrid = (grid) => (bd) => grid.adj[bd.a].find((e) => e.to === bd.b).R;

/** Bir uca en yakın mevcut terminal mesafesi. */
function clearance(grid, paths, skip, v) {
  let min = Infinity;
  const a = grid.pts[v];
  for (let i = 0; i < paths.length; i++) {
    if (i === skip) continue;
    for (const t of [paths[i][0], paths[i].at(-1)]) {
      const b = grid.pts[t];
      const dd = Math.hypot(a.x - b.x, a.y - b.y);
      if (dd < min) min = dd;
    }
  }
  return min;
}

/** Birkaç aday yol üretip uçları en ferah olanı seçer (açgözlü öneri). */
function proposePath(grid, N, used, rng, paths, skip, tries) {
  let best = null;
  let bestScore = -Infinity;
  for (let t = 0; t < tries; t++) {
    const path = randomPath(grid, N, used, rng);
    if (!path) continue;
    const a = grid.pts[path[0]];
    const b = grid.pts[path.at(-1)];
    const own = Math.hypot(a.x - b.x, a.y - b.y);
    const s = Math.min(own, clearance(grid, paths, skip, path[0]), clearance(grid, paths, skip, path.at(-1)));
    if (s > bestScore) { bestScore = s; best = path; }
  }
  return best;
}

/**
 * Tek ızgarada benzetimli tavlama: m adet N bacaklı eleman, s_uç en büyük.
 */
export function anneal(grid, m, N, iters, rng, c) {
  const Rof = rOfGrid(grid);
  const used = new Uint8Array(grid.pts.length);
  const mark = (path, v) => { for (const i of path) used[i] = v; };
  let paths = [];
  // Açgözlü başlangıç
  for (let k = 0; k < m; k++) {
    const path = proposePath(grid, N, used, rng, paths, -1, 12);
    if (!path) break;
    paths.push(path);
    mark(path, 1);
  }
  let cur = evaluate(grid, paths, c, Rof);
  let curScore = scoreOf(cur, m);
  let best = { paths: paths.map((x) => [...x]), ev: cur, score: curScore };
  const T0 = 3;
  const T1 = 0.02;

  for (let it = 0; it < iters; it++) {
    const temp = T0 * (T1 / T0) ** (it / iters);
    const removed = [];
    const nRemove = paths.length === 0 ? 0 : (rng() < 0.2 && paths.length > 1 ? 2 : 1);
    const next = [...paths];
    for (let r = 0; r < nRemove; r++) {
      const idx = Math.floor(rng() * next.length);
      removed.push(next[idx]);
      mark(next[idx], 0);
      next.splice(idx, 1);
    }
    const added = [];
    const target = Math.min(m, next.length + nRemove + (paths.length < m ? 1 : 0));
    while (next.length < target) {
      const path = proposePath(grid, N, used, rng, next, -1, rng() < 0.7 ? 6 : 1);
      if (!path) break;
      next.push(path);
      added.push(path);
      mark(path, 1);
    }
    const ev = evaluate(grid, next, c, Rof);
    const sc = scoreOf(ev, m);
    if (sc >= curScore || rng() < Math.exp((sc - curScore) / temp)) {
      paths = next;
      cur = ev;
      curScore = sc;
      if (sc > best.score + 1e-9) best = { paths: paths.map((x) => [...x]), ev, score: sc };
    } else {
      for (const a of added) mark(a, 0);
      for (const r of removed) mark(r, 1);
    }
  }
  return best;
}

/** Çözümü çizim/tablo için açık geometriye çevirir; fazları açıya göre sırayla dağıtır. */
export function describe(p, grid, paths, m, N) {
  const pts = grid.pts;
  const order = paths
    .map((path) => {
      const a = pts[path[0]];
      const b = pts[path.at(-1)];
      return { path, ang: Math.atan2((a.y + b.y) / 2, (a.x + b.x) / 2) };
    })
    .sort((u, v) => u.ang - v.ang)
    .map((x) => x.path);

  const legs = [];
  const elements = order.map((path, j) => {
    const phase = (j % 3) + 1;
    const bends = [];
    path.forEach((v, k) => {
      legs.push({ id: legs.length, element: j, index: k, phase, terminal: k === 0 || k === N - 1, x: pts[v].x, y: pts[v].y });
      if (k > 0) {
        const e = grid.adj[path[k - 1]].find((x) => x.to === v);
        bends.push(e.R);
      }
    });
    return { index: j, phase, bends };
  });
  const terminals = legs.filter((l) => l.terminal);
  let sUc = Infinity;
  let sInter = Infinity;
  let pair = null;
  for (let i = 0; i < terminals.length; i++) {
    for (let k = i + 1; k < terminals.length; k++) {
      const a = terminals[i];
      const b = terminals[k];
      const dd = Math.hypot(a.x - b.x, a.y - b.y);
      if (dd < sUc - EPS) { sUc = dd; pair = [a, b]; }
      if (a.element !== b.element && dd < sInter) sInter = dd;
    }
  }
  const c = p.d + p.gmin;
  const z = analyze3D(grid, order, c, rOfGrid(grid), true);
  const bendList = z.bends.map((bd, i) => {
    const A = pts[bd.a];
    const B = pts[bd.b];
    return {
      element: bd.el, k: bd.k, side: bd.side, phase: (bd.el % 3) + 1,
      R: elements[bd.el].bends[bd.k],
      x1: A.x, y1: A.y, x2: B.x, y2: B.y,
      level: z.level[i], extra: z.height[i],
    };
  });
  const rMax = Math.max(...legs.map((l) => Math.hypot(l.x, l.y)));
  const usedR = [...new Set(elements.flatMap((e) => e.bends))].sort((a, b) => a - b);
  const minR = Math.min(...usedR);
  return {
    m, N,
    grid: { type: grid.type, pitch: grid.pitch, offset: grid.offset, points: pts.length },
    legs, elements, terminals,
    bends: bendList,
    viol: z.viol,
    levelsFar: 1 + Math.max(0, ...bendList.filter((b) => b.side === 'far').map((b) => b.level)),
    levelsFlange: 1 + Math.max(0, ...bendList.filter((b) => b.side === 'flange').map((b) => b.level)),
    extraFar: Math.max(0, ...bendList.filter((b) => b.side === 'far').map((b) => b.extra)),
    extraFlange: Math.max(0, ...bendList.filter((b) => b.side === 'flange').map((b) => b.extra)),
    sUc, sInter: Number.isFinite(sInter) ? sInter : null, pair,
    usedR,
    rd: minR / p.d,
    wall: p.Dk / 2 - rMax - p.d / 2,
    legGap: grid.pitch - p.d,
  };
}

/**
 * Bütün (m, N) kombinasyonları için en iyi yerleşimi arar.
 * onProgress(done, total) isteğe bağlı.
 */
/** Taranacak (m, N) çiftleri. */
export function combosOf(p) {
  const out = [];
  for (const m of [...new Set(p.m)].sort((a, b) => a - b)) {
    for (const N of [...new Set(p.N)].sort((a, b) => a - b)) out.push({ m, N });
  }
  return out;
}

/**
 * Tek (m, N) için en iyi yerleşim. Kendi tohumlu rastgeleliğini kullanır; bu sayede
 * kombinasyonlar paralel (Web Worker) ya da sırayla çalıştırılsa da sonuç aynıdır.
 */
export function searchCombo(p, grids, m, N) {
  const base = { m, N, legs: m * N, ok: false, reasons: [], layout: null };
  if (N % 2 !== 0) base.reasons.push(AUTO_REASONS.ODD);
  const fit = grids.filter((g) => g.pts.length >= m * N);
  if (fit.length === 0) {
    base.reasons.push(AUTO_REASONS.POINTS);
    return finish(base);
  }
  const c = p.d + p.gmin;
  const quick = 150 * p.effort;
  const deep = 2500 * p.effort;
  const keep = 2 + 2 * p.effort;
  const rng = mulberry32((p.seed * 1000003 + m * 101 + N) >>> 0);
  // 1. tur: her ızgarada kısa tavlama, 3B kontrolsüz (hızlı eleme)
  const stage1 = fit.map((g) => ({ g, best: anneal(g, m, N, quick, rng, null) }));
  stage1.sort((a, b) => b.best.score - a.best.score);
  // 2. tur: en iyi birkaç ızgarada 3B kontrollü uzun tavlama
  let winner = null;
  for (const { g } of stage1.slice(0, keep)) {
    const cand = anneal(g, m, N, deep, rng, c);
    if (!winner || cand.score > winner.best.score + 1e-9) winner = { g, best: cand };
  }
  const ev = winner.best.ev;
  if (ev.placed < m) {
    base.reasons.push(AUTO_REASONS.PATHS);
  } else {
    base.layout = describe(p, winner.g, winner.best.paths, m, N);
    if (base.layout.viol > 0) base.reasons.push(AUTO_REASONS.CLASH);
    if (base.layout.sUc < p.sKaynak - EPS) base.reasons.push(AUTO_REASONS.WELD);
  }
  return finish(base);
}

/** Kombinasyon sonuçlarını sıralar ve eleme özetini çıkarır. */
export function summarize(results) {
  const all = [...results].sort(compareAuto);
  const passed = all.filter((r) => r.ok);
  const rejectCounts = {};
  for (const r of all) if (!r.ok) rejectCounts[r.reason] = (rejectCounts[r.reason] ?? 0) + 1;
  let topReason = null;
  for (const [reason, count] of Object.entries(rejectCounts)) {
    if (!topReason || count > topReason.count) topReason = { reason, count };
  }
  return { all, passed, rejectCounts, topReason };
}

/** Bütün kombinasyonlar, sırayla (Node testleri ve worker'sız ortam için). */
export function searchAll(p, onProgress) {
  const grids = buildGrids(p);
  const combos = combosOf(p);
  const results = combos.map(({ m, N }, i) => {
    const r = searchCombo(p, grids, m, N);
    onProgress?.(i + 1, combos.length);
    return r;
  });
  return summarize(results);
}

function finish(r) {
  r.ok = r.reasons.length === 0 && r.layout !== null;
  r.reason = r.reasons[0] ?? null;
  r.sUc = r.layout?.sUc ?? null;
  r.sInter = r.layout?.sInter ?? null;
  return r;
}

/** Geçenler önce; sonra s_uç azalan; sonra çok bacaklı önce. */
export function compareAuto(a, b) {
  if (a.ok !== b.ok) return a.ok ? -1 : 1;
  const sa = a.sUc ?? -Infinity;
  const sb = b.sUc ?? -Infinity;
  if (Math.abs(sa - sb) > EPS) return sb - sa;
  return b.legs - a.legs || a.m - b.m || a.N - b.N;
}

/** Çözümün kendi içinde tutarlılığını denetler (testler için). */
export function checkLayout(p, L) {
  const problems = [];
  const rc = centerRadius(p);
  for (const l of L.legs) if (Math.hypot(l.x, l.y) > rc + EPS) problems.push(`bacak ${l.id} kovan dışında`);
  for (let i = 0; i < L.legs.length; i++) {
    for (let k = i + 1; k < L.legs.length; k++) {
      const a = L.legs[i];
      const b = L.legs[k];
      if (Math.hypot(a.x - b.x, a.y - b.y) < p.d + p.gmin - EPS) problems.push(`bacak ${a.id}-${b.id} çakışıyor`);
    }
  }
  for (const el of L.elements) {
    const legs = L.legs.filter((l) => l.element === el.index);
    if (legs.length !== L.N) problems.push(`eleman ${el.index} bacak sayısı ${legs.length}`);
    for (let k = 1; k < legs.length; k++) {
      const dd = Math.hypot(legs[k].x - legs[k - 1].x, legs[k].y - legs[k - 1].y);
      if (!p.R.some((R) => Math.abs(dd - 2 * R) < EPS && R >= p.kmin * p.d - EPS)) problems.push(`eleman ${el.index} büküm ${k} = ${dd}`);
    }
  }
  if (L.terminals.length !== 2 * L.m) problems.push('terminal sayısı');
  return problems;
}
