// Güçlü arama: eksiksiz boşluk doldurma, yer açıp yeniden doldurma (LNS), kesin çözücü (dal-sınır),
// "burası neden boş?" teşhisi. Saf fonksiyonlar; sym-core modeli üzerine kurulur.
import { mulberry32, analyze3D } from './auto-core.js';
import {
  evaluateSym, expand, typeSig, occupy, occupancy, pathFree, placeShape, placementKey, shapeOf, ORIENTS,
  optimizeSym, rOf,
} from './sym-core.js';

const EPS = 1e-6;

// ---------- Şekil kütüphanesi ----------

/**
 * Izgarada kurulabilen bütün rezistans şekilleri (büküm vektör dizileri), tip imzasına göre tekil,
 * derli topluluğa göre sıralı. Yeni tip eklenebilecekse boşluk doldurma bunları da dener.
 */
export function shapeLibrary(p, grid, limit = 24) {
  if (grid.library) return grid.library;
  const N = p.bends + 1;
  // Merkeze en yakın, komşuluğu tam bir başlangıç noktası seç
  let s0 = 0;
  let bestDeg = -1;
  grid.pts.forEach((q, i) => {
    const deg = grid.adj[i].length - Math.hypot(q.x, q.y) * 1e-3;
    if (grid.usable[i] && deg > bestDeg) { bestDeg = deg; s0 = i; }
  });
  const seen = new Map();
  const path = [s0];
  let budget = 20000;
  const dfs = () => {
    if (--budget < 0) return;
    if (path.length === N) {
      const sig = typeSig(grid, path);
      if (!seen.has(sig) && pathFree(grid, new Int16Array(grid.pts.length), path)) {
        const pts = path.map((v) => grid.pts[v]);
        const cx = pts.reduce((a, q) => a + q.x, 0) / N;
        const cy = pts.reduce((a, q) => a + q.y, 0) / N;
        const spread = Math.max(...pts.map((q) => Math.hypot(q.x - cx, q.y - cy)));
        seen.set(sig, { sig, vecs: shapeOf(grid, path), spread });
      }
      return;
    }
    for (const e of grid.adj[path.at(-1)]) {
      if (path.includes(e.to)) continue;
      path.push(e.to);
      dfs();
      path.pop();
    }
  };
  dfs();
  grid.library = [...seen.values()].sort((a, b) => a.spread - b.spread).slice(0, limit);
  return grid.library;
}

/** Bir şeklin ızgaradaki bütün tekil yerleşimleri (önbellekli). */
function placementsOfShape(grid, shape) {
  grid.plc ??= new Map();
  let list = grid.plc.get(shape.sig);
  if (list) return list;
  const seen = new Set();
  list = [];
  const empty = new Int16Array(grid.pts.length);
  for (let at = 0; at < grid.pts.length; at++) {
    if (!grid.usable[at]) continue;
    for (let o = 0; o < ORIENTS.length; o++) {
      const path = placeShape(grid, shape.vecs, at, o, 0);
      if (!path) continue;
      const key = placementKey(grid, path);
      if (seen.has(key)) continue;
      seen.add(key);
      if (!pathFree(grid, empty, path)) continue;
      // Uçlar (3 kopya) ve kendi içindeki en yakın uç mesafesi önceden hesaplanır
      const terms = [];
      for (let r = 0; r < 3; r++) for (const t of [path[0], path.at(-1)]) terms.push(grid.pts[grid.rot[r][t]]);
      let selfMin = Infinity;
      for (let i = 0; i < terms.length; i++) {
        for (let k = i + 1; k < terms.length; k++) selfMin = Math.min(selfMin, Math.hypot(terms[i].x - terms[k].x, terms[i].y - terms[k].y));
      }
      list.push({ path, terms, selfMin });
    }
  }
  grid.plc.set(shape.sig, list);
  return list;
}

/** Boşluk doldurmada denenecek şekiller: kullanılan tipler; tip sınırı dolmadıysa kütüphane de. */
function shapesFor(p, grid, tpl) {
  const used = new Map();
  for (const path of tpl) {
    const sig = typeSig(grid, path);
    if (!used.has(sig)) used.set(sig, { sig, vecs: shapeOf(grid, path) });
  }
  const out = [...used.values()];
  if (used.size < p.types || tpl.length === 0) {
    for (const sh of shapeLibrary(p, grid)) if (!used.has(sh.sig)) out.push(sh);
  }
  return out;
}

// ---------- Yerleşim kontrolleri ----------

function terminalPts(grid, tpl) {
  const out = [];
  for (const path of tpl) for (let r = 0; r < 3; r++) for (const t of [path[0], path.at(-1)]) out.push(grid.pts[grid.rot[r][t]]);
  return out;
}

/** Aday uçlarının mevcut uçlara en yakın mesafesi (limit altına inince erken çıkar). */
function termClear(terms, pl, limit) {
  let min = pl.selfMin;
  if (min < limit) return min;
  for (const a of pl.terms) {
    for (const b of terms) {
      const dx = a.x - b.x;
      const dy = a.y - b.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < min * min) { min = Math.sqrt(d2); if (min < limit) return min; }
    }
  }
  return min;
}

/** Yerleşimin bütün noktaları boş mu? (Doluluk 120° simetrik olduğundan kopyalar da boştur.) */
function clearOf(cnt, path) {
  for (const v of path) if (cnt[v] !== 0) return false;
  return true;
}

/**
 * Eksiksiz boşluk doldurma: izin verilen her şekil × her nokta × 12 yönelim denenir; kısıtları
 * geçen en iyi puanlı yerleşim eklenir; eklenecek bir şey kalmayana kadar tekrar edilir.
 * tpl ve cnt yerinde güncellenir. rng verilirse eşit puanlılar arasında rastgele seçer.
 */
export function fillGaps(p, grid, tpl, cnt, rng = null, maxEval = Infinity, enough = Infinity) {
  let cur = evaluateSym(p, grid, tpl);
  const limit = p.sKaynak - EPS;
  for (;;) {
    const shapes = shapesFor(p, grid, tpl);
    const terms = terminalPts(grid, tpl);
    const usedSig = new Set(tpl.map((x) => typeSig(grid, x)));
    const cands = [];
    for (const sh of shapes) {
      const known = usedSig.has(sh.sig);
      for (const pl of placementsOfShape(grid, sh)) {
        if (!clearOf(cnt, pl.path)) continue;
        const clr = termClear(terms, pl, limit);
        if (clr < limit) continue;
        // Ucuz sıralama ölçütü: bilinen tip önce, uç mesafesi (üst sınırlı), rastgele kırılım
        cands.push({ path: pl.path, h: (known ? 100 : 0) + Math.min(clr, 1.5 * p.sKaynak) + (rng ? rng() : 0) });
      }
    }
    if (!cands.length) break;
    cands.sort((a, b) => b.h - a.h);
    // Ayrıntılı (3B) değerlendirme: sırayla; yeterince uygun aday bulununca durur
    let best = null;
    let n = 0;
    let found = 0;
    for (const c of cands) {
      if (n++ >= maxEval || found >= enough) break;
      const ev = evaluateSym(p, grid, [...tpl, c.path]);
      if (!ev.feasible) continue;
      found++;
      if (!best || ev.score > best.ev.score + 1e-9) best = { path: c.path, ev };
    }
    if (!best || (cur.feasible && best.ev.score <= cur.score + 1e-9)) break;
    tpl.push(best.path);
    occupy(grid, cnt, best.path, 1);
    cur = best.ev;
  }
  return cur;
}

// ---------- Yer açıp yeniden doldurma (LNS) ----------

/**
 * Büyük komşuluk araması: bir bölgeden 1–4 rezistans çıkar, bölgeyi eksiksiz yeniden doldur;
 * puan artarsa (ya da tavlama ölçütüyle) kabul et.
 * @param {object} o { init, iters, timeMs, seed, T0 }
 */
export function lns(p, grid, { init = null, iters = 2000, timeMs = Infinity, seed = 1, T0 = 30 } = {}) {
  const rng = mulberry32(seed >>> 0);
  let tpl = (init ?? []).map((x) => [...x]).filter((path) => path.length === p.bends + 1);
  let cnt = occupancy(grid, tpl);
  let cur = fillGaps(p, grid, tpl, cnt, rng, 400, 12);
  let best = cur.feasible ? { tpl: tpl.map((x) => [...x]), ev: cur } : null;
  const byCount = new Map();
  const keep = (t, ev) => {
    if (!ev.feasible) return;
    const old = byCount.get(ev.count);
    if (!old || ev.score > old.ev.score + 1e-9) byCount.set(ev.count, { tpl: t.map((x) => [...x]), ev });
  };
  keep(tpl, cur);
  const t0 = Date.now();
  const L = Math.max(...grid.lengths);
  for (let it = 0; it < iters && Date.now() - t0 < timeMs; it++) {
    const temp = T0 * (0.02) ** (it / iters);
    const saved = tpl.map((x) => [...x]);
    // Bölge: rastgele bir rezistansın rastgele bir kopyasının bir bacağı, yarıçap 0.5L – 2.5L
    let removed = 0;
    if (tpl.length) {
      const src = tpl[Math.floor(rng() * tpl.length)];
      const r0 = Math.floor(rng() * 3);
      const c0 = grid.pts[grid.rot[r0][src[Math.floor(rng() * src.length)]]];
      const rad = L * (0.5 + 2 * rng());
      const maxRemove = 1 + Math.floor(rng() * 4);
      const near = tpl.map((path, j) => {
        let d = Infinity;
        for (const v of path) for (let r = 0; r < 3; r++) {
          const q = grid.pts[grid.rot[r][v]];
          d = Math.min(d, Math.hypot(q.x - c0.x, q.y - c0.y));
        }
        return { j, d };
      }).filter((x) => x.d <= rad).sort((a, b) => a.d - b.d).slice(0, maxRemove);
      const drop = new Set(near.map((x) => x.j));
      if (!drop.size) drop.add(Math.floor(rng() * tpl.length));
      tpl = tpl.filter((_, j) => !drop.has(j));
      removed = drop.size;
    }
    cnt = occupancy(grid, tpl);
    const ev = fillGaps(p, grid, tpl, cnt, rng, 200, 6);
    const accept = ev.feasible && (ev.score >= cur.score - 1e-9 || rng() < Math.exp((ev.score - cur.score) / Math.max(temp, 1e-3)));
    if (accept) {
      cur = ev;
      keep(tpl, ev);
      if (!best || ev.score > best.ev.score + 1e-9) best = { tpl: tpl.map((x) => [...x]), ev };
    } else {
      tpl = saved;
    }
    if (removed === 0 && !tpl.length) break;
  }
  const out = best ?? { tpl, ev: cur };
  return { ...out, byCount: [...byCount.values()].sort((a, b) => b.ev.count - a.ev.count) };
}

// ---------- Kesin çözücü (dal-sınır) ----------

/**
 * Verilen şekillerle (tipler) bütün yerleşimleri listeler, ikili uyumsuzlukları çıkarır ve
 * "birbirine çakışmayan en çok rezistans" problemini dal-sınır ile çözer (eşitlikte en az üst üste
 * binme). Süre biterse o ana kadarki en iyiyi döndürür; bitirirse optimal = true.
 */
export function exactPack(p, grid, { init = null, shapes = null, timeMs = 4000, maxPlacements = 2500 } = {}) {
  const t0 = Date.now();
  const c = p.d + p.gmin;
  const R = rOf(grid);
  const baseShapes = shapes ?? (init?.length ? shapesFor({ ...p, types: 0 }, grid, init) : shapeLibrary(p, grid).slice(0, p.types));
  const shapeList = baseShapes.slice(0, Math.max(1, p.types));
  // 1. Tek başına uygun yerleşimler
  let V = [];
  for (const sh of shapeList) {
    for (const { path } of placementsOfShape(grid, sh)) {
      const ev = evaluateSym(p, grid, [path]);
      if (!ev.feasible) continue;
      const block = new Set();
      for (const v of path) for (let r = 0; r < 3; r++) for (const w of grid.block[grid.rot[r][v]]) block.add(w);
      const pts = [];
      for (const v of path) for (let r = 0; r < 3; r++) pts.push(grid.pts[grid.rot[r][v]]);
      const terms = [];
      for (let r = 0; r < 3; r++) for (const t of [path[0], path.at(-1)]) terms.push(grid.pts[grid.rot[r][t]]);
      V.push({ path, block, pts, terms, sig: sh.sig, selfConf: ev.conf });
    }
  }
  if (V.length > maxPlacements) V = V.slice(0, maxPlacements);
  const n = V.length;
  if (!n) return { tpl: init ?? [], ev: evaluateSym(p, grid, init ?? []), optimal: false, placements: 0 };

  // 2. İkili uyumsuzluk (komşu hücre taraması ile)
  const reach = Math.max(p.sKaynak, Math.max(...grid.lengths) + c) + EPS;
  const cell = new Map();
  const ck = (x, y) => `${Math.floor(x / reach)},${Math.floor(y / reach)}`;
  V.forEach((v, i) => {
    for (const q of v.pts) {
      const k = ck(q.x, q.y);
      if (!cell.has(k)) cell.set(k, new Set());
      cell.get(k).add(i);
    }
  });
  const conflict = Array.from({ length: n }, () => new Set());
  let listingCut = false;
  const pairConf = new Map();
  for (let i = 0; i < n; i++) {
    const cand = new Set();
    for (const q of V[i].pts) {
      const cx = Math.floor(q.x / reach);
      const cy = Math.floor(q.y / reach);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        const s = cell.get(`${cx + dx},${cy + dy}`);
        if (s) for (const j of s) if (j > i) cand.add(j);
      }
    }
    for (const j of cand) {
      const a = V[i];
      const b = V[j];
      let bad = false;
      for (const v of b.path) for (let r = 0; r < 3 && !bad; r++) if (a.block.has(grid.rot[r][v])) bad = true;
      if (!bad) {
        let md = Infinity;
        for (const s of a.terms) for (const t of b.terms) md = Math.min(md, Math.hypot(s.x - t.x, s.y - t.y));
        if (md < p.sKaynak - EPS) bad = true;
      }
      if (!bad) {
        const z = analyze3D(grid, expand(grid, [a.path, b.path]), c, R);
        const extra = z.conf - a.selfConf - b.selfConf;
        if (z.viol > 0 || (p.stack === 'none' && extra > 0)) bad = true;
        else if (extra > 0) pairConf.set(i * n + j, extra);
      }
      if (bad) { conflict[i].add(j); conflict[j].add(i); }
    }
    if (Date.now() - t0 > timeMs * 0.6) { listingCut = true; break; } // listeleme süreyi yemesin
  }

  // 3. Dal-sınır: en çok yerleşim; eşitlikte en az ek üst üste binme
  const confOf = (S, j) => {
    let s = V[j].selfConf;
    for (const i of S) s += pairConf.get(Math.min(i, j) * n + Math.max(i, j)) ?? 0;
    return s;
  };
  let bestS = [];
  let bestConf = Infinity;
  if (init?.length) {
    // Başlangıç çözümünü sınır olarak kullan
    const keys = new Map(V.map((v, i) => [placementKey(grid, v.path), i]));
    const S0 = init.map((path) => keys.get(placementKey(grid, path))).filter((x) => x !== undefined);
    if (S0.length === init.length) {
      bestS = S0;
      bestConf = S0.reduce((acc, j, k) => acc + confOf(S0.slice(0, k), j), 0);
    }
  }
  const order = [...Array(n).keys()].sort((a, b) => conflict[a].size - conflict[b].size);
  let timedOut = false;
  let nodes = 0;
  const coverBound = (P) => {
    // Çakışma grafiğinde açgözlü klik örtüsü: her klikten en çok 1 seçilebilir
    const cliques = [];
    for (const v of P) {
      let placed = false;
      for (const cl of cliques) {
        let all = true;
        for (const u of cl) if (!conflict[v].has(u)) { all = false; break; }
        if (all) { cl.push(v); placed = true; break; }
      }
      if (!placed) cliques.push([v]);
    }
    return cliques.length;
  };
  const rec = (S, P, conf) => {
    if (timedOut) return;
    if ((++nodes & 255) === 0 && Date.now() - t0 > timeMs) { timedOut = true; return; }
    if (S.length > bestS.length || (S.length === bestS.length && conf < bestConf)) {
      const tpl = S.map((i) => V[i].path);
      const ev = evaluateSym(p, grid, tpl);
      if (ev.feasible) { bestS = [...S]; bestConf = conf; }
    }
    if (!P.length) return;
    if (S.length + P.length < bestS.length) return;
    const ub = S.length + (P.length > 60 ? P.length : coverBound(P));
    if (ub < bestS.length || (ub === bestS.length && conf >= bestConf)) return;
    for (let k = 0; k < P.length; k++) {
      const v = P[k];
      const rest = P.slice(k + 1).filter((u) => !conflict[v].has(u));
      rec([...S, v], rest, conf + confOf(S, v));
      if (timedOut) return;
      if (S.length + 1 + (P.length - k - 1) < bestS.length) return;
    }
  };
  if (!listingCut) rec([], order, 0);
  else timedOut = true;
  const tpl = bestS.map((i) => V[i].path);
  return { tpl, ev: evaluateSym(p, grid, tpl), optimal: !timedOut, placements: n, nodes };
}

// ---------- Bileşik işler (worker ve Node) ----------

/** Tek iş: 'sa' (tavlama), 'lns', 'exact', 'fresh' (yeni başlangıç: tavlama + LNS). */
export function runJob(p, grid, job) {
  const kind = job.kind ?? 'sa';
  if (kind === 'sa') return optimizeSym(p, grid, job);
  if (kind === 'lns') return lns(p, grid, job);
  if (kind === 'exact') {
    const r = exactPack(p, grid, job);
    return { ...r, byCount: r.ev.feasible ? [{ tpl: r.tpl, ev: r.ev }] : [] };
  }
  if (kind === 'fresh') {
    const a = optimizeSym(p, grid, { iters: job.saIters ?? 2000, seed: job.seed, T0: 400 });
    const b = lns(p, grid, { ...job, init: a.tpl });
    const byCount = [...a.byCount, ...b.byCount];
    return { ...(b.ev.score >= a.ev.score ? b : a), byCount };
  }
  throw new Error(`Bilinmeyen iş: ${kind}`);
}

// ---------- "Burası neden boş?" ----------

/**
 * (x, y) noktasına rezistans koymayı dener: izin verilen her şekil, yönelim ve bacak sırası
 * için kısıtları tek tek denetler. tpl, describeSym çıktısındaki sıralı şablonlar olmalı
 * (eleman numarası: kopya r, şablon j → r·k + j + 1).
 */
export function diagnose(p, grid, tpl, x, y) {
  const pts = grid.pts;
  let q = -1;
  let qd = Infinity;
  pts.forEach((pt, i) => {
    const d = Math.hypot(pt.x - x, pt.y - y);
    if (d < qd) { qd = d; q = i; }
  });
  const k = tpl.length;
  const N = p.bends + 1;
  const result = { x, y, point: q >= 0 ? pts[q] : null, feasible: false, best: null, summary: {}, tried: 0 };
  if (q < 0 || qd > Math.max(grid.pitch, p.d)) {
    result.message = 'Bu nokta bacakların sığabileceği alanın dışında (kovan duvarı + boşluk).';
    return result;
  }
  if (!grid.usable[q]) {
    result.message = 'Bu nokta merkeze çok yakın: bacağın 120° kopyaları birbirine çarpar.';
    return result;
  }
  const cnt = occupancy(grid, tpl);
  const sigs = new Set(tpl.map((path) => typeSig(grid, path)));
  const shapes = shapesFor(p, grid, tpl);
  const terms = [];
  tpl.forEach((path, j) => {
    for (let r = 0; r < 3; r++) {
      for (const t of [path[0], path.at(-1)]) terms.push({ pt: pts[grid.rot[r][t]], el: r * k + j + 1 });
    }
  });
  // Bir noktayı kapatan mevcut eleman
  const ownerOf = (v) => {
    for (let j = 0; j < k; j++) {
      for (let r = 0; r < 3; r++) {
        for (const u of tpl[j]) if (grid.block[grid.rot[r][u]].includes(v)) return r * k + j + 1;
      }
    }
    return null;
  };
  const cand = [];
  const seen = new Set();
  for (const sh of shapes) {
    for (let o = 0; o < ORIENTS.length; o++) {
      for (let leg = 0; leg < N; leg++) {
        const path = placeShape(grid, sh.vecs, q, o, leg);
        if (!path) continue;
        const key = placementKey(grid, path);
        if (seen.has(key)) continue;
        seen.add(key);
        const issues = [];
        // Bacak çakışması
        const local = new Int16Array(pts.length);
        let selfBad = false;
        for (const v of path) {
          if (cnt[v] > 0) {
            const e = ownerOf(v);
            issues.push({ kind: 'occupied', text: `Bacak, E${e} rezistansına çarpıyor (boru boşluğu)` });
            break;
          }
          if (local[v] > 0) selfBad = true;
          occupy(grid, local, [v], 1);
        }
        if (selfBad) issues.push({ kind: 'self', text: 'Rezistansın 120° kopyaları birbirine çarpıyor' });
        // Faz uçları
        const mine = [];
        for (let r = 0; r < 3; r++) for (const t of [path[0], path.at(-1)]) mine.push(pts[grid.rot[r][t]]);
        let tmin = Infinity;
        let tel = null;
        for (const a of mine) {
          for (const b of terms) {
            const d = Math.hypot(a.x - b.pt.x, a.y - b.pt.y);
            if (d < tmin) { tmin = d; tel = `E${b.el}`; }
          }
        }
        for (let i = 0; i < mine.length; i++) {
          for (let j = i + 1; j < mine.length; j++) {
            const d = Math.hypot(mine[i].x - mine[j].x, mine[i].y - mine[j].y);
            if (d < tmin) { tmin = d; tel = 'kendi kopyası'; }
          }
        }
        if (tmin < p.sKaynak - EPS) {
          issues.push({ kind: 'terminal', text: `Faz ucu, ${tel} ucuna ${tmin.toFixed(1)} mm (en az ${p.sKaynak})`, value: tmin });
        }
        // Tip sınırı
        if (!sigs.has(sh.sig) && sigs.size >= p.types) issues.push({ kind: 'types', text: `Yeni tip gerekiyor; faz başına tip sınırı ${p.types}` });
        // 3B ve üst üste binme
        let ev = null;
        if (!issues.some((i) => i.kind === 'occupied' || i.kind === 'self')) {
          ev = evaluateSym(p, grid, [...tpl, path]);
          const base = evaluateSym(p, grid, tpl);
          if (ev.viol > base.viol) issues.push({ kind: '3d', text: 'Bükümler 3B olarak çakışıyor (kat sırası çözülemiyor ya da flanş bükümü faz ucunun üstünden geçiyor)' });
          if (p.stack === 'none' && ev.conf > base.conf) issues.push({ kind: 'stack', text: 'Büküm başka bir bükümün/bacağın üstünden geçiyor (üst üste binmeye izin yok)' });
        }
        cand.push({ path, issues, ev, tmin, sig: sh.sig });
      }
    }
  }
  result.tried = cand.length;
  for (const c of cand) {
    const key = c.issues[0]?.kind ?? 'ok';
    result.summary[key] = (result.summary[key] ?? 0) + 1;
  }
  const feasible = cand.filter((c) => c.issues.length === 0 && c.ev?.feasible);
  if (feasible.length) {
    feasible.sort((a, b) => b.ev.score - a.ev.score);
    result.feasible = true;
    result.best = feasible[0];
  } else if (cand.length) {
    const weight = { occupied: 3, self: 3, '3d': 2, stack: 2, types: 2, terminal: 1 };
    cand.sort((a, b) => {
      const wa = a.issues.reduce((s, i) => s + weight[i.kind], 0);
      const wb = b.issues.reduce((s, i) => s + weight[i.kind], 0);
      return wa - wb || b.tmin - a.tmin;
    });
    result.best = cand[0];
  } else {
    result.message = 'Bu noktadan izin verilen şekillerin hiçbiri kovana sığmıyor.';
  }
  return result;
}
