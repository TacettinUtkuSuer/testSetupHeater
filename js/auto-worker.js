// Web Worker: tek (m, N) kombinasyonunu arka planda arar, arayüz donmaz.
import { buildGrids, searchCombo } from './auto-core.js';

let cache = { key: null, grids: null };

self.onmessage = (e) => {
  const { id, params, m, N } = e.data;
  try {
    const key = JSON.stringify(params);
    if (cache.key !== key) cache = { key, grids: buildGrids(params) };
    const result = searchCombo(params, cache.grids, m, N);
    self.postMessage({ id, result });
  } catch (err) {
    self.postMessage({ id, error: String(err?.message ?? err) });
  }
};
