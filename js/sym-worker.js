// Web Worker: tek ızgarada bir arama işi (tavlama, LNS, kesin çözücü, yeni başlangıç).
import { buildSymGrid, describeSym } from './sym-core.js';
import { runJob } from './sym-search.js';

const grids = new Map();
let paramsKey = null;

self.onmessage = (e) => {
  const { job, params, spec } = e.data;
  try {
    const pk = JSON.stringify(params);
    if (pk !== paramsKey) { grids.clear(); paramsKey = pk; }
    let grid = grids.get(spec.key);
    if (!grid) { grid = buildSymGrid(params, spec); grids.set(spec.key, grid); }
    const r = runJob(params, grid, e.data);
    const layout = r.ev.feasible ? describeSym(params, grid, r.tpl) : null;
    const byCount = (r.byCount ?? []).map((x) => ({ tpl: x.tpl, ev: x.ev, layout: describeSym(params, grid, x.tpl) }));
    self.postMessage({ job, kind: e.data.kind, key: spec.key, tpl: r.tpl, ev: r.ev, layout, byCount, optimal: r.optimal ?? false });
  } catch (err) {
    self.postMessage({ job, key: spec.key, error: String(err?.message ?? err) });
  }
};
