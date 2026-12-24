// The Earths. Each one is a theme for the page, a function that paints a
// 2:1 world map (plate carrée), and a few numbers that tell the shader how
// night looks in that style.
(() => {
const D = Math.PI / 180;

// ---------- geography ----------
function decode(topo) {
  const { scale: [sx, sy], translate: [tx, ty] } = topo.transform;
  const arcs = topo.arcs.map(a => { let x = 0, y = 0; return a.map(([dx, dy]) => [(x += dx) * sx + tx, (y += dy) * sy + ty]); });
  const ring = ids => { const out = []; for (const i of ids) { const a = i < 0 ? [...arcs[~i]].reverse() : arcs[i]; out.push(...(out.length ? a.slice(1) : a)); } return out; };
  const polys = g => (g.type === 'Polygon' ? [g.arcs] : g.type === 'MultiPolygon' ? g.arcs : []).map(p => p.map(ring));
  const build = g => {
    const fill = new Path2D(), line = new Path2D(); let best = null;
    for (const poly of polys(g)) poly.forEach((raw, n) => {
      // rings run straight across the 180th meridian, so unwrap them and draw a copy wherever they show
      let turn = 0; const r = raw.map(([x, y], i) => { if (i) { const d = x - raw[i - 1][0]; if (d > 180) turn -= 360; else if (d < -180) turn += 360; } return [x + turn, y]; });
      let area = 0, cx = 0, cy = 0, x0 = 999, x1 = -999;
      const shape = turn ? [...r, [r[r.length - 1][0], -90], [r[0][0], -90], r[0]] : r; // only Antarctica goes all the way round
      shape.forEach(([x, y], i) => {
        if (i) { const [px, py] = shape[i - 1], c = px * y - x * py; area += c; cx += (px + x) * c; cy += (py + y) * c; }
        x0 = Math.min(x0, x); x1 = Math.max(x1, x);
      });
      for (const o of [-360, 0, 360]) {
        if (x1 + o < -180 || x0 + o > 180) continue;
        shape.forEach(([x, y], i) => fill[i ? 'lineTo' : 'moveTo'](x + o + 180, 90 - y)); fill.closePath();
        r.forEach(([x, y], i) => line[i ? 'lineTo' : 'moveTo'](x + o + 180, 90 - y));
      }
      if (!n && area && (!best || Math.abs(area / 2) > best.area)) best = { area: Math.abs(area / 2), lon: cx / 3 / area, lat: cy / 3 / area, w: x1 - x0 };
    });
    return { fill, line, best };
  };
  const list = topo.objects.countries.geometries.map(g => ({ name: g.properties.name, arcs: new Set((g.arcs || []).flat(3).map(i => i < 0 ? ~i : i)), ...build(g) })).filter(c => c.best);
  // four or five tints so that neighbours never match
  const owner = new Map(); list.forEach((c, i) => c.arcs.forEach(a => owner.set(a, [...(owner.get(a) || []), i])));
  [...list].sort((a, b) => b.best.area - a.best.area).forEach(c => {
    const used = new Set(); c.arcs.forEach(a => owner.get(a).forEach(i => used.add(list[i].tint)));
    const free = [0, 1, 2, 3, 4].filter(t => !used.has(t)); c.tint = free.length ? free[c.name.length % free.length] : 0;
  });
  return { land: build(topo.objects.land.geometries ? { type: 'MultiPolygon', arcs: topo.objects.land.geometries.flatMap(g => g.type === 'Polygon' ? [g.arcs] : g.arcs) } : topo.objects.land), countries: list };
}

// ---------- brushes. x runs 0-360, y runs 0-180, in degrees ----------
let seed = 1; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
function grain(ctx, W, H, alpha, blend = 'multiply') {
  const c = new OffscreenCanvas(256, 256), g = c.getContext('2d'), d = g.createImageData(256, 256);
  for (let i = 0; i < d.data.length; i += 4) { d.data[i] = d.data[i + 1] = d.data[i + 2] = 110 + rnd() * 145; d.data[i + 3] = 255; }
  g.putImageData(d, 0, 0);
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = alpha; ctx.globalCompositeOperation = blend;
  ctx.fillStyle = ctx.createPattern(c, 'repeat'); ctx.fillRect(0, 0, W, H); ctx.restore();
}
function stains(ctx, n, color, r) {
  for (let i = 0; i < n; i++) {
    const x = rnd() * 360, y = rnd() * 180, s = r * (.4 + rnd());
    for (const ox of [-360, 0, 360]) { const g = ctx.createRadialGradient(x + ox, y, 0, x + ox, y, s); g.addColorStop(0, color); g.addColorStop(1, 'transparent'); ctx.fillStyle = g; ctx.fillRect(x + ox - s, y - s, 2 * s, 2 * s); }
  }
}
function graticule(ctx, step, color, w) {
  ctx.strokeStyle = color; ctx.lineWidth = w; ctx.beginPath();
  for (let x = 0; x <= 360; x += step) { ctx.moveTo(x, 0); ctx.lineTo(x, 180); }
  for (let y = step; y < 180; y += step) { ctx.moveTo(0, y); ctx.lineTo(360, y); }
  ctx.stroke();
}
// canvas text is unreliable below 1px, so labels are set at 40x and scaled down
function label(ctx, text, lon, lat, size, font, color, { spacing = 0, max = 999, rot = 0, halo } = {}) {
  const wide = 1 / Math.sqrt(Math.cos(lat * D));
  ctx.save(); ctx.translate(lon + 180, 90 - lat); ctx.rotate(rot); ctx.scale(size / 40 * wide, size / 40);
  ctx.font = font.replace('$', '40px'); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.letterSpacing = spacing * 40 + 'px';
  text.split('\n').forEach((t, i, all) => {
    const w = ctx.measureText(t).width * size / 40 * wide, k = Math.min(1, max / w), y = (i - (all.length - 1) / 2) * 46;
    ctx.save(); ctx.scale(k, k);
    if (halo) { ctx.strokeStyle = halo; ctx.lineWidth = 7; ctx.lineJoin = 'round'; ctx.strokeText(t, 0, y); }
    ctx.fillStyle = color; ctx.fillText(t, 0, y); ctx.restore();
  });
  ctx.restore();
}
const SHORT = { 'United States of America': 'United States', 'Dem. Rep. Congo': 'DR Congo', 'Central African Rep.': 'Central African\nRepublic', 'Papua New Guinea': 'Papua\nNew Guinea', 'Saudi Arabia': 'Saudi\nArabia', 'South Africa': 'South\nAfrica', 'W. Sahara': 'W. Sahara', 'New Zealand': 'New Zealand' };
function countryNames(ctx, geo, font, color, min, upper) {
  for (const c of geo.countries) {
    const b = c.best; if (b.area < min || c.name === 'Antarctica') continue;
    const t = SHORT[c.name] || c.name;
    label(ctx, upper ? t.toUpperCase() : t, b.lon + (c.name === 'United States of America' ? 5 : 0), b.lat, Math.max(.95, Math.min(4, Math.sqrt(b.area) * .15)), font, color, { max: b.w * .74 });
  }
}
function hillshade(elev, W, H, paint) {
  // paint(e, shade) returns [r,g,b,a]
  const s = new OffscreenCanvas(W, H), g = s.getContext('2d', { willReadFrequently: true });
  g.drawImage(elev, 0, 0, W, H); const d = g.getImageData(0, 0, W, H), src = new Uint8ClampedArray(d.data);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4, e = src[i], l = src[(y * W + (x + W - 1) % W) * 4], u = src[(Math.max(0, y - 1) * W + x) * 4];
    const p = paint(e, (e - l) + (e - u)); d.data[i] = p[0]; d.data[i + 1] = p[1]; d.data[i + 2] = p[2]; d.data[i + 3] = p[3] ?? 255;
  }
  g.putImageData(d, 0, 0); return s;
}
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
function ramp(stops) { return v => { let i = 1; while (i < stops.length - 1 && v > stops[i][0]) i++; const [a, A] = stops[i - 1], [b, B] = stops[i], t = Math.max(0, Math.min(1, (v - a) / (b - a))); return A.map((q, j) => q + (B[j] - q) * t); }; }

function compass(ctx, x, y, r, ink, a, b) {
  ctx.save(); ctx.translate(x, y); ctx.lineWidth = r * .02; ctx.strokeStyle = ink;
  for (const q of [1, .92, .55]) { ctx.beginPath(); ctx.arc(0, 0, r * q, 0, 7); ctx.stroke(); }
  for (const [n, len, off] of [[8, .72, 22.5], [4, .9, 45], [4, 1.18, 0]]) for (let i = 0; i < n; i++) {
    ctx.save(); ctx.rotate((off + i * 360 / n) * D);
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(0, -r * len); ctx.lineTo(s * r * .13, -r * .16); ctx.lineTo(0, 0); ctx.closePath(); ctx.fillStyle = s < 0 ? a : b; ctx.fill(); ctx.stroke(); }
    ctx.restore();
  }
  ctx.restore();
}
function serpent(ctx, x, y, k, ink, body) {
  ctx.save(); ctx.translate(x, y); ctx.scale(k, k); ctx.lineCap = ctx.lineJoin = 'round';
  const hump = (cx, r) => { ctx.beginPath(); ctx.arc(cx, 0, r, Math.PI, 0); ctx.arc(cx, 0, r * .45, 0, Math.PI, true); ctx.closePath(); ctx.fillStyle = body; ctx.fill(); ctx.lineWidth = .16; ctx.strokeStyle = ink; ctx.stroke(); for (let a = 200; a < 345; a += 18) { ctx.beginPath(); ctx.moveTo(cx + Math.cos(a * D) * r, Math.sin(a * D) * r); ctx.lineTo(cx + Math.cos((a + 6) * D) * r * 1.22, Math.sin((a + 6) * D) * r * 1.22); ctx.stroke(); } };
  hump(5.4, 1.5); hump(2, 2);
  ctx.beginPath(); ctx.moveTo(-2.4, 0); ctx.bezierCurveTo(-2.2, -2.6, -3, -4, -4.6, -4.3); ctx.bezierCurveTo(-6, -4.4, -7, -3.6, -7.4, -2.8); ctx.lineTo(-5.6, -3); ctx.lineTo(-6.6, -2.1); ctx.bezierCurveTo(-5, -2, -4, -1.8, -3.9, 0); ctx.closePath(); ctx.fillStyle = body; ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.arc(-5.2, -3.6, .22, 0, 7); ctx.fillStyle = ink; ctx.fill();
  ctx.beginPath(); ctx.moveTo(8, 0); ctx.quadraticCurveTo(8.4, -2, 9.6, -2.8); ctx.lineTo(9.2, -1.6); ctx.lineTo(10.4, -1.7); ctx.quadraticCurveTo(9, -.9, 8.9, 0); ctx.closePath(); ctx.fillStyle = body; ctx.fill(); ctx.stroke();
  ctx.beginPath(); for (let i = -5; i < 11; i += 1.6) { ctx.moveTo(i, .5); ctx.quadraticCurveTo(i + .4, .1, i + .8, .5); } ctx.stroke(); ctx.restore();
}
function ship(ctx, x, y, k, ink, sail, hull) {
  ctx.save(); ctx.translate(x, y); ctx.scale(k, k); ctx.lineJoin = ctx.lineCap = 'round'; ctx.strokeStyle = ink; ctx.lineWidth = .16;
  ctx.beginPath(); for (const m of [-1.8, .4, 2.4]) { ctx.moveTo(m, 0); ctx.lineTo(m, -5.6 + Math.abs(m - .4) * .5); } ctx.moveTo(3.4, -1); ctx.lineTo(5.4, -2.2); ctx.stroke();
  for (const [m, t, w, h] of [[-1.8, -4.4, 1.7, 1.5], [-1.8, -2.6, 2, 1.6], [.4, -5.3, 1.9, 1.7], [.4, -3.2, 2.4, 2], [2.4, -4.2, 1.6, 1.4], [2.4, -2.5, 1.8, 1.4]]) { ctx.beginPath(); ctx.moveTo(m - w / 2, t); ctx.lineTo(m + w / 2, t); ctx.quadraticCurveTo(m + w / 2 + .7, t + h / 2, m + w / 2, t + h); ctx.quadraticCurveTo(m, t + h - .35, m - w / 2, t + h); ctx.quadraticCurveTo(m - w / 2 + .6, t + h / 2, m - w / 2, t); ctx.fillStyle = sail; ctx.fill(); ctx.stroke(); }
  ctx.beginPath(); ctx.moveTo(-3.6, -1.7); ctx.lineTo(-2.4, -1.5); ctx.lineTo(-2.2, -.8); ctx.lineTo(2.6, -.8); ctx.lineTo(3.8, -1.2); ctx.quadraticCurveTo(3.4, .6, 2.2, .8); ctx.lineTo(-2.4, .8); ctx.quadraticCurveTo(-3.4, .2, -3.6, -1.7); ctx.fillStyle = hull; ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(.4, -5.6); ctx.lineTo(-1, -6.1); ctx.lineTo(.4, -6.4); ctx.closePath(); ctx.fillStyle = '#a5321f'; ctx.fill(); ctx.stroke(); ctx.restore();
}

// ---------- the eight ----------
// glow: the thin haze around the globe
// sky: soft = width of dusk, tint = night multiply, lo/hi/map = night duotone, lit = city light colour
const EARTHS = [
{
  id: 'satellite', name: 'Satellite',
  glow: '#5fb0ff',
  sky: { soft: .13, photo: 1, tint: [1, 1, 1], lit: [0, 0, 0], dusk: [.42, .16, .03], gloss: .35, edge: .45, day: 1.18 },
  async paint(ctx, W, H, geo, img) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(await img('day.jpg'), 0, 0, W, H); }
},
{
  id: 'chart', name: 'Old chart',
  glow: '#c99a55',
  sky: { soft: .1, tint: [.36, .3, .36], lit: [1, .68, .26], lights: .75, edge: .5, dusk: [.1, .02, -.04], day: 1 },
  async paint(ctx, W, H, geo, img) {
    const ink = '#4a2c16', sea = '#d9c79a', paper = '#efdcae';
    ctx.fillStyle = sea; ctx.fillRect(0, 0, 360, 180); stains(ctx, 60, 'rgba(120,130,100,.13)', 34); stains(ctx, 40, 'rgba(140,90,30,.14)', 26);
    // rhumb lines
    ctx.lineWidth = .06; ctx.strokeStyle = 'rgba(90,50,20,.42)';
    for (const [x, y] of [[38, 112], [152, 118], [262, 116], [140, 52], [330, 54]]) for (let a = 0; a < 32; a++) { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a * 11.25 * D) * 75, y + Math.sin(a * 11.25 * D) * 75); ctx.stroke(); }
    graticule(ctx, 15, 'rgba(90,50,20,.3)', .06);
    // engraved water lines hugging the coast
    ctx.lineJoin = 'round';
    for (const [w, c] of [[3.6, 'rgba(74,44,22,.32)'], [3.42, '#d5c497'], [2.5, 'rgba(74,44,22,.5)'], [2.32, '#cfc094'], [1.5, 'rgba(74,44,22,.65)'], [1.32, '#c5b98f']]) { ctx.lineWidth = w; ctx.strokeStyle = c; ctx.stroke(geo.land.line); }
    ctx.fillStyle = paper; ctx.fill(geo.land.fill);
    // hand-tinted borders
    const tints = ['rgba(186,84,62,.42)', 'rgba(108,132,74,.45)', 'rgba(214,160,48,.5)', 'rgba(84,122,128,.42)', 'rgba(176,108,120,.42)'];
    for (const c of geo.countries) { ctx.save(); ctx.clip(c.fill); ctx.strokeStyle = tints[c.tint]; ctx.lineWidth = 3; ctx.stroke(c.fill); ctx.globalAlpha = .28; ctx.fillStyle = tints[c.tint]; ctx.fill(c.fill); ctx.restore(); }
    ctx.setLineDash([.35, .3]); ctx.lineWidth = .09; ctx.strokeStyle = 'rgba(74,44,22,.7)'; for (const c of geo.countries) ctx.stroke(c.line); ctx.setLineDash([]);
    ctx.lineWidth = .2; ctx.strokeStyle = ink; ctx.stroke(geo.land.line);
    // molehill mountains
    const e = new OffscreenCanvas(360, 180), g = e.getContext('2d', { willReadFrequently: true }); g.drawImage(await img('elevation.png'), 0, 0, 360, 180); const px = g.getImageData(0, 0, 360, 180).data;
    ctx.lineWidth = .1;
    for (let y = 16; y < 148; y += 1.5) for (let x = (y % 3) * .6; x < 360; x += 2.1) { const h = px[((y | 0) * 360 + (x | 0)) * 4]; if (h < 68 || (x > 285 && x < 350 && y < 30)) continue; const s = .62 + h / 210, X = x + rnd() * .7, Y = y + rnd() * .6; ctx.beginPath(); ctx.moveTo(X - s, Y); ctx.quadraticCurveTo(X - s * .3, Y - s * 1.5, X, Y - s * 1.45); ctx.quadraticCurveTo(X + s * .4, Y - s * 1.3, X + s, Y); ctx.fillStyle = '#e6cd97'; ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.moveTo(X, Y - s * 1.4); ctx.quadraticCurveTo(X + s * .4, Y - s * 1.3, X + s, Y); ctx.lineTo(X + s * .15, Y); ctx.closePath(); ctx.fillStyle = 'rgba(74,44,22,.42)'; ctx.fill(); }
    compass(ctx, 38, 112, 9, ink, '#8e2a1b', '#efdcae'); compass(ctx, 262, 124, 7, ink, '#4f6b5c', '#efdcae');
    serpent(ctx, 152, 112, 1.05, ink, '#8d9a6a'); serpent(ctx, 214, 150, .9, ink, '#8d9a6a'); ship(ctx, 138, 58, 1.1, ink, '#f5e8c6', '#8a5a2e'); ship(ctx, 258, 96, 1, ink, '#f5e8c6', '#8a5a2e'); ship(ctx, 24, 66, 1.15, ink, '#f5e8c6', '#8a5a2e');
    const F = "$ 'Fell'", I = "italic $ 'Fell'", red = '#7d2417';
    for (const [t, x, y, s, r = 0] of [['AFRICA', 19, 8, 6], ['EUROPA', 22, 51, 3.6], ['ASIA', 92, 48, 7.5], ['AMERICA\nSEPTENTRIONALIS', -100, 45, 4.2], ['AMERICA\nMERIDIONALIS', -58, -12, 3.6], ['NOVA HOLLANDIA', 134, -25, 3.1], ['TERRA AUSTRALIS INCOGNITA', 60, -78, 4.2]]) label(ctx, t, x, y, s, F, red, { spacing: .14, rot: r, halo: 'rgba(239,220,174,.75)' });
    for (const [t, x, y, s, r = 0] of [['Mare Pacificum', -132, 8, 5.4], ['Oceanus\nAtlanticus', -36, 20, 4.4], ['Mare Indicum', 78, -12, 4.6], ['Oceanus Æthiopicus', -12, -38, 3], ['Mare del Zur', -112, -34, 3.6], ['Mare Congelatum', 10, 78, 3.4], ['Hic sunt dracones', -28, -29.5, 2]]) label(ctx, t, x, y, s, I, ink, { rot: r });
    stains(ctx, 26, 'rgba(110,60,15,.16)', 20); grain(ctx, W, H, .2);
  }
},
{
  id: 'simple', name: 'Simple',
  glow: '#5f86ff',
  sky: { soft: .006, map: 1, lo: [.045, .07, .26], hi: [.24, .33, .72], tint: [0, 0, 0], edge: 0, day: 1 },
  async paint(ctx, W, H, geo) { ctx.fillStyle = '#2f62ff'; ctx.fillRect(0, 0, 360, 180); ctx.fillStyle = ctx.strokeStyle = '#ffffff'; ctx.lineWidth = .5; ctx.lineJoin = 'round'; ctx.fill(geo.land.fill); ctx.stroke(geo.land.line); }
},
{
  id: 'school', name: 'Classroom',
  glow: '#8fc3b4',
  sky: { soft: .06, tint: [.24, .28, .5], lit: [1, .86, .5], lights: .55, edge: .4, gloss: .5, day: 1 },
  async paint(ctx, W, H, geo) {
    ctx.fillStyle = '#a5d3dc'; ctx.fillRect(0, 0, 360, 180); ctx.lineJoin = 'round';
    for (const [w, c] of [[3.4, '#96c9d5'], [1.8, '#84bccb']]) { ctx.lineWidth = w; ctx.strokeStyle = c; ctx.stroke(geo.land.line); }
    graticule(ctx, 15, 'rgba(255,255,255,.55)', .1);
    const t = ['#f5c9a8', '#f7e08d', '#c6dc9a', '#f0aeb0', '#d2bfe0'];
    for (const c of geo.countries) { ctx.fillStyle = c.name === 'Antarctica' ? '#fdfbf2' : t[c.tint]; ctx.fill(c.fill); }
    ctx.lineWidth = .16; ctx.strokeStyle = '#8b6f63'; for (const c of geo.countries) ctx.stroke(c.line);
    ctx.lineWidth = .24; ctx.strokeStyle = '#3f6e7c'; ctx.stroke(geo.land.line);
    ctx.setLineDash([1, .8]); ctx.lineWidth = .22; ctx.strokeStyle = '#d1432b'; ctx.beginPath(); ctx.moveTo(0, 90); ctx.lineTo(360, 90); ctx.stroke(); ctx.setLineDash([]);
    countryNames(ctx, geo, "700 $ Helvetica, Arial, sans-serif", '#33302c', 14, true);
    for (const [n, x, y, s] of [['PACIFIC OCEAN', -140, 6, 4], ['ATLANTIC\nOCEAN', -38, 24, 3.2], ['INDIAN OCEAN', 78, -18, 3.4], ['PACIFIC OCEAN', 165, 24, 3], ['SOUTHERN OCEAN', 20, -60, 2.8]]) label(ctx, n, x, y, s, "700 $ Helvetica, Arial, sans-serif", '#2f7488', { spacing: .16 });
    grain(ctx, W, H, .06);
  }
},
{
  id: 'relief', name: 'Relief',
  glow: '#b9c9cc',
  sky: { soft: .16, tint: [.2, .25, .42], lit: [1, .8, .45], lights: .6, edge: .3, day: 1 },
  async paint(ctx, W, H, geo, img) {
    ctx.fillStyle = '#6fa3b8'; ctx.fillRect(0, 0, 360, 180); ctx.lineJoin = 'round';
    [[17, '#7badc0'], [12, '#88b8c8'], [8, '#97c3d0'], [4.6, '#a8cfd9'], [2, '#bddde2']].forEach(([w, c]) => { ctx.lineWidth = w; ctx.strokeStyle = c; ctx.stroke(geo.land.line); });
    const col = ramp([[0, hex('#8fb27f')], [14, hex('#b4c68d')], [34, hex('#e3d9a3')], [62, hex('#dcb67a')], [105, hex('#b98157')], [150, hex('#a07a69')], [200, hex('#ede7e2')], [255, hex('#ffffff')]]);
    const w = Math.min(W, 2048), art = hillshade(await img('elevation.png'), w, w / 2, (e, s) => { const c = col(e), k = Math.max(-70, Math.min(70, s * 3.6)); return c.map(v => v + k); });
    ctx.save(); ctx.clip(geo.land.fill); ctx.drawImage(art, 0, 0, 360, 180);
    ctx.fillStyle = 'rgba(250,250,250,.86)'; for (const c of geo.countries) if (c.name === 'Antarctica' || c.name === 'Greenland') ctx.fill(c.fill); ctx.restore();
    ctx.lineWidth = .12; ctx.strokeStyle = '#3e6d80'; ctx.stroke(geo.land.line); grain(ctx, W, H, .1);
  }
},
{
  id: 'woodblock', name: 'Woodblock',
  glow: '#e88b63',
  sky: { soft: .03, tint: [.2, .24, .42], lit: [.98, .78, .42], lights: .7, edge: .25, day: 1 },
  async paint(ctx, W, H, geo) {
    const g = ctx.createLinearGradient(0, 0, 0, 180); [[0, '#7fa9b8'], [.28, '#2f6496'], [.5, '#1f4a7d'], [.72, '#2f6496'], [1, '#7fa9b8']].forEach(s => g.addColorStop(...s)); ctx.fillStyle = g; ctx.fillRect(0, 0, 360, 180);
    // seigaiha: overlapping wave fans, back rows first
    const R = 5; for (let j = 0, y = 0; y < 186; y += R / 2, j++) for (let x = (j % 2) * R; x <= 360 + R; x += R * 2) for (const [k, fill] of [[1, 0], [.72, 1], [.44, 0]]) { ctx.beginPath(); ctx.arc(x, y + R, R * k, Math.PI, 0); ctx.fillStyle = `hsl(211 ${52 - Math.abs(y - 90) * .2}% ${(fill ? 34 : 30) + Math.abs(y - 90) * .28}%)`; ctx.fill(); ctx.lineWidth = .22; ctx.strokeStyle = 'rgba(240,228,198,.62)'; ctx.stroke(); }
    ctx.lineJoin = 'round'; ctx.lineWidth = 2.6; ctx.strokeStyle = '#f3e6c8'; ctx.stroke(geo.land.line);
    ctx.fillStyle = '#ecd9ac'; ctx.fill(geo.land.fill);
    // bokashi: colour wiped into the block from one edge
    ctx.save(); ctx.clip(geo.land.fill); const tones = ['#d98b56', '#8fa678', '#e3bd6c', '#c8674c', '#a9b48b'];
    for (const c of geo.countries) { if (c.name === 'Antarctica') continue; const b = c.best, h = Math.sqrt(b.area) * .9 + 1, q = ctx.createLinearGradient(0, 90 - b.lat - h, 0, 90 - b.lat + h); q.addColorStop(0, tones[c.tint]); q.addColorStop(1, '#ecd9ac'); ctx.fillStyle = q; ctx.fill(c.fill); }
    ctx.restore(); ctx.lineWidth = .42; ctx.strokeStyle = '#17294a'; ctx.stroke(geo.land.line);
    grain(ctx, W, H, .16);
  }
},
{
  id: 'knit', name: 'Knitted',
  glow: '#e2695f',
  sky: { soft: .05, tint: [.36, .36, .56], lit: [1, .8, .35], lights: .9, edge: .4, mode: 2, day: 1.05 },
  async paint(ctx, W, H, geo) {
    ctx.fillStyle = '#3f86ad'; ctx.fillRect(0, 0, 360, 180); ctx.lineWidth = 3.2; ctx.strokeStyle = '#6aa9c6'; ctx.stroke(geo.land.line);
    const wool = ['#4e8f57', '#76a65a', '#e0b04a', '#d97f3f', '#5e9f7d'];
    for (const c of geo.countries) { ctx.fillStyle = /Antarctica|Greenland/.test(c.name) ? '#fff8ea' : wool[c.tint]; ctx.fill(c.fill); }
    ctx.fillStyle = '#fff8ea'; ctx.fillRect(0, 0, 360, 9);
  }
},
{
  id: 'pixel', name: '8-bit',
  glow: '#4c6bff',
  sky: { soft: .05, steps: 4, tint: [.24, .26, .5], lit: [1, .9, .3], lights: 1, edge: 0, mode: 1, day: 1 },
  async paint(ctx, W, H, geo, img) {
    ctx.fillStyle = '#2f5bff'; ctx.fillRect(0, 0, 360, 180); ctx.lineWidth = 4; ctx.strokeStyle = '#4f8dff'; ctx.stroke(geo.land.line);
    const col = e => e < 12 ? '#35c24a' : e < 40 ? '#7ddc4f' : e < 75 ? '#e8c65a' : e < 130 ? '#b07a45' : '#ffffff';
    const art = hillshade(await img('elevation.png'), 512, 256, e => hex(col(e)));
    ctx.save(); ctx.clip(geo.land.fill); ctx.imageSmoothingEnabled = false; ctx.drawImage(art, 0, 0, 360, 180); ctx.fillStyle = '#ffffff'; for (const c of geo.countries) if (/Antarctica|Greenland/.test(c.name)) ctx.fill(c.fill);
    ctx.restore();
  }
}];
window.EARTHS = EARTHS; window.decodeWorld = decode;
})();
