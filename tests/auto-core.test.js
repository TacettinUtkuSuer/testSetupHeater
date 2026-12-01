import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTO_DEFAULTS, AUTO_REASONS, validateAuto, usableRadii, buildGrids, gridPoints, centerRadius,
  searchCombo, searchAll, checkLayout, analyze3D,
} from '../js/auto-core.js';

const P = (over = {}) => ({ ...structuredClone({ ...AUTO_DEFAULTS }), effort: 1, ...over });

test('R/d altındaki kalıplar kullanılmaz, uyarı verilir', () => {
  const p = P();
  const { ok, dropped } = usableRadii(p);
  assert.deepEqual(ok, [14, 16, 18, 20, 25]);
  assert.deepEqual(dropped.map((x) => x.R), [12]);
  const v = validateAuto(p);
  assert.equal(v.ok, true);
  assert.match(v.warnings.R, /R12/);
});

test('doğrulama: m 3’ün katı, tek N uyarısı, kullanılabilir R yoksa hata', () => {
  assert.ok(validateAuto(P({ m: [4] })).errors.m);
  assert.ok(validateAuto(P({ N: [3] })).warnings.N);
  assert.ok(validateAuto(P({ R: [5] })).errors.R);
  assert.ok(validateAuto(P({ Dk: 5 })).errors.Dk);
});

test('ızgara noktaları kovana sığar ve büküm kenarları tam 2R', () => {
  const p = P();
  const rc = centerRadius(p);
  const grids = buildGrids(p);
  assert.ok(grids.length > 0);
  for (const g of grids) {
    assert.ok(g.pitch >= p.d + p.gmin - 1e-9);
    for (const pt of g.pts) assert.ok(Math.hypot(pt.x, pt.y) <= rc + 1e-6);
    g.adj.forEach((list, i) => {
      for (const e of list) {
        const dd = Math.hypot(g.pts[i].x - g.pts[e.to].x, g.pts[i].y - g.pts[e.to].y);
        assert.ok(Math.abs(dd - 2 * e.R) < 1e-6);
      }
    });
  }
  // altıgen, merkezde nokta: 0 merkezli halka
  const pts = gridPoints('hex', 10, 0, 10);
  assert.equal(pts.length, 7);
});

test('bulunan yerleşimler geçerli: sığma, çakışma, 2R bükümler, 3B girişim yok', () => {
  const p = P({ m: [3, 6, 9], N: [2, 4] });
  const res = searchAll(p);
  assert.ok(res.passed.length >= 4);
  for (const r of res.all) {
    if (!r.layout) continue;
    assert.deepEqual(checkLayout(p, r.layout), []);
    assert.equal(r.layout.terminals.length, 2 * r.m);
    if (r.ok) {
      assert.equal(r.layout.viol, 0);
      assert.ok(r.sUc >= p.sKaynak);
    }
  }
  // Fazlar dengeli: her faza m/3 eleman
  for (const r of res.passed) {
    const count = [1, 2, 3].map((ph) => r.layout.elements.filter((e) => e.phase === ph).length);
    assert.deepEqual(count, [r.m / 3, r.m / 3, r.m / 3]);
  }
});

test('3 eleman × U (N=2): s_uç = en büyük 2R', () => {
  const p = P({ m: [3], N: [2] });
  const r = searchCombo(p, buildGrids(p), 3, 2);
  assert.equal(r.ok, true);
  assert.ok(Math.abs(r.sUc - 50) < 1e-6);
});

test('3B: flanş tarafı büküm terminalin üstünden geçemez', () => {
  // 4 nokta düz çizgide: 0-1-2-3, adım 10. Eleman yolu 1→0→… değil; doğrudan elle grid kur.
  const pts = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 0 }, { x: 30, y: 0 }, { x: 15, y: 0.5 }];
  const grid = { pts, adj: pts.map(() => []) };
  const Rof = () => 5;
  // Eleman A: 0-1-3-2 (flanş bükümü 1-3, 2 numaralı bacağın üstünden geçer ve 2 terminal)
  const bad = analyze3D(grid, [[0, 1, 3, 2]], 9.5, Rof);
  assert.ok(bad.viol > 0);
  // Eleman B: 0-1-2-3 → flanş bükümü 1-2, terminaller 0 ve 3, girişim yok
  const ok = analyze3D(grid, [[0, 1, 2, 3]], 9.5, Rof);
  assert.equal(ok.viol, 0);
});

test('3B: karşılıklı üstten geçen iki büküm döngü oluşturur', () => {
  // İki büküm birbirinin bacağının üstünden geçiyor: a(0-2) 1'i, b(1-3) 2'yi örter
  const pts = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 0 }, { x: 30, y: 0 }];
  const grid = { pts, adj: pts.map(() => []) };
  const z = analyze3D(grid, [[0, 2], [1, 3]], 9.5, () => 10);
  assert.ok(z.viol > 0);
  // Biri diğerini örtüyor ama tersi yok: kat ile çözülür
  const pts2 = [{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 15, y: 0 }, { x: 15, y: 20 }];
  const g2 = { pts: pts2, adj: pts2.map(() => []) };
  const z2 = analyze3D(g2, [[0, 1], [2, 3]], 9.5, () => 10, true);
  assert.equal(z2.viol, 0);
  assert.equal(z2.level[0], 1); // 0-1 bükümü üstte
  assert.equal(z2.level[1], 0);
  assert.ok(Math.abs(z2.height[0] - (10 + 9.5)) < 1e-9);
});

test('imkânsız istek: yetersiz nokta ya da yakın terminal olarak raporlanır', () => {
  const p = P({ m: [60], N: [4] });
  const r = searchCombo(p, buildGrids(p), 60, 4);
  assert.equal(r.ok, false);
  assert.equal(r.reason, AUTO_REASONS.POINTS);
  const p2 = P({ m: [3], N: [2], sKaynak: 200 });
  const r2 = searchCombo(p2, buildGrids(p2), 3, 2);
  assert.equal(r2.ok, false);
  assert.ok(r2.reasons.includes(AUTO_REASONS.WELD));
});

test('aynı tohum aynı sonucu verir', () => {
  const p = P({ m: [6], N: [4] });
  const a = searchCombo(p, buildGrids(p), 6, 4);
  const b = searchCombo(p, buildGrids(p), 6, 4);
  assert.equal(a.sUc, b.sUc);
  assert.deepEqual(a.layout.legs, b.layout.legs);
});
