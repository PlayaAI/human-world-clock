{
const $ = id => document.getElementById(id), D = Math.PI / 180, { project, sunAt, sunTimes } = Globe;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const ls = { get(k, d) { try { return JSON.parse(localStorage.getItem('hwc.' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('hwc.' + k, JSON.stringify(v)); } catch {} } };

// ---------- time ----------
const fmts = {}, offs = new Map();
function offset(tz, ms) {
  const key = tz + Math.floor(ms / 9e5); if (offs.has(key)) return offs.get(key); if (offs.size > 9000) offs.clear();
  let f = fmts[tz]; const make = z => new Intl.DateTimeFormat('en-US', { timeZone: z, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
  if (!f) { try { f = make(tz); } catch { f = make(tz === 'Europe/Kyiv' ? 'Europe/Kiev' : 'UTC'); } fmts[tz] = f; }
  const p = {}; for (const q of f.formatToParts(ms)) p[q.type] = +q.value;
  const o = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000; offs.set(key, o); return o;
}
const local = (tz, ms) => new Date(ms + offset(tz, ms)); // read it with the UTC getters
const mins = d => d.getUTCHours() * 60 + d.getUTCMinutes();
let h24 = ls.get('h24', !new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hour12);
const clock = m => { m = ((m % 1440) + 1440) % 1440; const h = Math.floor(m / 60), q = String(Math.floor(m % 60)).padStart(2, '0'); return h24 ? String(h).padStart(2, '0') + ':' + q : (h % 12 || 12) + ':' + q + (h < 12 ? ' am' : ' pm'); };
const rough = m => span(m < 180 ? m : Math.round(m / 60) * 60); // "in 9 h" is plenty that far out
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const span = m => m < 60 ? m + ' min' : Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + m % 60 + ' min' : '');

// ---------- people ----------
// Sample people only: shown until the first real friend is saved, never stored.
const S = (name, n, c, lat, lon, tz, from = 480, to = 1320, work = false) => ({ id: 's-' + name, sample: true, name, city: { n, c, lat, lon, tz }, from, to, work });
const SAMPLES = [S('Maya', 'London', 'United Kingdom', 51.5, -.12, 'Europe/London', 480, 1380, true), S('Kenji', 'Tokyo', 'Japan', 35.69, 139.75, 'Asia/Tokyo', 420, 1380), S('Lucía', 'Buenos Aires', 'Argentina', -34.6, -58.4, 'America/Argentina/Buenos_Aires', 540, 0), S('Omar', 'Dubai', 'United Arab Emirates', 25.23, 55.28, 'Asia/Dubai', 480, 1380), S('Jonah', 'New York', 'New York, USA', 40.75, -73.98, 'America/New_York', 420, 1350, true), S('Zoe', 'Sydney', 'Australia', -33.92, 151.19, 'Australia/Sydney', 390, 1290), S('Amara', 'Lagos', 'Nigeria', 6.44, 3.39, 'Africa/Lagos'), S('Priya', 'Mumbai', 'India', 19.02, 72.86, 'Asia/Kolkata', 450, 1350, true)];
// A site can show a list of its own to visitors who have none saved: <meta name="friends" content="friends.json">
const LIST = document.querySelector('meta[name=friends]')?.content; let waiting = !!LIST && !ls.get('friends', []).length;
let friends = ls.get('friends', []), home = ls.get('home', null), cities = [], selected = null, ahead = 0;
const people = () => friends.length || waiting ? friends : SAMPLES;
const sysTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const me = () => home || { city: guess, from: 480, to: 1380 };
let guess = { n: sysTz.split('/').pop().replace(/_/g, ' '), c: '', lat: 20, lon: -new Date().getTimezoneOffset() / 4, tz: sysTz };
const TONES = ['#c2453a', '#2f6db5', '#7a4fa3', '#2c7d6b', '#b0601a', '#a83a72', '#4b5fae', '#6b6f1d'];
const tone = f => TONES[[...f.id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % 8];
const initials = n => n.trim().split(/\s+/).map(w => [...w][0]).slice(0, 2).join('').toUpperCase();
const title = f => f.name || f.city?.n || 'Someone', cityKey = f => f.city.n + '|' + f.city.c, short = f => { const [a, ...z] = title(f).split(/\s+/); return z.length && placed().some(o => title(o) !== title(f) && title(o).split(/\s+/)[0] === a) ? `${a} ${z.at(-1)[0]}` : a; }, placed = () => people().filter(f => f.city);
const okPhoto = p => typeof p === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(p);
const face = f => `<span class="face" style="--tone:${tone(f)}${okPhoto(f.photo) ? `;background-image:url(${f.photo})` : ''}">${okPhoto(f.photo) ? '' : esc(initials(title(f)))}</span>`;
const awake = (p, m) => p.from === p.to || (p.from < p.to ? m >= p.from && m < p.to : m >= p.from || m < p.to);

// good: go ahead. maybe: at work or winding down. off: outside their hours.
function status(f, ms) {
  const d = local(f.city.tz, ms), m = mins(d), wd = d.getUTCDay();
  if (!awake(f, m)) { const w = (f.from - m + 1440) % 1440; return { s: 'off', wake: w, text: 'asleep' }; }
  if (f.work && wd > 0 && wd < 6 && m >= 540 && m < 1080) return { s: 'maybe', wake: 1080 - m, text: 'at work' };
  let left = f.from === f.to ? 1440 : (f.to - m + 1440) % 1440;
  if (left <= 30) return { s: 'maybe', wake: (f.from - m + 1440) % 1440, text: 'winding down' };
  if (f.work && wd > 0 && wd < 6 && m < 540) left = Math.min(left, 540 - m);
  return { s: 'good', wake: 0, left, text: '' };
}
// when someone can next be called, counted from a moment
function opens(f, ms) { let t = Math.floor(ms / 6e4) * 6e4; for (let i = 0; i < 6; i++) { const st = status(f, t); if (st.s === 'good') return t; t += Math.max(1, st.wake) * 6e4; } return t; }
const waitFor = (f, ms) => Math.max(1, Math.round((opens(f, ms) - Math.floor(ms / 6e4) * 6e4) / 6e4));
let soon = [], order = []; // ids of the next to become available (three, plus ties); ids in list order
const place = f => f.city.n + (f.guess ? '?' : '');
const meUp = ms => awake(me(), mins(local(me().city.tz, ms)));
const VIA = { whatsapp: 'WhatsApp', phone: 'Phone', facetime: 'FaceTime', link: 'Video link' };
function ways(f) {
  const num = (f.phone || '').replace(/[^\d+]/g, ''), w = [];
  if (/^\+\d{6,15}$/.test(num)) w.push(['whatsapp', 'https://wa.me/' + num.slice(1)], ['phone', 'tel:' + num], ['facetime', 'facetime:' + num]);
  if (/^https:\/\/\S+$/.test(f.link || '')) w.push(['link', f.link]);
  return w.sort((a, b) => (b[0] === f.via) - (a[0] === f.via));
}

// ---------- the Earth ----------
const view = $('view'), gl = Globe.create($('earth'));
const cam = { lon: 0, lat: 18, curve: ls.get('view', 'globe') === 'flat' ? 0 : 1, zoom: 1, w: 1, h: 1, dpr: 1, dy: 0, scale: 100 };
let earth = null, tex = null, nightTex = null, geo = null, dirty = true, anims = [], vel = null;
// Nothing runs between frames: a frame is only asked for when something changed.
let raf = 0; const redraw = () => { dirty = true; raf ||= requestAnimationFrame(frame); };
const shots = new Map(), kept = new Map();
const load = (url, as) => fetch(url).then(r => { if (!r.ok) throw Error(url); return r[as](); });
const img = n => { if (!shots.has(n)) shots.set(n, load('img/' + n, 'blob').then(b => createImageBitmap(b))); return shots.get(n); };
const now = () => Date.now() + ahead * 6e4;

let painting = Promise.resolve();
const queue = job => painting = painting.catch(() => 0).then(job);
const texFor = e => queue(async () => { // one Earth is kept in graphics memory at a time
  if (kept.has(e.id)) return kept.get(e.id);
  return paintMap(e, Math.min(gl.max, innerWidth < 600 ? 2048 : 3072), c => gl.texture(c));
});
async function paintMap(e, W, use) { // the canvas is only good inside `use`
  const c = document.createElement('canvas'); c.width = W; c.height = W / 2;
  const ctx = c.getContext('2d'); ctx.scale(W / 360, W / 360);
  if (e.id === 'chart') await Promise.all(['40px Fell', 'italic 40px Fell'].map(f => document.fonts.load(f).catch(() => 0)));
  try { await e.paint(ctx, W, W / 2, geo, img); return use(c); }
  finally { c.width = c.height = 0; for (const [n, p] of shots) { p.then(b => b.close(), () => 0); shots.delete(n); } }
}
let turn = 0;
async function setEarth(id, spin = true) {
  const e = EARTHS.find(x => x.id === id) || EARTHS[0], mine = ++turn;
  document.querySelectorAll('#picker button').forEach(b => b.setAttribute('aria-pressed', b.dataset.id === e.id));
  $('picker').querySelector(`[data-id=${e.id}]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  if (!gl) return dress(e);
  let t; try { t = await texFor(e); } catch (err) { console.error(err); return toast("That Earth didn't load. Try another one."); }
  if (mine !== turn) { if (t !== tex) gl.drop(t); return; }
  const swap = () => { const old = tex; earth = e; tex = t; kept.clear(); kept.set(e.id, t); dress(e); if (old && old !== t) gl.drop(old); redraw(); };
  if (!spin || !earth || calm) return swap();
  // one full turn; the new Earth takes over while it is moving fastest
  const from = cam.lon; let done = false; vel = null; anims = anims.filter(a => a.tag !== 'move');
  animate('move', 1100, k => { cam.lon = from + 360 * k; if (k > .5 && !done) { done = true; swap(); } });
}
function dress(e) { document.documentElement.style.setProperty('--glow', e.glow); $('ename').textContent = e.name; }
function pick(id) { ls.set('pick', { id, day: new Date().toDateString() }); return setEarth(id); }
function firstEarth() {
  const p = ls.get('pick', null), today = new Date(); if (p && (!ls.get('daily', true) || p.day === today.toDateString())) return p.id;
  return EARTHS[Math.floor((today - today.getTimezoneOffset() * 6e4) / 864e5) % EARTHS.length].id;
}
function animate(tag, ms, step, ease = k => k < .5 ? 4 * k ** 3 : 1 - ((-2 * k + 2) ** 3) / 2) {
  anims = anims.filter(a => a.tag !== tag); if (calm) { step(1); redraw(); return; }
  anims.push({ tag, t0: performance.now(), ms, step, ease }); redraw();
}
const near = (a, b) => a + (((b - a + 180) % 360 + 360) % 360 - 180);
function fly(lon, lat) { vel = null; const a = cam.lon, b = near(a, lon), c = cam.lat, d = Math.max(-60, Math.min(60, lat * (cam.curve > .5 ? .75 : .4))); animate('move', 900, k => { cam.lon = a + (b - a) * k; cam.lat = c + (d - c) * k; }); }
function setView(v) {
  ls.set('view', v); document.querySelector('.stage').classList.toggle('flat', v === 'flat'); $('vGlobe').setAttribute('aria-pressed', v === 'globe'); $('vFlat').setAttribute('aria-pressed', v === 'flat');
  const a = cam.curve, b = v === 'globe' ? 1 : 0, la = cam.lat, lb = b ? 18 : 6, z = cam.zoom;
  animate('curve', 1300, k => { cam.curve = a + (b - a) * k; cam.zoom = z + (1 - z) * k; cam.lat = la + (lb - la) * k; });
}
function size() {
  const r = view.getBoundingClientRect(); cam.w = r.width; cam.h = r.height; cam.dpr = Math.min(devicePixelRatio || 1, 1.5); redraw();
}
// The sky is drawn once per window size and then left alone.
function sky() {
  const W = innerWidth, H = innerHeight, k = Math.min(devicePixelRatio || 1, 2), c = $('stars'); if (c.width === Math.round(W * k) && c.height === Math.round(H * k)) return;
  c.width = Math.round(W * k); c.height = Math.round(H * k); const g = c.getContext('2d'); g.scale(k, k);
  let s = 11; const q = () => (s = s * 16807 % 2147483647) / 2147483647, bell = () => (q() + q() + q() + q() - 2) / 2;
  const TINT = ['255,255,255', '255,255,255', '196,216,255', '170,198,255', '255,226,190'], L = Math.hypot(W, H), an = -.5, ca = Math.cos(an), sa = Math.sin(an);
  const band = (u, v) => [W / 2 + u * ca - v * sa, H * .46 + u * sa + v * ca];
  for (let i = 0; i < 26; i++) { const [x, y] = band((q() - .5) * L, bell() * H * .22), z = H * (.1 + q() * .2), m = g.createRadialGradient(x, y, 0, x, y, z); m.addColorStop(0, `rgba(${i % 3 ? '110,130,190' : '170,130,120'},.05)`); m.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = m; g.fillRect(x - z, y - z, z * 2, z * 2); }
  const dot = (x, y, z, a) => { g.fillStyle = `rgba(${TINT[Math.floor(q() * 5)]},${a})`; g.beginPath(); g.arc(x, y, z, 0, 7); g.fill(); };
  for (let i = 0; i < W * H / 520; i++) dot(...band((q() - .5) * L * 1.1, bell() * H * .42), .25 + q() * .35, .15 + q() * .45);
  for (let i = 0; i < W * H / 1900; i++) dot(q() * W, q() * H, .3 + q() ** 5 * .9, .25 + q() * .7);
  for (let i = 0; i < W * H / 60000; i++) { const x = q() * W, y = q() * H, z = 5 + q() * 9, t = TINT[Math.floor(q() * 5)], m = g.createRadialGradient(x, y, 0, x, y, z); m.addColorStop(0, `rgba(${t},.95)`); m.addColorStop(.1, `rgba(${t},.5)`); m.addColorStop(.35, `rgba(${t},.09)`); m.addColorStop(1, `rgba(${t},0)`); g.fillStyle = m; g.fillRect(x - z, y - z, z * 2, z * 2); }
}
const pins = new Map();
function drawPins() {
  // one pin per city: a lone friend shows their name, several show the city and how many
  const by = new Map(); for (const f of placed().sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))) { const k = cityKey(f), g = by.get(k); g ? g.push(f) : by.set(k, [f]); }
  const all = [...[...by].map(([id, fs]) => ({ ...(fs.find(f => f.id === selected) || fs[0]), id, fs })), { id: 'home', home: true, city: me().city }], boxes = [];
  for (const [id, p] of pins) if (!all.some(f => f.id === id)) { p.remove(); pins.delete(id); }
  for (const f of all) {
    let b = pins.get(f.id); if (!b) { b = document.createElement('button'); b.dataset.id = f.id; $('pins').append(b); pins.set(f.id, b); b.sig = ''; }
    const ms = now(), t = clock(mins(local(f.city.tz, ms))), st = f.home ? null : status(f, ms), up = !f.home && st.s !== 'good' && f.fs.find(x => soon.includes(x.id)), next = !!up, say = next ? 'in ' + rough(waitFor(up, ms)) : t, on = !f.home && f.fs.some(x => x.id === selected), many = !f.home && f.fs.length > 1, who = f.home ? 'You' : many && !on ? f.city.n : short(f);
    const sig = [say, st?.s, next, on, who, f.city.n, f.fs?.map(title)].join('|');
    if (b.sig !== sig) {
      b.sig = sig; b.className = 'pin ' + (f.home ? 'home' : next ? 'next' : st.s) + (on ? ' on' : '');
      b.innerHTML = `<i></i><span>${esc(who)}</span>${many ? `<em>${on ? f.fs.findIndex(x => x.id === selected) + 1 + '/' : ''}${f.fs.length}</em>` : ''}<b>${say}</b>`; b.title = many ? f.fs.map(title).join('\n') : '';
      b.setAttribute('aria-label', f.home ? 'You, ' + t : `${many ? f.fs.map(title).join(', ') : title(f)}, ${f.city.n}, ${t}${next ? ', available ' + say : ''}`); b.bw = b.offsetWidth; b.bh = b.offsetHeight;
    }
    const p = project(cam, f.city.lon, f.city.lat), show = p.front > (cam.curve > .5 ? .1 : -9) && p.x > -10 && p.x < cam.w + 10 && p.y > 0 && p.y < cam.h;
    b.style.visibility = show ? '' : 'hidden'; if (show) boxes.push({ b, ax: p.x, ay: p.y, x: p.x, y: p.y - b.bh / 2 - 8, w: b.bw + 4, h: b.bh + 4 });
  }
  // nudge overlapping pins apart, keep them on stage and clear of the header
  const topPad = 4;
  for (let n = 0; n < 60; n++) {
    let moved = false;
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const p = boxes[i], q = boxes[j], ox = (p.w + q.w) / 2 - Math.abs(p.x - q.x), oy = (p.h + q.h) / 2 - Math.abs(p.y - q.y);
      if (ox > 0 && oy > 0) { moved = true; if (oy < ox * 1.4) { const s = (p.y - q.y || p.ay - q.ay || 1) > 0 ? 1 : -1; p.y += s * oy * .5; q.y -= s * oy * .5; } else { const s = (p.x - q.x || 1) > 0 ? 1 : -1; p.x += s * ox * .5; q.x -= s * ox * .5; } }
    }
    for (const p of boxes) { p.x = Math.max(p.w / 2 + 4, Math.min(cam.w - p.w / 2 - 4, p.x)); p.y = Math.max(topPad + p.h / 2, Math.min(cam.h - p.h / 2, p.y)); }
    if (!moved) break;
  }
  let lines = ''; for (const p of boxes) { p.b.style.transform = `translate(${(p.x - p.b.bw / 2).toFixed(1)}px,${(p.y - p.b.bh / 2).toFixed(1)}px)`; lines += `<line x1="${p.ax}" y1="${p.ay}" x2="${p.x}" y2="${p.y}"/><circle cx="${p.ax}" cy="${p.ay}" r="2.5"/>`; }
  $('leads').innerHTML = lines;
}
function frame(t) {
  raf = 0; draw(t); if (dirty || playing || anims.length || (vel && !drag.size)) raf ||= requestAnimationFrame(frame);
}
function draw(t) {
  if (playing) { ahead = Math.min(1440, ahead + (t - playing) * .1); playing = t; if (ahead >= 1440) { stop(); ahead = 0; } moment(); }
  for (const a of [...anims]) { const k = Math.min(1, (t - a.t0) / a.ms); a.step(a.ease(Math.max(0, k))); if (k === 1) anims = anims.filter(x => x !== a); redraw(); }
  if (vel && !drag.size) { cam.lon += vel.x; tilt(vel.y); vel.x *= .94; vel.y *= .9; if (Math.abs(vel.x) + Math.abs(vel.y) < .02) vel = null; redraw(); }
  if (!dirty) return; dirty = false;
  const flat = Math.max(cam.w / 2 / Math.PI, Math.min(cam.h * .8 / Math.PI, cam.w * .32)), ball = Math.min(cam.w * .42, cam.h * .39);
  cam.scale = (flat + (ball - flat) * cam.curve) * cam.zoom;
  if (gl && tex && nightTex) { const e = earth.sky; gl.draw(cam, e, tex, nightTex, sunAt(now())); $('loading').hidden = true; }
  const g = $('glow'), r = cam.scale * 2 * 1.07; g.style.cssText = `width:${r}px;height:${r}px;left:${cam.w / 2}px;top:${cam.h / 2 + cam.dy}px;opacity:${tex ? Math.max(0, cam.curve * 4 - 3) * .4 : 0}`;
  drawPins();
}
const tilt = d => { const m = cam.curve > .5 ? 80 : 40; cam.lat = Math.max(-m, Math.min(m, cam.lat + d)); };
const zoom = k => { cam.zoom = Math.max(.8, Math.min(5, cam.zoom * k)); redraw(); };
const drag = new Map(); let moved = 0;
view.addEventListener('pointerdown', e => { drag.set(e.pointerId, [e.clientX, e.clientY]); if (drag.size === 1) moved = 0; vel = null; anims = anims.filter(a => a.tag !== 'move'); });
addEventListener('pointermove', e => {
  const p = drag.get(e.pointerId); if (!p) return; const dx = e.clientX - p[0], dy = e.clientY - p[1];
  if (drag.size === 2) { const o = [...drag].find(([i]) => i !== e.pointerId)[1], a = Math.hypot(p[0] - o[0], p[1] - o[1]), b = Math.hypot(e.clientX - o[0], e.clientY - o[1]); if (a > 10) zoom(b / a); moved = 99; }
  else { moved += Math.abs(dx) + Math.abs(dy); if (moved > 4) { const k = 1 / cam.scale / D; cam.lon -= dx * k; tilt(dy * k); vel = { x: -dx * k, y: dy * k }; } }
  p[0] = e.clientX; p[1] = e.clientY; p[2] = e.timeStamp; redraw();
});
for (const n of ['pointerup', 'pointercancel']) addEventListener(n, e => { const p = drag.get(e.pointerId); if (!p) return; drag.delete(e.pointerId); if (calm || e.timeStamp - (p[2] || 0) > 60) vel = null; redraw(); });
view.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(-e.deltaY * .0015)); }, { passive: false });
view.addEventListener('keydown', e => {
  const s = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, 8], ArrowDown: [0, -8] }[e.key];
  if (s) { cam.lon += s[0]; tilt(s[1]); } else if (e.key === '+' || e.key === '=') zoom(1.2); else if (e.key === '-') zoom(1 / 1.2); else return; redraw(); e.preventDefault();
});
$('pins').addEventListener('click', e => { const b = e.target.closest('.pin'); if (!b || moved > 6) return; if (b.dataset.id === 'home') return edit('home');
  const ids = placed().filter(f => cityKey(f) === b.dataset.id).map(f => f.id).sort((x, y) => order.indexOf(x) - order.indexOf(y)); select(ids[(ids.indexOf(selected) + 1) % ids.length], true); });

// ---------- the list ----------
const rows = new Map(), ICON = { video: '<svg viewBox="0 0 24 24"><path d="M3 6h11a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2zm15 4 5-3v10l-5-3z"/></svg>', phone: '<svg viewBox="0 0 24 24"><path d="M6.6 2.5 9.7 3l1.2 4.6-2.3 1.9a13 13 0 0 0 5.9 5.9l1.9-2.3 4.6 1.2.5 3.1c.2 1.7-1 3.1-2.6 3.1C10.2 20.5 3.5 13.8 3.5 5.1c0-1.600 1.400-2.800 3.100-2.600z"/></svg>' };
function select(id, fromMap) {
  selected = selected === id && !fromMap ? null : id; const f = people().find(x => x.id === selected); if (f?.city) fly(f.city.lon, f.city.lat);
  paint(); if (f) rows.get(id)?.scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' });
}
function dayWord(tz, ms) { const a = Math.floor(local(tz, ms) / 864e5), b = Math.floor(local(me().city.tz, ms) / 864e5); return a > b ? 'tomorrow' : a < b ? 'yesterday' : ''; }
function gap(f, ms) { const d = Math.round((offset(f.city.tz, ms) - offset(me().city.tz, ms)) / 6e4); return d ? span(Math.abs(d)) + (d > 0 ? ' ahead' : ' behind') : 'same time as you'; }
const slot0 = () => Math.floor(Date.now() / 18e5) * 18e5;
function nextBoth(f) { for (let i = 0; i <= 48; i++) { const t = i ? slot0() + i * 18e5 : Date.now(); if (status(f, t).s === 'good' && meUp(t)) return t; } return null; }
function more(f) {
  const t0 = slot0(), cell = (fn, who) => Array.from({ length: 48 }, (_, i) => `<button type="button" tabindex="-1" data-i="${i}" class="${fn(t0 + i * 18e5)}" title="${esc(clock(mins(local(me().city.tz, t0 + i * 18e5))))} for you, ${esc(clock(mins(local(f.city.tz, t0 + i * 18e5))))} for ${esc(title(f))}"></button>`).join('');
  const n = nextBoth(f), sun = sunTimes(now(), f.city.lat, f.city.lon), w = ways(f), real = status(f, Date.now()), lt = t => clock(mins(local(f.city.tz, t)));
  const best = n === null ? "Your waking hours don't overlap with theirs in the next 24 hours." : n - Date.now() < 6e4 ? 'Right now works for both of you.' : `Next good moment for both: ${clock(mins(local(me().city.tz, n)))} for you, ${lt(n)} for ${esc(title(f))}.`;
  const links = f.sample ? '<button class="primary" data-do="add">Add a real friend</button>' : (w.length ? `<a class="primary" target="_blank" rel="noopener" href="${esc(w[0][1])}">${real.s === 'off' ? `Call anyway, it's ${lt(Date.now())} there` : 'Call on ' + VIA[w[0][0]]}</a>` + w.slice(1).map(([k, h]) => `<a target="_blank" rel="noopener" href="${esc(h)}">${VIA[k]}</a>`).join('') : '<button class="primary" data-do="edit">Add a number to call</button>') + '<button class="text" data-do="edit">Edit</button>' + (/\d/.test(f.phone || '') ? `<span class="num">${esc(f.phone)} <button class="text" data-do="copy">Copy</button></span>` : '');
  const pic = f.sample || okPhoto(f.photo) || !f.name ? '' : `<p class="pic"><a target="_blank" rel="noopener" href="https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(f.name)}">Find on LinkedIn</a>, copy their photo, then paste it here.</p>`;
  return `<div class="both"><span>${esc(title(f))}</span><div class="cells">${cell(t => ({ good: 'g', maybe: 'm', off: '' })[status(f, t).s])}</div><span>You</span><div class="cells">${cell(t => meUp(t) ? 'g' : '')}</div></div>
  <p>${best} ${sun.dark ? "The sun doesn't rise there today." : sun.light ? "The sun doesn't set there today." : `Sunrise ${lt(sun.rise)}, sunset ${lt(sun.set)}.`}</p><div class="links">${links}</div>${pic}`;
}
let sampleBars = '';
const GROUPS = [['good', 'Available now'], ['next', 'Up next'], ['nocity', 'City needed']];
function roll(ms) { // everyone, in the order the list shows them
  return people().map(f => { if (!f.city) return { f, g: 'nocity' }; const st = status(f, ms); return st.s === 'good' ? { f, st, g: 'good', k: -st.left } : { f, st, g: 'next', k: waitFor(f, ms) }; })
    .sort((a, b) => (a.k ?? 0) - (b.k ?? 0) || title(a.f).localeCompare(title(b.f)));
}
function paint() {
  const ms = now(), ps = people(), mine = t => clock(mins(local(me().city.tz, t)));
  const info = roll(ms);
  const nx = info.filter(i => i.g === 'next'), lim = nx[Math.min(2, nx.length - 1)]?.k; soon = nx.filter(i => Math.round(i.k) <= Math.round(lim)).map(i => i.f.id); order = info.map(i => i.f.id);
  const good = info.filter(i => i.g === 'good').length, n = placed().length;
  $('headline').textContent = waiting ? 'Friends' : (good === n && n > 1 ? 'Everyone is' : good ? `${good} of ${n}` : 'Nobody') + ' available' + (ahead ? ' at ' + mine(ms) : ' now');
  const d = local(me().city.tz, ms); $('meTime').textContent = clock(mins(d)); $('meWhere').textContent = `${me().city.n}, ${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
  $('sample').hidden = !!friends.length || waiting;
  for (const [id, r] of rows) if (!ps.some(f => f.id === id)) { r.remove(); rows.delete(id); }
  for (const { f, st, g, k } of info) {
    let r = rows.get(f.id); const sig = JSON.stringify([f, h24]);
    if (!r) { r = document.createElement('li'); r.dataset.id = f.id; rows.set(f.id, r); }
    if (r.sig !== sig) {
      r.sig = sig; r.open = null; const w = ways(f)[0];
      r.innerHTML = `<div class="rowhead"><button class="rowmain" data-do="${f.city ? 'open' : 'edit'}">${face(f)}<strong>${esc(title(f))}</strong><span class="t"></span><small class="st"></small><small class="g"></small></button>` + (f.city ? `<button class="call" data-do="call" aria-label="Call ${esc(title(f))}">${ICON[w && w[0] !== 'phone' && w[0] !== 'whatsapp' ? 'video' : 'phone']}</button>` : '') + '</div><div class="more" hidden></div>';
    }
    const q = s => r.querySelector(s), set = (s, v) => { const n = q(s); if (n.textContent !== v) n.textContent = v; };
    r.className = g + (soon.includes(f.id) ? ' soon' : '');
    if (!f.city) { set('.t', 'Add city'); set('.st', 'Where are they?'); continue; }
    set('.st', `${place(f)}, ${clock(mins(local(f.city.tz, ms)))}`); q('.st').title = st.text;
    set('.t', g === 'good' ? f.from === f.to ? 'any time' : rough(st.left) + ' left' : 'in ' + rough(k)); set('.g', g === 'good' ? f.from === f.to ? '' : 'until ' + mine(ms + st.left * 6e4) : 'at ' + mine(ms + k * 6e4));
    const open = selected === f.id, key = open ? sig + slot0() + JSON.stringify(me()) + status(f, Date.now()).s : null; q('.rowmain').setAttribute('aria-expanded', open);
    if (r.open !== key) { r.open = key; const m = q('.more'); m.hidden = !open; m.innerHTML = open ? more(f) : ''; }
    if (open) { const i = Math.min(47, Math.floor((ms - slot0()) / 18e5)); r.querySelectorAll('.cells button').forEach(b => b.classList.toggle('cur', +b.dataset.i === i)); }
  }
  for (const [g] of GROUPS) {
    const list = $('l-' + g), want = info.filter(i => i.g === g).map(i => rows.get(i.f.id)); list.parentNode.hidden = !want.length;
    if (want.length !== list.children.length || want.some((r, i) => list.children[i] !== r)) { const el = document.activeElement; list.append(...want); if (list.contains(el)) el.focus({ preventScroll: true }); }
  }
  bars(); redraw();
}
const score = t => placed().filter(f => status(f, t).s === 'good').length;
function bars() {
  const key = [slot0(), h24, JSON.stringify(me()), JSON.stringify(placed().map(f => [f.city.tz, f.from, f.to, f.work]))].join(); if (key === sampleBars) return; sampleBars = key;
  const n = placed().length || 1; $('bars').innerHTML = Array.from({ length: 48 }, (_, i) => { const t = Date.now() + i * 18e5; return `<i class="${meUp(t) ? '' : 'asleep'}" style="height:${score(t) / n * 100}%"></i>`; }).join('');
  let out = '', d = mins(local(me().city.tz, Date.now())); const step = cam.w < 520 ? 360 : 180; for (let m = step - d % step; m < 1420; m += step) if (m > 50) out += `<span style="left:${m / 14.4}%">${clock(d + m).replace(/:00 /, ' ')}</span>`;
  $('ticks').innerHTML = `<span style="left:0;transform:none">Now</span>` + out;
}
$('list').addEventListener('click', e => {
  const b = e.target.closest('button,a'); if (!b) return; const id = b.closest('li').dataset.id, f = people().find(x => x.id === id), w = ways(f)[0];
  if (b.dataset.i) { seek((slot0() + b.dataset.i * 18e5 - Date.now()) / 6e4); return; }
  const go = b.dataset.do;
  if (go === 'open') select(id); else if (go === 'add') edit(); else if (go === 'edit') edit(id);
  else if (go === 'copy') navigator.clipboard.writeText(f.phone).then(() => toast('Number copied'), () => toast(f.phone));
  else if (go === 'call') { // asleep, a sample, or no number yet: open the row and let the person decide
    if (f.sample || !w || status(f, Date.now()).s === 'off') { if (selected !== id) select(id); return; }
    const a = document.createElement('a'); a.href = w[1]; a.target = '_blank'; a.rel = 'noopener'; document.body.append(a); a.click(); a.remove();
  }
});

// ---------- looking ahead ----------
let playing = 0;
const stop = () => { playing = 0; $('play').classList.remove('stop'); $('play').setAttribute('aria-label', 'Play the next 24 hours'); };
function moment() {
  const m = Math.round(ahead), t = now(); $('scrub').value = m; const day = Math.floor(local(me().city.tz, t) / 864e5) > Math.floor(local(me().city.tz, Date.now()) / 864e5) ? 'tomorrow' : 'today';
  $('when').textContent = m ? `${clock(mins(local(me().city.tz, t)))} ${day}, ${span(m)} from now` : 'Now'; $('now').hidden = !m; $('best').hidden = !!m; paint();
}
function seek(m) { stop(); const a = ahead, b = Math.max(0, Math.min(1440, m)); animate('time', 700, k => { ahead = a + (b - a) * k; moment(); }); }
$('scrub').addEventListener('input', e => { stop(); anims = anims.filter(a => a.tag !== 'time'); ahead = +e.target.value; moment(); });
$('now').onclick = () => seek(0);
function bestMoment() { // most friends good while you're up; the earliest wins a tie
  let top = -1, m = 0; for (let i = 0; i < 96; i++) { const t = Date.now() + i * 9e5, s = meUp(t) ? score(t) : -1; if (s > top) { top = s; m = i * 15; } }
  return { top, m };
}
$('best').onclick = () => {
  const { top, m } = bestMoment();
  if (top < 1) return toast("Nobody's hours overlap with yours in the next 24 hours."); seek(m); toast(m ? `${top} of ${placed().length} are available then` : 'Right now is the best moment today');
};
$('play').onclick = () => { if (playing) return stop(); anims = anims.filter(a => a.tag !== 'time'); if (ahead >= 1430) ahead = 0; playing = performance.now(); redraw(); $('play').classList.add('stop'); $('play').setAttribute('aria-label', 'Stop'); };

// ---------- adding and editing ----------
let form = null; // { id, city, photo }
const opts = Array.from({ length: 48 }, (_, i) => i * 30);
function edit(id) {
  const isHome = id === 'home', f = isHome ? me() : friends.find(x => x.id === id);
  form = { id: isHome ? 'home' : f?.id || null, city: f?.city || null, photo: f?.photo || null };
  $('dlgTitle').textContent = isHome ? 'Where are you?' : f ? 'Edit ' + title(f) : 'Add a friend'; $('hoursLegend').textContent = isHome ? "You're up" : 'Happy to get calls';
  document.querySelectorAll('.friendonly').forEach(n => n.hidden = isHome);
  for (const s of ['fFrom', 'fTo']) $(s).innerHTML = opts.map(m => `<option value="${m}">${clock(m)}</option>`).join('');
  const v = { fName: f?.name || '', fCity: f?.city ? f.city.n : '', fFrom: f?.from ?? 480, fTo: f?.to ?? 1320, fWork: !!f?.work, fPhone: f?.phone || '', fLink: f?.link || '', fVia: f?.via || 'whatsapp' };
  for (const k in v) k === 'fWork' ? $(k).checked = v[k] : $(k).value = v[k];
  $('fDelete').hidden = isHome || !f; $('fError').textContent = ''; $('fPhoto').value = ''; faceNow(); shut(); $('dlg').showModal(); (isHome || (f && !f.city) ? $('fCity') : $('fName')).focus();
}
function faceNow() { const n = $('fFace'); n.style.cssText = okPhoto(form.photo) ? `background-image:url(${form.photo})` : '--tone:' + TONES[1]; n.textContent = okPhoto(form.photo) ? '' : initials($('fName').value) || '+'; }
$('fName').addEventListener('input', faceNow);
async function shrink(file) { const b = await createImageBitmap(file), s = Math.min(b.width, b.height), c = document.createElement('canvas'); c.width = c.height = 144; c.getContext('2d').drawImage(b, (b.width - s) / 2, (b.height - s) / 2, s, s, 0, 0, 144, 144); b.close(); return c.toDataURL('image/jpeg', .82); }
const NOPE = "That photo couldn't be read. Try a JPEG or PNG.";
async function formPhoto(file) { const own = form; if (!file || !own) return; try { own.photo = await shrink(file); if (form === own) faceNow(); } catch { $('fError').textContent = NOPE; } }
$('fPhoto').addEventListener('change', e => formPhoto(e.target.files[0]));
// a photo can also be pasted, or dropped on a friend in the list
async function givePhoto(id, file) {
  if (!friends.some(x => x.id === id)) return; let photo; try { photo = await shrink(file); } catch { return toast(NOPE); }
  const old = friends.find(x => x.id === id); if (!old) return; const save = f => { friends = friends.map(x => x.id === id ? f : x); keep(); paint(); };
  save({ ...old, photo }); toast('Photo added to ' + title(old), () => { const { photo: _, ...f } = friends.find(x => x.id === id) || old; save(old.photo ? { ...f, photo: old.photo } : f); });
}
const picture = d => [...d?.files || []].find(f => f.type.startsWith('image/'));
addEventListener('paste', e => {
  const pack = /^photos:(\{.*\})$/s.exec(e.clipboardData?.getData('text/plain').trim() || ''); // many at once: photos:{"<friend id>":"data:image/jpeg;base64,..."}
  if (pack) {
    e.preventDefault(); let all; try { all = JSON.parse(pack[1]); } catch { return toast("Those photos couldn't be read."); }
    let n = 0; friends = friends.map(f => { if (!Object.hasOwn(all, f.id) || !okPhoto(all[f.id]) || all[f.id].length > 60000) return f; n++; const g = { ...f, photo: all[f.id] }; return g; }); keep(); paint(); return toast(`${n} photos added`);
  }
  const file = picture(e.clipboardData); if (!file) return; e.preventDefault();
  if ($('dlg').open) { if (form.id !== 'home') formPhoto(file); } else if (friends.some(f => f.id === selected)) givePhoto(selected, file); else toast('Click a friend first, then paste their photo');
});
const over = e => e.target.closest?.('#list li');
addEventListener('dragover', e => { if (!e.dataTransfer?.types.includes('Files')) return; e.preventDefault(); const li = over(e); document.querySelectorAll('.drop').forEach(x => x !== li && x.classList.remove('drop')); li?.classList.add('drop'); });
addEventListener('drop', e => { if (!e.dataTransfer?.types.includes('Files')) return; e.preventDefault(); const li = over(e), file = picture(e.dataTransfer); document.querySelectorAll('.drop').forEach(x => x.classList.remove('drop')); if (li && file) givePhoto(li.dataset.id, file); });
addEventListener('dragleave', e => { if (!e.relatedTarget) document.querySelectorAll('.drop').forEach(x => x.classList.remove('drop')); });
const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); let hits = [], hi = 0;
const shut = () => { $('fCities').hidden = true; $('fCity').setAttribute('aria-expanded', 'false'); $('fCity').removeAttribute('aria-activedescendant'); };
function showHits() {
  $('fCities').innerHTML = hits.map((c, i) => `<li role="option" id="hit${i}" data-i="${i}" aria-selected="${i === hi}">${esc(c.n)} <small>${esc(c.c)}, ${clock(mins(local(c.tz, Date.now())))}</small></li>`).join('') || '<li>No city found. Try the nearest big one.</li>';
  $('fCities').hidden = false; $('fCity').setAttribute('aria-expanded', 'true'); hits.length ? $('fCity').setAttribute('aria-activedescendant', 'hit' + hi) : $('fCity').removeAttribute('aria-activedescendant'); $('hit' + hi)?.scrollIntoView({ block: 'nearest' });
}
$('fCity').addEventListener('input', () => {
  form.city = null; const q = plain($('fCity').value.trim()); if (!q) return shut(); hi = 0;
  const m = cities.filter(c => c.k.some(k => k.startsWith(q))); hits = (m.length < 7 ? [...m, ...cities.filter(c => !m.includes(c) && c.k.some(k => k.includes(q)) || !m.includes(c) && plain(c.c).startsWith(q))] : m).slice(0, 7); showHits();
});
const take = c => { if (!c) return; form.city = { n: c.n, c: c.c, lat: c.lat, lon: c.lon, tz: c.tz }; $('fCity').value = c.n; shut(); };
$('fCity').addEventListener('keydown', e => { if ($('fCities').hidden) return; if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { hi = (hi + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % (hits.length || 1); showHits(); e.preventDefault(); } else if (e.key === 'Enter') { take(hits[hi]); e.preventDefault(); } else if (e.key === 'Escape') { shut(); e.preventDefault(); e.stopPropagation(); } });
$('fCity').addEventListener('blur', () => { if (!form?.city && hits[0] && $('fCity').value.trim() && !$('fCities').hidden) take(hits[hi]); shut(); });
$('fCities').addEventListener('pointerdown', e => { e.preventDefault(); const li = e.target.closest('[data-i]'); if (li) take(hits[+li.dataset.i]); });
$('fCancel').onclick = () => $('dlg').close(); $('dlg').addEventListener('close', () => form = null);
$('form').addEventListener('submit', e => {
  e.preventDefault(); const bad = (m, n) => { $('fError').textContent = m; n.focus(); };
  if (!form.city) return bad('Pick a city from the list.', $('fCity')); const from = +$('fFrom').value, to = +$('fTo').value;
  if (form.id === 'home') { home = { city: form.city, from, to }; ls.set('home', home); $('dlg').close(); fly(home.city.lon, home.city.lat); return paint(); }
  const phone = $('fPhone').value.trim(), link = $('fLink').value.trim(), num = phone.replace(/[^\d+]/g, '');
  if (phone && !/^\+\d{6,15}$/.test(num)) return bad('Start the phone number with + and the country code, like +44.', $('fPhone'));
  if (link && !/^https:\/\/\S+$/.test(link)) return bad('The video link needs to start with https://', $('fLink'));
  const f = { id: form.id || 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: $('fName').value.trim(), city: form.city, from, to, work: $('fWork').checked, phone, link, via: link && !phone ? 'link' : $('fVia').value }; if (form.photo) f.photo = form.photo;
  friends = [...friends.filter(x => x.id !== f.id), f]; keep(); $('dlg').close(); selected = null; select(f.id);
});
$('fDelete').onclick = () => { const f = friends.find(x => x.id === form.id); $('dlg').close(); friends = friends.filter(x => x !== f); if (selected === f.id) selected = null; keep(); paint(); toast(title(f) + ' removed', () => { friends = [...friends, f]; keep(); paint(); }); };
let toastT; function toast(text, undo) { const t = $('toast'); t.textContent = text; if (undo) { const b = document.createElement('button'); b.className = 'text'; b.textContent = 'Undo'; b.onclick = () => { undo(); t.hidden = true; }; t.append(b); } t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, undo ? 7000 : 3500); }

// ---------- saving ----------
// Everything stays in this browser's localStorage. Nothing is sent anywhere.
const keep = () => { waiting = false; ls.set('friends', friends); ls.set('home', home); };

// ---------- a file of friends, to move them between browsers ----------
$('export').onclick = () => {
  if (!friends.length) return toast('Add a friend first');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify({ clock: 1, friends, home })], { type: 'application/json' })); a.download = 'my-friends.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1e4);
};
$('import').onclick = () => $('file').click();
const okCity = c => { try { return !!c && typeof c.n === 'string' && isFinite(c.lat) && isFinite(c.lon) && !!new Intl.DateTimeFormat('en', { timeZone: c.tz }) && typeof c.tz === 'string'; } catch { return false; } };
const okTime = m => Number.isInteger(m) && m >= 0 && m <= 1440;
function readFriends(d) {
  const text = (v, n) => typeof v === 'string' ? v.slice(0, n) : '';
  return (Array.isArray(d?.friends) ? d.friends : []).filter(f => f && typeof f.id === 'string' && /^[\w-]{1,64}$/.test(f.id) && text(f.name, 40).trim()).map(f => ({
    id: f.id, name: text(f.name, 40), city: okCity(f.city) ? { n: text(f.city.n, 80), c: text(f.city.c, 80), lat: +f.city.lat, lon: +f.city.lon, tz: f.city.tz } : null,
    from: okTime(f.from) ? f.from : 540, to: okTime(f.to) ? f.to : 1260, work: !!f.work, ...(f.guess === true ? { guess: true } : {}), phone: text(f.phone, 40), link: /^https:\/\//.test(f.link) ? text(f.link, 500) : '',
    via: ['whatsapp', 'phone', 'facetime', 'link'].includes(f.via) ? f.via : 'whatsapp', ...(okPhoto(f.photo) ? { photo: f.photo } : {}) }));
}
$('file').onchange = async e => {
  const file = e.target.files[0]; e.target.value = ''; if (!file) return;
  let d; try { d = JSON.parse(await file.text()); } catch { return toast("That file couldn't be read."); }
  const add = readFriends(d);
  if (!add.length) return toast('There are no friends in that file.');
  const ids = new Set(add.map(f => f.id)), before = friends, was = home; friends = [...friends.filter(f => !ids.has(f.id)), ...add];
  if (!home && okCity(d.home?.city)) home = { city: d.home.city, from: okTime(d.home.from) ? d.home.from : 480, to: okTime(d.home.to) ? d.home.to : 1380 };
  selected = null; keep(); paint(); if (home && home !== was) fly(home.city.lon, home.city.lat); toast(add.length + (add.length === 1 ? ' friend' : ' friends') + ' loaded', () => { friends = before; home = was; keep(); paint(); });
};

// ---------- start ----------
$('picker').innerHTML = EARTHS.map(e => `<button data-id="${e.id}" aria-pressed="false" aria-label="${e.name}" title="${e.name}"><img src="img/thumb-${e.id}.png" alt=""></button>`).join('');
$('list').innerHTML = GROUPS.map(([g, t]) => `<section class="${g}" hidden><h2>${t}${g === 'nocity' ? '' : '<span>your time</span>'}</h2><ul id="l-${g}"></ul></section>`).join('');
$('picker').onclick = e => { const b = e.target.closest('button'); if (b) pick(b.dataset.id); };
$('surprise').onclick = () => { const rest = EARTHS.filter(e => e.id !== earth?.id); pick(rest[Math.floor(Math.random() * rest.length)].id); };
$('vGlobe').onclick = () => setView('globe'); $('vFlat').onclick = () => setView('flat'); $('me').onclick = () => edit('home'); $('add').onclick = () => edit();
$('daily').checked = ls.get('daily', true); $('daily').onchange = e => { ls.set('daily', e.target.checked); if (!e.target.checked && earth) ls.set('pick', { id: earth.id, day: '' }); };
$('h24').checked = h24; $('h24').onchange = e => { h24 = e.target.checked; ls.set('h24', h24); moment(); };
$('vGlobe').setAttribute('aria-pressed', cam.curve === 1); $('vFlat').setAttribute('aria-pressed', cam.curve === 0); if (!cam.curve) { cam.lat = 6; document.querySelector('.stage').classList.add('flat'); }
cam.lon = me().city.lon; new ResizeObserver(() => { size(); sky(); sampleBars = ''; bars(); }).observe(view); size(); moment();
const first = firstEarth(); dress(EARTHS.find(e => e.id === first) || EARTHS[0]);
document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); else paint(); });
$('earth').addEventListener('webglcontextlost', e => { e.preventDefault(); tex = null; $('loading').hidden = false; $('loading').textContent = 'The Earth paused to save memory. Reload to bring it back; the times are still right.'; });
setTimeout(function tick() { if (!playing && !document.hidden) paint(); setTimeout(tick, 6e4 - Date.now() % 6e4 + 50); }, 6e4 - Date.now() % 6e4 + 50);
if (waiting) load(LIST, 'json').then(d => { if (waiting) friends = readFriends(d); }).catch(console.error).finally(() => { waiting = false; paint(); });
load('data/cities.json', 'json').then(c => { cities = c.map(x => ({ ...x, k: [plain(x.n), ...(x.a ? [plain(x.a)] : [])] })); const last = plain(sysTz.split('/').pop().replace(/_/g, ' ')); const g = cities.find(x => x.tz === sysTz && x.k.includes(last)) || cities.find(x => x.tz === sysTz); if (g) { guess = { n: g.n, c: g.c, lat: g.lat, lon: g.lon, tz: g.tz }; if (!home) cam.lon = g.lon; paint(); } }).catch(console.error);
if (gl) (async () => { try { const [w, n] = await Promise.all([load('data/world.json', 'json'), img('night.jpg')]); geo = decodeWorld(w); nightTex = gl.texture(n); n.close(); shots.clear(); await setEarth(first, false); } catch (e) { console.error(e); $('loading').textContent = "The Earth didn't load. Reload to try again; the times beside it are right."; } })();
else { $('loading').textContent = "This browser can't draw the Earth. The times beside it still work."; setEarth(first); }
window.HWC = { cam, setEarth, redraw, // handy in the console, and what space.js is built on
  clock, rough, span, local, mins, short, title, place, cityKey, tone, initials, okPhoto, me, meUp, roll, status, score, bestMoment, nextBoth, ways, load, calm, DAYS, MONTHS,
  get h24() { return h24; }, get earth() { return earth || EARTHS.find(e => e.id === first); }, get ready() { return !!geo; }, get ahead() { return ahead; }, get selected() { return selected; },
  paintMap: (e, W, use) => queue(() => paintMap(e, W, use)),
  // hand the page back as 3D left it
  resume(s) { stop(); ahead = s.ahead; if (s.earth !== earth?.id) pick(s.earth); if (s.selected) { selected = null; select(s.selected); } moment(); } };
}
