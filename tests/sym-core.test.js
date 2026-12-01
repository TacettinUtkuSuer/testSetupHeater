import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SYM_DEFAULTS, validateSym, symGridSpecs, buildSymGrid, optimizeSym, describeSym, evaluateSym, searchSym, typeSig,
} from '../js/sym-core.js';
import { checkLayout, centerRadius } from '../js/auto-core.js';

const P = (over = {}) => ({ ...structuredClone({ ...SYM_DEFAULTS }), ...over });
const near = (a, b) => Math.abs(a - b) < 1e-6;

test('doğrulama: büküm sayısı tek, tip sayısı 1–10, R/d düşükse uyarı', () => {
  assert.ok(validateSym(P({ bends: 2 })).errors.bends);
  assert.ok(validateSym(P({ bends: 0 })).errors.bends);
  assert.ok(validateSym(P({ types: 0 })).errors.types);
  assert.ok(validateSym(P({ Rmin: 0 })).errors.Rmin);
  assert.ok(validateSym(P({ Rmin: 80 })).errors.Rmin);
  assert.ok(validateSym(P({ Rmin: 10 })).warnings.Rmin);
  assert.equal(validateSym(P()).ok, true);
});

test('bükümler min yarıçapın altına inmez', () => {
  const p = P();
  for (const spec of symGridSpecs(p)) {
    const g = buildSymGrid(p, spec);
    for (const list of g.adj) for (const e of list) assert.ok(e.R >= p.Rmin - 1e-9);
  }
});

test('tip imzası döndürme, ayna ve ters çevirmeden bağımsız', () => {
  const pts = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 20, y: 10 },
    { x: 0, y: 0 }, { x: 0, y: 10 }, { x: -10, y: 10 }, { x: -10, y: 20 }];
  const g = { pts };
  // 0-1-2-3: sağ, yukarı, sağ (Z) · 4-5-6-7: 90° döndürülmüş aynı şekil
  assert.equal(typeSig(g, [0, 1, 2, 3]), typeSig(g, [4, 5, 6, 7]));
  assert.equal(typeSig(g, [0, 1, 2, 3]), typeSig(g, [3, 2, 1, 0]));
  const other = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]; // U/kare
  assert.notEqual(typeSig(g, [0, 1, 2, 3]), typeSig({ pts: other }, [0, 1, 2, 3]));
});

test('ızgaralar 120° simetrik: döndürme eşlemesi kendi içine kapanır', () => {
  const p = P();
  for (const spec of symGridSpecs(p)) {
    const g = buildSymGrid(p, spec);
    assert.ok(g.pts.every((q) => Math.hypot(q.x, q.y) <= centerRadius(p) + 1e-6));
    g.pts.forEach((q, i) => {
      const j = g.rot[1][i];
      assert.notEqual(j, undefined);
      assert.equal(g.rot[1][g.rot[1][j]], i); // 3 dönme = kendisi
      const c = Math.cos((2 * Math.PI) / 3);
      const s = Math.sin((2 * Math.PI) / 3);
      assert.ok(near(g.pts[j].x, q.x * c - q.y * s) && near(g.pts[j].y, q.x * s + q.y * c));
    });
  }
});

function solve(over, iters = 3000) {
  const p = P(over);
  const res = searchSym(p, { quick: 300, deep: iters, keep: 3 });
  return { p, best: res[0] };
}

test('bulunan yerleşim geçerli ve fazlar 120° simetrik', () => {
  const { p, best } = solve({});
  const L = best.layout;
  assert.ok(L, 'uygun yerleşim bulunmalı');
  assert.equal(L.m % 3, 0);
  assert.ok(L.m >= 6);
  assert.deepEqual(checkLayout({ ...p, R: L.usedR, kmin: 0 }, { ...L, N: p.bends + 1 }), []);
  assert.ok(L.types <= p.types);
  assert.ok(L.sUc >= p.sKaynak - 1e-9);
  assert.equal(L.viol, 0);
  // L2 bacakları = L1 bacaklarının 120° dönmüşü
  const k = L.m / 3;
  const c = Math.cos((2 * Math.PI) / 3);
  const s = Math.sin((2 * Math.PI) / 3);
  for (const l of L.legs.filter((x) => x.phase === 1)) {
    const twin = L.legs.find((x) => x.element === l.element + k && x.index === l.index);
    assert.equal(twin.phase, 2);
    assert.ok(near(twin.x, l.x * c - l.y * s) && near(twin.y, l.x * s + l.y * c));
  }
});

test('tip sınırı 1: bütün rezistanslar aynı tip', () => {
  const { best } = solve({ types: 1 });
  assert.ok(best.layout);
  assert.equal(best.layout.types, 1);
  assert.equal(new Set(best.layout.elements.map((e) => e.type)).size, 1);
});

test('"hiç olmasın" seçeneğinde üst üste binen büküm yok', () => {
  const { best } = solve({ stack: 'none', bends: 1 });
  assert.ok(best.layout);
  assert.equal(best.layout.conf, 0);
  assert.equal(best.layout.levelsFar, 1);
  assert.equal(best.layout.levelsFlange, 1);
});

test('rezistans sayısı puanda baskın; her sayı için ayrı en iyi tutulur', () => {
  const p = P({ bends: 1 });
  const spec = symGridSpecs(p).find((s) => s.center === 'tri' && Math.abs(s.pitch - 16.5) < 1e-6);
  const g = buildSymGrid(p, spec);
  const r = optimizeSym(p, g, { iters: 3000, seed: 3 });
  assert.ok(r.byCount.length >= 2);
  const counts = r.byCount.map((x) => x.ev.count);
  assert.deepEqual(counts, [...counts].sort((a, b) => b - a));
  for (const x of r.byCount) assert.equal(x.ev.feasible, true);
  assert.ok(r.byCount[0].ev.score > r.byCount.at(-1).ev.score);
});

test('optimizasyonu sürdürmek sonucu kötüleştirmez ve tekrarlanabilir', () => {
  const p = P();
  const spec = symGridSpecs(p)[0];
  const g = buildSymGrid(p, spec);
  const a = optimizeSym(p, g, { iters: 1500, seed: 5 });
  const b = optimizeSym(p, g, { iters: 1500, seed: 5 });
  assert.equal(a.ev.score, b.ev.score);
  const cont = optimizeSym(p, g, { iters: 1500, seed: 6, init: a.tpl, T0: 50 });
  assert.ok(cont.ev.score >= a.ev.score - 1e-9 || !a.ev.feasible);
  const L = describeSym(p, g, cont.tpl);
  assert.equal(L.score, evaluateSym(p, g, cont.tpl).score);
});

test('imkânsız istek: uygun yerleşim yok', () => {
  const { best } = solve({ sKaynak: 500 }, 500);
  assert.equal(best.layout, null);
});
