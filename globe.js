// One mesh that is a globe, a flat map, or anything in between.
// `curve` is the curvature: 1 is a sphere, 0 is a sheet of paper.
(() => {
const D = Math.PI / 180;
const VS = `#version 300 es
precision highp float; in vec2 a; uniform float curve, lon0, lat0, scale; uniform vec2 size, shift; out vec2 geo; out vec3 nrm;
void main(){ float k=max(curve,.004), lo=a.x*3.14159265, la=a.y*1.57079633; geo=vec2(lon0+lo,la);
 vec3 p=vec3(cos(k*la)*sin(k*lo),sin(k*la),cos(k*la)*cos(k*lo)); float c=cos(k*lat0), s=sin(k*lat0);
 p=vec3(p.x,p.y*c-p.z*s,p.y*s+p.z*c); nrm=p; vec2 q=p.xy/k*scale;
 gl_Position=vec4((q*2.+shift)/size,(1.-p.z)*.45,1.); }`;
const FS = `#version 300 es
precision highp float; in vec2 geo; in vec3 nrm; out vec4 o; uniform sampler2D map, night; uniform vec2 sun;
uniform float curve,soft,photo,duo,lights,gloss,edge,mode,day,steps,texel; uniform vec3 tint,lo,hi,lit,dusk;
const float PI=3.14159265;
void main(){
 vec2 g=geo, cell=vec2(0), f=vec2(0); vec3 n=normalize(nrm);
 if(mode>.5){ cell=mode<1.5?vec2(2.):vec2(2.5,2.); cell*=PI/180.; vec2 q=g/cell;
  if(mode>1.5){ float x=fract(q.x)-.5; q.y-=.62*abs(x)*2.; } f=fract(q); g=(floor(q)+.5)*cell; }
 vec2 uv=vec2(g.x/(2.*PI)+.5,.5-g.y/PI), raw=vec2(geo.x/(2.*PI)+.5,.5-geo.y/PI); vec2 dx=dFdx(raw), dy=dFdy(raw);
 if(mode>.5){dx=vec2(cell.x/(2.*PI)*.5,0);dy=vec2(0,cell.y/PI*.5);}
 vec3 c=textureGrad(map,uv,dx,dy).rgb*day, l=textureGrad(night,uv,dx,dy).rgb;
 float s=sin(g.y)*sin(sun.y)+cos(g.y)*cos(sun.y)*cos(g.x-sun.x);
 float d=smoothstep(-soft,soft,s+.01); if(steps>0.) d=floor(d*steps+.5)/steps;
 float y=dot(c,vec3(.3,.59,.11)); vec3 dark=c*tint; dark=mix(dark,mix(lo,hi,smoothstep(.45,.95,y)),duo);
 float town=(photo>.5?smoothstep(.09,.42,l.r):mode>.5?smoothstep(.02,.09,l.r):smoothstep(.05,.24,l.r))*smoothstep(1.22,1.1,abs(g.y))*(g.y<-1.?0.:1.), city=town*lights; dark=mix(dark,lit,clamp(city,0.,1.)); dark=mix(dark,l*1.1+vec3(1.,.72,.38)*town*.8+c*.05,photo);
 c=mix(dark,c,d); c+=dusk*exp(-s*s/(soft*soft*1.6))*(.25+y);
 if(mode>1.5){ float x=abs(fract(geo.x/cell.x)-.5)*2.; float gap=smoothstep(0.,.16,x)*smoothstep(1.,.86,x); float row=smoothstep(0.,.22,f.y)*smoothstep(1.,.7,f.y);
  float ply=.5+.5*sin((f.y*2.+x*3.)*6.283); c*=mix(.52,1.06,gap*mix(.35,1.,row))*(.93+.1*ply); }
 else if(mode>.5){ vec2 e=step(vec2(.08),f); c*=mix(.84,1.,e.x*e.y); }
 float z=clamp(n.z,0.,1.), k=smoothstep(.55,1.,curve);
 c*=1.-edge*k*pow(1.-z,2.2);
 float hl=pow(max(dot(n,normalize(vec3(-.42,.5,.78))),0.),42.); c+=gloss*k*hl*(photo>.5?d*smoothstep(.1,.35,c.b-c.r+.12)*.7:.6);
 float a=mix(1.,smoothstep(0.,.02,z),k);
 o=vec4(c*a,a); }`;

// how one Earth looks at night, as uniforms for the shader above
function look(f, sky) {
  for (const n of ['soft', 'photo', 'lights', 'gloss', 'edge', 'mode', 'day', 'steps']) f(n, sky[n] || 0); f('duo', sky.map || 0);
  for (const n of ['tint', 'lo', 'hi', 'lit', 'dusk']) f(n, ...(sky[n] || [0, 0, 0]));
}
function create(canvas) {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: 'low-power' });
  if (!gl) return null;
  const sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(x)); return x; };
  const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(p); gl.useProgram(p);
  const U = {}, loc = n => U[n] ??= gl.getUniformLocation(p, n), f = (n, ...v) => gl['uniform' + v.length + 'f'](loc(n), ...v);
  const NX = 180, NY = 90, v = [], ix = [];
  for (let j = 0; j <= NY; j++) for (let i = 0; i <= NX; i++) v.push(i / NX * 2 - 1, j / NY * 2 - 1);
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { const a = j * (NX + 1) + i, b = a + NX + 1; ix.push(a, a + 1, b, b, a + 1, b + 1); }
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.bindAttribLocation(p, 0, 'a');
  gl.vertexAttribPointer(gl.getAttribLocation(p, 'a'), 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(ix), gl.STATIC_DRAW);
  gl.enable(gl.DEPTH_TEST); gl.clearColor(0, 0, 0, 0);
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  const texture = src => {
    const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8); return t;
  };
  return {
    max: gl.getParameter(gl.MAX_TEXTURE_SIZE), texture, drop: t => gl.deleteTexture(t),
    draw(cam, sky, map, night, sun) {
      const { w, h, dpr } = cam; const W = Math.round(w * dpr), H = Math.round(h * dpr);
      if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
      gl.viewport(0, 0, W, H); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, map); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, night); gl.uniform1i(loc('map'), 0); gl.uniform1i(loc('night'), 1);
      f('curve', cam.curve); f('lon0', (((cam.lon + 180) % 360 + 360) % 360 - 180) * D); f('lat0', cam.lat * D); f('scale', cam.scale); f('size', w, h); f('shift', 0, -cam.dy * 2); f('sun', sun.lon * D, sun.lat * D);
      look(f, sky);
      gl.drawElements(gl.TRIANGLES, ix.length, gl.UNSIGNED_SHORT, 0);
    }
  };
}
// the same projection for pins; returns stage pixels and whether the point faces us
function project(cam, lon, lat) {
  const k = Math.max(cam.curve, .004), lo = (((lon - cam.lon + 180) % 360 + 360) % 360 - 180) * D, la = lat * D, c = Math.cos(k * cam.lat * D), s = Math.sin(k * cam.lat * D);
  const x = Math.cos(k * la) * Math.sin(k * lo), y = Math.sin(k * la), z = Math.cos(k * la) * Math.cos(k * lo);
  return { x: cam.w / 2 + x / k * cam.scale, y: cam.h / 2 + cam.dy - (y * c - z * s) / k * cam.scale, front: y * s + z * c };
}
function sunAt(ms) {
  const d = ms / 864e5 + 2440587.5 - 2451545, g = (357.529 + .98560028 * d) * D, q = 280.459 + .98564736 * d, L = (q + 1.915 * Math.sin(g) + .02 * Math.sin(2 * g)) * D, e = 23.439 * D;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)) / D, lat = Math.asin(Math.sin(e) * Math.sin(L)) / D, st = (18.697374558 + 24.06570982441908 * d) * 15;
  return { lat, lon: ((ra - st + 180) % 360 + 360) % 360 - 180 };
}
// nearest sunrise and sunset to a moment; null when the sun does not cross the horizon that day
function sunTimes(ms, lat, lon) {
  const s = sunAt(ms), off = ((s.lon - lon + 180) % 360 + 360) % 360 - 180, noon = ms + off / 15 * 36e5;
  const c = (Math.sin(-.833 * D) - Math.sin(lat * D) * Math.sin(s.lat * D)) / (Math.cos(lat * D) * Math.cos(s.lat * D));
  if (c > 1) return { dark: true }; if (c < -1) return { light: true };
  const h = Math.acos(c) / D / 15 * 36e5; return { rise: noon - h, set: noon + h };
}
window.Globe = { create, project, sunAt, sunTimes, look, FS };
})();
