// Sonora — Topographical Atlas Suite (20 Unique & Distinct 4K Studio WebGL Shaders)
// Each preset implements a distinct cartographic medium, elevation physics, projection & lighting model.

const TOPO_UTILS = `
float topoRidged(vec2 p) {
  float v = 0.0, a = 0.52, w = 1.0;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 5; i++) {
    float n = 1.0 - abs(noise(p) * 2.0 - 1.0);
    n = n * n * w;
    w = clamp(n * 1.65, 0.0, 1.0);
    v += n * a;
    p = rot * p * 2.08 + vec2(3.1, 1.9);
    a *= 0.5;
  }
  return v;
}

// Analytical WebGL1-safe pixel-scaled contour anti-aliasing & frequency band-limiting (zero fwidth!)
float topoContour(float h, float freq, float gradLen, float thickness) {
  float s = h * freq;
  float px = 2.4 / max(240.0, min(uRes.x, uRes.y));
  float aaW = max(thickness, px * 1.45);
  float dist = abs(fract(s + 0.5) - 0.5) / max(0.035, gradLen * freq);
  float line = 1.0 - smoothstep(aaW * 0.35, aaW * 1.65, dist);
  // Band-limit attenuation when contour density approaches Nyquist pixel pitch (eliminates jagged moire!)
  float nyquistFade = 1.0 - smoothstep(0.28, 0.72, gradLen * freq * px);
  return line * nyquistFade;
}

vec3 topoEqOverlay(vec2 uv, vec3 col, vec3 tint) {
  if (uShowEqLine > 0.5) {
    float nx = clamp(gl_FragCoord.x / max(1.0, uRes.x), 0.0, 1.0);
    float edgeMask = smoothstep(0.03, 0.11, nx) * (1.0 - smoothstep(0.89, 0.97, nx));
    float u = clamp(nx * 0.92 + 0.04, 0.04, 0.96);
    float dx = 0.014;
    float sM3 = fft(clamp(u - dx * 3.0, 0.01, 0.99));
    float sM2 = fft(clamp(u - dx * 2.0, 0.01, 0.99));
    float sM1 = fft(clamp(u - dx,       0.01, 0.99));
    float s0  = fft(u);
    float sP1 = fft(clamp(u + dx,       0.01, 0.99));
    float sP2 = fft(clamp(u + dx * 2.0, 0.01, 0.99));
    float sP3 = fft(clamp(u + dx * 3.0, 0.01, 0.99));
    float sp = sM3 * 0.04 + sM2 * 0.11 + sM1 * 0.21 + s0 * 0.28 + sP1 * 0.21 + sP2 * 0.11 + sP3 * 0.04;
    float spL = sM3 * 0.12 + sM2 * 0.28 + sM1 * 0.36 + s0 * 0.24;
    float spR = s0 * 0.24 + sP1 * 0.36 + sP2 * 0.28 + sP3 * 0.12;
    float ampScale = 0.095;
    float yEq = -0.42 + pow(max(1e-5, sp), 0.92) * ampScale * edgeMask;
    float slope = ((spR - spL) * ampScale) / max(0.01, dx * 3.0);
    float perpD = abs(uv.y - yEq) / sqrt(1.0 + slope * slope * 0.25);
    float px = 1.6 / max(240.0, min(uRes.x, uRes.y));
    float core = 1.0 - smoothstep(px * 0.25, px * 1.75, perpD);
    float glow = exp(-perpD / max(0.004, px * 5.6)) * 0.48;
    vec3 coreCol = mix(tint, vec3(1.0), 0.42);
    col += (coreCol * core * 0.95 + tint * glow) * edgeMask * (0.58 + sp * 0.65);
  }
  return col;
}

vec4 topoFinish(vec3 col) {
  vec3 mapped = acesToneMap(col * 1.05);
  mapped += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  return vec4(mapped, 1.0);
}
`;

export function buildTopoShaders(COMMON_HEADER) {
  const H = COMMON_HEADER + TOPO_UTILS;

  return {
    // 1. Swiss Dufour Cartographic Relief — Iconic 19th-c. Swisstopo oblique relief on archival cream vellum
    topoSwissAlpine3d: H + `
float swissH(vec2 p) {
  float warp = fbm(p * 0.75 + vec2(2.1, -1.4)) * 0.65;
  float peaks = topoRidged(p * 0.95 + warp) * 1.15;
  float valley = fbm(p * 0.55 - vec2(1.3, 2.7)) * 0.45;
  float sp = fft(clamp(fract(length(p) * 0.18), 0.04, 0.92));
  return peaks * (0.88 + uBass * 0.22 + sp * 0.14) + valley - 0.42;
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv * 2.45 + vec2(uFlow * 0.14 + uCam.x * 1.4, uFlow * 0.06 - uCam.y * 1.2);
  float e = 0.008;
  float h = swissH(p);
  float hx = swissH(p + vec2(e, 0.0));
  float hy = swissH(p + vec2(0.0, e));
  vec2 grad = vec2(hx - h, hy - h) / e;
  float gLen = length(grad);
  vec3 n = normalize(vec3(-grad.x * 0.55, -grad.y * 0.55, 1.0));

  // Classic NW 315-deg Swiss Dufour oblique hillshade illumination
  vec3 sunL = normalize(vec3(-0.62, 0.64, 0.45));
  float shade = clamp(dot(n, sunL) * 0.72 + 0.34, 0.0, 1.0);
  float warmLight = smoothstep(0.45, 0.95, shade);

  // Archival Swisstopo hypsometric vellum palette (turquoise alpine river -> meadow -> slate scree -> glacier snow)
  vec3 paper = vec3(0.92, 0.88, 0.80);
  vec3 valleyCol = vec3(0.76, 0.84, 0.74);
  vec3 rockCol = vec3(0.64, 0.59, 0.52);
  vec3 glacierCol = vec3(0.95, 0.97, 0.99);
  vec3 base = mix(valleyCol, paper, smoothstep(0.10, 0.48, h));
  base = mix(base, rockCol, smoothstep(0.45, 0.88, h) * smoothstep(0.35, 1.25, gLen));
  base = mix(base, glacierCol, smoothstep(0.76, 1.08, h));
  // Crisp alpine turquoise glacier melt river in lowest valleys
  float river = smoothstep(0.06, -0.02, h);
  base = mix(base, vec3(0.32, 0.66, 0.74), river * 0.85);

  // Oblique NW illumination & cool blue-violet slope shadow tint
  vec3 col = base * mix(vec3(0.54, 0.60, 0.72), vec3(1.06, 1.01, 0.93), shade);
  col += vec3(0.12, 0.09, 0.04) * warmLight * 0.25;

  // Fine archival sepia intermediate contours + bold engraved index contours every 5th line
  float cFine = topoContour(h, 24.0, gLen, 0.013);
  float cIndex = topoContour(h, 4.8, gLen, 0.024);
  vec3 inkCol = mix(vec3(0.34, 0.23, 0.14), vec3(0.14, 0.32, 0.48), smoothstep(0.75, 1.02, h));
  col = mix(col, inkCol, cFine * 0.46 * (1.0 - river));
  col = mix(col, inkCol * 0.72, cIndex * 0.78 * (1.0 - river));

  // Fine engraved cartographic graticule crosshair ticks & paper fiber grain
  vec2 gr = abs(fract(p * 0.85 + 0.5) - 0.5);
  float crossTick = (smoothstep(0.012, 0.002, gr.x) * smoothstep(0.06, 0.0, gr.y)
                  +  smoothstep(0.012, 0.002, gr.y) * smoothstep(0.06, 0.0, gr.x));
  col = mix(col, vec3(0.28, 0.22, 0.18), clamp(crossTick, 0.0, 1.0) * 0.35);
  col *= 0.96 + 0.06 * noise(gl_FragCoord.xy * 0.25);

  col = topoEqOverlay(uv, col, vec3(0.76, 0.24, 0.14));
  col *= 1.0 - 0.16 * dot(uv, uv);
  gl_FragColor = topoFinish(col * 0.92);
}
`,

    // 2. Airborne LiDAR Elevation Pointcloud Scan — 3D perspective terrain illuminated by sweeping laser scan bar
    topoLidarPointcloud3d: H + `
float lidarH(vec2 p) {
  float m = topoRidged(p * 0.45) * 1.15 + fbm(p * 0.85) * 0.42;
  float sp = fft(clamp(fract(p.x * 0.12 + 0.5), 0.03, 0.94));
  return m * (0.82 + uBass * 0.26 + sp * 0.22) - 0.65;
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec3 ro = vec3(uCam.x * 1.4, 1.55 + uCam.y * 0.55, uFlow * 1.45);
  vec3 rd = normalize(vec3(uv.x, uv.y - 0.34 - uCam.y * 0.22, 1.28));
  rd.xz *= rot2(uCam.x * 0.28);

  vec3 sky = mix(vec3(0.005, 0.014, 0.032), vec3(0.002, 0.005, 0.014), smoothstep(-0.1, 0.55, rd.y));
  vec3 col = sky;

  float t = 0.6;
  bool hit = false;
  for (int i = 0; i < 64; i++) {
    vec3 p = ro + rd * t;
    float d = p.y - lidarH(p.xz);
    if (d < 0.012) { hit = true; break; }
    if (t > 16.0) break;
    t += max(d * 0.52, 0.045);
  }

  if (hit) {
    vec3 hp = ro + rd * t;
    float e = 0.03;
    float h0 = lidarH(hp.xz);
    vec2 g = vec2(lidarH(hp.xz + vec2(e, 0.0)) - h0, lidarH(hp.xz + vec2(0.0, e)) - h0) / e;
    float elev = clamp((h0 + 0.45) * 0.85, 0.0, 1.0);

    // Hypsometric LiDAR classification spectrum (deep indigo -> cyan -> emerald -> gold -> peak white)
    vec3 lCol = mix(vec3(0.08, 0.24, 0.78), vec3(0.04, 0.86, 0.92), smoothstep(0.0, 0.35, elev));
    lCol = mix(lCol, vec3(0.18, 0.96, 0.48), smoothstep(0.32, 0.62, elev));
    lCol = mix(lCol, vec3(1.0, 0.72, 0.16), smoothstep(0.60, 0.85, elev));
    lCol = mix(lCol, vec3(1.0, 0.96, 0.92), smoothstep(0.84, 1.0, elev));

    // Dense discrete airborne LiDAR point returns grid
    vec2 pGrid = hp.xz * 12.0;
    vec2 cell = floor(pGrid);
    vec2 f = fract(pGrid) - 0.5;
    vec2 jitter = (hash22(cell) - 0.5) * 0.45;
    float pt = exp(-dot(f - jitter, f - jitter) * 34.0);
    float contour = topoContour(h0, 12.0, length(g), 0.035);

    // Sweeping airborne LiDAR laser swath bar moving along Z
    float scanZ = ro.z + 2.2 + mod(uTime * 3.8, 12.5);
    float swath = exp(-abs(hp.z - scanZ) * 4.2);

    vec3 surf = vec3(0.008, 0.015, 0.028)
              + lCol * pt * (0.95 + swath * 2.2 + uEnergy * 0.65)
              + lCol * contour * (0.32 + swath * 0.9)
              + vec3(0.65, 0.96, 1.0) * swath * 0.55;
    col = mix(sky, surf, exp(-t * 0.105));
  }

  // Subtle top-right HUD LiDAR elevation scale bar ticks
  float barMask = step(abs(uv.x - 0.72), 0.008) * step(abs(uv.y), 0.28);
  if (barMask > 0.5) {
    float bv = clamp((uv.y + 0.28) / 0.56, 0.0, 1.0);
    vec3 bc = mix(vec3(0.08, 0.32, 0.9), vec3(0.18, 0.96, 0.52), smoothstep(0.0, 0.55, bv));
    bc = mix(bc, vec3(1.0, 0.76, 0.22), smoothstep(0.55, 1.0, bv));
    col = mix(col, bc, 0.72);
  }

  col = topoEqOverlay(uv, col, vec3(0.16, 0.94, 1.0));
  col *= 1.0 - 0.18 * dot(uv, uv);
  gl_FragColor = topoFinish(col);
}
`,

    // 3. Abyssal Bathymetry & Multibeam Trench Sonar — Oceanic ridges with expanding radial ping ring
    topoBathymetrySonar3d: H + `
float bathyH(vec2 p) {
  // Deep central subduction trench flanked by abyssal seamounts & transform ridges
  float trench = -exp(-pow((p.x - sin(p.y * 0.9) * 0.45) * 1.45, 2.0)) * 0.78;
  float seamounts = topoRidged(p * 0.85 + vec2(1.4, -0.8)) * 0.75 + fbm(p * 1.5) * 0.28;
  return trench + seamounts * (0.85 + uBass * 0.22);
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv * 2.5 + vec2(uCam.x * 1.2, uFlow * 0.16 - uCam.y * 1.1);
  float e = 0.008;
  float h = bathyH(p);
  vec2 g = vec2(bathyH(p + vec2(e, 0.0)) - h, bathyH(p + vec2(0.0, e)) - h) / e;
  float gLen = length(g);
  vec3 n = normalize(vec3(-g.x * 0.6, -g.y * 0.6, 1.0));

  float diff = clamp(dot(n, normalize(vec3(-0.45, 0.65, 0.62))), 0.0, 1.0);
  // Deep oceanic bathymetric gradient (hadal navy -> abyssal ultramarine -> seamount teal -> ridge aqua)
  vec3 hadal = vec3(0.006, 0.016, 0.048);
  vec3 abyss = vec3(0.014, 0.068, 0.165);
  vec3 ridge = vec3(0.032, 0.28, 0.42);
  vec3 crest = vec3(0.18, 0.72, 0.76);
  vec3 col = mix(hadal, abyss, smoothstep(-0.65, -0.10, h));
  col = mix(col, ridge, smoothstep(-0.10, 0.36, h));
  col = mix(col, crest, smoothstep(0.36, 0.78, h));
  col *= 0.48 + diff * 0.88;

  // Expanding concentric multibeam acoustic sonar ping wave from center
  float r = length(uv);
  float pingR = fract(uTime * 0.24) * 1.35;
  float ping = exp(-abs(r - pingR) * 26.0) * smoothstep(1.35, 0.15, pingR);
  float pingTrail = smoothstep(pingR - 0.22, pingR, r) * step(r, pingR) * 0.35;

  // Bathymetric depth isobaths (200m fine + 1000m glowing index contours)
  float isoFine = topoContour(h, 22.0, gLen, 0.014);
  float isoMajor = topoContour(h, 4.4, gLen, 0.026);
  float sp = fft(clamp(r * 0.75, 0.02, 0.94));

  col += vec3(0.08, 0.68, 0.88) * isoFine * (0.28 + ping * 1.4 + pingTrail * 0.8);
  col += vec3(0.36, 0.96, 1.0) * isoMajor * (0.68 + ping * 1.8 + sp * 0.55);
  col += vec3(0.24, 0.95, 0.98) * ping * (0.32 + uBass * 0.55);

  // Subtle nautical range circles & bearing crosshairs
  float rangeRings = exp(-abs(fract(r * 3.5) - 0.5) * 120.0) * 0.16;
  float axis = (exp(-abs(uv.x) * 260.0) + exp(-abs(uv.y) * 260.0)) * 0.10;
  col += vec3(0.22, 0.78, 0.95) * (rangeRings + axis);

  col = topoEqOverlay(uv, col, vec3(0.22, 0.96, 1.0));
  col *= 1.0 - 0.22 * dot(uv, uv);
  gl_FragColor = topoFinish(col);
}
`,

    // 4. Thermal Magma Caldera Survey — 3D raymarched stratovolcano & collapsed caldera with FLIR thermal contours
    topoVolcanicCaldera3d: H + `
float calderaH(vec2 p) {
  float r = length(p);
  // Iconic stratovolcano cone with collapsed central caldera crater & radial lava gullies
  float cone = exp(-r * r * 0.42) * 1.45;
  float crater = exp(-r * r * 3.8) * 0.88;
  float gullies = topoRidged(p * 1.25 + vec2(0.0, uFlow * 0.04)) * 0.36;
  float sp = fft(clamp(r * 0.35, 0.02, 0.94));
  return cone - crater + gullies * (0.8 + uMid * 0.25) + sp * 0.08 - 0.38;
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float ang = uTime * 0.14 + uCam.x * 1.1;
  float camR = 3.15;
  vec3 ro = vec3(sin(ang) * camR, 1.55 + uCam.y * 0.65, cos(ang) * camR);
  vec3 target = vec3(0.0, 0.08, 0.0);
  vec3 fwd = normalize(target - ro);
  vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), fwd));
  vec3 up = cross(fwd, right);
  vec3 rd = normalize(fwd * 1.42 + right * uv.x + up * uv.y);

  vec3 sky = mix(vec3(0.08, 0.022, 0.014), vec3(0.012, 0.008, 0.018), smoothstep(-0.08, 0.55, rd.y));
  vec3 col = sky;

  float t = 0.4;
  bool hit = false;
  for (int i = 0; i < 64; i++) {
    vec3 p = ro + rd * t;
    float d = p.y - calderaH(p.xz);
    if (d < 0.008) { hit = true; break; }
    if (t > 12.0) break;
    t += max(d * 0.48, 0.032);
  }

  if (hit) {
    vec3 hp = ro + rd * t;
    float e = 0.025;
    float h0 = calderaH(hp.xz);
    vec2 g = vec2(calderaH(hp.xz + vec2(e, 0.0)) - h0, calderaH(hp.xz + vec2(0.0, e)) - h0) / e;
    vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
    float r = length(hp.xz);

    // Cooled obsidian basalt crust with molten glowing caldera lake & thermal fissures
    float diff = max(dot(n, normalize(vec3(0.4, 0.85, 0.35))), 0.0);
    float magmaLake = smoothstep(0.62, 0.14, r) * smoothstep(0.48, 0.12, h0);
    float crack = smoothstep(0.62, 0.92, topoRidged(hp.xz * 2.8)) * exp(-r * 0.65);
    float iso = topoContour(h0, 14.0, length(g), 0.030);
    float isoMajor = topoContour(h0, 3.5, length(g), 0.045);

    vec3 basalt = vec3(0.032, 0.026, 0.030) * (0.35 + diff * 1.3);
    vec3 lava = mix(vec3(0.95, 0.18, 0.02), vec3(1.0, 0.82, 0.22), clamp(magmaLake + uBass * 0.45, 0.0, 1.0));
    vec3 surf = basalt
              + lava * (magmaLake * (1.8 + uBass * 1.4) + crack * (1.1 + uMid * 0.9))
              + vec3(1.0, 0.42, 0.10) * iso * (0.45 + uEnergy * 0.45)
              + vec3(1.0, 0.78, 0.26) * isoMajor * 0.85;
    col = mix(sky, surf, exp(-t * 0.11));
  }

  // Rising volcanic heat shimmer glow above the caldera rim
  float ventGlow = exp(-dot(uv - vec2(0.0, 0.08), uv - vec2(0.0, 0.08)) * 5.2);
  col += vec3(1.0, 0.32, 0.06) * ventGlow * (0.24 + uBass * 0.34);

  col = topoEqOverlay(uv, col, vec3(1.0, 0.48, 0.14));
  col *= 1.0 - 0.18 * dot(uv, uv);
  gl_FragColor = topoFinish(col);
}
`,

    // 5. Illuminated Kinetic AR Sandbox Table — Tactile micro-granular sand with projected hypsometric rainbow contours
    topoKineticSandtable3d: H + `
float sandH(vec2 p) {
  float d1 = fbm(p * 1.05 + vec2(uFlow * 0.08, 0.0));
  float d2 = fbm(p * 2.15 - vec2(0.0, uFlow * 0.06) + d1 * 1.15);
  float basin = sin(p.x * 1.4) * cos(p.y * 1.2) * 0.18;
  return d1 * 0.65 + d2 * 0.42 + basin + uBass * 0.10 * smoothstep(0.45, 0.85, d1);
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv * 2.3 + vec2(uCam.x * 1.1, -uCam.y * 1.1);
  float e = 0.008;
  float h = sandH(p);
  vec2 g = vec2(sandH(p + vec2(e, 0.0)) - h, sandH(p + vec2(0.0, e)) - h) / e;
  float gLen = length(g);
  vec3 n = normalize(vec3(-g.x * 0.85, -g.y * 0.85, 1.0));

  // Real-time overhead museum AR Sandbox hypsometric color projection
  float t = clamp((h - 0.18) * 1.18, 0.0, 1.0);
  vec3 proj = mix(vec3(0.04, 0.22, 0.68), vec3(0.08, 0.68, 0.82), smoothstep(0.0, 0.24, t));
  proj = mix(proj, vec3(0.88, 0.82, 0.52), smoothstep(0.22, 0.34, t));
  proj = mix(proj, vec3(0.20, 0.68, 0.32), smoothstep(0.34, 0.56, t));
  proj = mix(proj, vec3(0.84, 0.48, 0.18), smoothstep(0.56, 0.78, t));
  proj = mix(proj, vec3(0.96, 0.94, 0.90), smoothstep(0.78, 0.98, t));

  // Fine granular silica sand texture & subtle specular micro-glint
  float grain = hash(floor(gl_FragCoord.xy * 0.85));
  vec3 lightDir = normalize(vec3(-0.48, 0.62, 0.62));
  float diff = clamp(dot(n, lightDir) * 0.62 + 0.44, 0.0, 1.0);
  float spec = pow(max(dot(reflect(-lightDir, n), vec3(0.0, 0.0, 1.0)), 0.0), 24.0) * grain;

  // Projected white AR contour lines + crisp darker water shoreline contour
  float iso = topoContour(h, 20.0, gLen, 0.015);
  float major = topoContour(h, 5.0, gLen, 0.026);
  float waterEdge = exp(-abs(t - 0.24) * 58.0);

  vec3 col = proj * diff * (0.91 + 0.16 * grain) + vec3(1.0, 0.98, 0.92) * spec * 0.28;
  col = mix(col, vec3(0.06, 0.08, 0.12), iso * 0.35);
  col = mix(col, vec3(1.0, 0.99, 0.95), major * 0.65 + waterEdge * 0.75);

  // Subtle projected audio-reactive water ripples in submerged blue basins
  if (t < 0.24) {
    float rip = sin(length(p * 6.0) - uTime * 3.2 + fbm(p * 4.0) * 4.0);
    col += vec3(0.28, 0.86, 1.0) * smoothstep(0.65, 1.0, rip) * (0.16 + uMid * 0.24);
  }

  col = topoEqOverlay(uv, col, vec3(1.0, 0.95, 0.72));
  col *= 1.0 - 0.18 * dot(uv, uv);
  gl_FragColor = topoFinish(col);
}
`,

    // 6. Obsidian & 24k Gold Leaf Relief — Stepped volcanic obsidian architectural sculpture with burnished gold terraces
    topoGoldLeafRelief3d: H + `
float goldH(vec2 p) {
  float h = fbm(p * 1.1 + vec2(uFlow * 0.07, -uFlow * 0.04));
  h += topoRidged(p * 0.72 + vec2(2.4, -1.7)) * 0.58;
  return h * (0.86 + uBass * 0.20);
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv * 2.25 + vec2(uCam.x * 1.2, -uCam.y * 1.2);
  float e = 0.007;
  float h = goldH(p);
  vec2 g = vec2(goldH(p + vec2(e, 0.0)) - h, goldH(p + vec2(0.0, e)) - h) / e;
  float gLen = length(g);

  // Quantized stepped obsidian relief plates with micro-bevel normal
  float layers = 14.0;
  float stepH = floor(h * layers) / layers;
  float fracH = fract(h * layers);
  float edgeBevel = smoothstep(0.0, 0.12, fracH) * smoothstep(1.0, 0.88, fracH);
  vec3 n = normalize(vec3(-g.x * (1.2 - edgeBevel * 0.85), -g.y * (1.2 - edgeBevel * 0.85), 1.0));

  // Warm museum directional gallery key spotlight + cool rim
  vec3 keyL = normalize(vec3(-0.55 + sin(uTime * 0.35) * 0.25, 0.65, 0.52));
  vec3 viewV = vec3(0.0, 0.0, 1.0);
  float diff = max(dot(n, keyL), 0.0);
  float spec = pow(max(dot(reflect(-keyL, n), viewV), 0.0), 48.0);
  float slateGrain = noise(p * 28.0) * 0.5 + noise(p * 72.0) * 0.5;

  // Matte volcanic obsidian plates with subtle terraced elevation tint
  vec3 obsidian = vec3(0.022, 0.024, 0.030) * (0.72 + 0.55 * stepH) * (0.88 + 0.24 * slateGrain);
  obsidian += vec3(0.055, 0.060, 0.075) * diff + vec3(0.20, 0.22, 0.26) * spec * 0.28;

  // Razor-sharp 24k burnished gold-leaf contour inlays along every terrace step
  float goldLine = topoContour(h, layers, gLen, 0.022);
  float goldFine = topoContour(h, layers * 2.0, gLen, 0.010);
  float sp = fft(clamp(stepH, 0.04, 0.94));
  float glint = 0.65 + 0.55 * sin(dot(p, vec2(4.2, -3.1)) + uTime * 1.4) + spec * 1.8;
  vec3 gold24k = mix(vec3(0.76, 0.52, 0.12), vec3(1.0, 0.88, 0.44), clamp(glint * 0.65, 0.0, 1.0));

  // Ambient occlusion shadow tucked under each stepped plate
  float ao = smoothstep(0.0, 0.22, fracH);
  vec3 col = obsidian * (0.42 + 0.58 * ao);
  col += gold24k * goldLine * (1.25 + sp * 0.95 + uBass * 0.45);
  col += gold24k * goldFine * 0.28;

  col = topoEqOverlay(uv, col, vec3(1.0, 0.82, 0.36));
  col *= 1.0 - 0.20 * dot(uv, uv);
  gl_FragColor = topoFinish(col);
}
`,

    // 7. Valles Marineris Mars MOLA Relief — 3D raymarched Martian rift canyon & craters with NASA altimetry grid
    topoMartianCanyon3d: H + `
float marsH(vec2 p) {
  // Deep tectonic Martian rift canyon + circular ancient impact crater rim
  float canyon = -exp(-pow((p.x - sin(p.y * 0.55) * 0.72) * 1.15, 2.0)) * 0.92;
  float mesa = smoothstep(0.25, 0.75, fbm(p * 0.65)) * 0.72;
  float cr = length(p - vec2(1.45, floor(p.y * 0.25 + 0.5) * 4.0));
  float crater = exp(-pow((cr - 0.55) * 5.2, 2.0)) * 0.28 - smoothstep(0.55, 0.15, cr) * 0.26;
  return canyon + mesa + crater + topoRidged(p * 1.4) * 0.18 - 0.22;
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec3 ro = vec3(sin(uFlow * 0.32) * 0.55 + uCam.x * 1.1, 1.38 + uCam.y * 0.55, uFlow * 1.15);
  vec3 rd = normalize(vec3(uv.x, uv.y - 0.28 - uCam.y * 0.22, 1.32));
  rd.xz *= rot2(uCam.x * 0.26);

  // Dusty butterscotch-ochre Martian twilight atmosphere
  vec3 sky = mix(vec3(0.46, 0.22, 0.12), vec3(0.08, 0.04, 0.05), smoothstep(-0.04, 0.55, rd.y));
  vec3 col = sky;

  float t = 0.45;
  bool hit = false;
  for (int i = 0; i < 62; i++) {
    vec3 p = ro + rd * t;
    float d = p.y - marsH(p.xz);
    if (d < 0.010) { hit = true; break; }
    if (t > 15.0) break;
    t += max(d * 0.50, 0.038);
  }

  if (hit) {
    vec3 hp = ro + rd * t;
    float e = 0.028;
    float h0 = marsH(hp.xz);
    vec2 g = vec2(marsH(hp.xz + vec2(e, 0.0)) - h0, marsH(hp.xz + vec2(0.0, e)) - h0) / e;
    vec3 n = normalize(vec3(-g.x, 1.0, -g.y));

    vec3 sunL = normalize(vec3(-0.72, 0.44, 0.52));
    float diff = max(dot(n, sunL), 0.0);
    // Stratified iron-oxide Martian sedimentary cliff bands
    float strata = 0.5 + 0.5 * sin(hp.y * 28.0 + noise(hp.xz * 2.0) * 3.0);
    vec3 regolith = mix(vec3(0.32, 0.11, 0.06), vec3(0.74, 0.34, 0.16), smoothstep(-0.6, 0.55, h0));
    regolith = mix(regolith, vec3(0.88, 0.56, 0.34), strata * 0.28);

    // NASA MOLA orbital laser altimetry contour lines & scanning swath
    float iso = topoContour(h0, 12.0, length(g), 0.024);
    float scan = exp(-abs(hp.z - (ro.z + 2.5 + mod(uTime * 3.0, 10.0))) * 3.6);
    vec3 surf = regolith * (0.24 + diff * 1.25)
              + vec3(0.98, 0.82, 0.52) * iso * (0.38 + scan * 1.15 + uMid * 0.35)
              + vec3(0.32, 0.88, 1.0) * scan * 0.42;
    col = mix(sky, surf, exp(-t * 0.11));
  }

  col = topoEqOverlay(uv, col, vec3(1.0, 0.58, 0.28));
  col *= 1.0 - 0.16 * dot(uv, uv);
  gl_FragColor = topoFinish(col);
}
`,

    // 8. Greenland Sub-Glacial Ice Sheet Radar — Translucent glacial sapphire ice with crevasses & white isolines
    topoGlacierIceSheet3d: H + `
float iceH(vec2 p) {
  float dome = fbm(p * 0.72 + vec2(uFlow * 0.06, 0.0)) * 0.85;
  float crev = topoRidged(p * 1.55 - vec2(1.2, uFlow * 0.04)) * 0.46;
  return dome + crev * (0.82 + uHigh * 0.24);
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv * 2.35 + vec2(uCam.x * 1.15, -uCam.y * 1.15);
  float e = 0.008;
  float h = iceH(p);
  vec2 g = vec2(iceH(p + vec2(e, 0.0)) - h, iceH(p + vec2(0.0, e)) - h) / e;
  float gLen = length(g);
  vec3 n = normalize(vec3(-g.x * 0.72, -g.y * 0.72, 1.0));

  vec3 sunL = normalize(vec3(-0.52, 0.74, 0.42));
  float diff = clamp(dot(n, sunL), 0.0, 1.0);
  float spec = pow(max(dot(reflect(-sunL, n), vec3(0.0, 0.0, 1.0)), 0.0), 42.0);
  // Subsurface glacial blue scattering inside deep crevasses
  float crevasse = smoothstep(0.68, 0.28, h);
  vec3 deepIce = vec3(0.04, 0.28, 0.56);
  vec3 midIce = vec3(0.32, 0.74, 0.92);
  vec3 snowCap = vec3(0.92, 0.97, 1.0);

  vec3 col = mix(deepIce, midIce, smoothstep(0.28, 0.72, h));
  col = mix(col, snowCap, smoothstep(0.70, 1.12, h));
  col = col * (0.45 + diff * 0.78) + vec3(0.75, 0.96, 1.0) * spec * 0.48;
  col += vec3(0.08, 0.56, 0.92) * crevasse * (0.28 + uBass * 0.35);

  // Ice-penetrating radar elevation contours & acoustic depth sweep
  float isoFine = topoContour(h, 24.0, gLen, 0.013);
  float isoIndex = topoContour(h, 4.8, gLen, 0.025);
  float sweep = exp(-abs(uv.x - (fract(uTime * 0.16) * 2.2 - 1.1)) * 18.0);
  col = mix(col, vec3(0.04, 0.20, 0.42), isoFine * 0.32);
  col = mix(col, vec3(1.0, 1.0, 1.0), isoIndex * 0.72);
  col += vec3(0.35, 0.92, 1.0) * sweep * (0.28 + uMid * 0.45);

  col = topoEqOverlay(uv, col, vec3(0.42, 0.94, 1.0));
  col *= 1.0 - 0.18 * dot(uv, uv);
  gl_FragColor = topoFinish(col);
}
`,

    // 9. Laser-Cut Baltic Birch Architectural Model — Stepped physical CNC plywood topography with charred edges
    topoSteppedWoodModel3d: H + `
float woodH(vec2 p) {
  float h = fbm(p * 0.92 + vec2(uFlow * 0.05, 0.0)) * 0.92
          + sin(p.x * 1.15) * cos(p.y * 0.95) * 0.18;
  return h * (0.90 + uBass * 0.16);
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv * 2.3 + vec2(uCam.x * 1.1, -uCam.y * 1.1);
  float e = 0.008;
  float h = woodH(p);
  vec2 g = vec2(woodH(p + vec2(e, 0.0)) - h, woodH(p + vec2(0.0, e)) - h) / e;
  float gLen = length(g);

  // 16 physical laser-cut Baltic birch plywood strata plates
  float layers = 16.0;
  float lvl = floor(h * layers);
  float fracL = fract(h * layers);

  // Directional birch wood-grain fibers rotated slightly per ply layer
  vec2 gp = rot2(lvl * 0.62) * p;
  float grain = sin(gp.y * 55.0 + fbm(gp * vec2(2.2, 9.0)) * 8.5) * 0.5 + 0.5;
  float fineFib = noise(gp * vec2(8.0, 64.0));

  // Warm blonde Baltic birch tone graduating slightly brighter on upper studio-lit tiers
  vec3 birchLight = vec3(0.88, 0.74, 0.55);
  vec3 birchDark = vec3(0.70, 0.53, 0.36);
  vec3 wood = mix(birchDark, birchLight, grain * 0.65 + fineFib * 0.35);
  wood *= 0.68 + 0.42 * clamp(lvl / layers, 0.0, 1.0);

  // Soft cast drop-shadow from each upper plywood sheet onto the terrace below
  vec2 shOffset = vec2(-0.022, 0.026);
  float hShadow = woodH(p - shOffset);
  float castShadow = smoothstep(lvl + 0.95, lvl + 1.05, hShadow * layers);
  wood *= 1.0 - castShadow * 0.46;

  // Dark laser-charred birch edge along every physical step perimeter
  float charEdge = topoContour(h, layers, gLen, 0.022);
  float innerHighlight = smoothstep(0.06, 0.16, fracL) * smoothstep(0.32, 0.16, fracL);
  vec3 col = mix(wood, vec3(0.16, 0.09, 0.05), charEdge * 0.88);
  col += vec3(0.10, 0.08, 0.05) * innerHighlight * 0.35;

  // Warm studio drafting-lamp highlight
  float lamp = exp(-dot(uv - vec2(-0.32, 0.28), uv - vec2(-0.32, 0.28)) * 1.4);
  col *= 0.84 + lamp * 0.32;

  col = topoEqOverlay(uv, col, vec3(0.88, 0.42, 0.14));
  col *= 1.0 - 0.18 * dot(uv, uv);
  gl_FragColor = topoFinish(col * 0.96);
}
`,

    // 10. Tactical 3D Vector Terrain Mesh — Perspective SAR wireframe valley with hidden-line occlusion
    topoWireframeValley3d: H + `
float wireH(vec2 p) {
  float valley = smoothstep(0.25, 2.2, abs(p.x - sin(p.y * 0.35) * 0.8)) * 1.15;
  float ridges = topoRidged(p * 0.48) * 0.85;
  float sp = fft(clamp(abs(p.x) * 0.28, 0.03, 0.94));
  return valley * (0.65 + ridges * (0.75 + uBass * 0.35)) + sp * 0.24 - 0.55;
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec3 ro = vec3(sin(uFlow * 0.22) * 0.42 + uCam.x * 1.0, 0.95 + uCam.y * 0.45, uFlow * 1.75);
  vec3 rd = normalize(vec3(uv.x, uv.y - 0.16 - uCam.y * 0.18, 1.32));
  rd.xz *= rot2(uCam.x * 0.25);

  vec3 bg = mix(vec3(0.008, 0.028, 0.022), vec3(0.002, 0.008, 0.010), smoothstep(-0.05, 0.55, rd.y));
  vec3 col = bg;

  float t = 0.5;
  bool hit = false;
  for (int i = 0; i < 64; i++) {
    vec3 p = ro + rd * t;
    float d = p.y - wireH(p.xz);
    if (d < 0.010) { hit = true; break; }
    if (t > 17.0) break;
    t += max(d * 0.48, 0.040);
  }

  if (hit) {
    vec3 hp = ro + rd * t;
    float h0 = wireH(hp.xz);
    // Perspective-aware pixel-scaled anti-aliased wireframe grid & band-limited altitude contours (zero jagged aliasing!)
    float minDim = max(320.0, min(uRes.x, uRes.y));
    float cellPx = clamp((t * 2.2 * 2.2) / minDim, 0.008, 0.24);
    float bandFade = 1.0 - smoothstep(0.10, 0.24, cellPx);
    vec2 gx = abs(fract(hp.xz * 2.2 + 0.5) - 0.5);
    float lineW = max(0.018, cellPx * 1.15);
    float gridX = (1.0 - smoothstep(lineW * 0.35, lineW * 1.65, gx.x)) * bandFade;
    float gridZ = (1.0 - smoothstep(lineW * 0.35, lineW * 1.65, gx.y)) * bandFade;
    float wire = max(gridX, gridZ);
    float altW = max(0.025, cellPx * 1.35);
    float altIso = (1.0 - smoothstep(altW * 0.35, altW * 1.7, abs(fract(h0 * 6.5 + 0.5) - 0.5))) * bandFade;
    // Amber peak warning above terrain-clearance threshold
    vec3 wCol = mix(vec3(0.10, 0.95, 0.56), vec3(1.0, 0.68, 0.14), smoothstep(0.18, 0.72, h0));
    vec3 surf = vec3(0.004, 0.012, 0.010)
              + wCol * wire * (0.92 + uEnergy * 0.55)
              + vec3(0.28, 1.0, 0.74) * altIso * 0.42;
    col = mix(bg, surf, exp(-t * 0.095));
  }

  // Subtle aerospace pitch-ladder crosshair reticle
  float ret = (exp(-abs(uv.x) * 280.0) * step(abs(uv.y), 0.045)
             + exp(-abs(uv.y) * 280.0) * step(abs(uv.x), 0.045)) * 0.32;
  col += vec3(0.24, 1.0, 0.68) * ret;

  col = topoEqOverlay(uv, col, vec3(0.18, 1.0, 0.62));
  col *= 1.0 - 0.18 * dot(uv, uv);
  gl_FragColor = topoFinish(col);
}
`,

    // 11. Pacific Coral Atoll Hydrography — Aerial turquoise lagoon, breaking reef surf & abyssal drop-off contours
    topoCoralAtollLagoon3d: H + `
float atollH(vec2 p) {
  float r = length(p);
  float a = atan(p.y, p.x);
  float ringRad = 0.72 + 0.12 * sin(a * 3.0 + 0.5) + 0.08 * cos(a * 5.0 - 1.1) + fbm(p * 1.6) * 0.16;
  float reef = exp(-pow((r - ringRad) * 4.2, 2.0)) * 0.88;
  float lagoon = smoothstep(ringRad + 0.1, ringRad - 0.28, r) * 0.34;
  float detail = fbm(p * 2.8 + vec2(uFlow * 0.04, 0.0)) * 0.24;
  return reef + lagoon + detail - 0.52 + uBass * 0.05 * reef;
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = rot2(uTime * 0.025 + uCam.x * 0.6) * (uv * 2.25) + vec2(0.0, -uCam.y * 0.6);
  float e = 0.008;
  float h = atollH(p);
  vec2 g = vec2(atollH(p + vec2(e, 0.0)) - h, atollH(p + vec2(0.0, e)) - h) / e;
  float gLen = length(g);

  // Tropical Pacific bathymetric & island color strata
  vec3 deepOcean = vec3(0.010, 0.045, 0.14);
  vec3 reefSlope = vec3(0.015, 0.22, 0.44);
  vec3 lagoonTurq = vec3(0.06, 0.72, 0.74);
  vec3 coralSand = vec3(0.94, 0.88, 0.72);
  vec3 palmCanopy = vec3(0.14, 0.44, 0.20);

  vec3 col = mix(deepOcean, reefSlope, smoothstep(-0.44, -0.15, h));
  col = mix(col, lagoonTurq, smoothstep(-0.15, 0.14, h));
  col = mix(col, coralSand, smoothstep(0.16, 0.28, h));
  col = mix(col, palmCanopy, smoothstep(0.32, 0.48, h));

  // Animated concentric white reef surf waves breaking on outer coral shelf
  float surfZone = smoothstep(0.04, 0.14, h) * smoothstep(0.24, 0.14, h);
  float foam = smoothstep(0.55, 0.95, sin(h * 58.0 - uTime * 3.6 + fbm(p * 8.0) * 3.0));
  col = mix(col, vec3(0.98, 1.0, 1.0), surfZone * foam * (0.65 + uHigh * 0.35));

  // Underwater turquoise caustic shimmer in shallow lagoon
  float caustic = smoothstep(0.62, 0.98, sin(p.x * 16.0 + uTime) * sin(p.y * 16.0 - uTime * 0.8));
  col += vec3(0.24, 0.92, 0.92) * caustic * smoothstep(-0.18, 0.12, h) * smoothstep(0.22, 0.06, h) * 0.18;

  // Crisp hydrographic depth contour lines in deep abyssal ocean
  float iso = topoContour(h, 18.0, gLen, 0.013);
  col += vec3(0.28, 0.82, 0.96) * iso * smoothstep(0.12, -0.25, h) * 0.48;

  col = topoEqOverlay(uv, col, vec3(0.24, 0.96, 0.92));
  col *= 1.0 - 0.18 * dot(uv, uv);
  gl_FragColor = topoFinish(col);
}
`,

    // 12. Tectonic Ridge & Seismic Wavefield — Subduction fault with concentric propagating P/S-wave shockwaves
    topoSeismicFaultline3d: H + `
float seismicH(vec2 p) {
  float fault = p.y - sin(p.x * 1.2) * 0.38;
  float slip = smoothstep(-0.25, 0.25, fault) * 0.35;
  float ridge = topoRidged(p * 1.1 + vec2(slip, 0.0)) * 0.82;
  // Concentric seismic P-wave & S-wave surface deformation ripples radiating from epicenter
  float r = length(p - vec2(uCam.x * 0.5, -uCam.y * 0.5));
  float pWave = sin(r * 16.0 - uTime * 5.2) * exp(-r * 0.72) * (0.04 + uBass * 0.12);
  return ridge + slip + pWave;
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv * 2.4 + vec2(uCam.x * 0.6, -uCam.y * 0.6);
  float e = 0.008;
  float h = seismicH(p);
  vec2 g = vec2(seismicH(p + vec2(e, 0.0)) - h, seismicH(p + vec2(0.0, e)) - h) / e;
  float gLen = length(g);
  vec3 n = normalize(vec3(-g.x * 0.75, -g.y * 0.75, 1.0));

  float diff = clamp(dot(n, normalize(vec3(-0.5, 0.65, 0.55))), 0.0, 1.0);
  vec3 col = vec3(0.032, 0.036, 0.046) * (0.45 + diff * 1.15);

  // Glowing tectonic fault rupture seam + propagating P-wave / S-wave epicenter rings
  float fault = abs(p.y - sin(p.x * 1.2) * 0.38);
  float faultGlow = exp(-fault * 14.0);
  float r = length(p - vec2(uCam.x * 0.5, -uCam.y * 0.5));
  float ring1 = exp(-abs(r - fract(uTime * 0.34) * 2.8) * 18.0);
  float ring2 = exp(-abs(r - fract(uTime * 0.34 + 0.5) * 2.8) * 18.0);

  float isoFine = topoContour(h, 22.0, gLen, 0.014);
  float isoIndex = topoContour(h, 4.4, gLen, 0.025);

  col += vec3(0.45, 0.56, 0.68) * isoFine * 0.35;
  col += vec3(0.95, 0.74, 0.32) * isoIndex * (0.58 + uMid * 0.45);
  col += vec3(1.0, 0.22, 0.14) * faultGlow * (0.95 + uBass * 1.35);
  col += vec3(1.0, 0.36, 0.16) * (ring1 + ring2 * 0.7) * (0.65 + uBass * 0.95);
  // Pulsing epicenter crosshair beacon
  float epi = exp(-r * 22.0) * (1.2 + uBass * 1.6);
  col += vec3(1.0, 0.85, 0.45) * epi;

  col = topoEqOverlay(uv, col, vec3(1.0, 0.32, 0.18));
  col *= 1.0 - 0.18 * dot(uv, uv);
  gl_FragColor = topoFinish(col);
}
`,

    // 13. Sumi-e Ink Wash Mountain Scrolls — Poetic Japanese ink-wash ridges on washi paper with vermilion contours
    topoJapaneseSumiInk3d: H + `
float sumiH(vec2 p) {
  return topoRidged(p * 0.82 + vec2(uFlow * 0.05, 0.0)) * 0.95
       + fbm(p * 1.55) * 0.35;
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv * 2.3 + vec2(uCam.x * 1.0, -uCam.y * 0.8);
  float e = 0.009;
  float h = sumiH(p);
  vec2 g = vec2(sumiH(p + vec2(e, 0.0)) - h, sumiH(p + vec2(0.0, e)) - h) / e;
  float gLen = length(g);

  // Textured warm handmade Japanese Kozo washi paper
  float fiber = noise(gl_FragCoord.xy * 0.18) * 0.6 + noise(gl_FragCoord.xy * 0.65) * 0.4;
  vec3 washi = vec3(0.93, 0.89, 0.81) * (0.94 + 0.08 * fiber);

  // Layered sumi-e charcoal ink wash mountains fading into drifting valley mist
  float mist = smoothstep(0.25, 0.72, fbm(p * 0.85 + vec2(-uTime * 0.05, 0.3)));
  float inkDensity = smoothstep(0.32, 0.95, h) * (1.0 - mist * 0.55);
  vec3 sumiInk = vec3(0.07, 0.08, 0.10);
  vec3 col = mix(washi, sumiInk, inkDensity * 0.86);

  // Calligraphic dry-brush charcoal ridge crests
  float ridgeLine = smoothstep(0.55, 1.35, gLen) * smoothstep(0.55, 0.95, h);
  col = mix(col, vec3(0.03, 0.035, 0.045), ridgeLine * 0.55);

  // Delicate Japanese cinnabar vermilion red elevation isolines + ink contour lines
  float isoFine = topoContour(h, 18.0, gLen, 0.012);
  float isoVerm = topoContour(h, 4.5, gLen, 0.022);
  col = mix(col, vec3(0.18, 0.19, 0.21), isoFine * 0.32 * (1.0 - mist * 0.6));
  col = mix(col, vec3(0.82, 0.16, 0.12), isoVerm * (0.68 + uBass * 0.25));

  // Subtle vermilion artist hanko seal stamp in bottom-right corner
  vec2 sealP = uv - vec2(0.68, -0.34);
  float sealBox = step(abs(sealP.x), 0.032) * step(abs(sealP.y), 0.032);
  float sealInner = step(abs(sealP.x), 0.024) * step(abs(sealP.y), 0.024);
  float sealGlyph = step(0.5, sin(sealP.x * 160.0) * cos(sealP.y * 160.0));
  col = mix(col, vec3(0.78, 0.14, 0.10), (sealBox - sealInner * sealGlyph) * 0.82);

  col = topoEqOverlay(uv, col, vec3(0.84, 0.18, 0.14));
  col *= 1.0 - 0.16 * dot(uv, uv);
  gl_FragColor = topoFinish(col * 0.94);
}
`,

    // 14. Lunar Mare & Tycho Altimetry — High-contrast raking-sunlight lunar crater with selenographic contours
    topoMoonCraterLro3d: H + `
float lunarH(vec2 p) {
  float r = length(p);
  // Multi-ring Tycho-style lunar impact crater: terraced rim, flat mare floor, central rebound peak
  float bowl = -smoothstep(0.92, 0.24, r) * 0.62;
  float rim = exp(-pow((r - 0.86) * 4.8, 2.0)) * 0.52;
  float peak = exp(-r * r * 32.0) * 0.34;
  // Secondary micro-craters + ejecta blanket roughness
  vec2 c2 = fract(p * 1.45) - 0.5;
  float r2 = length(c2);
  float micro = (exp(-pow((r2 - 0.22) * 14.0, 2.0)) * 0.06 - smoothstep(0.22, 0.05, r2) * 0.06) * step(0.52, hash(floor(p * 1.45)));
  return bowl + rim + peak + micro + fbm(p * 2.2) * 0.16;
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv * 2.2 + vec2(uCam.x * 0.95, -uCam.y * 0.95);
  float e = 0.007;
  float h = lunarH(p);
  vec2 g = vec2(lunarH(p + vec2(e, 0.0)) - h, lunarH(p + vec2(0.0, e)) - h) / e;
  float gLen = length(g);
  vec3 n = normalize(vec3(-g.x * 1.25, -g.y * 1.25, 1.0));

  // Dramatic low-angle raking lunar solar terminator light
  float sunAng = 0.55 + sin(uTime * 0.16) * 0.28;
  vec3 sunL = normalize(vec3(cos(sunAng), sin(sunAng), 0.26));
  float diff = smoothstep(-0.04, 0.72, dot(n, sunL));
  float dust = noise(p * 24.0) * 0.5 + noise(p * 68.0) * 0.5;

  // Bright radial crater ejecta rays & stark lunar regolith albedo
  float a = atan(p.y, p.x);
  float rays = smoothstep(0.65, 0.98, sin(a * 11.0 + fbm(p * 3.0) * 2.4)) * smoothstep(0.75, 1.6, length(p)) * 0.14;
  vec3 regolith = vec3(0.56, 0.58, 0.62) * (0.82 + 0.34 * dust) + rays;
  vec3 col = regolith * (0.04 + diff * 1.18);

  // Apollo-era silver-cyan selenographic elevation contours & coordinate graticule
  float iso = topoContour(h, 18.0, gLen, 0.013);
  float isoMajor = topoContour(h, 4.5, gLen, 0.022);
  col += vec3(0.42, 0.74, 0.98) * iso * 0.28;
  col += vec3(0.78, 0.92, 1.0) * isoMajor * (0.58 + uHigh * 0.35);

  vec2 gr = abs(fract(p * 1.1 + 0.5) - 0.5);
  float crossTick = smoothstep(0.01, 0.002, gr.x) * smoothstep(0.04, 0.0, gr.y)
                  + smoothstep(0.01, 0.002, gr.y) * smoothstep(0.04, 0.0, gr.x);
  col += vec3(0.72, 0.88, 1.0) * clamp(crossTick, 0.0, 1.0) * 0.32;

  col = topoEqOverlay(uv, col, vec3(0.68, 0.88, 1.0));
  col *= 1.0 - 0.18 * dot(uv, uv);
  gl_FragColor = topoFinish(col);
}
`,

    // 15. Yuanyang Mist Rice Terraces — Flooded stepped hillside mirror pools reflecting golden sunrise sky
    topoEmeraldTerraces3d: H + `
float riceH(vec2 p) {
  float h = fbm(p * 0.82 + vec2(uFlow * 0.04, -uFlow * 0.03)) * 1.12
          + sin(p.x * 1.3 + p.y * 0.8) * 0.16;
  return h * (0.90 + uBass * 0.12);
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv * 2.2 + vec2(uCam.x * 1.0, -uCam.y * 1.0);
  float e = 0.008;
  float h = riceH(p);
  vec2 g = vec2(riceH(p + vec2(e, 0.0)) - h, riceH(p + vec2(0.0, e)) - h) / e;
  float gLen = length(g);

  float tiers = 18.0;
  float tierId = floor(h * tiers);
  float fracT = fract(h * tiers);

  // Each flooded terrace acts as a still sky mirror reflecting warm golden dawn, rose mist & alpine blue
  float skyGrad = clamp(uv.y * 0.7 + 0.5 + sin(tierId * 1.3) * 0.08, 0.0, 1.0);
  vec3 waterRef = mix(vec3(0.98, 0.62, 0.34), vec3(0.88, 0.52, 0.62), smoothstep(0.15, 0.55, skyGrad));
  waterRef = mix(waterRef, vec3(0.24, 0.54, 0.78), smoothstep(0.55, 0.95, skyGrad));
  // Gentle harmonic water breeze ripples inside each pool
  float ripple = sin(p.x * 26.0 + p.y * 18.0 - uTime * 2.2 + tierId) * 0.04;
  float sp = fft(clamp(fract(tierId * 0.09), 0.03, 0.94));
  waterRef *= 0.84 + 0.24 * hash(vec2(tierId, 3.1)) + ripple + sp * 0.18;

  // Lush sculpted emerald earth & rice-shoot bund walls separating every flooded contour pool
  float bund = topoContour(h, tiers, gLen, 0.036);
  vec3 emeraldBund = mix(vec3(0.08, 0.28, 0.12), vec3(0.22, 0.56, 0.20), smoothstep(0.0, 0.5, fracT));
  vec3 col = mix(waterRef, emeraldBund, bund * 0.94);

  // Soft morning valley mist drifting gently across lower basins
  float mist = smoothstep(0.52, 0.12, h) * (0.4 + 0.6 * fbm(p * 1.4 + vec2(uTime * 0.04, 0.0)));
  col = mix(col, vec3(0.95, 0.86, 0.78), mist * 0.42);

  col = topoEqOverlay(uv, col, vec3(1.0, 0.82, 0.48));
  col *= 1.0 - 0.16 * dot(uv, uv);
  gl_FragColor = topoFinish(col);
}
`,

    // 16. Cyanotype Civil Engineering Blueprint Plat — Prussian blue blueprint paper with chalk-white survey contours
    topoBlueprintSurvey3d: H + `
float platH(vec2 p) {
  float h = fbm(p * 0.92 + vec2(uFlow * 0.06, 0.0)) * 0.88
          + topoRidged(p * 0.68 - vec2(1.1, 2.2)) * 0.52;
  return h * (0.88 + uBass * 0.18);
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv * 2.4 + vec2(uCam.x * 1.15, -uCam.y * 1.15);
  float e = 0.008;
  float h = platH(p);
  vec2 g = vec2(platH(p + vec2(e, 0.0)) - h, platH(p + vec2(0.0, e)) - h) / e;
  float gLen = length(g);

  // Classic Prussian-blue architectural cyanotype blueprint paper with linen grain
  float linen = noise(gl_FragCoord.xy * vec2(0.6, 0.12)) * 0.5 + noise(gl_FragCoord.xy * vec2(0.12, 0.6)) * 0.5;
  vec3 col = mix(vec3(0.035, 0.145, 0.34), vec3(0.055, 0.21, 0.46), clamp(h * 0.65, 0.0, 1.0));
  col *= 0.92 + 0.14 * linen;

  // Pixel-scaled anti-aliased drafting engineering grid (minor & major cadastral survey lines)
  float pxG = 2.4 / max(240.0, min(uRes.x, uRes.y));
  vec2 gMinor = abs(fract(p * 4.0 + 0.5) - 0.5);
  vec2 gMajor = abs(fract(p * 1.0 + 0.5) - 0.5);
  float wMin = max(0.014, pxG * 4.2);
  float wMaj = max(0.009, pxG * 1.5);
  float gridM = max(1.0 - smoothstep(wMin * 0.35, wMin * 1.55, gMinor.x), 1.0 - smoothstep(wMin * 0.35, wMin * 1.55, gMinor.y));
  float gridL = max(1.0 - smoothstep(wMaj * 0.35, wMaj * 1.55, gMajor.x), 1.0 - smoothstep(wMaj * 0.35, wMaj * 1.55, gMajor.y));
  col += vec3(0.28, 0.58, 0.88) * gridM * 0.14;
  col += vec3(0.55, 0.82, 1.0) * gridL * 0.32;

  // Chalk-white intermediate & heavy index civil topography contours
  float isoFine = topoContour(h, 24.0, gLen, 0.013);
  float isoIndex = topoContour(h, 4.8, gLen, 0.025);
  float sp = fft(clamp(fract(h * 1.4), 0.03, 0.94));
  col = mix(col, vec3(0.76, 0.90, 1.0), isoFine * 0.55);
  col = mix(col, vec3(0.98, 0.99, 1.0), isoIndex * (0.85 + sp * 0.15));

  // Survey benchmark triangles/crosshairs at major intersections
  vec2 bLoc = fract(p * 1.0 + 0.5) - 0.5;
  float bmRing = exp(-abs(length(bLoc) - 0.045) * 140.0);
  col += vec3(0.95, 0.98, 1.0) * bmRing * 0.65;

  col = topoEqOverlay(uv, col, vec3(0.95, 0.98, 1.0));
  col *= 1.0 - 0.16 * dot(uv, uv);
  gl_FragColor = topoFinish(col);
}
`,

    // 17. Neon Synthwave Karst Canyons — Editorial obsidian terrain with razor-sharp glowing ultraviolet & cyan isobars
    topoKarstCanyon3d: H + `
float karstH(vec2 p) {
  float w = fbm(p * 0.85 + vec2(uFlow * 0.08, -uFlow * 0.05));
  float k = topoRidged(p * 1.05 + w * 0.85);
  return k * (0.92 + uBass * 0.25) + w * 0.35;
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv * 2.35 + vec2(uCam.x * 1.2, -uCam.y * 1.1);
  float e = 0.008;
  float h = karstH(p);
  vec2 g = vec2(karstH(p + vec2(e, 0.0)) - h, karstH(p + vec2(0.0, e)) - h) / e;
  float gLen = length(g);
  vec3 n = normalize(vec3(-g.x * 0.72, -g.y * 0.72, 1.0));

  float diff = max(dot(n, normalize(vec3(-0.4, 0.6, 0.68))), 0.0);
  // Deep editorial midnight indigo-obsidian karst rock
  vec3 col = vec3(0.014, 0.012, 0.032) * (0.55 + diff * 1.2);

  // Chromatic elevation isobars transitioning cyan valleys -> electric violet slopes -> hot magenta peaks
  vec3 isoCol = mix(vec3(0.04, 0.88, 1.0), vec3(0.56, 0.24, 1.0), smoothstep(0.28, 0.68, h));
  isoCol = mix(isoCol, vec3(1.0, 0.18, 0.64), smoothstep(0.68, 1.08, h));

  float isoFine = topoContour(h, 24.0, gLen, 0.015);
  float isoIndex = topoContour(h, 4.8, gLen, 0.030);
  float sp = fft(clamp(fract(h * 1.25), 0.03, 0.94));

  // Soft controlled neon halo under major contour ridges
  float ridgeHalo = exp(-abs(fract(h * 4.8 + 0.5) - 0.5) * 10.0) * 0.18;
  col += isoCol * (isoFine * 0.45 + isoIndex * (1.25 + sp * 1.1 + uBass * 0.45) + ridgeHalo);

  col = topoEqOverlay(uv, col, vec3(0.16, 0.92, 1.0));
  col *= 1.0 - 0.20 * dot(uv, uv);
  gl_FragColor = topoFinish(col);
}
`,

    // 18. Antique Copperplate Etched Atlas — Burnished copper & oxidized verdigris valleys with intaglio contour grooves
    topoCopperEngraving3d: H + `
float copperH(vec2 p) {
  float h = topoRidged(p * 0.92 + vec2(1.4, -0.9)) * 0.86
          + fbm(p * 1.35 + vec2(uFlow * 0.05, 0.0)) * 0.48;
  return h * (0.88 + uMid * 0.18);
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv * 2.3 + vec2(uCam.x * 1.1, -uCam.y * 1.1);
  float e = 0.007;
  float h = copperH(p);
  vec2 g = vec2(copperH(p + vec2(e, 0.0)) - h, copperH(p + vec2(0.0, e)) - h) / e;
  float gLen = length(g);
  vec3 n = normalize(vec3(-g.x * 0.85, -g.y * 0.85, 1.0));

  vec3 lightL = normalize(vec3(-0.52 + cos(uTime * 0.3) * 0.22, 0.62, 0.58));
  float diff = max(dot(n, lightL), 0.0);
  float spec = pow(max(dot(reflect(-lightL, n), vec3(0.0, 0.0, 1.0)), 0.0), 40.0);

  // Anisotropic brushed antique copper ridges + oxidized teal verdigris patina settled in deep valleys
  float brush = 0.85 + 0.15 * sin(p.x * 95.0 + noise(p * 12.0) * 3.0);
  vec3 verdigris = vec3(0.09, 0.28, 0.26);
  vec3 bronze = vec3(0.32, 0.16, 0.09);
  vec3 copper = vec3(0.86, 0.46, 0.24) * brush;

  vec3 base = mix(verdigris, bronze, smoothstep(0.28, 0.55, h));
  base = mix(base, copper, smoothstep(0.50, 0.96, h));

  // Fine engraved intaglio contour grooves darkening shadows and catching gleaming specular copper lips
  float isoFine = topoContour(h, 24.0, gLen, 0.014);
  float isoMajor = topoContour(h, 4.8, gLen, 0.024);

  vec3 col = base * (0.28 + diff * 1.15) + vec3(1.0, 0.78, 0.56) * spec * (0.55 + smoothstep(0.45, 0.95, h) * 0.85);
  col = mix(col, vec3(0.07, 0.035, 0.02), isoFine * 0.52);
  col += vec3(1.0, 0.72, 0.42) * isoMajor * (0.55 + uBass * 0.45);

  col = topoEqOverlay(uv, col, vec3(0.98, 0.62, 0.34));
  col *= 1.0 - 0.20 * dot(uv, uv);
  gl_FragColor = topoFinish(col);
}
`,

    // 19. Solar Photosphere & Magnetic Topology — Boiling convection granules, sunspot umbra & magnetic flux isolines
    topoSolarPhotosphere3d: H + `
float solarH(vec2 p) {
  float spot = length(p - vec2(sin(uTime * 0.18) * 0.25, cos(uTime * 0.15) * 0.2));
  float umbra = -exp(-spot * spot * 5.2) * 0.78;
  float gran = fbm(p * 2.4 + vec2(uTime * 0.10, -uTime * 0.07)) * 0.55
             + topoRidged(p * 1.35 - vec2(uTime * 0.06, uTime * 0.05)) * 0.52;
  return gran * (0.85 + uBass * 0.26) + umbra;
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv * 2.25 + vec2(uCam.x * 0.9, -uCam.y * 0.9);
  float e = 0.008;
  float h = solarH(p);
  vec2 g = vec2(solarH(p + vec2(e, 0.0)) - h, solarH(p + vec2(0.0, e)) - h) / e;
  float gLen = length(g);

  // Solar blackbody convection plasma gradient (sunspot umbra -> crimson penumbra -> molten gold -> white hot)
  float t = clamp((h + 0.45) * 0.78, 0.0, 1.0);
  vec3 col = mix(vec3(0.04, 0.008, 0.015), vec3(0.62, 0.08, 0.02), smoothstep(0.0, 0.32, t));
  col = mix(col, vec3(1.0, 0.46, 0.04), smoothstep(0.28, 0.65, t));
  col = mix(col, vec3(1.0, 0.94, 0.64), smoothstep(0.65, 1.0, t));

  // Coronal magnetogram equipotential isolines in hot gold & electric ultraviolet
  float isoFine = topoContour(h, 20.0, gLen, 0.014);
  float isoFlux = topoContour(h, 5.0, gLen, 0.026);
  float sp = fft(clamp(t, 0.04, 0.94));
  col += vec3(0.68, 0.32, 1.0) * isoFine * (0.28 + uHigh * 0.45);
  col += vec3(1.0, 0.96, 0.75) * isoFlux * (0.72 + sp * 0.85 + uBass * 0.45);

  col = topoEqOverlay(uv, col, vec3(1.0, 0.82, 0.36));
  col *= 1.0 - 0.22 * dot(uv, uv);
  gl_FragColor = topoFinish(col);
}
`,

    // 20. Volumetric Holo-Table Tactical Map — Tilted 3D holographic command projection floating above optical plinth
    topoHologramTerrain3d: H + `
float holoMapH(vec2 p) {
  float r = length(p);
  float mask = smoothstep(1.75, 1.32, r);
  float m = (topoRidged(p * 0.95 + vec2(uFlow * 0.06, 0.0)) * 0.72 + fbm(p * 1.4) * 0.35) * mask;
  float sp = fft(clamp(r * 0.55, 0.03, 0.94));
  return m * (0.85 + uBass * 0.28 + sp * 0.22) - 0.22;
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float yaw = uTime * 0.20 + uCam.x * 1.25;
  float pitch = 0.56 + uCam.y * 0.32;
  float dist = 3.1;
  vec3 ro = vec3(sin(yaw) * cos(pitch) * dist, sin(pitch) * dist, cos(yaw) * cos(pitch) * dist);
  vec3 target = vec3(0.0, 0.02, 0.0);
  vec3 fwd = normalize(target - ro);
  vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), fwd));
  vec3 up = cross(fwd, right);
  vec3 rd = normalize(fwd * 1.48 + right * uv.x + up * uv.y);

  // Dark optical command room backdrop with subtle upward plinth projection glow
  vec3 col = mix(vec3(0.004, 0.012, 0.024), vec3(0.002, 0.004, 0.010), smoothstep(-0.2, 0.6, uv.y));
  col += vec3(0.04, 0.28, 0.42) * exp(-dot(uv - vec2(0.0, -0.18), uv - vec2(0.0, -0.18)) * 3.8) * (0.38 + uBass * 0.28);

  // Ray-intersect dark optical holo-table ring plinth at y = -0.34
  if (rd.y < -0.01) {
    float tp = (-0.34 - ro.y) / rd.y;
    if (tp > 0.0 && tp < 12.0) {
      vec3 pp = ro + rd * tp;
      float pr = length(pp.xz);
      float ringOuter = exp(-abs(pr - 1.65) * 32.0);
      float ringInner = exp(-abs(pr - 1.25) * 42.0);
      float ticks = smoothstep(0.85, 0.98, sin(atan(pp.z, pp.x) * 36.0)) * exp(-abs(pr - 1.48) * 24.0);
      vec2 gridP = abs(fract(pp.xz * 2.5 + 0.5) - 0.5);
      float pGrid = max(exp(-gridP.x * 55.0), exp(-gridP.y * 55.0)) * smoothstep(1.62, 1.40, pr);
      col += vec3(0.08, 0.88, 1.0) * (ringOuter * 0.95 + ringInner * 0.45 + pGrid * 0.22);
      col += vec3(1.0, 0.68, 0.20) * ticks * 0.75;
    }
  }

  // Raymarch translucent 3D holographic terrain projection hovering above the plinth
  float t = 0.8;
  bool hit = false;
  for (int i = 0; i < 60; i++) {
    vec3 p = ro + rd * t;
    float d = p.y - holoMapH(p.xz);
    if (d < 0.010 && length(p.xz) < 1.66) { hit = true; break; }
    if (t > 7.5) break;
    t += max(d * 0.48, 0.036);
  }

  if (hit) {
    vec3 hp = ro + rd * t;
    float e = 0.025;
    float h0 = holoMapH(hp.xz);
    vec2 g = vec2(holoMapH(hp.xz + vec2(e, 0.0)) - h0, holoMapH(hp.xz + vec2(0.0, e)) - h0) / e;
    vec3 n = normalize(vec3(-g.x, 1.0, -g.y));

    float fres = pow(1.0 - max(dot(n, -rd), 0.0), 2.2);
    float iso = topoContour(h0, 16.0, length(g), 0.030);
    float isoMajor = topoContour(h0, 4.0, length(g), 0.045);
    float scanLine = 0.72 + 0.28 * sin(gl_FragCoord.y * 1.45 - uTime * 8.0);
    float radarAng = atan(hp.z, hp.x);
    float sweep = exp(-abs(mod(radarAng - uTime * 1.1 + 3.14159, 6.28318) - 3.14159) * 3.2);

    vec3 hCol = mix(vec3(0.04, 0.78, 1.0), vec3(1.0, 0.66, 0.18), smoothstep(0.22, 0.65, h0));
    vec3 holo = hCol * (0.14 + fres * 0.75 + iso * 0.55 + isoMajor * 1.15) * scanLine
              + vec3(0.55, 0.96, 1.0) * sweep * 0.52;
    col += holo * smoothstep(1.66, 1.38, length(hp.xz));
  }

  col = topoEqOverlay(uv, col, vec3(0.16, 0.94, 1.0));
  col *= 1.0 - 0.18 * dot(uv, uv);
  gl_FragColor = topoFinish(col);
}
`,
  };
}
