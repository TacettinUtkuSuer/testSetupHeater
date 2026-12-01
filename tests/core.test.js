import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULTS, REASONS, scan, validate, layout, dpGrid, dpMax, evaluateCombo, parseList,
} from '../js/core.js';

const P = () => structuredClone({ ...DEFAULTS });

// İsterler dokümanındaki referans tablo (m, N, R, s_uç, R/d).
// D_p notu: N=2'de s_uç her uygun D_p için tam 2R'dir (aynı elemanın iki ucu),
// yani D_p seçimi tamamen eşitlik kuralına kalır. Referans tablodaki D_p değerleri
// (101.5, 81, 103, 67, 64) float gürültüsüyle seçilmiş görünüyor. Burada s_uç
// 1e-6 mm toleransla karşılaştırılıp ilk (en küçük) D_p tutuluyor → D_p = 4R
// (6 bacak eşit aralıklı).
const REFERENCE = [
  { m: 3, N: 2, R: 25, Dp: 100, sUc: 50.0, rd: 2.94 },
  { m: 3, N: 2, R: 20, Dp: 80, sUc: 40.0, rd: 2.35 },
  { m: 3, N: 2, R: 18, Dp: 72, sUc: 36.0, rd: 2.12 },
  { m: 3, N: 2, R: 16, Dp: 64, sUc: 32.0, rd: 1.88 },
  { m: 3, N: 2, R: 14, Dp: 56, sUc: 28.0, rd: 1.65 },
];

test('varsayılan girdiler referans tabloyu birebir üretir', () => {
  const { passed } = scan(P());
  assert.equal(passed.length, REFERENCE.length);
  passed.forEach((c, i) => {
    const ref = REFERENCE[i];
    assert.equal(c.m, ref.m);
    assert.equal(c.N, ref.N);
    assert.equal(c.R, ref.R);
    assert.ok(Math.abs(c.sUc - ref.sUc) <= 0.1, `s_uç ${c.sUc} ≠ ${ref.sUc}`);
    assert.ok(Math.abs(c.rd - ref.rd) <= 0.005, `R/d ${c.rd} ≠ ${ref.rd}`);
    assert.ok(Math.abs(c.Dp - ref.Dp) <= 0.1, `D_p ${c.Dp} ≠ ${ref.Dp}`);
  });
});

test('referans tablodaki D_p değerleri de kısıtları geçer ve aynı s_uç verir', () => {
  const ref = [[25, 101.5], [20, 81], [18, 103], [16, 67], [14, 64]];
  for (const [R, Dp] of ref) {
    assert.ok(dpGrid(P(), R).includes(Dp), `${Dp} ızgarada değil`);
    const g = layout(3, 2, R, Dp, DEFAULTS.d);
    assert.ok(g.thetaAra >= g.theta);
    assert.ok(Math.abs(g.sUc - 2 * R) < 1e-9);
  }
});

test('R=12 R/d kısıtına takılır (12/8.5 < 1.5)', () => {
  const c = evaluateCombo(P(), 3, 2, 12);
  assert.equal(c.ok, false);
  assert.equal(c.reason, REASONS.RD);
});

test('tarama ızgarası 2R+1’den 0.5 adımla D_p,max’a kadar', () => {
  const g = dpGrid(P(), 25);
  assert.equal(g[0], 51);
  assert.equal(g[1], 51.5);
  assert.ok(g.at(-1) <= dpMax(P()));
  assert.ok(g.at(-1) + 0.5 > dpMax(P()));
  assert.equal(dpMax(P()), 107.5);
});

test('tek N uyarı verir, hesap çalışır, tek N adayları elenir', () => {
  const p = { ...P(), N: [2, 3] };
  const v = validate(p);
  assert.equal(v.ok, true);
  assert.ok(v.warnings.N);
  const { all } = scan(p);
  const odd = all.filter((c) => c.N === 3);
  assert.ok(odd.length > 0);
  assert.ok(odd.every((c) => !c.ok && c.reasons.includes(REASONS.ODD)));
});

test('aday yok durumunda en çok eleyen kısıt raporlanır', () => {
  const p = { ...P(), sKaynak: 1000 };
  const r = scan(p);
  assert.equal(r.passed.length, 0);
  assert.deepEqual(r.topReason, { reason: REASONS.CLOSE, count: 25 });
  assert.equal(r.rejectCounts[REASONS.WELD], 5);
  assert.equal(r.rejectCounts[REASONS.RD], 6);
});

test('doğrulama: geçersiz girdiler hata verir', () => {
  assert.ok(validate({ ...P(), m: [4] }).errors.m);
  assert.ok(validate({ ...P(), d: 0 }).errors.d);
  assert.ok(validate({ ...P(), Dk: 10 }).errors.Dk);
  assert.ok(validate({ ...P(), step: 0 }).errors.step);
  assert.ok(validate({ ...P(), R: [NaN] }).errors.R);
  assert.equal(validate(P()).ok, true);
});

test('parseList virgül, boşluk ve ondalık virgülü anlar', () => {
  assert.deepEqual(parseList('12, 14,16 18'), [12, 14, 16, 18]);
  assert.deepEqual(parseList('2;4'), [2, 4]);
  assert.ok(Number.isNaN(parseList('a')[0]));
});

test('faz ataması eleman j → (j mod 3)+1, terminal sayısı 2m', () => {
  const g = layout(6, 2, 10, 90, 8.5);
  assert.equal(g.terminals.length, 12);
  assert.deepEqual([...new Set(g.legs.map((l) => `${l.element}:${l.phase}`))],
    ['0:1', '1:2', '2:3', '3:1', '4:2', '5:3']);
});

test('varsayılan tarama 1 saniyenin altında', () => {
  const t = performance.now();
  scan(P());
  assert.ok(performance.now() - t < 1000);
});
