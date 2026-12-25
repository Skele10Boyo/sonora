// Sonora — Optical Matrix & Diffuser Light Suite (20 Bespoke 4K WebGL 1 Shaders)
// Inspired by volumetric dot-matrix honeycomb arrays, frosted micro-dimple lenticular screens,
// fluted prismatic glass reeds, and sinuous subsurface-scattered internal light sculptures.
// Strictly WebGL 1 compatible (no WebGL 2 derivatives, constant loop bounds, native DPR 4K resolution).

const OPTICAL_UTILS = `
// Soft frosted acrylic subsurface tone curve & pearl-white incandescent core roll-off
vec3 optIncandescent(vec3 col, float lum) {
  float hot = smoothstep(0.58, 1.55, lum);
  vec3 pearl = mix(vec3(0.96, 0.98, 1.0), normalize(col + 0.12) * 0.55 + 0.55, 0.35);
  return mix(col, pearl * (0.98 + hot * 0.45), hot * 0.78);
}

// 1) True 3D Hexagonal Micro-Dome / Embossed Honeycomb Dimple Array
// Returns: xy = local coords inside hex cell (-0.5..0.5), z = hex edge distance, w = radial dist
vec4 optHexGrid(vec2 p, out vec2 hexId) {
  const vec2 s = vec2(1.0, 1.7320508);
  vec2 h = s * 0.5;
  vec2 a = mod(p, s) - h;
  vec2 b = mod(p - h, s) - h;
  vec2 gv = dot(a, a) < dot(b, b) ? a : b;
  hexId = p - gv;
  vec2 ag = abs(gv);
  float edgeD = max(dot(ag, normalize(s)), ag.x);
  return vec4(gv, 0.5 - edgeD, length(gv));
}

// 2) Chamfered 3D Square Honeycomb Optical Diffuser Lattice
// Returns: xy = local coords (-0.5..0.5), z = rounded box inner cavity mask, w = frosted wall factor
vec4 optSquareMatrix(vec2 p, float wallThick, out vec2 cellId) {
  cellId = floor(p);
  vec2 f = fract(p) - 0.5;
  vec2 af = abs(f);
  // Rounded chamfered square aperture inside frosted acrylic wall
  float cornerR = 0.08;
  float halfOpen = 0.5 - wallThick;
  vec2 q = af - vec2(halfOpen - cornerR);
  float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - cornerR;
  float cavity = 1.0 - smoothstep(-0.045, 0.045, sd);
  float bevel = exp(-abs(sd) * 34.0);
  return vec4(f, cavity, bevel);
}

// 3) Cylindrical Vertical Fluted / Lenticular Frosted Glass Reeds
// Returns: x = reed local phase (-1..1), y = reed normal X, z = cylindrical lens height, w = reed crease mask
vec4 optFlutedReeds(float x, float freq, out float reedId) {
  float rx = x * freq;
  reedId = floor(rx);
  float lx = fract(rx) * 2.0 - 1.0;
  float nx = clamp(lx, -0.96, 0.96);
  float nz = sqrt(max(0.04, 1.0 - nx * nx));
  float crease = 1.0 - smoothstep(0.76, 1.0, abs(lx));
  return vec4(lx, nx, nz, crease);
}

// 4) Diagonal Offset Micro-Dimple Lenticular Bead Array
// Returns: xy = local bead offset, z = dome height, w = rim specular factor
vec4 optMicroBeads(vec2 p, out vec2 beadId) {
  vec2 row = vec2(p.x, p.y * 1.1547);
  float rIdx = floor(row.y);
  row.x += mod(rIdx, 2.0) * 0.5;
  beadId = floor(row);
  vec2 f = fract(row) - 0.5;
  float r2 = dot(f, f);
  float dome = sqrt(max(0.0, 0.25 - r2)) * 2.0;
  float rim = smoothstep(0.32, 0.48, sqrt(r2)) * (1.0 - smoothstep(0.48, 0.56, sqrt(r2)));
  return vec4(f, dome, rim);
}

// Smooth Preset-Default EQ horizon curve (7-tap Hann/Savitzky-Golay filter + slope-corrected AA)
// Strictly suppressed (zero pixels drawn) whenever uShowEqLine <= 0.5 (Off or Custom EQ style).
vec3 optEqOverlay(vec2 uv, vec3 col, vec3 tint) {
  if (uShowEqLine > 0.5) {
    float nx = clamp(gl_FragCoord.x / max(1.0, uRes.x), 0.0, 1.0);
    float edgeMask = smoothstep(0.03, 0.11, nx) * (1.0 - smoothstep(0.89, 0.97, nx));
    float u = clamp(nx * 0.92 + 0.04, 0.04, 0.96);
    float dx = 0.014;
    // 7-tap smooth Hann/Savitzky-Golay spectral kernel (zero jagged bin stair-stepping)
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
    float fill = (1.0 - smoothstep(yEq - 0.025, yEq + px, uv.y)) * smoothstep(-0.44, yEq, uv.y) * 0.12;
    vec3 coreCol = mix(tint, vec3(1.0), 0.45);
    col += (coreCol * core * 0.95 + tint * (glow + fill)) * edgeMask * (0.58 + sp * 0.65);
  }
  return col;
}

vec4 optFinish(vec3 col) {
  vec3 mapped = acesToneMap(col * 1.04);
  mapped += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  return vec4(mapped, 1.0);
}
`;

export function buildOpticalMatrixShaders(COMMON_HEADER) {
  const H = COMMON_HEADER + OPTICAL_UTILS;

  return {
    // 1. Monos Ultraviolet · Harmonic Surge (Ref: 00:00-00:03 vertical rising violet/periwinkle bloom + orb split)
    optMonosVioletSurge3d: H + `
vec3 surgeField(vec2 p, float t, float bass, float mid, float energy) {
  // Smooth vertical harmonic surge cycling between rising floor swell, full bloom & dual floating orbs
  float cycle = 0.5 + 0.5 * sin(t * 0.52);
  float split = smoothstep(0.55, 0.95, 0.5 + 0.5 * sin(t * 0.34 - 0.8));
  float sp = fft(clamp(abs(p.x) * 0.52 + 0.08, 0.02, 0.94));

  // Primary vertical luminous core column
  float sway = sin(p.y * 3.1 - t * 1.1) * 0.09 + cos(p.y * 1.7 + t * 0.7) * 0.05;
  float rx = abs(p.x - sway);
  float riseY = mix(-0.46, 0.14, cycle) + bass * 0.12;
  float colGlow = exp(-rx * rx * (5.2 - bass * 1.6)) * smoothstep(riseY + 0.58, riseY - 0.22, p.y);

  // Dual floating upper & lower pulsing harmonic orbs (00:03 behavior)
  vec2 orbTop = vec2(sin(t * 0.6) * 0.10, 0.25 + sin(t * 0.9) * 0.06);
  vec2 orbBot = vec2(-sin(t * 0.5) * 0.08, -0.27 - cos(t * 0.8) * 0.05);
  float dTop = length((p - orbTop) * vec2(1.15, 1.35));
  float dBot = length((p - orbBot) * vec2(1.05, 1.25));
  float orbs = (exp(-dTop * dTop * (7.5 - mid * 2.2)) + exp(-dBot * dBot * (6.5 - bass * 2.2))) * (0.45 + split * 0.85);

  // Internal 3D LED node column array sitting behind the frosted diffuser
  vec2 ledGrid = vec2(p.x * 16.0, p.y * 16.0 - t * 0.55);
  vec2 lf = fract(ledGrid) - 0.5;
  float ledNode = exp(-dot(lf, lf) * 14.0);
  float lum = (colGlow * (0.95 + sp * 0.65) + orbs * (0.92 + energy * 0.55)) * (0.72 + 0.58 * ledNode);

  vec3 deepViolet = vec3(0.24, 0.08, 0.58);
  vec3 elecLavender = vec3(0.56, 0.34, 1.0);
  vec3 cyanWhisper = vec3(0.32, 0.78, 1.0);
  vec3 base = mix(deepViolet, elecLavender, smoothstep(0.08, 0.62, lum));
  base = mix(base, cyanWhisper, smoothstep(-0.35, 0.35, -p.y) * 0.42 * (1.0 - split * 0.5));
  return optIncandescent(base * (0.28 + lum * 1.35), lum);
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv + uCam * vec2(0.18, 0.14);
  float t = uFlow * 0.82;

  // Fine frosted chamfered square diffuser matrix
  float density = 42.0;
  vec2 cid;
  vec4 sq = optSquareMatrix(p * density, 0.125, cid);
  vec2 cellCenter = (cid + 0.5) / density;

  // Refracted cavity sample (with subtle RGB dispersion across micro-lens)
  vec2 nLens = sq.xy * 0.018;
  vec3 cR = surgeField(cellCenter + nLens * 1.18, t, uBass, uMid, uEnergy);
  vec3 cG = surgeField(cellCenter + nLens * 1.00, t, uBass, uMid, uEnergy);
  vec3 cB = surgeField(cellCenter + nLens * 0.82, t, uBass, uMid, uEnergy);
  vec3 cavityLight = vec3(cR.r, cG.g, cB.b);

  // Soft milky frosted-acrylic subsurface scatter bleeding through the walls
  vec3 scatter = surgeField(p, t, uBass, uMid, uEnergy);
  vec3 scatterWide = 0.25 * (
    surgeField(p + vec2(0.055, 0.0), t, uBass, uMid, uEnergy) +
    surgeField(p - vec2(0.055, 0.0), t, uBass, uMid, uEnergy) +
    surgeField(p + vec2(0.0, 0.055), t, uBass, uMid, uEnergy) +
    surgeField(p - vec2(0.0, 0.055), t, uBass, uMid, uEnergy)
  );

  // Micro-lens incandescent center hotspot + frosted divider walls catching internal bounce
  float lensFocus = 0.72 + 0.52 * exp(-dot(sq.xy, sq.xy) * 9.5);
  vec3 wallCol = vec3(0.055, 0.032, 0.115) + scatterWide * 0.52;
  vec3 col = mix(wallCol, cavityLight * lensFocus + scatter * 0.28, sq.z);
  col += (vec3(0.68, 0.58, 1.0) * scatterWide + 0.025) * sq.w * 0.36;

  // Subtle ambient frosted polycarbonate sheen across full viewport
  col += vec3(0.045, 0.025, 0.095) * (0.55 + 0.45 * smoothstep(0.95, 0.1, length(uv)));
  col = optEqOverlay(uv, col, vec3(0.68, 0.48, 1.0));
  col *= 1.0 - 0.16 * dot(uv * vec2(0.7, 0.9), uv * vec2(0.7, 0.9));
  gl_FragColor = optFinish(col);
}
`,

    // 2. Prismatic Dichroic · Sinuous Wave (Ref: 00:05 undulating orchid-pink & seafoam-cyan ribbon through micro-dimples)
    optPrismaticDichroic3d: H + `
vec3 dichroicRibbon(vec2 p, float t) {
  float sp = fft(clamp(p.y * 0.5 + 0.5, 0.03, 0.95));
  // Dual intertwining 3D sinuous S-curve sculpted ribbons
  float w1 = sin(p.y * 5.2 - t * 1.05 + sin(p.y * 2.1 + t * 0.55) * 0.8) * (0.20 + uBass * 0.07);
  float w2 = sin(p.y * 4.4 + t * 0.85 + 2.1) * (0.22 + uMid * 0.07);
  float w3 = cos(p.y * 6.5 - t * 0.72) * 0.11;

  // Ribbon widths swell & pinch smoothly like twisted 3D sculptural sheets (00:05)
  float thick1 = 0.105 + 0.065 * sin(p.y * 3.8 + t * 0.9) + sp * 0.04;
  float thick2 = 0.095 + 0.060 * cos(p.y * 3.2 - t * 0.75) + uEnergy * 0.04;

  float d1 = abs(p.x - w1) / max(0.03, thick1);
  float d2 = abs(p.x - w2) / max(0.03, thick2);
  float d3 = abs(p.x - w3) / 0.16;

  float lobe1 = exp(-d1 * d1 * 2.15);
  float lobe2 = exp(-d2 * d2 * 2.25);
  float crest = exp(-d3 * d3 * 2.8) * (0.5 + 0.5 * sin(p.y * 7.5 - t * 1.4));

  // Internal 3D sculptural shading fold along the twisted ribbon
  float fold1 = 0.55 + 0.45 * cos((p.x - w1) * 14.0 + p.y * 3.0);
  float fold2 = 0.55 + 0.45 * sin((p.x - w2) * 13.0 - p.y * 2.6);

  vec3 orchidPink = vec3(1.0, 0.24, 0.72);
  vec3 violetGlow = vec3(0.58, 0.22, 0.96);
  vec3 seafoamMint = vec3(0.36, 0.96, 0.78);
  vec3 iceCyan = vec3(0.42, 0.84, 1.0);

  vec3 c1 = mix(violetGlow, orchidPink, fold1) * lobe1 * (1.15 + uBass * 0.45);
  vec3 c2 = mix(iceCyan, seafoamMint, fold2) * lobe2 * (1.05 + uHigh * 0.50);
  vec3 c3 = mix(orchidPink, seafoamMint, 0.5 + 0.5 * sin(p.y * 3.0 + t)) * crest * 0.55;

  vec3 sum = c1 + c2 + c3;
  float lum = dot(sum, vec3(0.3, 0.5, 0.2));
  return optIncandescent(sum, lum * 0.82);
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv + uCam * vec2(0.16, 0.12);
  float t = uFlow * 0.78;

  // Ultra-fine diagonal micro-dimple lenticular bead diffuser (00:05 macro surface)
  float scale = 58.0;
  vec2 bid;
  vec4 bd = optMicroBeads(p * scale, bid);
  vec2 cellP = (bid + vec2(0.5 - mod(bid.y, 2.0) * 0.5, 0.5)) / vec2(scale, scale * 1.1547);

  // Chromatic micro-lens refraction through each spherical bead
  vec2 refractOff = bd.xy * 0.042;
  vec3 rC = dichroicRibbon(cellP + refractOff * 1.25, t);
  vec3 gC = dichroicRibbon(cellP + refractOff * 1.00, t);
  vec3 bC = dichroicRibbon(cellP + refractOff * 0.75, t);
  vec3 lensCol = vec3(rC.r, gC.g, bC.b);

  // Milky frosted scatter in background acrylic substrate
  vec3 sub = dichroicRibbon(p, t) * 0.42;
  float domeShade = 0.52 + 0.68 * bd.z;
  float spec = pow(max(0.0, dot(normalize(vec3(bd.xy * 2.2, bd.z + 0.35)), normalize(vec3(-0.35, 0.55, 0.76)))), 14.0);

  vec3 baseSubstrate = vec3(0.055, 0.045, 0.075);
  vec3 col = baseSubstrate + sub + lensCol * domeShade * (0.72 + 0.42 * (1.0 - bd.w));
  col += (lensCol + vec3(0.22, 0.18, 0.28)) * spec * 0.36;
  col *= 0.88 + 0.16 * bd.z;

  col = optEqOverlay(uv, col, vec3(1.0, 0.38, 0.78));
  col *= 1.0 - 0.14 * dot(uv * vec2(0.68, 0.85), uv * vec2(0.68, 0.85));
  gl_FragColor = optFinish(col);
}
`,

    // 3. Orchid Matrix · Cascading Columns (Ref: 00:06-00:07 shimmering electric magenta/white dot-matrix columns)
    optOrchidDotCascade3d: H + `
vec3 orchidInternal(vec2 p, float t) {
  // Multi-column vertical LED array pulsing & cascading with moire depth (00:06-00:07)
  float colIdx = floor(p.x * 11.0 + 0.5);
  float colX = fract(p.x * 11.0 + 0.5) - 0.5;
  float colHash = hash(vec2(colIdx, 7.3));
  float sp = fft(clamp(abs(p.x) * 0.55 + 0.05, 0.02, 0.94));

  // Concentric horizontal LED tiers inside the translucent volume
  float tierY = fract(p.y * 15.0 - t * (0.42 + colHash * 0.35) + sin(colIdx * 0.9 + t * 0.6) * 0.4) - 0.5;
  float dotCore = exp(-colX * colX * 13.0 - tierY * tierY * 14.0);

  // Broad shimmering vertical wave envelope across columns
  float waveEnv = 0.52 + 0.48 * sin(p.x * 5.2 - t * 1.15 + sin(p.y * 3.4 + t * 0.7));
  float centerWeight = exp(-p.x * p.x * 1.35) * (0.72 + 0.28 * cos(p.y * 2.1));
  float pulse = 0.55 + 0.45 * sin(p.y * 6.0 - t * 1.6 + colHash * 6.28);

  float intensity = (0.34 + centerWeight * 0.85) * (0.52 + waveEnv * 0.68) * (0.48 + dotCore * (1.25 + sp * 0.75 + uBass * 0.42)) * (0.7 + 0.3 * pulse);

  vec3 deepFuchsia = vec3(0.52, 0.05, 0.46);
  vec3 hotOrchid = vec3(1.0, 0.16, 0.82);
  vec3 softLilac = vec3(0.95, 0.62, 1.0);
  vec3 c = mix(deepFuchsia, hotOrchid, smoothstep(0.15, 0.72, intensity));
  c = mix(c, softLilac, smoothstep(0.68, 1.25, intensity));
  return optIncandescent(c * (0.45 + intensity * 0.95), intensity);
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv + uCam * vec2(0.20, 0.14);
  float t = uFlow * 0.85;

  // Dual-depth frosted square optical grid (foreground crisp grid + deeper parallax moire grid)
  float d1 = 44.0;
  vec2 id1;
  vec4 sq1 = optSquareMatrix(p * d1, 0.135, id1);
  vec2 c1 = (id1 + 0.5) / d1;

  // Secondary deeper optical layer for authentic 3D honeycomb moire depth (00:06-00:07)
  vec2 pDeep = p * 0.92 + uCam * vec2(-0.045, -0.035) + vec2(sin(t * 0.25) * 0.012, 0.0);
  vec2 id2;
  vec4 sq2 = optSquareMatrix(pDeep * 32.0, 0.16, id2);

  vec3 lightNear = orchidInternal(c1 + sq1.xy * 0.014, t);
  vec3 lightDeep = orchidInternal((id2 + 0.5) / 32.0, t * 0.92) * (0.62 + 0.48 * sq2.z);
  vec3 milky = orchidInternal(p, t);

  float cellSpot = 0.72 + 0.48 * exp(-dot(sq1.xy, sq1.xy) * 9.5);
  vec3 inner = lightNear * 0.68 + lightDeep * 0.44 + milky * 0.28;
  vec3 wall = vec3(0.16, 0.032, 0.17) + milky * 0.54;

  vec3 col = mix(wall, inner * cellSpot, sq1.z);
  col += (vec3(1.0, 0.56, 0.94) * milky + 0.04) * sq1.w * 0.32;

  col = optEqOverlay(uv, col, vec3(1.0, 0.35, 0.88));
  col *= 1.0 - 0.14 * dot(uv * vec2(0.7, 0.88), uv * vec2(0.7, 0.88));
  gl_FragColor = optFinish(col);
}
`,

    // 4. Glacial Cyan · Volumetric Matrix (Ref: 00:08-00:10 intense electric cyan glowing square matrix)
    optGlacialCyanMatrix3d: H + `
vec3 cyanCore(vec2 p, float t) {
  float sp = fft(clamp(p.x * 0.5 + 0.5, 0.02, 0.95));
  // Precision luminous LED dot columns radiating behind frosted cyan acrylic (00:08-00:10)
  vec2 g = vec2(p.x * 13.0, p.y * 16.0);
  vec2 gid = floor(g);
  vec2 gf = fract(g) - 0.5;
  float h = hash(gid);

  // Rhythmic sweeping light curtains & vertical breathing
  float waveA = 0.55 + 0.45 * sin(p.y * 3.8 - t * 1.05 + sin(p.x * 2.6 + t * 0.5));
  float waveB = 0.55 + 0.45 * cos(p.x * 4.2 + t * 0.82 - p.y * 1.9);
  float radial = exp(-dot(p * vec2(0.85, 0.72), p * vec2(0.85, 0.72)) * 1.45);
  float shimmer = 0.72 + 0.28 * sin(t * 2.2 + h * 6.2831);

  float node = exp(-dot(gf, gf) * (10.5 - uBass * 2.4));
  float lum = (0.36 + radial * 0.82) * (0.58 + 0.42 * waveA * waveB) * (0.48 + node * (1.15 + sp * 0.65 + uEnergy * 0.38)) * shimmer;

  vec3 deepTeal = vec3(0.01, 0.30, 0.44);
  vec3 electricCyan = vec3(0.06, 0.86, 0.98);
  vec3 glacierIce = vec3(0.68, 0.98, 1.0);
  vec3 c = mix(deepTeal, electricCyan, smoothstep(0.10, 0.68, lum));
  c = mix(c, glacierIce, smoothstep(0.65, 1.25, lum));
  return optIncandescent(c * (0.48 + lum * 0.92), lum);
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv + uCam * vec2(0.18, 0.14);
  float t = uFlow * 0.80;

  // Foreground frosted square honeycomb lattice
  float dens = 40.0;
  vec2 cid;
  vec4 sq = optSquareMatrix(p * dens, 0.13, cid);
  vec2 cc = (cid + 0.5) / dens;

  // Deep internal diffuser layer for parallax moire depth
  vec2 pBack = p * 0.91 - uCam * vec2(0.05, 0.04);
  vec2 bid;
  vec4 sqBack = optSquareMatrix(pBack * 26.0, 0.17, bid);

  // Subtle chromatic offset across each square micro-lens
  vec2 off = sq.xy * 0.015;
  vec3 cR = cyanCore(cc + off * 1.2, t);
  vec3 cG = cyanCore(cc + off, t);
  vec3 cB = cyanCore(cc + off * 0.8, t);
  vec3 cellCol = vec3(cR.r, cG.g, cB.b);

  vec3 deepCol = cyanCore((bid + 0.5) / 26.0, t) * (0.60 + 0.48 * sqBack.z);
  vec3 frostBloom = cyanCore(p, t);

  float spot = 0.76 + 0.46 * exp(-dot(sq.xy, sq.xy) * 9.5);
  vec3 wall = vec3(0.02, 0.16, 0.23) + frostBloom * 0.58;
  vec3 col = mix(wall, (cellCol * 0.68 + deepCol * 0.44 + frostBloom * 0.30) * spot, sq.z);
  col += (vec3(0.55, 0.96, 1.0) * frostBloom + 0.03) * sq.w * 0.34;

  col = optEqOverlay(uv, col, vec3(0.25, 0.96, 1.0));
  col *= 1.0 - 0.13 * dot(uv * vec2(0.68, 0.88), uv * vec2(0.68, 0.88));
  gl_FragColor = optFinish(col);
}
`,

    // 5. Emerald Honeycomb · Macro Dimple (Ref: 00:08-00:11 right lamp + full-screen 3D embossed hex micro-dome array!)
    optEmeraldHoneycomb3d: H + `
vec3 emeraldWave(vec2 p, float t) {
  float sp = fft(clamp(p.y * 0.5 + 0.5, 0.03, 0.94));
  // Flowing undulating emerald-seafoam organic wave lobes behind embossed honeycomb domes (00:09-00:11)
  float s1 = sin(p.y * 4.8 - t * 0.95) * (0.22 + uBass * 0.08);
  float s2 = cos(p.y * 3.6 + t * 0.72) * (0.26 + uMid * 0.06);
  float pinch = 0.11 + 0.065 * sin(p.y * 3.2 - t * 1.1) + sp * 0.045;

  float d1 = abs(p.x - s1) / max(0.035, pinch);
  float d2 = abs(p.x - s2) / max(0.045, pinch * 1.25);
  float lobeA = exp(-d1 * d1 * 1.85);
  float lobeB = exp(-d2 * d2 * 2.25);

  float caustic = 0.5 + 0.5 * sin((p.x - s1) * 12.0 + p.y * 5.0 - t * 1.6);
  float lum = lobeA * (0.92 + 0.45 * caustic + uBass * 0.38) + lobeB * (0.68 + uHigh * 0.42);

  vec3 abyssTeal = vec3(0.015, 0.13, 0.16);
  vec3 jadeGreen = vec3(0.06, 0.68, 0.54);
  vec3 electricMint = vec3(0.44, 1.0, 0.76);
  vec3 c = mix(abyssTeal, jadeGreen, smoothstep(0.04, 0.58, lum));
  c = mix(c, electricMint, smoothstep(0.55, 1.15, lum));
  return optIncandescent(c * (0.32 + lum * 1.18), lum * 0.90);
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv + uCam * vec2(0.18, 0.14);
  float t = uFlow * 0.76;

  // True 3D Embossed Hexagonal Micro-Dome Array (macro 00:11 texture!)
  float hexScale = 24.0;
  vec2 hid;
  vec4 hx = optHexGrid(p * hexScale, hid);
  vec2 cellP = hid / hexScale;

  // Concave-convex optical dimple normal for crisp 3D embossed relief & specular grazing highlights
  float r = clamp(hx.w * 2.0, 0.0, 1.0);
  float domeZ = sqrt(max(0.05, 1.0 - r * r * 0.85));
  vec3 nHex = normalize(vec3(hx.xy * 2.4, domeZ));
  vec3 lightDir1 = normalize(vec3(-0.48, 0.58, 0.66));
  vec3 lightDir2 = normalize(vec3(0.55, -0.35, 0.75));
  float spec1 = pow(max(0.0, dot(nHex, lightDir1)), 18.0);
  float spec2 = pow(max(0.0, dot(nHex, lightDir2)), 10.0);
  float ridgeRim = smoothstep(0.12, 0.0, hx.z);

  // Refracted internal emerald wave per hexagonal micro-lens
  vec2 refr = hx.xy * 0.055;
  vec3 cR = emeraldWave(cellP + refr * 1.22, t);
  vec3 cG = emeraldWave(cellP + refr * 1.00, t);
  vec3 cB = emeraldWave(cellP + refr * 0.78, t);
  vec3 refrLight = vec3(cR.r, cG.g, cB.b);
  vec3 subLight = emeraldWave(p, t);

  // Deep velvety concave dimple shading + glowing translucent lens center + crisp embossed hex ridge
  float cavityShade = 0.44 + 0.76 * smoothstep(0.95, 0.15, r);
  vec3 substrate = vec3(0.012, 0.052, 0.068) * (0.65 + 0.65 * ridgeRim);
  vec3 col = substrate + refrLight * cavityShade * 0.86 + subLight * 0.24;
  col += (vec3(0.32, 0.88, 0.84) * (0.28 + subLight * 0.85)) * (spec1 * 0.62 + spec2 * 0.24 + ridgeRim * 0.26);

  col = optEqOverlay(uv, col, vec3(0.32, 1.0, 0.72));
  col *= 1.0 - 0.15 * dot(uv * vec2(0.7, 0.88), uv * vec2(0.7, 0.88));
  gl_FragColor = optFinish(col);
}
`,

    // 6. Champagne Reed · Frosted Fluting (Ref: 00:04 warm tungsten ivory-amber glowing inside fluted vertical ribs)
    optChampagneFluted3d: H + `
vec3 champagneCore(vec2 p, float t) {
  float sp = fft(clamp(abs(p.x) * 0.55 + 0.04, 0.02, 0.94));
  // Architectural warm breathing central light column & horizontal acoustic ripples (00:04)
  float breath = 0.78 + 0.22 * sin(t * 0.75) + uBass * 0.28;
  float sway = sin(p.y * 2.2 - t * 0.52) * 0.08;
  float rx = abs(p.x - sway);

  float mainPillar = exp(-rx * rx * (3.2 - uBass * 0.7)) * (0.76 + 0.24 * cos(p.y * 2.2));
  float bands = 0.72 + 0.28 * sin(p.y * 14.0 - t * 1.15 + sp * 2.4);
  float sideGlow = exp(-abs(p.x - 0.42) * 3.8) * 0.42 + exp(-abs(p.x + 0.42) * 3.8) * 0.42;

  float lum = (mainPillar * bands * breath + sideGlow * (0.65 + uMid * 0.55)) * (0.88 + sp * 0.35);

  vec3 warmUmber = vec3(0.26, 0.20, 0.09);
  vec3 champagneGold = vec3(0.95, 0.84, 0.52);
  vec3 alabaster = vec3(1.0, 0.97, 0.88);
  vec3 c = mix(warmUmber, champagneGold, smoothstep(0.08, 0.65, lum));
  c = mix(c, alabaster, smoothstep(0.62, 1.25, lum));
  return optIncandescent(c * (0.35 + lum * 0.95), lum);
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv + uCam * vec2(0.16, 0.12);
  float t = uFlow * 0.70;

  // Vertical architectural frosted glass fluted reeds (00:04 left lamp)
  float freq = 34.0;
  float reedId;
  vec4 fl = optFlutedReeds(p.x, freq, reedId);
  float reedCenter = (reedId + 0.5) / freq;

  // Cylindrical refraction bends horizontal rays across each frosted glass flute
  float refractX = fl.y * 0.048;
  vec3 cR = champagneCore(vec2(reedCenter + refractX * 1.12, p.y), t);
  vec3 cG = champagneCore(vec2(reedCenter + refractX * 1.00, p.y), t);
  vec3 cB = champagneCore(vec2(reedCenter + refractX * 0.88, p.y), t);
  vec3 reedLight = vec3(cR.r, cG.g, cB.b);

  // Fine subtle horizontal micro-diffuser ribs intersecting the vertical flutes
  float microH = 0.86 + 0.14 * sin(p.y * 145.0);
  vec3 milky = champagneCore(p, t);

  // Specular highlight grazing along every cylindrical glass reed crest
  float spec = pow(max(0.0, fl.z * 0.72 + fl.y * 0.42), 14.0);
  float grooveAO = 0.56 + 0.44 * fl.w;

  vec3 col = (vec3(0.06, 0.048, 0.028) + reedLight * 0.78 + milky * 0.30) * grooveAO * microH;
  col += vec3(1.0, 0.95, 0.82) * spec * (0.14 + dot(milky, vec3(0.33)) * 0.24);

  col = optEqOverlay(uv, col, vec3(1.0, 0.88, 0.55));
  col *= 1.0 - 0.16 * dot(uv * vec2(0.7, 0.88), uv * vec2(0.7, 0.88));
  gl_FragColor = optFinish(col);
}
`,

    // 7. Crimson Ember · Subsurface Core (Ref: 00:12 deep velvety ruby-red volumetric diffuser)
    optCrimsonEmber3d: H + `
vec3 crimsonCore(vec2 p, float t) {
  float sp = fft(clamp(abs(p.x) * 0.5 + 0.05, 0.02, 0.94));
  // Slow molten breathing core radiating heat outward through frosted ruby polycarbonate (00:12)
  float wave = sin(p.y * 3.4 - t * 0.85) * 0.08 + cos(p.y * 5.8 + t * 0.65) * 0.04;
  float r = length(vec2((p.x - wave) * 1.08, p.y * 0.78));
  float core = exp(-r * r * (2.6 - uBass * 0.75));

  // Internal vertical luminous filaments inside the ruby core
  float fil = 0.62 + 0.38 * sin(p.x * 22.0 + sin(p.y * 3.2 - t) * 1.4);
  float hotHeart = exp(-r * r * 7.8) * (0.85 + uBass * 0.65 + sp * 0.45);
  float lum = core * (0.78 + 0.38 * fil + uEnergy * 0.35) + hotHeart * 0.85;

  vec3 oxblood = vec3(0.24, 0.012, 0.018);
  vec3 rubyRed = vec3(0.96, 0.07, 0.08);
  vec3 emberOrange = vec3(1.0, 0.38, 0.16);
  vec3 c = mix(oxblood, rubyRed, smoothstep(0.06, 0.65, lum));
  c = mix(c, emberOrange, smoothstep(0.68, 1.32, lum));
  return optIncandescent(c * (0.36 + lum * 1.08), lum * 0.86);
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv + uCam * vec2(0.18, 0.14);
  float t = uFlow * 0.74;

  // Square optical cavities layered over subtle vertical frosted ribbing
  float dens = 38.0;
  vec2 cid;
  vec4 sq = optSquareMatrix(p * dens, 0.14, cid);
  vec2 cc = (cid + 0.5) / dens;

  float reedId;
  vec4 fl = optFlutedReeds(p.x, 38.0, reedId);

  vec3 cellCol = crimsonCore(cc + vec2(fl.y * 0.025, sq.xy.y * 0.015), t);
  vec3 scatter = crimsonCore(p, t);
  vec3 scatterWide = 0.5 * (crimsonCore(p + vec2(0.07, 0.0), t) + crimsonCore(p - vec2(0.07, 0.0), t));

  float lensHot = 0.70 + 0.48 * exp(-dot(sq.xy, sq.xy) * 10.0);
  vec3 wall = vec3(0.085, 0.008, 0.012) + scatterWide * 0.52;
  vec3 col = mix(wall, (cellCol * 0.76 + scatter * 0.34) * lensHot, sq.z);
  col += (vec3(1.0, 0.35, 0.25) * scatter + 0.018) * sq.w * 0.34;
  col *= 0.88 + 0.14 * fl.z;

  col = optEqOverlay(uv, col, vec3(1.0, 0.26, 0.18));
  col *= 1.0 - 0.18 * dot(uv * vec2(0.7, 0.88), uv * vec2(0.7, 0.88));
  gl_FragColor = optFinish(col);
}
`,

    // 8. Monos Split · Reed & Honeycomb (Ref: 00:00-00:11 duality — same light wave refracted through flutes vs honeycomb)
    optMonosDualOptics3d: H + `
vec3 dualWave(vec2 p, float t) {
  float sp = fft(clamp(p.y * 0.5 + 0.5, 0.03, 0.94));
  float ribbon = sin(p.y * 4.2 - t * 0.92) * 0.28 + cos(p.y * 2.1 + t * 0.6) * 0.12;
  float dRibbon = abs(p.x - ribbon);
  float glow = exp(-dRibbon * dRibbon * (5.2 - uBass * 1.4)) * (0.95 + sp * 0.55);

  float pulse = 0.55 + 0.45 * sin(length(p) * 5.5 - t * 1.5);
  float halo = exp(-dot(p, p) * 1.45) * (0.48 + 0.52 * pulse + uEnergy * 0.32);

  vec3 colA = vec3(0.56, 0.28, 1.0);
  vec3 colB = vec3(0.10, 0.88, 0.96);
  vec3 colC = vec3(1.0, 0.28, 0.72);
  float hueT = 0.5 + 0.5 * sin(p.y * 2.4 - t * 0.55);
  vec3 tint = mix(mix(colA, colB, hueT), colC, smoothstep(0.3, 0.95, glow));
  float lum = glow * 1.15 + halo * 0.72;
  return optIncandescent(tint * (0.34 + lum * 1.15), lum);
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv + uCam * vec2(0.16, 0.12);
  float t = uFlow * 0.80;

  // Organic undulating optical boundary transitioning smoothly from Fluted Reeds (left) to Square Honeycomb (right)
  float seam = sin(p.y * 2.6 - t * 0.45) * 0.12;
  float blend = smoothstep(-0.08, 0.08, p.x - seam);

  // Medium A: Vertical Prismatic Frosted Flutes
  float rid;
  vec4 fl = optFlutedReeds(p.x, 36.0, rid);
  float rCenter = (rid + 0.5) / 36.0;
  vec3 lightA = dualWave(vec2(rCenter + fl.y * 0.045, p.y), t) * (0.64 + 0.44 * fl.w);
  lightA += vec3(0.85, 0.92, 1.0) * pow(max(0.0, fl.z), 14.0) * 0.14;

  // Medium B: Chamfered Square Honeycomb Matrix
  vec2 sid;
  vec4 sq = optSquareMatrix(p * 40.0, 0.135, sid);
  vec3 sc = dualWave((sid + 0.5) / 40.0 + sq.xy * 0.016, t);
  vec3 sub = dualWave(p, t);
  vec3 lightB = mix(vec3(0.04, 0.04, 0.08) + sub * 0.48, (sc * 0.82 + sub * 0.26) * (0.72 + 0.48 * exp(-dot(sq.xy, sq.xy) * 10.0)), sq.z);
  lightB += (sub + 0.04) * sq.w * 0.34;

  vec3 col = mix(lightA, lightB, blend);
  // Subtle iridescent refractive caustic along the optical transition line
  float seamGlow = exp(-abs(p.x - seam) * 28.0);
  col += vec3(0.75, 0.92, 1.0) * seamGlow * (0.28 + uHigh * 0.35);

  col = optEqOverlay(uv, col, vec3(0.45, 0.86, 1.0));
  col *= 1.0 - 0.14 * dot(uv * vec2(0.68, 0.88), uv * vec2(0.68, 0.88));
  gl_FragColor = optFinish(col);
}
`,

    // 9. Moire Lattice · Dual-Plane Matrix (Counter-rotating 3D optical dot-matrix planes creating hypnotic moire blooms)
    optMoireLattice3d: H + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv + uCam * vec2(0.18, 0.14);
  float t = uFlow * 0.65;

  // Two slightly angled, depth-separated square optical lattices producing real physical moire waves
  float a1 = 0.055 * sin(t * 0.32) + uCam.x * 0.08;
  float a2 = -0.075 * cos(t * 0.27) - uCam.x * 0.06;
  vec2 p1 = rot2(a1) * p;
  vec2 p2 = rot2(a2) * (p * 0.945 + vec2(sin(t * 0.22), cos(t * 0.19)) * 0.04);

  vec2 id1, id2;
  vec4 sq1 = optSquareMatrix(p1 * 38.0, 0.14, id1);
  vec4 sq2 = optSquareMatrix(p2 * 38.0, 0.14, id2);

  // Optical transmission is the product of both aligned apertures + frosted subsurface diffusion
  float aligned = sq1.z * sq2.z;
  float sp = fft(clamp(length(p) * 0.65, 0.03, 0.94));
  float wave = 0.52 + 0.48 * sin(length(p) * 6.5 - t * 1.45 + atan(p.y, p.x) * 2.0);
  float radial = exp(-dot(p, p) * 1.15);

  vec3 cobalt = vec3(0.08, 0.28, 0.92);
  vec3 periwinkle = vec3(0.56, 0.48, 1.0);
  vec3 pearlCyan = vec3(0.45, 0.94, 1.0);
  vec3 tint = mix(cobalt, periwinkle, 0.5 + 0.5 * sin(p.x * 2.5 - p.y * 2.1 + t * 0.6));
  tint = mix(tint, pearlCyan, smoothstep(0.45, 0.98, wave));

  float lum = (0.38 + radial * 0.78) * (0.45 + wave * 0.65) * (0.45 + aligned * (1.28 + uBass * 0.48 + sp * 0.42));
  vec3 frostedBase = vec3(0.02, 0.035, 0.095) + tint * (0.28 + radial * 0.35) * (0.5 + 0.5 * sq2.z);
  vec3 col = mix(frostedBase, optIncandescent(tint * (0.65 + lum), lum), 0.35 + 0.65 * sq1.z);
  col += (tint + 0.18) * (sq1.w * 0.28 + sq2.w * 0.16) * (0.4 + radial * 0.8);

  col = optEqOverlay(uv, col, vec3(0.56, 0.74, 1.0));
  col *= 1.0 - 0.15 * dot(uv * vec2(0.7, 0.88), uv * vec2(0.7, 0.88));
  gl_FragColor = optFinish(col);
}
`,

    // 10. Polar Aperture · Concentric Dot-Matrix (Radial Fresnel grid of luminous optical cells pulsing outward)
    optPolarRadialMatrix3d: H + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv + uCam * vec2(0.16, 0.14);
  float t = uFlow * 0.82;

  float r = length(p);
  float ang = atan(p.y, p.x);

  // Concentric radial rings where angular cell count scales with ring radius for uniform physical lenses
  float ringFreq = 26.0;
  float rScaled = r * ringFreq;
  float ringIdx = floor(rScaled);
  float rf = fract(rScaled) - 0.5;
  float sectors = max(8.0, floor(6.28318 * (ringIdx + 1.0) * 0.85));
  float aNorm = (ang + 3.14159265) / 6.2831853 * sectors + sin(t * 0.28 + ringIdx * 0.18) * 0.35;
  float secIdx = floor(aNorm);
  float af = fract(aNorm) - 0.5;

  // Chamfered polar optical cell aperture
  vec2 ap = abs(vec2(af, rf));
  float sd = max(ap.x, ap.y) - 0.36;
  float cavity = 1.0 - smoothstep(-0.06, 0.05, sd);
  float bevel = exp(-abs(sd) * 30.0);

  // Expanding concentric audio shockwaves + rotating spiral phase
  float sp = fft(clamp(r * 0.92, 0.02, 0.95));
  float ripple = 0.5 + 0.5 * sin(r * 13.5 - t * 2.25 + sin(ang * 3.0 + t * 0.7) * 0.8);
  float spiral = 0.5 + 0.5 * cos(ang * 4.0 - r * 7.0 + t * 1.1);
  float coreBloom = exp(-r * r * 2.4);

  float lum = (0.32 + coreBloom * 0.75 + ripple * 0.58 + spiral * 0.32) * (0.72 + sp * 0.82 + uBass * 0.42);
  vec3 cCyan = vec3(0.08, 0.86, 1.0);
  vec3 cViolet = vec3(0.58, 0.26, 1.0);
  vec3 cRose = vec3(1.0, 0.26, 0.68);
  vec3 tint = mix(cViolet, cCyan, 0.5 + 0.5 * sin(r * 4.2 - t * 0.9));
  tint = mix(tint, cRose, smoothstep(0.45, 0.95, spiral) * 0.65);

  float spot = 0.70 + 0.55 * exp(-(af * af + rf * rf) * 11.0);
  vec3 wall = vec3(0.025, 0.022, 0.065) + tint * lum * 0.34;
  vec3 col = mix(wall, optIncandescent(tint * (0.42 + lum * 0.96), lum) * spot, cavity);
  col += (tint + 0.25) * bevel * 0.28 * (0.4 + lum * 0.5);

  col = optEqOverlay(uv, col, vec3(0.48, 0.85, 1.0));
  col *= 1.0 - 0.14 * dot(uv * vec2(0.7, 0.88), uv * vec2(0.7, 0.88));
  gl_FragColor = optFinish(col);
}
`,

    // 11. Opalescent Gyroid · Pearl Micro-Beads (True 3D gyroid minimal surface glowing in mother-of-pearl behind frosted beads)
    optOpalescentGyroid3d: H + `
vec3 gyroidPearl(vec2 p, float t) {
  // True 3D mathematical gyroid field slice modulated by audio harmonics
  vec3 q = vec3(p * 4.2, t * 0.52);
  float g1 = dot(sin(q), cos(q.yzx));
  float g2 = dot(sin(q * 1.65 - vec3(0.0, t * 0.35, 1.2)), cos(q.zxy * 1.65));
  float surf = exp(-abs(g1 + g2 * 0.38) * (3.2 - uBass * 0.8));
  float sp = fft(clamp(0.5 + g1 * 0.32, 0.03, 0.94));

  // Opalescent thin-film pastel iridescence (blush, mint, sky-lavender, warm pearl)
  float phase = g1 * 1.9 + g2 * 1.4 + t * 0.45 + p.x * 1.2;
  vec3 opal = 0.62 + 0.38 * cos(phase + vec3(0.0, 2.05, 4.15));
  float lum = (0.30 + surf * (1.15 + sp * 0.65 + uEnergy * 0.38)) * (0.82 + 0.18 * sin(p.y * 4.0 - t));
  return optIncandescent(opal * (0.35 + lum * 1.05), lum * 0.92);
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv + uCam * vec2(0.16, 0.14);
  float t = uFlow * 0.72;

  float scale = 54.0;
  vec2 bid;
  vec4 bd = optMicroBeads(p * scale, bid);
  vec2 cellP = (bid + vec2(0.5 - mod(bid.y, 2.0) * 0.5, 0.5)) / vec2(scale, scale * 1.1547);

  vec2 refr = bd.xy * 0.048;
  vec3 cR = gyroidPearl(cellP + refr * 1.28, t);
  vec3 cG = gyroidPearl(cellP + refr * 1.00, t);
  vec3 cB = gyroidPearl(cellP + refr * 0.72, t);
  vec3 lens = vec3(cR.r, cG.g, cB.b);
  vec3 sub = gyroidPearl(p, t);

  float dome = 0.54 + 0.66 * bd.z;
  float spec = pow(max(0.0, dot(normalize(vec3(bd.xy * 2.0, bd.z + 0.35)), normalize(vec3(-0.32, 0.52, 0.79)))), 16.0);
  vec3 col = vec3(0.055, 0.052, 0.072) + sub * 0.36 + lens * dome * 0.78;
  col += (lens * 0.65 + vec3(0.35)) * spec * 0.42;

  col = optEqOverlay(uv, col, vec3(0.88, 0.78, 1.0));
  col *= 1.0 - 0.14 * dot(uv * vec2(0.68, 0.88), uv * vec2(0.68, 0.88));
  gl_FragColor = optFinish(col);
}
`,

    // 12. Chromatic Curtain · Lenticular Dispersion (Deep cylindrical glass reeds splitting flowing light into RGB spectral fringes)
    optPrismCurtain3d: H + `
vec3 prismSource(vec2 p, float t) {
  float sp = fft(clamp(p.x * 0.5 + 0.5, 0.02, 0.95));
  float y1 = sin(p.x * 3.4 - t * 0.85) * 0.24 + cos(p.x * 1.8 + t * 0.5) * 0.12;
  float y2 = cos(p.x * 2.8 + t * 0.72) * 0.26 - 0.05;
  float b1 = exp(-pow((p.y - y1) * 3.2, 2.0));
  float b2 = exp(-pow((p.y - y2) * 3.8, 2.0));
  float lum = (b1 * (1.1 + uBass * 0.5) + b2 * (0.95 + uHigh * 0.55)) * (0.78 + sp * 0.55);

  vec3 c1 = vec3(0.18, 0.88, 1.0);
  vec3 c2 = vec3(1.0, 0.32, 0.74);
  vec3 c3 = vec3(1.0, 0.82, 0.30);
  vec3 tint = mix(c1, c2, 0.5 + 0.5 * sin(p.x * 2.5 - t * 0.6));
  tint = mix(tint, c3, b2 * 0.55);
  return optIncandescent(tint * (0.28 + lum * 1.15), lum * 0.88);
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv + uCam * vec2(0.18, 0.12);
  float t = uFlow * 0.78;

  // Heavy optical crystal fluted reeds with high chromatic dispersion (Abbe dispersion across each glass cylinder)
  float freq = 26.0;
  float rid;
  vec4 fl = optFlutedReeds(p.x, freq, rid);
  float rc = (rid + 0.5) / freq;

  // Wide physical wavelength separation R / G / B through the cylindrical lens
  float disp = fl.y * (0.072 + uHigh * 0.024);
  vec3 sR = prismSource(vec2(rc + disp * 1.38, p.y + fl.y * 0.014), t);
  vec3 sG = prismSource(vec2(rc + disp * 1.00, p.y), t);
  vec3 sB = prismSource(vec2(rc + disp * 0.62, p.y - fl.y * 0.014), t);
  vec3 dispersed = vec3(sR.r, sG.g, sB.b);
  vec3 milky = prismSource(p, t) * 0.34;

  // Sharp glass specular crease & cylindrical depth shading
  float spec = pow(max(0.0, fl.z * 0.65 + abs(fl.y) * 0.45), 16.0);
  float groove = 0.54 + 0.52 * fl.w;
  vec3 col = (vec3(0.02, 0.024, 0.042) + dispersed * 0.88 + milky) * groove;
  col += (dispersed * 0.55 + vec3(0.45, 0.52, 0.65)) * spec * 0.42;

  col = optEqOverlay(uv, col, vec3(0.95, 0.62, 1.0));
  col *= 1.0 - 0.14 * dot(uv * vec2(0.68, 0.88), uv * vec2(0.68, 0.88));
  gl_FragColor = optFinish(col);
}
`,

    // 13. Solar Honeycomb · Amber Hex Matrix (Warm molten amber & honey-gold hexagonal micro-lens ripples)
    optSolarHoneycomb3d: H + `
vec3 amberField(vec2 p, float t) {
  float sp = fft(clamp(length(p) * 0.75, 0.02, 0.94));
  // Dual bass-triggered golden wave epicenters rippling outward through honey-amber glass
  vec2 e1 = vec2(sin(t * 0.45) * 0.28, cos(t * 0.38) * 0.16);
  vec2 e2 = vec2(-cos(t * 0.41) * 0.26, -sin(t * 0.35) * 0.18);
  float d1 = length(p - e1);
  float d2 = length(p - e2);

  float w1 = exp(-d1 * 2.2) * (0.65 + 0.35 * sin(d1 * 16.0 - t * 2.6));
  float w2 = exp(-d2 * 2.4) * (0.65 + 0.35 * cos(d2 * 14.0 - t * 2.2));
  float glow = (w1 + w2) * (1.05 + uBass * 0.52 + sp * 0.45);

  vec3 burntAmber = vec3(0.32, 0.09, 0.015);
  vec3 honeyGold = vec3(1.0, 0.58, 0.08);
  vec3 sunCream = vec3(1.0, 0.92, 0.62);
  vec3 c = mix(burntAmber, honeyGold, smoothstep(0.06, 0.68, glow));
  c = mix(c, sunCream, smoothstep(0.66, 1.25, glow));
  return optIncandescent(c * (0.34 + glow * 1.08), glow * 0.90);
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv + uCam * vec2(0.18, 0.14);
  float t = uFlow * 0.78;

  float scale = 22.0;
  vec2 hid;
  vec4 hx = optHexGrid(p * scale, hid);
  vec2 cellP = hid / scale;

  float r = clamp(hx.w * 2.0, 0.0, 1.0);
  float domeZ = sqrt(max(0.06, 1.0 - r * r * 0.82));
  vec3 nHex = normalize(vec3(hx.xy * 2.2, domeZ));
  float spec = pow(max(0.0, dot(nHex, normalize(vec3(-0.42, 0.55, 0.72)))), 16.0);
  float ridge = smoothstep(0.11, 0.0, hx.z);

  vec3 cellCol = amberField(cellP + hx.xy * 0.048, t);
  vec3 subCol = amberField(p, t);
  float cavityShade = 0.48 + 0.72 * smoothstep(0.95, 0.12, r);

  vec3 col = vec3(0.055, 0.022, 0.008) + cellCol * cavityShade * 0.86 + subCol * 0.28;
  col += (vec3(1.0, 0.84, 0.44) * (0.32 + subCol * 0.75)) * (spec * 0.58 + ridge * 0.26);

  col = optEqOverlay(uv, col, vec3(1.0, 0.74, 0.26));
  col *= 1.0 - 0.15 * dot(uv * vec2(0.7, 0.88), uv * vec2(0.7, 0.88));
  gl_FragColor = optFinish(col);
}
`,

    // 14. Abyssal Biolume · Undulating Filaments (Electric sapphire & turquoise organic filaments behind micro-dimples)
    optAbyssalBiolume3d: H + `
vec3 biolumeField(vec2 p, float t) {
  float sp = fft(clamp(p.y * 0.5 + 0.5, 0.03, 0.94));
  // Three drifting bioluminescent marine light ribbons twisting gracefully in deep sapphire space
  float f1 = sin(p.y * 4.2 - t * 0.85) * 0.28 + cos(p.y * 1.9 + t * 0.45) * 0.10;
  float f2 = cos(p.y * 3.5 + t * 0.72) * 0.30 - sin(p.y * 2.4 - t * 0.55) * 0.08;
  float f3 = sin(p.y * 5.4 - t * 1.12 + 1.8) * 0.18;

  float d1 = abs(p.x - f1);
  float d2 = abs(p.x - f2);
  float d3 = abs(p.x - f3);

  float g1 = exp(-d1 * d1 * (16.0 - uBass * 4.5));
  float g2 = exp(-d2 * d2 * (14.0 - uMid * 3.8));
  float g3 = exp(-d3 * d3 * (22.0 - uHigh * 5.0));

  vec3 abyss = vec3(0.008, 0.035, 0.12);
  vec3 sapphire = vec3(0.08, 0.42, 1.0);
  vec3 aquaNeon = vec3(0.04, 0.96, 0.88);
  vec3 violetGlow = vec3(0.45, 0.34, 1.0);

  vec3 sum = sapphire * g1 * (1.2 + uBass * 0.5)
           + aquaNeon * g2 * (1.15 + sp * 0.65)
           + violetGlow * g3 * (0.95 + uHigh * 0.55);
  float lum = dot(sum, vec3(0.25, 0.55, 0.20));
  return abyss + optIncandescent(sum, lum * 0.88);
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv + uCam * vec2(0.18, 0.14);
  float t = uFlow * 0.78;

  float scale = 50.0;
  vec2 bid;
  vec4 bd = optMicroBeads(p * scale, bid);
  vec2 cellP = (bid + vec2(0.5 - mod(bid.y, 2.0) * 0.5, 0.5)) / vec2(scale, scale * 1.1547);

  vec2 refr = bd.xy * 0.045;
  vec3 cR = biolumeField(cellP + refr * 1.24, t);
  vec3 cG = biolumeField(cellP + refr * 1.00, t);
  vec3 cB = biolumeField(cellP + refr * 0.76, t);
  vec3 lens = vec3(cR.r, cG.g, cB.b);
  vec3 sub = biolumeField(p, t);

  float dome = 0.52 + 0.68 * bd.z;
  float spec = pow(max(0.0, dot(normalize(vec3(bd.xy * 2.1, bd.z + 0.35)), normalize(vec3(-0.35, 0.55, 0.76)))), 15.0);
  vec3 col = sub * 0.42 + lens * dome * 0.82 + (lens * 0.55 + vec3(0.12, 0.32, 0.55)) * spec * 0.38;

  col = optEqOverlay(uv, col, vec3(0.12, 0.94, 0.92));
  col *= 1.0 - 0.16 * dot(uv * vec2(0.7, 0.88), uv * vec2(0.7, 0.88));
  gl_FragColor = optFinish(col);
}
`,

    // 15. Arctic Fresnel · Stepped Ring Diffuser (Concentric frosted ice-glass Fresnel optical steps refracting aurora beams)
    optArcticFresnel3d: H + `
vec3 arcticSource(vec2 p, float t) {
  float sp = fft(clamp(abs(p.x) * 0.55 + 0.04, 0.02, 0.95));
  float ang = atan(p.y, p.x);
  float r = length(p);
  float beam1 = exp(-pow(sin(ang * 2.0 - t * 0.48 + r * 1.8) * 1.6, 2.0));
  float beam2 = exp(-pow(cos(ang * 3.0 + t * 0.36 - r * 1.4) * 1.8, 2.0));
  float core = exp(-r * r * 1.85);
  float lum = (core * 0.95 + beam1 * 0.72 + beam2 * 0.55) * (0.78 + uBass * 0.38 + sp * 0.42);

  vec3 deepIce = vec3(0.03, 0.14, 0.26);
  vec3 glacierBlue = vec3(0.26, 0.78, 1.0);
  vec3 frostMint = vec3(0.62, 1.0, 0.96);
  vec3 c = mix(deepIce, glacierBlue, smoothstep(0.10, 0.65, lum));
  c = mix(c, frostMint, smoothstep(0.62, 1.18, lum) * (0.55 + 0.45 * beam2));
  return optIncandescent(c * (0.38 + lum * 1.02), lum * 0.90);
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv + uCam * vec2(0.16, 0.14);
  float t = uFlow * 0.72;

  float r = length(p);
  vec2 radDir = p / max(0.001, r);

  // Precision stepped concentric Fresnel lens rings
  float ringFreq = 32.0;
  float rIdx = floor(r * ringFreq);
  float rf = fract(r * ringFreq);
  float stepSlope = rf * 2.0 - 1.0;
  float ridgeSpec = exp(-pow(abs(rf - 0.06) * 24.0, 2.0));
  float ringGroove = smoothstep(0.0, 0.12, rf) * smoothstep(1.0, 0.88, rf);

  // Radial Fresnel refraction + slight chromatic split across each ring prism
  vec2 refr = radDir * stepSlope * 0.045;
  vec3 cR = arcticSource(p + refr * 1.25, t);
  vec3 cG = arcticSource(p + refr * 1.00, t);
  vec3 cB = arcticSource(p + refr * 0.75, t);
  vec3 refrCol = vec3(cR.r, cG.g, cB.b);
  vec3 sub = arcticSource(p, t);

  vec3 col = (vec3(0.018, 0.042, 0.072) + refrCol * 0.78 + sub * 0.30) * (0.66 + 0.38 * ringGroove);
  col += (vec3(0.75, 0.96, 1.0) * (0.28 + sub * 0.72)) * ridgeSpec * 0.55;

  col = optEqOverlay(uv, col, vec3(0.55, 0.94, 1.0));
  col *= 1.0 - 0.15 * dot(uv * vec2(0.7, 0.88), uv * vec2(0.7, 0.88));
  gl_FragColor = optFinish(col);
}
`,

    // 16. Phosphor Cascade · Vertical Dot Rain (Luminous violet, fuchsia & cyan phosphor trails cascading through frosted squares)
    optPhosphorCascade3d: H + `
vec3 cascadeField(vec2 p, float t) {
  float cols = 22.0;
  float cx = floor(p.x * cols);
  float fx = fract(p.x * cols) - 0.5;
  float h1 = hash(vec2(cx, 11.7));
  float h2 = hash(vec2(cx, 29.3));
  float sp = fft(clamp(fract(cx / cols + 0.5), 0.03, 0.94));

  // Two layered vertical falling luminous light trails per column with soft frosted exponential decay
  float speed1 = 0.55 + h1 * 0.75 + uEnergy * 0.25;
  float speed2 = 0.38 + h2 * 0.52;
  float y1 = fract(p.y * 1.35 + t * speed1 + h1 * 3.7);
  float y2 = fract(p.y * 1.85 + t * speed2 + h2 * 5.1);

  float tail1 = pow(clamp(1.0 - y1, 0.0, 1.0), 3.4) * exp(-fx * fx * 6.5);
  float head1 = exp(-y1 * y1 * 180.0 - fx * fx * 10.0);
  float tail2 = pow(clamp(1.0 - y2, 0.0, 1.0), 4.2) * exp(-fx * fx * 7.5);

  vec3 cViolet = vec3(0.52, 0.20, 1.0);
  vec3 cFuchsia = vec3(1.0, 0.20, 0.74);
  vec3 cCyan = vec3(0.12, 0.88, 1.0);
  vec3 col1 = mix(cViolet, cFuchsia, h1);
  vec3 col2 = mix(cCyan, cViolet, h2);

  vec3 sum = col1 * (tail1 * (0.95 + sp * 0.85) + head1 * (1.35 + uBass * 0.55))
           + col2 * (tail2 * (0.85 + uHigh * 0.65));
  float lum = dot(sum, vec3(0.3, 0.5, 0.2));
  return vec3(0.025, 0.015, 0.055) + optIncandescent(sum, lum * 0.86);
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv + uCam * vec2(0.16, 0.12);
  float t = uFlow * 0.78;

  float dens = 44.0;
  vec2 cid;
  vec4 sq = optSquareMatrix(p * dens, 0.13, cid);
  vec2 cc = (cid + 0.5) / dens;

  vec3 cellCol = cascadeField(cc, t);
  vec3 bloom = 0.5 * (cascadeField(p + vec2(0.035, 0.0), t) + cascadeField(p - vec2(0.035, 0.0), t));

  float spot = 0.72 + 0.52 * exp(-dot(sq.xy, sq.xy) * 10.5);
  vec3 wall = vec3(0.035, 0.018, 0.075) + bloom * 0.48;
  vec3 col = mix(wall, (cellCol * 0.80 + bloom * 0.26) * spot, sq.z);
  col += (bloom + 0.03) * sq.w * 0.32;

  col = optEqOverlay(uv, col, vec3(0.85, 0.36, 1.0));
  col *= 1.0 - 0.14 * dot(uv * vec2(0.7, 0.88), uv * vec2(0.7, 0.88));
  gl_FragColor = optFinish(col);
}
`,

    // 17. Dichroic Quilt · Beveled Diamond Lenses (45-deg faceted diamond micro-lens grid refracting sunset-magenta & gold waves)
    optDichroicDiamond3d: H + `
vec3 sunsetWave(vec2 p, float t) {
  float sp = fft(clamp(p.x * 0.5 + 0.5, 0.02, 0.94));
  float w1 = sin(p.x * 3.8 + p.y * 2.6 - t * 0.95);
  float w2 = cos(p.x * 2.4 - p.y * 3.9 + t * 0.78);
  float field = 0.5 + 0.5 * sin((w1 + w2) * 1.9 + t * 0.65);
  float ridge = pow(field, 1.65) * (0.95 + uBass * 0.42 + sp * 0.45);

  vec3 deepPlum = vec3(0.16, 0.03, 0.24);
  vec3 coralRose = vec3(1.0, 0.22, 0.52);
  vec3 moltenGold = vec3(1.0, 0.76, 0.24);
  vec3 c = mix(deepPlum, coralRose, smoothstep(0.08, 0.62, ridge));
  c = mix(c, moltenGold, smoothstep(0.58, 1.12, ridge));
  return optIncandescent(c * (0.34 + ridge * 1.10), ridge * 0.92);
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv + uCam * vec2(0.18, 0.14);
  float t = uFlow * 0.76;

  // 45-degree rotated faceted pyramidal diamond micro-lens quilt
  const float invSqrt2 = 0.70710678;
  mat2 r45 = mat2(invSqrt2, -invSqrt2, invSqrt2, invSqrt2);
  mat2 rNeg45 = mat2(invSqrt2, invSqrt2, -invSqrt2, invSqrt2);

  float dens = 28.0;
  vec2 dp = r45 * p * dens;
  vec2 did = floor(dp);
  vec2 df = fract(dp) - 0.5;
  vec2 cellP = rNeg45 * ((did + 0.5) / dens);

  // 4-facet beveled pyramid normal inside each diamond lens
  vec2 facetN = vec2(sign(df.x) * step(abs(df.y), abs(df.x)), sign(df.y) * step(abs(df.x), abs(df.y)));
  vec3 nDia = normalize(vec3(rNeg45 * (facetN * 0.55 + df * 0.65), 1.0));
  float spec = pow(max(0.0, dot(nDia, normalize(vec3(-0.42, 0.58, 0.69)))), 14.0);
  float seam = smoothstep(0.42, 0.50, max(abs(df.x), abs(df.y)));

  vec2 refr = nDia.xy * 0.055;
  vec3 cR = sunsetWave(cellP + refr * 1.25, t);
  vec3 cG = sunsetWave(cellP + refr * 1.00, t);
  vec3 cB = sunsetWave(cellP + refr * 0.75, t);
  vec3 lens = vec3(cR.r, cG.g, cB.b);
  vec3 sub = sunsetWave(p, t);

  vec3 col = (vec3(0.04, 0.015, 0.055) + lens * 0.80 + sub * 0.28) * (1.0 - seam * 0.34);
  col += (vec3(1.0, 0.82, 0.58) * (0.28 + sub * 0.65)) * (spec * 0.56 + seam * 0.18);

  col = optEqOverlay(uv, col, vec3(1.0, 0.52, 0.42));
  col *= 1.0 - 0.15 * dot(uv * vec2(0.7, 0.88), uv * vec2(0.7, 0.88));
  gl_FragColor = optFinish(col);
}
`,

    // 18. Harmonic Lissajous · Optical Oscilloscope (Real-time audio-reactive 3D Lissajous ribbon inside frosted dot-matrix)
    optHarmonicLissajous3d: H + `
vec3 lissajousGlow(vec2 p, float t) {
  float minD = 10.0;
  float glowAcc = 0.0;
  vec3 colAcc = vec3(0.0);
  float amp = 0.36 + uBass * 0.08;
  // Smooth parametric 3D harmonic knot sampled cleanly with constant loop bound
  for (int i = 0; i < 36; i++) {
    float fi = float(i) / 36.0;
    float a = fi * 6.2831853;
    float wv = wave(fi) * 0.065;
    vec2 q = vec2(
      sin(a * 2.0 + t * 0.72) * (amp + wv),
      sin(a * 3.0 - t * 0.54 + 0.8) * (amp * 0.92 - wv)
    );
    float d = length(p - q);
    minD = min(minD, d);
    float g = exp(-d * d * (28.0 - uEnergy * 6.0));
    vec3 segTint = mix(vec3(0.32, 0.86, 1.0), vec3(0.88, 0.32, 1.0), 0.5 + 0.5 * sin(a * 2.0 + t));
    colAcc += segTint * g * 0.18;
    glowAcc += g * 0.14;
  }
  vec3 base = vec3(0.02, 0.022, 0.06) + colAcc * (0.95 + uMid * 0.45);
  return optIncandescent(base, glowAcc * 0.82);
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv + uCam * vec2(0.16, 0.14);
  float t = uFlow * 0.82;

  float dens = 42.0;
  vec2 cid;
  vec4 sq = optSquareMatrix(p * dens, 0.13, cid);
  vec2 cc = (cid + 0.5) / dens;

  vec3 cellCol = lissajousGlow(cc + sq.xy * 0.015, t);
  vec3 sub = lissajousGlow(p, t);

  float spot = 0.72 + 0.55 * exp(-dot(sq.xy, sq.xy) * 10.5);
  vec3 wall = vec3(0.025, 0.024, 0.065) + sub * 0.46;
  vec3 col = mix(wall, (cellCol * 0.82 + sub * 0.24) * spot, sq.z);
  col += (sub + 0.03) * sq.w * 0.34;

  col = optEqOverlay(uv, col, vec3(0.68, 0.56, 1.0));
  col *= 1.0 - 0.14 * dot(uv * vec2(0.7, 0.88), uv * vec2(0.7, 0.88));
  gl_FragColor = optFinish(col);
}
`,

    // 19. Jade Lattice · Acoustic Standing Waves (2D Chladni standing-wave interference glowing through thick beveled glass blocks)
    optJadeLattice3d: H + `
vec3 chladniField(vec2 p, float t) {
  float sp = fft(clamp(length(p) * 0.8, 0.02, 0.94));
  // Smooth morphing acoustic Chladni eigenmodes (n, m) driven by music flow
  float n = 3.0 + sin(t * 0.26) * 1.25;
  float m = 5.0 + cos(t * 0.21) * 1.45;
  float pi = 3.14159265;
  float c1 = cos(n * pi * p.x) * cos(m * pi * p.y) - cos(m * pi * p.x) * cos(n * pi * p.y);
  float c2 = sin((n + 1.0) * pi * p.x * 0.7 + t * 0.4) * sin((m - 1.0) * pi * p.y * 0.7 - t * 0.35);
  float nodal = exp(-abs(c1 + c2 * 0.35) * (2.6 - uBass * 0.65));
  float soft = 0.38 + 0.62 * exp(-dot(p, p) * 1.2);
  float lum = (nodal * (1.15 + sp * 0.55 + uMid * 0.40) + 0.25) * soft;

  vec3 deepPine = vec3(0.015, 0.14, 0.12);
  vec3 luminousJade = vec3(0.10, 0.84, 0.62);
  vec3 celadonIce = vec3(0.66, 1.0, 0.86);
  vec3 c = mix(deepPine, luminousJade, smoothstep(0.12, 0.68, lum));
  c = mix(c, celadonIce, smoothstep(0.64, 1.22, lum));
  return optIncandescent(c * (0.34 + lum * 1.05), lum * 0.92);
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv + uCam * vec2(0.16, 0.14);
  float t = uFlow * 0.74;

  // Architectural beveled glass-block dot-matrix wall with thick glowing crystal mortar seams
  float dens = 28.0;
  vec2 cid;
  vec4 sq = optSquareMatrix(p * dens, 0.11, cid);
  vec2 cc = (cid + 0.5) / dens;

  // Cushion pillow refraction inside each glass block
  vec2 pillow = sq.xy * (0.042 + 0.03 * dot(sq.xy, sq.xy));
  vec3 cR = chladniField(cc + pillow * 1.2, t);
  vec3 cG = chladniField(cc + pillow, t);
  vec3 cB = chladniField(cc + pillow * 0.8, t);
  vec3 blockCol = vec3(cR.r, cG.g, cB.b);
  vec3 sub = chladniField(p, t);

  float rimGlow = sq.w;
  float spot = 0.76 + 0.42 * exp(-dot(sq.xy, sq.xy) * 6.5);
  vec3 wall = vec3(0.018, 0.075, 0.068) + sub * 0.55;
  vec3 col = mix(wall, (blockCol * 0.78 + sub * 0.28) * spot, sq.z);
  col += (vec3(0.55, 1.0, 0.88) * (0.28 + sub * 0.75)) * rimGlow * 0.44;

  col = optEqOverlay(uv, col, vec3(0.28, 1.0, 0.74));
  col *= 1.0 - 0.15 * dot(uv * vec2(0.7, 0.88), uv * vec2(0.7, 0.88));
  gl_FragColor = optFinish(col);
}
`,

    // 20. Obsidian Halo · Minimalist Monolith Glow (Dark smoked frosted flutes lit by a slow alabaster, violet & cyan orbital halo)
    optObsidianHalo3d: H + `
vec3 haloSource(vec2 p, float t) {
  float sp = fft(clamp(atan(p.y, p.x) / 6.28318 + 0.5, 0.02, 0.95));
  float rad = 0.30 + 0.04 * sin(t * 0.65) + uBass * 0.045;
  float r = length(p * vec2(0.95, 1.05));
  float ring = exp(-pow((r - rad) * (10.5 - uMid * 2.5), 2.0));
  float innerMist = exp(-r * r * 4.5) * 0.34;
  float ang = atan(p.y, p.x);
  float sweep = 0.62 + 0.38 * sin(ang * 2.0 - t * 0.88);
  float lum = (ring * (1.28 + sp * 0.68) * sweep + innerMist) * (0.85 + uEnergy * 0.32);

  vec3 smokedViolet = vec3(0.46, 0.28, 0.96);
  vec3 glacialAqua = vec3(0.24, 0.88, 1.0);
  vec3 warmIvory = vec3(0.98, 0.94, 0.88);
  vec3 tint = mix(smokedViolet, glacialAqua, 0.5 + 0.5 * cos(ang + t * 0.5));
  tint = mix(tint, warmIvory, smoothstep(0.55, 1.15, lum));
  return optIncandescent(tint * (0.18 + lum * 1.18), lum * 0.92);
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv + uCam * vec2(0.16, 0.14);
  float t = uFlow * 0.72;

  // Dark smoked-glass architectural vertical flutes with subtle micro-dot grid modulation
  float freq = 40.0;
  float rid;
  vec4 fl = optFlutedReeds(p.x, freq, rid);
  float rc = (rid + 0.5) / freq;

  vec2 cid;
  vec4 sq = optSquareMatrix(p * 40.0, 0.11, cid);

  float disp = fl.y * 0.046;
  vec3 sR = haloSource(vec2(rc + disp * 1.24, p.y), t);
  vec3 sG = haloSource(vec2(rc + disp * 1.00, p.y), t);
  vec3 sB = haloSource(vec2(rc + disp * 0.76, p.y), t);
  vec3 reedCol = vec3(sR.r, sG.g, sB.b);
  vec3 sub = haloSource(p, t);

  float smokedGlass = 0.58 + 0.46 * fl.w;
  float microDot = 0.82 + 0.24 * sq.z;
  float spec = pow(max(0.0, fl.z * 0.7 + fl.y * 0.45), 18.0);

  vec3 col = (vec3(0.014, 0.015, 0.024) + reedCol * 0.82 + sub * 0.24) * smokedGlass * microDot;
  col += (vec3(0.72, 0.82, 1.0) * (0.18 + sub * 0.65)) * spec * 0.38;

  col = optEqOverlay(uv, col, vec3(0.68, 0.82, 1.0));
  col *= 1.0 - 0.18 * dot(uv * vec2(0.7, 0.88), uv * vec2(0.7, 0.88));
  gl_FragColor = optFinish(col);
}
`,
  };
}
