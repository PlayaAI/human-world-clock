// The clock in a headset: a globe you can walk around, with friends floating
// over their cities. Plain WebXR, made for Apple Vision Pro (look and pinch),
// and it also works with pointing controllers.
//
// Units are metres. The origin is where your head was when you came in, you
// face -z, and "seat" below means that spot.
(() => {
const D = Math.PI / 180, H = window.HWC, btn = document.getElementById('v3d');
if (!navigator.xr || !H || !btn) return;
navigator.xr.isSessionSupported('immersive-vr').then(ok => btn.hidden = !ok, () => 0);

// ---------- small maths ----------
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], sub = (a, b) => add(a, b, -1);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = a => Math.hypot(...a), unit = a => { const l = len(a) || 1; return a.map(v => v / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const vec = p => [p.x, p.y, p.z], clamp = (v, a, b) => Math.max(a, Math.min(b, v)), wrap = d => ((d + 180) % 360 + 360) % 360 - 180;
const ahead = m => [-m[8], -m[9], -m[10]]; // where a pose points, from its matrix
// a flat thing: centre, its right and up directions, half sizes folded in
const board = (c, r, u, w, h) => { const n = cross(r, u); return new Float32Array([r[0] * w / 2, r[1] * w / 2, r[2] * w / 2, 0, u[0] * h / 2, u[1] * h / 2, u[2] * h / 2, 0, n[0], n[1], n[2], 0, c[0], c[1], c[2], 1]); };
const facing = (c, eye) => { const n = unit(sub(eye, c)), r = unit(cross([0, 1, 0], n)); return [r, cross(n, r)]; };
const ease = k => k < .5 ? 4 * k ** 3 : 1 - ((-2 * k + 2) ** 3) / 2;

// ---------- shaders ----------
const GLOBE_VS = `#version 300 es
precision highp float; in vec2 a; uniform mat4 proj, view; uniform mat3 turn; uniform vec3 at, eye; uniform float R, rise; uniform sampler2D elev; out vec2 geo; out vec3 nrm;
void main(){ float lo=a.x*3.14159265, la=a.y*1.57079633; geo=vec2(lo,la);
 vec3 n=turn*vec3(cos(la)*sin(lo),sin(la),cos(la)*cos(lo));
 float h=textureLod(elev,vec2(a.x*.5+.5,.5-a.y*.5),1.).r*rise*smoothstep(1.,.96,abs(a.y));
 vec3 p=at+n*R*(1.+h), v=normalize(eye-p), r=normalize(cross(vec3(0,1,0),v)), u=cross(v,r);
 nrm=vec3(dot(n,r),dot(n,u),dot(n,v)); gl_Position=proj*view*vec4(p,1.); }`;
const HAZE_VS = `#version 300 es
precision highp float; in vec2 a; uniform mat4 proj, view; uniform vec3 at; uniform float R; out vec3 n, p;
void main(){ float lo=a.x*3.14159265, la=a.y*1.57079633; n=vec3(cos(la)*sin(lo),sin(la),cos(la)*cos(lo)); p=at+n*R*1.09; gl_Position=proj*view*vec4(p,1.); }`;
const HAZE_FS = `#version 300 es
precision highp float; in vec3 n, p; out vec4 o; uniform vec3 eye, color;
void main(){ float k=max(0.,-dot(normalize(n),normalize(eye-p))); o=vec4(color*pow(k/.4,2.6)*.55,0.); }`;
const STAR_VS = `#version 300 es
precision highp float; in vec4 a; in vec4 b; uniform mat4 proj, view; uniform float px; out vec4 c;
void main(){ c=b; gl_Position=proj*view*vec4(a.xyz,1.); gl_PointSize=max(1.5,a.w*px); }`;
const STAR_FS = `#version 300 es
precision highp float; in vec4 c; out vec4 o; void main(){ float d=length(gl_PointCoord-.5)*2.; float k=max(0.,1.-d); o=vec4(c.rgb*c.a*(k*k*k*.55+smoothstep(.45,.1,d)*.8),0.); }`;
const FLAT_VS = `#version 300 es
precision highp float; in vec2 a; uniform mat4 proj, view, model; out vec2 uv; void main(){ uv=vec2(a.x*.5+.5,.5-a.y*.5); gl_Position=proj*view*model*vec4(a,0.,1.); }`;
const FLAT_FS = `#version 300 es
precision highp float; in vec2 uv; out vec4 o; uniform sampler2D img; uniform vec4 tint; uniform float plain; void main(){ o=mix(texture(img,uv),vec4(1.),plain)*vec4(tint.rgb*tint.a,tint.a); }`;

const HUES = { ink: '#f2f2f2', mute: '#9c9fa5', good: '#3fd07f', next: '#ffb547', mine: '#6cb8ff', off: '#7b7e85' };
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);

let live = null; // the running session, if any
btn.onclick = async () => {
  if (live) return; btn.disabled = true;
  try {
    // ask first: the browser only allows this straight after a click
    const session = await navigator.xr.requestSession('immersive-vr');
    try { live = await start(session); } catch (e) { session.end().catch(() => 0); throw e; }
  } catch (e) { console.error(e); btn.textContent = "3D didn't start"; setTimeout(() => btn.textContent = 'Enter 3D', 4000); }
  btn.disabled = false;
};

async function start(session) {
  const canvas = document.createElement('canvas'), gl = canvas.getContext('webgl2', { xrCompatible: true, antialias: true, alpha: false });
  if (!gl) throw Error('No WebGL 2');
  await gl.makeXRCompatible();
  const layer = new XRWebGLLayer(session, gl, { antialias: true });
  session.updateRenderState({ baseLayer: layer, depthNear: .05, depthFar: 100 });
  const room = await session.requestReferenceSpace('local'); let space = null; // set from the first head pose
  room.addEventListener('reset', () => space = null);

  // ---------- graphics ----------
  const program = (vs, fs) => {
    const p = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(x)); gl.attachShader(p, x); }
    gl.bindAttribLocation(p, 0, 'a'); gl.bindAttribLocation(p, 1, 'b'); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
    const at = {}, loc = n => at[n] ??= gl.getUniformLocation(p, n);
    return { use: () => gl.useProgram(p), f: (n, ...v) => gl['uniform' + v.length + 'f'](loc(n), ...v), i: (n, v) => gl.uniform1i(loc(n), v), m3: (n, v) => gl.uniformMatrix3fv(loc(n), false, v), m4: (n, v) => gl.uniformMatrix4fv(loc(n), false, v) };
  };
  const mesh = (data, parts, index) => {
    const v = gl.createVertexArray(); gl.bindVertexArray(v); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    const all = parts.reduce((a, b) => a + b, 0); let o = 0; parts.forEach((n, i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, all * 4, o * 4); o += n; });
    if (index) { gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(index), gl.STATIC_DRAW); }
    return v;
  };
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  const upload = (src, t = gl.createTexture(), globe = false) => {
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, !globe); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, globe ? gl.REPEAT : gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8); return t;
  };
  const ball = (NX, NY) => {
    const v = [], ix = []; for (let j = 0; j <= NY; j++) for (let i = 0; i <= NX; i++) v.push(i / NX * 2 - 1, j / NY * 2 - 1);
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { const a = j * (NX + 1) + i, b = a + NX + 1; ix.push(a, a + 1, b, b, a + 1, b + 1); }
    return { v: mesh(v, [2], ix), n: ix.length };
  };
  const P = { globe: program(GLOBE_VS, Globe.FS), haze: program(HAZE_VS, HAZE_FS), star: program(STAR_VS, STAR_FS), flat: program(FLAT_VS, FLAT_FS) };
  const land = ball(512, 256), shell = ball(96, 48), quad = mesh([-1, -1, 1, -1, -1, 1, 1, 1], [2]), stars = sky();
  function sky() {
    let s = 11; const q = () => (s = s * 16807 % 2147483647) / 2147483647, bell = () => (q() + q() + q() + q() - 2) / 2;
    const TINT = [[1, 1, 1], [1, 1, 1], [.77, .85, 1], [.67, .78, 1], [1, .89, .75]], out = [], tip = .5;
    const star = (lon, lat, size, a) => { const p = [Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon)]; out.push(p[0] * Math.cos(tip) - p[1] * Math.sin(tip), p[0] * Math.sin(tip) + p[1] * Math.cos(tip), p[2], size, ...TINT[Math.floor(q() * 5)], a); };
    for (let i = 0; i < 5200; i++) star(q() * 7, bell() * .55, 1.6 + q() * 1.6, .1 + q() * .4); // the Milky Way
    for (let i = 0; i < 3000; i++) star(q() * 7, Math.asin(q() * 2 - 1), 1.8 + q() ** 9 * 16, .35 + q() * .65);
    for (let i = 0; i < out.length; i += 8) for (let j = 0; j < 3; j++) out[i + j] *= 60;
    return { v: mesh(out, [4, 4]), n: out.length / 8 };
  }

  // ---------- state ----------
  const cam = { lon: H.cam.lon, lat: clamp(H.cam.lat, -80, 80) }, home = H.me().city;
  let time = H.ahead, playing = false, selected = H.selected, earth = H.earth, skin = null, night = null, elev = null, size = .48, spin = null, tween = null, over = false, said = '', saidT = 0;
  const now = () => Date.now() + time * 6e4;
  const centre = () => [0, -.02, -1.12 - size];
  const turn = () => { const a = -cam.lon * D, b = cam.lat * D, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b); return [ca, sb * sa, -cb * sa, 0, cb, sb, sa, -sb * ca, cb * ca]; }; // columns
  const spot = (m, c) => { const a = c.lon * D, b = c.lat * D, v = [Math.cos(b) * Math.sin(a), Math.sin(b), Math.cos(b) * Math.cos(a)]; return [0, 1, 2].map(i => m[i] * v[0] + m[3 + i] * v[1] + m[6 + i] * v[2]); };
  const fly = c => { spin = null; const a = cam.lon, b = a + wrap(c.lon - a), y = cam.lat, z = clamp(c.lat * .75, -60, 60); go(900, k => { cam.lon = a + (b - a) * k; cam.lat = y + (z - y) * k; }); };
  const go = (ms, step) => { if (H.calm) { tween = null; return step(1); } tween = { t0: null, ms, step }; };
  const seek = m => { playing = false; const a = time, b = clamp(m, 0, 1440); go(700, k => { time = a + (b - a) * k; }); };
  const say = t => { said = t; saidT = performance.now(); };
  const pictures = async () => { for (const [n, set] of [['night.jpg', t => night = t], ['elevation.png', t => elev = t]]) { const b = await createImageBitmap(await H.load('img/' + n, 'blob')); if (!over) set(upload(b, undefined, true)); b.close(); } };
  let want = 0;
  async function dress(e) {
    const mine = ++want; earth = e; stale();
    for (let i = 0; !H.ready && i < 200; i++) await new Promise(r => setTimeout(r, 100));
    const t = await H.paintMap(e, Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), e.id === 'satellite' ? 3072 : 4096), c => over || mine !== want ? null : upload(c, undefined, true));
    if (!t) return; if (over || mine !== want) return gl.deleteTexture(t); const old = skin?.t; skin = { t, e }; if (old) gl.deleteTexture(old);
  }
  const oops = e => { console.error(e); say("That Earth didn't load"); };

  // ---------- pictures drawn with a 2D canvas ----------
  const FONT = 'Helvetica, Arial, sans-serif', faces = new Map();
  const text = (g, s, x, y, px, color = HUES.ink, { align = 'left', bold = false, max } = {}) => {
    g.font = `${bold ? 'bold ' : ''}${px}px ${FONT}`; g.textAlign = align; g.textBaseline = 'middle'; g.fillStyle = color;
    if (max && g.measureText(s).width > max) { while (s.length > 1 && g.measureText(s + '…').width > max) s = s.slice(0, -1); s = s.trimEnd() + '…'; } g.fillText(s, x, y);
  };
  const pill = (g, x, y, w, h, r, color) => { g.beginPath(); g.roundRect(x, y, w, h, r); g.fillStyle = color; g.fill(); };
  function face(g, f, x, y, r) {
    let p = faces.get(f.id); if (!p && H.okPhoto(f.photo)) { p = { img: new Image() }; faces.set(f.id, p); p.img.onload = () => { p.ok = true; stale(); }; p.img.src = f.photo; }
    g.save(); g.beginPath(); g.arc(x, y, r, 0, 7); g.clip();
    if (p?.ok) g.drawImage(p.img, x - r, y - r, r * 2, r * 2); else { g.fillStyle = H.tone(f); g.fillRect(x - r, y - r, r * 2, r * 2); text(g, H.initials(H.title(f)), x, y + r * .06, r * .85, '#fff', { align: 'center' }); }
    g.restore();
  }
  const thumbs = EARTHS.map(e => { const i = new Image(); i.onload = () => stale(); i.src = `img/thumb-${e.id}.png`; return i; });

  // ---------- panels ----------
  // Each panel is a canvas on a board. Buttons are at least 6 cm tall, because
  // eyes are not as steady as a mouse.
  const PX = 1500; // pixels per metre
  const panel = (w, h, c, eye, draw) => { const k = document.createElement('canvas'); k.width = Math.round(w * PX); k.height = Math.round(h * PX); const [r, u] = facing(c, eye); return { w, h, c, r, u, canvas: k, g: k.getContext('2d'), tex: null, hits: [], draw, stale: true, model: board(c, r, u, w, h) }; };
  const round = (yaw, y, d) => [Math.sin(yaw * D) * d, y, -Math.cos(yaw * D) * d];
  let scroll = 0, tall = 0;
  const bare = p => { p.g.clearRect(0, 0, p.canvas.width, p.canvas.height); pill(p.g, 0, 0, p.canvas.width, p.canvas.height, 36, 'rgba(0,0,0,.75)'); p.hits = []; };
  const button = (p, label, x, y, w, h, act, { on = false, color = '#fff' } = {}) => { pill(p.g, x, y, w, h, h / 2, on ? color : 'rgba(255,255,255,.14)'); text(p.g, label, x + w / 2, y + h / 2 + 2, 30, on ? '#000' : HUES.ink, { align: 'center', max: w - 24 }); p.hits.push({ x, y, w, h, act }); };

  const list = panel(.46, .78, round(33, -.04, 1.45), [0, 0, 0], p => {
    bare(p); const { g } = p, W = p.canvas.width, Hh = p.canvas.height, ms = now(), info = H.roll(ms).filter(i => i.f.city), good = info.filter(i => i.g === 'good'), rest = info.filter(i => i.g === 'next'), mine = t => H.clock(H.mins(H.local(H.me().city.tz, t)));
    text(g, (good.length === info.length && info.length > 1 ? 'Everyone is' : good.length ? `${good.length} of ${info.length}` : 'Nobody') + ' available' + (Math.round(time) ? ' at ' + mine(ms) : ' now'), 24, 40, 42, HUES.ink, { max: W - 48 });
    const f = info.find(i => i.f.id === selected), foot = f ? 250 : 0, top = 84, view = Hh - top - foot, ROW = 92, HEAD = 58;
    tall = Math.max(0, info.length * ROW + (good.length ? HEAD : 0) + (rest.length ? HEAD : 0) - view); scroll = clamp(scroll, 0, tall);
    g.save(); g.beginPath(); g.rect(0, top, W, view); g.clip(); let y = top - scroll;
    for (const [name, rows, color] of [['Available now', good, HUES.good], ['Up next', rest, HUES.next]]) {
      if (!rows.length) continue; text(g, name, 24, y + 32, 28, color); y += HEAD;
      for (const { f, st, g: kind, k } of rows) {
        if (y + ROW > top && y < top + view) {
          if (f.id === selected) pill(g, 4, y + 2, W - 8, ROW - 4, 22, 'rgba(255,255,255,.14)');
          face(g, f, 58, y + ROW / 2, 32); text(g, H.title(f), 108, y + 32, 34, HUES.ink, { max: W - 350 }); text(g, `${H.place(f)}, ${H.clock(H.mins(H.local(f.city.tz, ms)))}`, 108, y + 66, 26, HUES.mute, { max: W - 350 });
          text(g, kind === 'good' ? f.from === f.to ? 'any time' : H.rough(st.left) + ' left' : 'in ' + H.rough(k), W - 24, y + 32, 28, kind === 'good' ? HUES.good : HUES.next, { align: 'right' });
          if (kind !== 'good') text(g, 'at ' + mine(ms + k * 6e4), W - 24, y + 66, 26, HUES.mine, { align: 'right' });
          const a = Math.max(y, top), b = Math.min(y + ROW, top + view); p.hits.push({ x: 0, y: a, w: W, h: b - a, act: () => choose(f, true) });
        }
        y += ROW;
      }
    }
    g.restore();
    if (tall) { const h = view * view / (view + tall); pill(g, W - 8, top + (view - h) * scroll / tall, 5, h, 3, 'rgba(255,255,255,.35)'); }
    if (f) {
      const y = Hh - foot + 10, n = H.nextBoth(f.f), lt = t => H.clock(H.mins(H.local(f.f.city.tz, t)));
      pill(g, 4, y, W - 8, foot - 14, 28, 'rgba(255,255,255,.1)'); text(g, n === null ? 'No shared waking hours today' : n - Date.now() < 6e4 ? 'Right now works for both of you' : 'Next good moment for both', 30, y + 40, 32, HUES.ink, { max: W - 60 });
      if (n !== null) { g.font = `30px ${FONT}`; const a = mine(n) + ' for you', w = g.measureText(a + '  ').width; text(g, a, 30, y + 88, 30, HUES.mine); text(g, `${lt(n)} for ${H.short(f.f)}`, 30 + w, y + 88, 30, HUES.mute, { max: W - 60 - w }); }
      const later = n !== null && n - Date.now() > 6e4, bw = (W - 60 - 20) / 2; if (later) button(p, 'Go to that time', 30, y + 126, bw, 90, () => seek((n - Date.now()) / 6e4));
      button(p, H.ways(f.f).length ? 'Call, leaves 3D' : 'Add number', later ? 50 + bw : 30, y + 126, bw, 90, () => session.end(), { on: true });
    }
  });

  const dock = panel(1.02, .23, [0, -.66, -1.3], [0, .1, 0], p => {
    bare(p); const { g } = p, W = p.canvas.width, ms = now(), tz = H.me().city.tz, d0 = H.mins(H.local(tz, Date.now())), m = Math.round(time), x0 = 30, x1 = W - 30, X = v => x0 + (x1 - x0) * v / 1440;
    button(p, playing ? 'Stop' : 'Play 24 h', x0, 6, 220, 92, () => { playing = !playing; tween = null; if (playing && time >= 1430) time = 0; }, { on: playing });
    const day = Math.floor(H.local(tz, ms) / 864e5) > Math.floor(H.local(tz, Date.now()) / 864e5) ? 'tomorrow' : 'today', fresh = performance.now() - saidT < 3500;
    text(g, fresh ? said : m ? `${H.clock(H.mins(H.local(tz, ms)))} ${day}, ${H.span(m)} from now` : 'Now', W / 2, 52, 38, m && !fresh ? HUES.mine : HUES.ink, { align: 'center', max: W - 580 });
    if (m) button(p, 'Back to now', x1 - 240, 6, 240, 92, () => seek(0)); else button(p, 'Best moment', x1 - 240, 6, 240, 92, () => { const { top, m } = H.bestMoment(); if (top < 1) return say('No shared waking hours today'); say(m ? `${top} of ${H.roll(Date.now()).filter(i => i.f.city).length} available then` : 'Right now is the best moment'); seek(m); });
    const total = H.roll(Date.now()).filter(i => i.f.city).length || 1, base = 268, bw = (x1 - x0) / 48;
    for (let i = 0; i < 48; i++) { const t = Date.now() + i * 18e5, h = Math.max(2, H.score(t) / total * 130); g.fillStyle = H.meUp(t) ? 'rgba(255,255,255,.55)' : 'rgba(255,255,255,.2)'; g.fillRect(x0 + i * bw + 2, base - h, bw - 4, h); }
    text(g, 'Now', x0, 304, 26, HUES.mine); for (let v = 180 - d0 % 180; v < 1400; v += 180) if (v > 90) text(g, H.clock(d0 + v).replace(/:00 /, ' '), X(v), 304, 26, HUES.mine, { align: 'center' });
    g.fillStyle = '#fff'; g.fillRect(X(time) - 2, 122, 4, base - 122); g.beginPath(); g.arc(X(time), 200, 20, 0, 7); g.fill();
    p.hits.push({ x: 0, y: 108, w: W, h: p.canvas.height - 108, slide: true, at: x => clamp((x - x0) / (x1 - x0) * 1440, 0, 1440), per: 1440 / ((x1 - x0) / PX) });
  });

  const side = panel(.42, .78, round(-33, -.04, 1.45), [0, 0, 0], p => {
    bare(p); const { g } = p, W = p.canvas.width, me = H.me(), d = H.local(me.city.tz, now());
    text(g, H.clock(H.mins(d)), 24, 48, 66, HUES.mine); text(g, `${me.city.n}, ${H.DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${H.MONTHS[d.getUTCMonth()]}`, 24, 108, 27, HUES.mute, { max: W - 48 });
    EARTHS.forEach((e, i) => { const x = i % 2 ? W * .74 : W * .26, y = 236 + (i >> 1) * 206, r = 74, on = e.id === earth.id; if (on) { g.beginPath(); g.arc(x, y, r + 8, 0, 7); g.lineWidth = 4; g.strokeStyle = '#fff'; g.stroke(); } if (thumbs[i].complete && thumbs[i].naturalWidth) g.drawImage(thumbs[i], x - r, y - r, r * 2, r * 2); text(g, e.name, x, y + 102, 25, on ? HUES.ink : HUES.mute, { align: 'center' }); p.hits.push({ x: x - W * .24, y: y - 92, w: W * .48, h: 204, act: () => { if (e.id !== earth.id) dress(e).catch(oops); } }); });
    button(p, 'Leave 3D', 24, p.canvas.height - 100, W - 48, 92, () => session.end());
  });
  const panels = [list, dock, side];

  // ---------- pins ----------
  const pins = new Map();
  function setPins() {
    const ms = now(), info = H.roll(ms).filter(i => i.f.city), soon = info.filter(i => i.g === 'next').slice(0, 3).map(i => i.f.id), by = new Map();
    for (const i of info) { const k = H.cityKey(i.f); by.has(k) ? by.get(k).push(i) : by.set(k, [i]); }
    const all = [...by].map(([id, is]) => ({ id, is, city: is[0].f.city })); all.push({ id: 'home', city: H.me().city });
    for (const [id, p] of pins) if (!all.some(a => a.id === id)) { if (p.tex) gl.deleteTexture(p.tex); pins.delete(id); }
    for (const { id, is, city } of all) {
      const top = is && (is.find(i => i.f.id === selected) || is[0]), on = !!is?.some(i => i.f.id === selected), many = is?.length > 1, up = is && top.st.s !== 'good' && is.find(i => soon.includes(i.f.id));
      const t = H.clock(H.mins(H.local(city.tz, ms))), who = !is ? 'You' : many && !on ? city.n : H.short(top.f), note = up ? 'in ' + H.rough(up.k) : t, hue = !is ? HUES.mine : up ? HUES.next : top.st.s === 'good' ? HUES.good : HUES.off;
      const pic = top && (!many || on) && faces.get(top.f.id)?.ok, sig = [who, note, hue, on, is?.length, pic, top?.f.id].join('|');
      let p = pins.get(id); if (!p) pins.set(id, p = { id, tex: null, x: 0, y: 0, canvas: document.createElement('canvas') });
      p.city = city; p.is = is; p.on = on; p.hue = rgb(hue); if (p.sig === sig) continue; p.sig = sig;
      const h = 72, c = p.canvas, g = c.getContext('2d'), solo = top && (!many || on); g.font = `34px ${FONT}`; const a = g.measureText(who).width, b = (g.font = `30px ${FONT}`, g.measureText(note).width), n = many ? (on ? is.indexOf(top) + 1 + '/' : '') + is.length : '', nw = many ? g.measureText(n).width + 22 : 0, left = !is ? 22 : solo ? 76 : 42;
      c.width = Math.ceil(left + a + 14 + (many ? nw + 12 : 0) + b + 24); c.height = h; pill(g, 2, 2, c.width - 4, h - 4, h / 2 - 2, is ? 'rgba(10,11,13,.92)' : HUES.mine); if (on) { g.lineWidth = 3; g.strokeStyle = '#fff'; g.stroke(); }
      if (solo) { face(g, top.f, 38, h / 2, 26); g.beginPath(); g.arc(38, h / 2, 28, 0, 7); g.lineWidth = 4; g.strokeStyle = hue; g.stroke(); } else if (is) { g.beginPath(); g.arc(25, h / 2, 8, 0, 7); g.fillStyle = hue; g.fill(); }
      let x = left; text(g, who, x, h / 2 + 2, 34, is ? HUES.ink : '#000'); x += a + 14; if (many) { pill(g, x, 18, nw, h - 36, 18, 'rgba(255,255,255,.2)'); text(g, n, x + nw / 2, h / 2 + 2, 28, '#fff', { align: 'center' }); x += nw + 12; } text(g, note, x, h / 2 + 2, 30, !is ? '#000' : up ? HUES.next : '#c3c6cb');
      p.tex = upload(c, p.tex || undefined); p.w = c.width / 1700; p.h = h / 1700;
    }
  }
  // Labels are laid out as seen from the seat, so moving your head never shuffles them.
  function layPins(dt) {
    const m = turn(), C = centre(), R = size, out = [];
    for (const p of pins.values()) {
      const n = spot(m, p.city); p.n = n; p.a = add(C, n, R); const show = n[2] > .12; p.show = clamp((p.show || 0) + (show ? dt : -dt) / 180, 0, 1); if (!p.show) { p.fresh = true; continue; }
      const q = { p, ax: n[0] * R * 1.12, ay: n[1] * R * 1.12, w: p.w * 1.06, h: p.h * 1.4 }; q.x = q.ax; q.y = q.ay + p.h * .9; out.push(q);
    }
    for (let k = 0; k < 60; k++) {
      let moved = false;
      for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) {
        const p = out[i], q = out[j], ox = (p.w + q.w) / 2 - Math.abs(p.x - q.x), oy = (p.h + q.h) / 2 - Math.abs(p.y - q.y);
        if (ox > 0 && oy > 0) { moved = true; if (oy < ox * 1.4) { const s = (p.y - q.y || p.ay - q.ay || 1) > 0 ? .5 : -.5; p.y += s * oy; q.y -= s * oy; } else { const s = (p.x - q.x || 1) > 0 ? .5 : -.5; p.x += s * ox; q.x -= s * ox; } }
      }
      if (!moved) break;
    }
    const k = 1 - Math.exp(-dt / 90);
    for (const { p, x, y } of out) {
      const z = Math.max(p.n[2] * R, Math.sqrt(Math.max(0, R * R - x * x - y * y))) + .07, to = [x, y, z];
      p.off = p.fresh || !p.off ? to : add(p.off, sub(to, p.off), k); p.fresh = false; p.at = add(C, p.off);
    }
  }
  function choose(f, travel) { selected = selected === f.id && !travel ? null : f.id; if (selected) fly(f.city); stale(); }
  function tapPin(p) { if (!p.is) return fly(p.city); const ids = p.is.map(i => i.f), i = ids.findIndex(f => f.id === selected); choose(ids[(i + 1) % ids.length], true); }

  // ---------- look and pinch ----------
  const grabs = new Map();
  const onBoard = (o, d, c, r, u) => { const n = cross(r, u), k = dot(d, n); if (Math.abs(k) < 1e-4) return null; const t = dot(sub(c, o), n) / k; if (t < 0) return null; const p = sub(add(o, d, t), c); return { t, x: dot(p, r), y: dot(p, u) }; };
  function aim(o, d) { // what a ray lands on, nearest first; small things get some slack
    let best = null; const offer = h => { if (!best || h.t < best.t) best = h; };
    for (const p of panels) { const h = onBoard(o, d, p.c, p.r, p.u); if (!h) continue; const x = (h.x / p.w + .5) * p.canvas.width, y = (.5 - h.y / p.h) * p.canvas.height; if (x < -40 || y < -40 || x > p.canvas.width + 40 || y > p.canvas.height + 40) continue;
      let hit = null, near = 41; for (const b of p.hits) { const q = Math.hypot(Math.max(b.x - x, 0, x - b.x - b.w), Math.max(b.y - y, 0, y - b.y - b.h)); if (q < near) { near = q; hit = b; } } offer({ kind: 'panel', t: h.t, p, hit, x }); }
    let near = .022, pin = null; for (const p of pins.values()) if (p.show > .5 && p.at) { const [r, u] = facing(p.at, [0, 0, 0]), h = onBoard(o, d, p.at, r, u); if (!h) continue; const q = Math.hypot(Math.max(0, Math.abs(h.x) - p.w / 2), Math.max(0, Math.abs(h.y) - p.h / 2)); if (q < near) { near = q; pin = { kind: 'pin', t: h.t, pin: p }; } } if (pin) offer(pin);
    const C = centre(), oc = sub(o, C), b = dot(oc, d), c = dot(oc, oc) - (size * 1.12) ** 2, q = b * b - c; if (q > 0 && !pin) { const t = -b - Math.sqrt(q); if (t > 0) offer({ kind: 'globe', t }); }
    return best;
  }
  // Where a hand is, and how far a hand's movement should carry. A pinch moves
  // in your lap, so it counts for more than a controller's beam does.
  function reach(frame, src, t = 1.4) {
    const ray = frame.getPose(src.targetRaySpace, space), pinch = src.targetRayMode === 'transient-pointer' && src.gripSpace && frame.getPose(src.gripSpace, space); if (pinch) return { at: vec(pinch.transform.position), gain: 2.6 };
    if (!ray) return null; const o = vec(ray.transform.position), d = ahead(ray.transform.matrix); return { at: add(o, d, t), gain: 1, o, d };
  }
  session.addEventListener('selectstart', e => {
    if (!space) return; const ray = e.frame.getPose(e.inputSource.targetRaySpace, space); if (!ray) return; const hit = aim(vec(ray.transform.position), ahead(ray.transform.matrix)), r = reach(e.frame, e.inputSource, hit?.t); if (!r) return;
    const g = { src: e.inputSource, hit, last: r.at, from: r.at, t: hit?.t, moved: 0 }; grabs.set(e.inputSource, g); if (!hit) return;
    if (hit.kind === 'globe' || hit.kind === 'pin') { spin = null; } else if (hit.hit?.slide) { playing = false; tween = null; g.time = time = hit.hit.at(hit.x); stale(); } else if (hit.hit) { hit.p.press = hit.hit; }
  });
  const drop = e => { const g = grabs.get(e.inputSource); grabs.delete(e.inputSource); if (g?.hit?.p) g.hit.p.press = null; return g; };
  session.addEventListener('select', e => { const g = grabs.get(e.inputSource); if (!g?.hit || g.moved > (g.gain > 1 ? .018 : .05)) return; if (g.hit.kind === 'pin') { spin = null; tapPin(g.hit.pin); } else if (g.hit.hit?.act) { g.hit.hit.act(); stale(); } });
  session.addEventListener('selectend', drop); session.addEventListener('inputsourceschange', e => { for (const s of e.removed) drop({ inputSource: s }); });
  function pull(frame, dt) {
    const held = []; for (const g of grabs.values()) { if (!g.hit) continue; const r = reach(frame, g.src, g.t); if (!r) continue; const d = sub(r.at, g.last); g.last = r.at; g.gain = r.gain; g.moved = Math.max(g.moved, len(sub(r.at, g.from))); g.d = d; held.push(g); }
    const turners = held.filter(g => g.hit.kind === 'globe' || g.hit.kind === 'pin');
    if (turners.length === 2) { const [a, b] = turners, w = len(sub(a.last, b.last)), was = len(sub(sub(a.last, a.d), sub(b.last, b.d))); if (was > .02) size = clamp(size * w / was, .3, 1); a.moved = b.moved = 9; spin = null; return; }
    for (const g of held) {
      if (turners.includes(g)) { if (g.moved < .012) continue; tween = null; const k = g.gain / size / D, x = -g.d[0] * k, y = -g.d[1] * k, s = Math.min(1, dt / 60); cam.lon += x; cam.lat = clamp(cam.lat + y, -80, 80); spin ||= { x: 0, y: 0 }; spin.x += (x / dt - spin.x) * s; spin.y += (y / dt - spin.y) * s; }
      else if (g.hit.hit?.slide) { g.time = clamp(g.time + dot(g.d, g.hit.p.r) * g.gain * g.hit.hit.per, 0, 1440); time = Math.round(g.time / 5) * 5; }
      else if (g.hit.p === list && g.moved > .012) { scroll += g.d[1] * g.gain * PX; list.stale = true; }
    }
    if (!turners.length && spin) { cam.lon += spin.x * dt; cam.lat = clamp(cam.lat + spin.y * dt, -80, 80); const f = Math.exp(-dt / 260); spin.x *= f; spin.y *= f; if (H.calm || Math.abs(spin.x) + Math.abs(spin.y) < .001) spin = null; }
  }

  // ---------- every frame ----------
  let stamp = '', drawn = 0; function stale() { stamp = ''; }
  function refresh(t) {
    const key = [Math.floor(now() / 6e4), selected, playing, t - saidT < 3500].join(); if (key !== stamp && t - drawn > 90) { stamp = key; drawn = t; setPins(); for (const p of panels) p.stale = true; }
    for (const p of panels) if (p.stale) { p.stale = false; p.draw(p); p.tex = upload(p.canvas, p.tex || undefined); }
  }
  const sheet = (model, tex, tint) => { P.flat.m4('model', model); P.flat.f('plain', tex ? 0 : 1); P.flat.f('tint', ...tint); if (tex) gl.bindTexture(gl.TEXTURE_2D, tex); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); };
  const line = (a, b, eye, w, tint) => { const v = sub(b, a), l = len(v), mid = add(a, v, .5), u = unit(v), r = unit(cross(u, sub(eye, mid))); sheet(board(mid, r, u, w, l), null, tint); };
  function draw(view, vp) {
    const proj = view.projectionMatrix, V = view.transform.inverse.matrix, eye = vec(view.transform.position), C = centre(); gl.viewport(vp.x, vp.y, vp.width, vp.height);
    const each = p => { p.use(); p.m4('proj', proj); p.m4('view', V); p.f('eye', ...eye); };
    gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.disable(gl.CULL_FACE);
    each(P.star); P.star.f('px', vp.height * proj[5] / 2000); gl.bindVertexArray(stars.v); gl.drawArrays(gl.POINTS, 0, stars.n);
    if (skin && night && elev) {
      gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT); each(P.haze); P.haze.f('at', ...C); P.haze.f('R', size); P.haze.f('color', ...rgb(skin.e.glow)); gl.bindVertexArray(shell.v); gl.drawElements(gl.TRIANGLES, shell.n, gl.UNSIGNED_INT, 0);
      gl.cullFace(gl.BACK); gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND); const s = Globe.sunAt(now());
      each(P.globe); [skin.t, night, elev].forEach((t, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); }); gl.activeTexture(gl.TEXTURE0); P.globe.i('map', 0); P.globe.i('night', 1); P.globe.i('elev', 2);
      P.globe.m3('turn', turn()); P.globe.f('at', ...C); P.globe.f('R', size); P.globe.f('rise', .045); P.globe.f('curve', 1); P.globe.f('sun', s.lon * D, s.lat * D); Globe.look(P.globe.f, skin.e.sky); gl.bindVertexArray(land.v); gl.drawElements(gl.TRIANGLES, land.n, gl.UNSIGNED_INT, 0);
      gl.disable(gl.CULL_FACE);
    }
    gl.enable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); each(P.flat); P.flat.i('img', 0); gl.bindVertexArray(quad);
    const shown = [...pins.values()].filter(p => p.show && p.at).sort((a, b) => a.at[2] - b.at[2]);
    for (const p of shown) line(p.a, p.at, eye, .0012, [1, 1, 1, .6 * p.show]);
    for (const p of shown) { const [r, u] = facing(p.a, eye); sheet(board(add(p.a, p.n, .004), r, u, .009, .009), knob, [...p.hue, p.show]); }
    // labels face the seat, not the eye, so both eyes see the same card
    gl.disable(gl.DEPTH_TEST); for (const p of shown) { const [r, u] = facing(p.at, [0, 0, 0]); sheet(board(p.at, r, u, p.w, p.h), p.tex, [1, 1, 1, p.show]); }
    for (const p of panels) { sheet(p.model, p.tex, [1, 1, 1, 1]); if (p.press) { const b = p.press, W = p.canvas.width, Hh = p.canvas.height, c = add(add(p.c, p.r, ((b.x + b.w / 2) / W - .5) * p.w), p.u, (.5 - (b.y + b.h / 2) / Hh) * p.h); sheet(board(c, p.r, p.u, b.w / PX, b.h / PX), null, [1, 1, 1, .12]); } }
    for (const [a, b] of beams) line(a, b, eye, .002, [1, 1, 1, .5]);
    gl.depthMask(true);
  }
  const knob = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); g.beginPath(); g.arc(32, 32, 29, 0, 7); g.fillStyle = '#fff'; g.fill(); return upload(c); })();
  let beams = [], before = 0;
  function frame(t, f) {
    if (over) return; session.requestAnimationFrame(frame); const dt = clamp(t - before, 1, 60); before = t;
    if (!space) { // sit the globe in front of wherever the person is looking
      const p = f.getViewerPose(room); if (!p) return; const m = p.transform.matrix, yaw = Math.atan2(m[8], m[10]); space = room.getOffsetReferenceSpace(new XRRigidTransform(p.transform.position, { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) })); grabs.clear(); return;
    }
    const pose = f.getViewerPose(space); if (!pose) return;
    if (tween) { const w = tween; w.t0 ??= t; const k = Math.min(1, (t - w.t0) / w.ms); w.step(ease(k)); if (k === 1 && tween === w) tween = null; }
    if (playing) { time = Math.min(1440, time + dt * .06); if (time >= 1440) { playing = false; time = 0; } }
    pull(f, dt); refresh(performance.now()); layPins(dt);
    beams = []; for (const s of session.inputSources) if (s.targetRayMode === 'tracked-pointer' && !s.hand) { const r = f.getPose(s.targetRaySpace, space); if (r) { const o = vec(r.transform.position), d = ahead(r.transform.matrix), h = aim(o, d); beams.push([add(o, d, .05), add(o, d, h ? h.t : 1.2)]); } }
    gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    for (const v of pose.views) { const vp = layer.getViewport(v); if (vp?.width) draw(v, vp); }
  }
  session.addEventListener('end', () => { over = true; live = null; H.resume({ ahead: Math.round(time), earth: earth.id, selected }); gl.getExtension('WEBGL_lose_context')?.loseContext(); });
  session.requestAnimationFrame(frame); pictures().catch(oops); dress(earth).catch(oops);
  return { session, cam, get time() { return time; }, get selected() { return selected; }, get size() { return size; }, get earth() { return earth.id; }, get scroll() { return scroll; }, pins, panels, canvas, gl, ready: () => !!(skin && night && elev) };
}
window.HWC.space = () => live;
})();
