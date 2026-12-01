// Web Worker: tek ızgarada simetrik yerleşim optimizasyonu (arayüz donmasın diye).
import { buildSymGrid, optimizeSym, describeSym } from './sym-core.js';

const grids = new Map();
let paramsKey = null;

self.onmessage = (e) => {
  const { job, params, spec, iters, seed, init, T0 } = e.data;
  try {
    const pk = JSON.stringify(params);
    if (pk !== paramsKey) { grids.clear(); paramsKey = pk; }
    let grid = grids.get(spec.key);
    if (!grid) { grid = buildSymGrid(params, spec); grids.set(spec.key, grid); }
    const r = optimizeSym(params, grid, { iters, seed, init, T0 });
    const layout = r.ev.feasible ? describeSym(params, grid, r.tpl) : null;
    const byCount = r.byCount.map((x) => ({ tpl: x.tpl, ev: x.ev, layout: describeSym(params, grid, x.tpl) }));
    self.postMessage({ job, key: spec.key, tpl: r.tpl, ev: r.ev, layout, byCount });
  } catch (err) {
    self.postMessage({ job, key: spec.key, error: String(err?.message ?? err) });
  }
};
