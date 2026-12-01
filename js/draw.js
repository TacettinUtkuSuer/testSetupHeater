// SVG üstten görünüş. Saf fonksiyon: geometri → bağımsız SVG metni
// (renkler satır içi; dışa aktarılan dosya CSS'siz de doğru görünür).
import { fmt } from './core.js';

export const PHASE_COLORS = { 1: '#c2410c', 2: '#1d4ed8', 3: '#15803d' };
const INK = '#1f2328';
const MUTED = '#6b7280';
const PAPER = '#ffffff';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const n = (v) => Number(v.toFixed(3));

/** Matematik ekseni (y yukarı) → SVG (y aşağı). */
const P = (x, y) => `${n(x)} ${n(-y)}`;

function arc(r, a0, a1) {
  const large = Math.abs(a1 - a0) > Math.PI ? 1 : 0;
  // y ters çevrildiği için artan açı SVG'de saat yönünün tersi → sweep 0
  return `M ${P(r * Math.cos(a0), r * Math.sin(a0))} A ${n(r)} ${n(r)} 0 ${large} 0 ${P(r * Math.cos(a1), r * Math.sin(a1))}`;
}

/**
 * @param {object} g   core.layout() sonucu
 * @param {object} p   parametreler (Dk, d, gw)
 * @param {object} [o] { title }
 * @returns {string} SVG
 */
export function renderSvg(g, p, o = {}) {
  const Rk = p.Dk / 2;
  const rp = g.Dp / 2;
  const u = p.Dk / 120;                    // ölçek: yazı/çizgi kalınlıkları kovanla orantılı
  const pad = 14 * u;
  const legendH = 16 * u;
  const half = Rk + pad;
  const vb = [-half, -half - legendH, 2 * half, 2 * half + legendH + 6 * u];
  const fs = 3.6 * u;
  const sw = 0.35 * u;
  const out = [];

  out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb.map(n).join(' ')}" font-family="Segoe UI, Roboto, Helvetica, Arial, sans-serif" role="img" aria-label="${esc(o.title ?? 'Üstten görünüş')}">`);
  out.push(`<title>${esc(o.title ?? 'Üstten görünüş')}</title>`);
  out.push(`<defs><marker id="arr" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="${INK}"/></marker></defs>`);
  out.push(`<rect x="${n(vb[0])}" y="${n(vb[1])}" width="${n(vb[2])}" height="${n(vb[3])}" fill="${PAPER}"/>`);

  // Başlık / lejant
  const ly = -half - legendH + 6 * u;
  out.push(`<text x="${n(-half + 2 * u)}" y="${n(ly)}" font-size="${n(fs)}" fill="${INK}" font-weight="600">${esc(o.title ?? '')}</text>`);
  let lx = -half + 2 * u;
  const ly2 = ly + 6 * u;
  for (const ph of [1, 2, 3]) {
    out.push(`<circle cx="${n(lx + 1.5 * u)}" cy="${n(ly2 - 1.2 * u)}" r="${n(1.5 * u)}" fill="${PHASE_COLORS[ph]}"/>`);
    out.push(`<text x="${n(lx + 4 * u)}" y="${n(ly2)}" font-size="${n(fs * 0.9)}" fill="${INK}">L${ph}</text>`);
    lx += 13 * u;
  }
  out.push(`<line x1="${n(lx)}" y1="${n(ly2 - 1.2 * u)}" x2="${n(lx + 7 * u)}" y2="${n(ly2 - 1.2 * u)}" stroke="${INK}" stroke-width="${n(sw * 1.5)}" stroke-dasharray="${n(1.4 * u)} ${n(1 * u)}"/>`);
  out.push(`<text x="${n(lx + 9 * u)}" y="${n(ly2)}" font-size="${n(fs * 0.9)}" fill="${INK}">U büküm (karşı uç)</text>`);
  lx += 46 * u;
  out.push(`<line x1="${n(lx)}" y1="${n(ly2 - 1.2 * u)}" x2="${n(lx + 7 * u)}" y2="${n(ly2 - 1.2 * u)}" stroke="${INK}" stroke-width="${n(sw * 1.5)}"/>`);
  out.push(`<text x="${n(lx + 9 * u)}" y="${n(ly2)}" font-size="${n(fs * 0.9)}" fill="${INK}">U büküm (flanş ucu)</text>`);

  // Kovan, D_p,max ve D_p daireleri
  out.push(`<circle cx="0" cy="0" r="${n(Rk)}" fill="#f6f7f9" stroke="${INK}" stroke-width="${n(sw * 2)}"/>`);
  out.push(`<line x1="${n(-1.5 * u)}" y1="0" x2="${n(1.5 * u)}" y2="0" stroke="${MUTED}" stroke-width="${n(sw)}"/><line x1="0" y1="${n(-1.5 * u)}" x2="0" y2="${n(1.5 * u)}" stroke="${MUTED}" stroke-width="${n(sw)}"/>`);
  out.push(`<circle cx="0" cy="0" r="${n(rp)}" fill="none" stroke="${MUTED}" stroke-width="${n(sw)}" stroke-dasharray="${n(2 * u)} ${n(1.5 * u)}"/>`);
  out.push(`<text x="0" y="${n(-Rk - 2 * u)}" font-size="${n(fs)}" fill="${INK}" text-anchor="middle">Kovan Ø${fmt(p.Dk)}</text>`);
  out.push(`<text x="0" y="${n(fs * 2.2)}" font-size="${n(fs * 0.85)}" fill="${MUTED}" text-anchor="middle">D_p Ø${fmt(g.Dp)}</text>`);

  // U bükümler: k çift → karşı uçta (kesikli), k tek → flanş ucunda (düz)
  for (let i = 0; i < g.legs.length - 1; i++) {
    const a = g.legs[i];
    const b = g.legs[i + 1];
    if (a.element !== b.element) continue;
    const far = a.index % 2 === 0;
    out.push(`<path d="${arc(rp, a.phi, b.phi)}" fill="none" stroke="${PHASE_COLORS[a.phase]}" stroke-width="${n(sw * (far ? 2 : 2.6))}" ${far ? `stroke-dasharray="${n(1.4 * u)} ${n(1 * u)}"` : ''} stroke-linecap="round"/>`);
  }

  // Bacaklar
  const rd = g.d / 2;
  for (const l of g.legs) {
    const c = PHASE_COLORS[l.phase];
    if (l.terminal) {
      out.push(`<circle cx="${n(l.x)}" cy="${n(-l.y)}" r="${n(rd)}" fill="${c}" stroke="${INK}" stroke-width="${n(sw)}"/>`);
    } else {
      out.push(`<circle cx="${n(l.x)}" cy="${n(-l.y)}" r="${n(rd)}" fill="${c}" fill-opacity="0.22" stroke="${c}" stroke-opacity="0.6" stroke-width="${n(sw)}"/>`);
    }
  }

  // Eleman etiketleri (faz), D_p dairesinin içinde (duvarla çakışmasın)
  for (let j = 0; j < g.m; j++) {
    const legs = g.legs.filter((l) => l.element === j);
    const mid = (legs[0].phi + legs.at(-1).phi) / 2;
    const rr = Math.max(rp - rd - 6 * u, rp * 0.45);
    out.push(`<text x="${n(rr * Math.cos(mid))}" y="${n(-rr * Math.sin(mid) + fs * 0.35)}" font-size="${n(fs)}" font-weight="600" fill="${PHASE_COLORS[legs[0].phase]}" text-anchor="middle">L${legs[0].phase}·E${j + 1}</text>`);
  }

  // En yakın iki terminal: ölçü çizgisi (bacak merkezleri), değer dışa doğru
  if (g.pair) {
    const [a, b] = g.pair;
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const len = Math.hypot(mx, my) || 1;
    const ox = (mx / len) * (rd + 2 * u);
    const oy = (my / len) * (rd + 2 * u);
    // Ölçü çizgisi bacakların merkezlerinden dışa ötelenir, uzatma çizgileriyle bağlanır
    out.push(`<g stroke="${INK}" stroke-width="${n(sw)}">`);
    out.push(`<line x1="${n(a.x)}" y1="${n(-a.y)}" x2="${n(a.x + ox * 1.15)}" y2="${n(-(a.y + oy * 1.15))}"/>`);
    out.push(`<line x1="${n(b.x)}" y1="${n(-b.y)}" x2="${n(b.x + ox * 1.15)}" y2="${n(-(b.y + oy * 1.15))}"/>`);
    out.push(`<line x1="${n(a.x + ox)}" y1="${n(-(a.y + oy))}" x2="${n(b.x + ox)}" y2="${n(-(b.y + oy))}" marker-start="url(#arr)" marker-end="url(#arr)"/>`);
    out.push('</g>');
    const tx = mx + ox * 1.9;
    const ty = my + oy * 1.9;
    const label = `s_uç = ${fmt(g.sUc, 1)}`;
    const w = label.length * fs * 0.55;
    out.push(`<rect x="${n(tx - w / 2 - u)}" y="${n(-ty - fs * 0.95)}" width="${n(w + 2 * u)}" height="${n(fs * 1.35)}" rx="${n(u)}" fill="${PAPER}" fill-opacity="0.9"/>`);
    out.push(`<text x="${n(tx)}" y="${n(-ty)}" font-size="${n(fs)}" font-weight="600" fill="${INK}" text-anchor="middle">${esc(label)}</text>`);
  }

  out.push('</svg>');
  return out.join('\n');
}
