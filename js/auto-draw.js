// Otomatik yerleşim için SVG üstten görünüş (flanş tarafından bakış).
// Saf fonksiyon: düzen → bağımsız SVG metni (renkler satır içi).
import { fmt } from './core.js';
import { PHASE_COLORS } from './draw.js';

const INK = '#1f2328';
const MUTED = '#6b7280';
const PAPER = '#ffffff';
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const n = (v) => Number(v.toFixed(3));

/**
 * @param {object} L    auto-core describe() çıktısı
 * @param {object} p    parametreler
 * @param {object} o    { side: 'flange' | 'far', title }
 */
export function renderAutoSvg(L, p, o = {}) {
  const side = o.side === 'far' ? 'far' : 'flange';
  const Rk = p.Dk / 2;
  const u = p.Dk / 120;
  const pad = 8 * u;
  const legendH = 18 * u;
  const half = Rk + pad;
  const vb = [-half, -half - legendH, 2 * half, 2 * half + legendH + 2 * u];
  const fs = 3.4 * u;
  const sw = 0.35 * u;
  const rd = p.d / 2;
  const out = [];
  const title = o.title ?? '';

  out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb.map(n).join(' ')}" font-family="Segoe UI, Roboto, Helvetica, Arial, sans-serif" role="img" aria-label="${esc(title)}">`);
  out.push(`<title>${esc(title)}</title>`);
  out.push(`<defs><marker id="arr" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="${INK}"/></marker></defs>`);
  out.push(`<rect x="${n(vb[0])}" y="${n(vb[1])}" width="${n(vb[2])}" height="${n(vb[3])}" fill="${PAPER}"/>`);

  // Başlık ve lejant
  const ly = -half - legendH + 5 * u;
  out.push(`<text x="${n(-half + 2 * u)}" y="${n(ly)}" font-size="${n(fs)}" font-weight="600" fill="${INK}">${esc(title)}</text>`);
  const ly2 = ly + 5.5 * u;
  const sideText = side === 'flange'
    ? 'Flanş ucu: dolu daire = dışarı çıkan terminal, kalın çizgi = flanş tarafı büküm'
    : 'Karşı uç: kalın çizgi = karşı uç büküm (K = kat, 1 en kısa)';
  out.push(`<text x="${n(-half + 2 * u)}" y="${n(ly2)}" font-size="${n(fs * 0.85)}" fill="${MUTED}">${esc(sideText)} · flanş tarafından bakış</text>`);
  let lx = -half + 2 * u;
  const ly3 = ly2 + 5.5 * u;
  for (const ph of [1, 2, 3]) {
    out.push(`<circle cx="${n(lx + 1.5 * u)}" cy="${n(ly3 - 1.2 * u)}" r="${n(1.5 * u)}" fill="${PHASE_COLORS[ph]}"/>`);
    out.push(`<text x="${n(lx + 4 * u)}" y="${n(ly3)}" font-size="${n(fs * 0.9)}" fill="${INK}">L${ph}</text>`);
    lx += 12 * u;
  }
  out.push(`<line x1="${n(lx)}" y1="${n(ly3 - 1.2 * u)}" x2="${n(lx + 7 * u)}" y2="${n(ly3 - 1.2 * u)}" stroke="${MUTED}" stroke-width="${n(sw)}" stroke-dasharray="${n(1.2 * u)} ${n(0.9 * u)}"/>`);
  out.push(`<text x="${n(lx + 9 * u)}" y="${n(ly3)}" font-size="${n(fs * 0.9)}" fill="${INK}">diğer uçtaki büküm</text>`);

  // Kovan
  out.push(`<circle cx="0" cy="0" r="${n(Rk)}" fill="#f6f7f9" stroke="${INK}" stroke-width="${n(sw * 2)}"/>`);
  out.push(`<circle cx="0" cy="0" r="${n(Rk - p.gw)}" fill="none" stroke="${MUTED}" stroke-width="${n(sw * 0.7)}" stroke-dasharray="${n(0.8 * u)} ${n(0.8 * u)}"/>`);
  out.push(`<line x1="${n(-1.5 * u)}" y1="0" x2="${n(1.5 * u)}" y2="0" stroke="${MUTED}" stroke-width="${n(sw)}"/><line x1="0" y1="${n(-1.5 * u)}" x2="0" y2="${n(1.5 * u)}" stroke="${MUTED}" stroke-width="${n(sw)}"/>`);
  out.push(`<text x="${n(Rk * 0.71 + 1 * u)}" y="${n(-Rk * 0.71 - 1 * u)}" font-size="${n(fs)}" fill="${INK}">Ø${fmt(p.Dk)}</text>`);

  // Diğer uçtaki bükümler: soluk kesikli
  for (const b of L.bends.filter((x) => x.side !== side)) {
    out.push(`<line x1="${n(b.x1)}" y1="${n(-b.y1)}" x2="${n(b.x2)}" y2="${n(-b.y2)}" stroke="${PHASE_COLORS[b.phase]}" stroke-opacity="0.45" stroke-width="${n(sw * 1.2)}" stroke-dasharray="${n(1.2 * u)} ${n(0.9 * u)}"/>`);
  }

  // Bu uçtaki bükümler: alçaktan yükseğe (üstteki en son çizilir)
  const mine = L.bends.filter((x) => x.side === side).sort((a, b) => a.level - b.level);
  const multi = mine.some((b) => b.level > 0);
  for (const b of mine) {
    const c = PHASE_COLORS[b.phase];
    out.push(`<line x1="${n(b.x1)}" y1="${n(-b.y1)}" x2="${n(b.x2)}" y2="${n(-b.y2)}" stroke="${PAPER}" stroke-width="${n(p.d * 0.55 + sw * 3)}" stroke-linecap="round"/>`);
    out.push(`<line x1="${n(b.x1)}" y1="${n(-b.y1)}" x2="${n(b.x2)}" y2="${n(-b.y2)}" stroke="${c}" stroke-opacity="0.85" stroke-width="${n(p.d * 0.55)}" stroke-linecap="round"/>`);
  }

  // Bacaklar
  for (const l of L.legs) {
    const c = PHASE_COLORS[l.phase];
    if (side === 'flange' && l.terminal) {
      out.push(`<circle cx="${n(l.x)}" cy="${n(-l.y)}" r="${n(rd)}" fill="${c}" stroke="${INK}" stroke-width="${n(sw)}"/>`);
      out.push(`<text x="${n(l.x)}" y="${n(-l.y + fs * 0.33)}" font-size="${n(fs * 0.85)}" font-weight="700" fill="#fff" text-anchor="middle">${l.element + 1}</text>`);
    } else {
      out.push(`<circle cx="${n(l.x)}" cy="${n(-l.y)}" r="${n(rd)}" fill="${PAPER}" stroke="${c}" stroke-width="${n(sw * 2)}"/>`);
    }
  }

  // Teşhis: denenen rezistans (3 kopya) kesikli; yeşil = sığıyor, kırmızı = sığmıyor
  if (o.ghost) {
    const gc = o.ghost.ok ? '#15803d' : '#b42318';
    for (const copy of o.ghost.copies) {
      out.push(`<polyline points="${copy.map((q) => `${n(q.x)},${n(-q.y)}`).join(' ')}" fill="none" stroke="${gc}" stroke-width="${n(sw * 3)}" stroke-dasharray="${n(1.5 * u)} ${n(1 * u)}"/>`);
      copy.forEach((q, i) => {
        const term = i === 0 || i === copy.length - 1;
        out.push(`<circle cx="${n(q.x)}" cy="${n(-q.y)}" r="${n(rd)}" fill="${gc}" fill-opacity="${term ? 0.35 : 0.12}" stroke="${gc}" stroke-width="${n(sw * 2)}" stroke-dasharray="${n(1.2 * u)} ${n(0.8 * u)}"/>`);
      });
    }
  }
  if (o.mark) {
    const m = o.mark;
    const k = 2.5 * u;
    out.push(`<g stroke="${INK}" stroke-width="${n(sw * 2)}"><line x1="${n(m.x - k)}" y1="${n(-m.y - k)}" x2="${n(m.x + k)}" y2="${n(-m.y + k)}"/><line x1="${n(m.x - k)}" y1="${n(-m.y + k)}" x2="${n(m.x + k)}" y2="${n(-m.y - k)}"/></g>`);
  }

  // Kat etiketleri (bacakların üstünde okunsun)
  if (multi) {
    for (const b of mine) {
      const mx = (b.x1 + b.x2) / 2;
      const my = (b.y1 + b.y2) / 2;
      const w = fs * 1.9;
      out.push(`<rect x="${n(mx - w / 2)}" y="${n(-my - fs * 0.75)}" width="${n(w)}" height="${n(fs * 1.15)}" rx="${n(0.6 * u)}" fill="${PAPER}" stroke="${PHASE_COLORS[b.phase]}" stroke-width="${n(sw * 0.8)}"/>`);
      out.push(`<text x="${n(mx)}" y="${n(-my + fs * 0.2)}" font-size="${n(fs * 0.75)}" font-weight="600" fill="${INK}" text-anchor="middle">K${b.level + 1}</text>`);
    }
  }

  // En yakın iki terminal: ölçü
  if (side === 'flange' && L.pair) {
    const [a, b] = L.pair;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    let nx = -dy / len;
    let ny = dx / len;
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    if (nx * mx + ny * my < 0) { nx = -nx; ny = -ny; } // dışa doğru
    const off = rd + 2.5 * u;
    out.push(`<g stroke="${INK}" stroke-width="${n(sw)}">`);
    out.push(`<line x1="${n(a.x)}" y1="${n(-a.y)}" x2="${n(a.x + nx * off * 1.2)}" y2="${n(-(a.y + ny * off * 1.2))}"/>`);
    out.push(`<line x1="${n(b.x)}" y1="${n(-b.y)}" x2="${n(b.x + nx * off * 1.2)}" y2="${n(-(b.y + ny * off * 1.2))}"/>`);
    out.push(`<line x1="${n(a.x + nx * off)}" y1="${n(-(a.y + ny * off))}" x2="${n(b.x + nx * off)}" y2="${n(-(b.y + ny * off))}" marker-start="url(#arr)" marker-end="url(#arr)"/>`);
    out.push('</g>');
    const tx = mx + nx * (off + 3.5 * u);
    const ty = my + ny * (off + 3.5 * u);
    const label = `s_uç = ${fmt(L.sUc, 1)}`;
    const w = label.length * fs * 0.55;
    out.push(`<rect x="${n(tx - w / 2 - u)}" y="${n(-ty - fs * 0.95)}" width="${n(w + 2 * u)}" height="${n(fs * 1.35)}" rx="${n(u)}" fill="${PAPER}" stroke="${INK}" stroke-width="${n(sw * 0.6)}"/>`);
    out.push(`<text x="${n(tx)}" y="${n(-ty)}" font-size="${n(fs)}" font-weight="600" fill="${INK}" text-anchor="middle">${esc(label)}</text>`);
  }

  out.push('</svg>');
  return out.join('\n');
}
