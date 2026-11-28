export const FULLSCREEN_VERTEX_SHADER = `#version 300 es
precision highp float;
out vec2 v_uv;
void main() {
  vec2 pos = vec2(
    (gl_VertexID == 1) ? 3.0 : -1.0,
    (gl_VertexID == 2) ? 3.0 : -1.0
  );
  v_uv = pos * 0.5 + 0.5;
  gl_Position = vec4(pos, 0.0, 1.0);
}
`;

export const FIRE_FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 outColor;

uniform vec2 u_resolution;
uniform float u_time;
uniform float u_seed;

// Diverse physical campfire parameters (natural blackbody color is strictly preserved)
uniform float u_height;      // 0.55 .. 1.18  Flame reach
uniform float u_width;       // 0.36 .. 0.88  Hearth spread
uniform float u_wind;        // -0.50 .. 0.50 Crosswind draft
uniform float u_gust;        // 0.00 .. 1.00  Intermittent wind gust strength
uniform float u_turbulence;  // 0.50 .. 1.45  Buoyant turbulence
uniform float u_vortex;      // 0.35 .. 1.35  Curl vortex roll-up
uniform float u_licking;     // 0.35 .. 1.40  Fine flame tongue separation
uniform float u_speed;       // 0.72 .. 1.48  Buoyant rise velocity
uniform float u_intensity;   // 0.78 .. 1.35  Thermal combustion energy
uniform float u_flicker;     // 0.35 .. 1.35  High-frequency thermal flutter
uniform float u_coalGlow;    // 0.50 .. 1.45  Log char & coal bed incandescence
uniform float u_embers;      // 0.75 .. 2.20  Rising spark density
uniform float u_emberSize;   // 0.65 .. 1.45  Spark particle scale
uniform float u_swirl;       // 0.40 .. 1.45  Spark helical updraft swirl
uniform float u_smoke;       // 0.12 .. 0.62  Warm-lit rising smoke

// Click flare & ember updraft impulse
uniform vec2 u_impulsePos;
uniform float u_impulseAmt;

const float TAU = 6.28318530718;

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

// 3D Simplex Noise
vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x) { return mod289(((x * 34.0) + 1.0) * x); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }

float snoise(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = mod289(i);
  vec4 p = permute(permute(permute(
    i.z + vec4(0.0, i1.z, i2.z, 1.0))
    + i.y + vec4(0.0, i1.y, i2.y, 1.0))
    + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}

// 4-octave evolving 3D FBM
float fbm3D(vec3 p) {
  float v = 0.0;
  float a = 0.52;
  for (int i = 0; i < 4; i++) {
    v += a * (0.5 + 0.5 * snoise(p));
    p = vec3(p.x * 2.02 + 1.9, p.y * 2.02 - 2.3, p.z * 1.95 + 3.1);
    a *= 0.49;
  }
  return v;
}

// High-detail billowing + wispy 3D fire turbulence for crisp curling flame sheets
float flameNoise3D(vec3 p, float lickWeight) {
  float v = 0.0;
  float a = 0.54;
  float wispMix = clamp(0.24 + lickWeight * 0.22, 0.18, 0.56);
  for (int i = 0; i < 4; i++) {
    float n = snoise(p);
    float billow = 0.5 + 0.5 * n;
    float wisp = 1.0 - abs(n);
    v += a * mix(billow, wisp * wisp, wispMix);
    p = vec3(p.x * 2.06 + 2.7, p.y * 1.98 + 1.3, p.z * 1.89 + 4.2);
    a *= 0.48;
  }
  return v;
}

// Fixed authentic photographic wood-campfire blackbody radiation curve (color is never altered)
vec3 blackbodyFire(float temp) {
  float t = clamp(temp, 0.0, 1.65);
  vec3 c0 = vec3(0.00, 0.00, 0.00);
  vec3 c1 = vec3(0.36, 0.018, 0.002);  // Deep glowing crimson lip
  vec3 c2 = vec3(0.98, 0.13, 0.008);   // Rich fiery red-orange
  vec3 c3 = vec3(1.32, 0.48, 0.032);   // Vivid hearth orange
  vec3 c4 = vec3(1.62, 1.04, 0.20);    // Blazing molten yellow-gold
  vec3 c5 = vec3(2.15, 1.98, 1.56);    // Incandescent white-gold core

  if (t < 0.18) return mix(c0, c1, smoothstep(0.0, 0.18, t));
  if (t < 0.42) return mix(c1, c2, smoothstep(0.18, 0.42, t));
  if (t < 0.68) return mix(c2, c3, smoothstep(0.42, 0.68, t));
  if (t < 0.96) return mix(c3, c4, smoothstep(0.68, 0.96, t));
  return mix(c4, c5, smoothstep(0.96, 1.48, t));
}

// Capsule SDF returning vec3(signedDist, alongT [0..1], signedCrossDist)
vec3 sdLogSegment(vec2 p, vec2 a, vec2 b, float r) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float len2 = max(dot(ba, ba), 0.00001);
  float h = clamp(dot(pa, ba) / len2, 0.0, 1.0);
  vec2 diff = pa - ba * h;
  vec2 dir = normalize(ba);
  vec2 perp = vec2(-dir.y, dir.x);
  float crossD = dot(diff, perp) / max(r, 0.001);
  float d = length(diff) - r;
  return vec3(d, h, crossD);
}

// Evaluates a single realistic charred firewood log with rough bark, glowing alligator-skin char cracks,
// ash edges, and dynamic flickering firelight rim illumination.
// Returns vec4(rgbColor, alphaMask)
vec4 renderFirewoodLog(
  vec2 p,
  vec2 a,
  vec2 b,
  float radius,
  float logSeed,
  float t,
  float flickerLight,
  float coalGlow,
  float fireIntensity,
  float fireProximityBias
) {
  vec3 seg = sdLogSegment(p, a, b, radius);
  float along = seg.y;
  float crossN = seg.z; // -1..1 across log thickness (+ is generally top/upward normal)

  // Organic split-wood & rough bark silhouette displacement
  float barkRough = snoise(vec3(along * 16.0, crossN * 4.5, logSeed)) * 0.0065;
  float endChip = snoise(vec3(along * 6.0, crossN * 9.0, logSeed + 3.1)) * 0.004;
  float d = seg.x + barkRough + endChip;

  float aa = 0.0032;
  float mask = 1.0 - smoothstep(-aa, aa, d);
  if (mask <= 0.001) return vec4(0.0);

  // Cylindrical 3D surface curvature normal approximation
  float cylZ = sqrt(max(0.02, 1.0 - clamp(crossN * crossN, 0.0, 0.96)));

  // Wood bark grain ridges running along the log length
  float grain = fbm3D(vec3(along * 26.0, crossN * 7.0, logSeed + 1.4));
  float fineGrain = snoise(vec3(along * 52.0, crossN * 14.0, logSeed + 7.2));

  // Charred alligator-skin crack pattern (most intense near the fire center x ~ 0)
  float centerHeat = exp(-pow(p.x / max(0.24, u_width * 0.92), 2.0));
  float charZone = clamp(centerHeat * (0.78 + 0.35 * fireProximityBias) + (1.0 - smoothstep(0.0, 0.16, p.y)) * 0.35, 0.0, 1.25);

  float crackNoise = fbm3D(vec3(along * 20.0 + fineGrain * 0.35, crossN * 18.0, logSeed + 11.5));
  float crackSharp = smoothstep(0.50, 0.80, crackNoise);
  float emberPulse = 0.72 + 0.28 * sin(t * 2.1 + along * 8.0 + logSeed * 3.0) * (0.65 + 0.35 * flickerLight);

  // Base wood color: dark scorched bark transitioning to deep matte charcoal near fire
  vec3 rawBark = vec3(0.048, 0.026, 0.015) * (0.65 + 0.65 * grain);
  vec3 charBlack = vec3(0.016, 0.009, 0.007) * (0.75 + 0.45 * grain);
  vec3 woodCol = mix(rawBark, charBlack, clamp(charZone * 1.15, 0.0, 1.0));

  // Subtle pale wood-ash dusting on hottest char ridges
  float ashMask = smoothstep(0.62, 0.86, grain) * clamp(charZone - 0.35, 0.0, 1.0) * 0.32;
  woodCol = mix(woodCol, vec3(0.11, 0.088, 0.075), ashMask);

  // Dynamic warm directional lighting from the flames above & center
  vec2 fireDir = normalize(vec2(-p.x * 1.1, 0.26 - p.y));
  vec2 segDir = normalize(b - a);
  vec2 surfPerp = vec2(-segDir.y, segDir.x);
  if (surfPerp.y < 0.0) surfPerp = -surfPerp;
  float topFace = smoothstep(-0.35, 0.92, crossN * sign(surfPerp.y + 0.0001));
  float rim = pow(clamp(1.0 - cylZ, 0.0, 1.0), 1.6) * smoothstep(-0.2, 0.85, dot(surfPerp, fireDir));
  float bounce = topFace * (0.45 + 0.55 * grain) * centerHeat;

  vec3 fireLightCol = vec3(1.15, 0.38, 0.055) * fireIntensity * flickerLight;
  woodCol += fireLightCol * (bounce * 0.20 + rim * 0.42 * (0.45 + 0.55 * centerHeat));

  // Incandescent glowing ember fissures & hot burning underside edges
  float hotEdge = smoothstep(0.25, 0.95, abs(crossN)) * charZone;
  float emberAmt = (crackSharp * 0.85 + hotEdge * 0.42) * charZone * coalGlow * emberPulse * fireIntensity;
  vec3 emberCol = mix(vec3(1.25, 0.16, 0.01), vec3(1.85, 0.68, 0.08), clamp(emberAmt * 0.65, 0.0, 1.0));
  woodCol += emberCol * clamp(emberAmt * 0.72, 0.0, 1.6);

  // Subtle dark ambient occlusion at the bottom ground contact
  woodCol *= mix(0.55, 1.0, smoothstep(0.0, 0.065, p.y));

  return vec4(woodCol, mask);
}

// Physically grounded, sharp-edged volumetric campfire plume using true 3D curl-advected noise
// Returns vec2(alphaShape, internalTemperature)
vec2 realisticFlamePlume(
  vec2 p,
  float y,
  float t,
  float widthScale,
  float heightScale,
  float turbScale,
  float seedOff,
  float xBias,
  float effWind
) {
  // Flames originate from the log bed around y ~ 0.055
  float yLocal = y - 0.045;
  float ySafe = clamp(yLocal, 0.0001, 1.25);
  float hNorm = ySafe / max(0.28, heightScale);

  // Horizontal wind bend & buoyant S-curve oscillation
  float breeze = effWind * pow(ySafe, 1.36) * 0.68;
  float sway = sin(ySafe * 3.9 - t * 2.3 + seedOff) * 0.036 * pow(ySafe, 1.18) * turbScale;
  float x = p.x - xBias - breeze - sway;

  // True 3D buoyant curl advection + vortex roll-up
  float riseT = t * 1.72;
  float morphT = t * 0.62 + seedOff * 1.7;
  vec3 advP = vec3(x * 2.15, ySafe * 1.9 - riseT * 0.86, morphT);

  float curlX = snoise(advP);
  float curlY = snoise(advP + vec3(7.3, -3.1, 4.7));
  float curl2 = snoise(advP * 2.35 + vec3(curlX * 0.75 * u_vortex, -riseT * 0.56, 2.3));
  // Fine high-frequency thermal flutter along edges
  float microFlick = snoise(vec3(x * 7.5, ySafe * 6.5 - riseT * 2.6, morphT * 2.2)) * 0.035 * u_flicker;

  float turbAmp = mix(0.11, 1.24, pow(ySafe, 0.74)) * turbScale;
  vec2 warped = vec2(
    x + (curlX * 0.21 * u_vortex + curl2 * 0.085 * u_vortex + microFlick) * turbAmp,
    ySafe + (curlY * 0.125 + curl2 * 0.04) * turbAmp
  );

  // Multi-scale 3D flame density with fine licking tongues & dark inner air folds
  float nMain = flameNoise3D(vec3(warped.x * 3.0, warped.y * 2.5 - riseT * 1.18, morphT * 1.15), u_licking);
  float nFine = fbm3D(vec3(warped.x * 6.8 + curlX * 0.75, warped.y * 5.6 - riseT * 1.78, morphT * 1.6));
  float nPocket = snoise(vec3(warped.x * 4.8, warped.y * 3.9 - riseT * 1.38, morphT * 1.35 + 9.2));

  // Tapered campfire silhouette wrapping out from between the logs
  float baseW = max(0.10, widthScale * (1.0 - 0.74 * pow(clamp(hNorm, 0.0001, 1.3), 0.82)));
  baseW *= 0.90 + 0.14 * snoise(vec3(x * 2.2, t * 1.5, seedOff));

  float radial = abs(warped.x) / max(0.042, baseW);
  float vFade = 1.0 - smoothstep(0.02, 1.04, hNorm);

  // Turbulent erosion pinches off upper tips into crisp detached flame-lets
  float shape = (1.0 - radial * radial) * vFade;
  float turbBlend = nMain * 0.64 + nFine * 0.36;
  float erosionStrength = mix(0.24, 0.98 * (0.75 + 0.25 * u_licking), smoothstep(0.04, 0.80, hNorm));
  float rawField = shape + (turbBlend - 0.50) * erosionStrength * (0.35 + 0.65 * vFade);

  // Crisp luminous photographic flame boundary
  float alpha = smoothstep(0.13, 0.28, rawField) * smoothstep(-0.02, 0.045, yLocal);

  // Realistic internal temperature distribution: hot incandescent inner ribbons + darker folded air pockets
  float coreHeat = smoothstep(0.14, 0.82, rawField);
  float hotRibbons = smoothstep(0.30, 0.86, nMain * 0.66 + (1.0 - abs(nPocket)) * 0.46);
  float coolFold = smoothstep(-0.18, 0.62, nPocket);
  float heightCooling = mix(1.22, 0.54, smoothstep(0.10, 0.95, hNorm));
  float temp = coreHeat * (0.58 + 0.64 * hotRibbons) * mix(0.74, 1.14, coolFold) * heightCooling;

  return vec2(alpha, clamp(temp, 0.0, 1.60));
}

// Velocity-aligned rising spark/ember layer
vec3 emberLayer(vec2 p, float y, float t, float density, float riseRate, float seedOff, float effWind, float spawnThresh) {
  float h = clamp(y, 0.001, 1.25);

  // Helical buoyant trajectory driven by u_swirl
  float swirlPhase = h * (4.8 + u_swirl * 1.8) - t * 1.75 + seedOff * 2.1 + p.x * 2.4;
  float swayX = (sin(swirlPhase) * 0.072 * h + sin(swirlPhase * 1.73 + 1.4) * 0.032 * h) * u_swirl;
  vec2 ep = vec2(p.x - effWind * pow(h, 1.28) * 0.82 - swayX, y - t * riseRate);

  vec2 g = ep * density;
  vec2 id = floor(g);
  vec2 f = fract(g) - 0.5;
  vec2 rnd = hash22(id + seedOff * 19.7);

  float spawn = step(spawnThresh, rnd.x);
  vec2 pos = (rnd - 0.5) * 0.72;
  vec2 dv = f - pos;

  // Align motion-blur streak along rising velocity vector
  float vx = effWind * 0.90 * pow(h, 0.35) + cos(swirlPhase) * 0.34 * u_swirl;
  float vy = max(0.35, riseRate * 1.15);
  float ang = atan(vx, vy);
  float ca = cos(ang);
  float sa = sin(ang);
  vec2 rdv = mat2(ca, -sa, sa, ca) * dv;

  float sz = mix(0.015, 0.050, pow(max(rnd.y, 0.0001), 2.0)) * u_emberSize;
  vec2 streakUV = vec2(rdv.x, rdv.y * 0.33);
  float dCore = length(rdv);
  float dStreak = length(streakUV);

  float head = exp(-(dCore * dCore) / max(0.00004, sz * sz * 0.65));
  float tail = exp(-(dStreak * dStreak) / max(0.00008, sz * sz * 1.35));

  float flicker = 0.28 + 0.72 * pow(max(0.5 + 0.5 * sin(t * (4.5 + rnd.y * 10.5) + rnd.x * TAU * 9.0), 0.0001), 1.6);
  float cone = exp(-pow((p.x - effWind * h * 0.62) / max(0.28, u_width * (0.95 + h * 1.45)), 2.0));
  float heightFade = smoothstep(0.06, 0.18, y) * smoothstep(1.04, 0.26, y);

  vec3 emberTint = mix(vec3(2.1, 1.45, 0.52), vec3(1.55, 0.42, 0.08), smoothstep(0.18, 0.92, y) * (0.4 + 0.6 * rnd.y));
  vec3 coreHot = vec3(2.35, 2.05, 1.35);

  float mask = spawn * flicker * cone * heightFade;
  return mask * (coreHot * head * 0.95 + emberTint * tail * 1.15);
}

void main() {
  float aspect = u_resolution.x / max(u_resolution.y, 1.0);
  vec2 p = vec2((v_uv.x - 0.5) * aspect, v_uv.y);
  float y = v_uv.y;
  float t = u_time * u_speed + u_seed * 0.23;

  // Dynamic wind gust modulation
  float gustWave = (sin(t * 0.85 + u_seed) * 0.55 + sin(t * 2.1 + u_seed * 1.7) * 0.45) * 0.24 * u_gust;
  float effWind = clamp(u_wind + gustWave, -0.68, 0.68);

  // Smooth click flare boost
  float impX = (u_impulsePos.x - 0.5) * aspect;
  float impDist = length(vec2((p.x - impX) * 1.1, (y - max(0.16, u_impulsePos.y)) * 0.85));
  float impLocal = exp(-impDist * impDist * 4.2) * u_impulseAmt;

  float hEff = u_height + u_impulseAmt * 0.16;
  float wEff = u_width + u_impulseAmt * 0.09;
  float turbEff = u_turbulence + u_impulseAmt * 0.26 + abs(gustWave) * 0.65;

  // Realistic organic firelight flicker
  float flickerLight = 0.84 + 0.16 * u_flicker * (
    sin(t * 7.6) * sin(t * 4.3 + 1.1) * 0.65 +
    sin(t * 14.2 + 0.7) * 0.35
  );
  flickerLight = clamp(flickerLight, 0.68, 1.18);

  // 1. Dark night air + fire-lit rising smoke wisps + warm ground hearth reflection
  vec3 smokeP = vec3(p.x * 1.55 - effWind * y * 0.88, y * 1.35 - t * 0.48, t * 0.24 + u_seed);
  float smokeN = fbm3D(smokeP + vec3(fbm3D(smokeP * 1.65) * 0.55, 0.0, 0.0));
  float smokeCone = exp(-pow((p.x - effWind * y * 0.58) / max(0.34, wEff * (1.15 + y * 0.95)), 2.0));
  float smokeMask = smoothstep(0.28, 0.86, smokeN) * smokeCone * smoothstep(0.18, 0.68, y) * smoothstep(1.04, 0.58, y);

  vec3 col = vec3(0.007, 0.003, 0.002);
  float ambientGlow = exp(-dot(vec2(p.x * 0.88, (y - 0.18) * 1.22), vec2(p.x * 0.88, (y - 0.18) * 1.22)) * 2.0);
  col += vec3(0.22, 0.050, 0.009) * ambientGlow * u_intensity * flickerLight;
  col += vec3(0.24, 0.072, 0.022) * smokeMask * u_smoke * flickerLight * (1.0 - y * 0.45);

  // Warm firelight cast onto the dark ground plane beneath the campfire
  float groundMask = smoothstep(0.14, 0.0, y);
  float groundGlow = exp(-pow(p.x / max(0.45, wEff * 1.85), 2.0)) * groundMask;
  float groundTex = 0.75 + 0.25 * fbm3D(vec3(p.x * 14.0, y * 28.0, u_seed));
  col += vec3(0.16, 0.036, 0.007) * groundGlow * groundTex * u_intensity * flickerLight;

  // 2. Back Campfire Logs (behind the main flame core)
  float logScale = clamp(wEff * 1.15, 0.52, 0.92);
  vec4 backLogL = renderFirewoodLog(
    p,
    vec2(-0.44 * logScale, 0.045),
    vec2( 0.08 * logScale, 0.175),
    0.040, u_seed + 1.1, t, flickerLight, u_coalGlow, u_intensity, 0.9
  );
  vec4 backLogR = renderFirewoodLog(
    p,
    vec2( 0.46 * logScale, 0.042),
    vec2(-0.07 * logScale, 0.170),
    0.039, u_seed + 4.7, t, flickerLight, u_coalGlow, u_intensity, 0.9
  );
  col = mix(col, backLogL.rgb, backLogL.a);
  col = mix(col, backLogR.rgb, backLogR.a);

  // 3. Glowing Ember & Ash Coal Bed nestled under & between the logs
  float moundH = 0.068 + 0.026 * fbm3D(vec3(p.x * 4.8, 1.0, u_seed * 0.25));
  float coalBedMask = smoothstep(moundH + 0.024, moundH - 0.014, y) * exp(-pow(p.x / max(0.28, logScale * 0.62), 2.0));
  float coalNoise = fbm3D(vec3(p.x * 15.0, y * 28.0, t * 0.14 + u_seed));
  float coalChunks = smoothstep(0.26, 0.84, coalNoise);
  float coalBreath = 0.76 + 0.24 * sin(t * 1.6 + p.x * 6.0) * flickerLight;
  vec3 ashBed = vec3(0.028, 0.012, 0.008);
  vec3 coalHot = mix(vec3(1.15, 0.14, 0.008), vec3(1.85, 0.62, 0.06), coalChunks) * coalChunks * coalBreath * u_coalGlow * u_intensity;
  col = mix(col, ashBed + coalHot, coalBedMask * 0.92);

  // 4. Primary Volumetric Campfire Plumes (rising out from between the stacked logs)
  vec2 backPlume  = realisticFlamePlume(p, y, t * 0.84, wEff * 1.12, hEff * 1.04, turbEff * 0.90, u_seed + 1.3, 0.0, effWind);
  vec2 wingLeft   = realisticFlamePlume(p, y, t * 1.12, wEff * 0.48, hEff * 0.72, turbEff * 1.12, u_seed + 21.7, -wEff * 0.34, effWind);
  vec2 wingRight  = realisticFlamePlume(p, y, t * 1.16, wEff * 0.48, hEff * 0.74, turbEff * 1.12, u_seed + 28.5,  wEff * 0.34, effWind);
  vec2 mainPlume  = realisticFlamePlume(p, y, t * 1.04, wEff * 0.88, hEff * 0.98, turbEff * 1.08, u_seed + 6.9, sin(t * 0.55) * 0.025, effWind);

  vec3 fireCol = vec3(0.0);
  fireCol += blackbodyFire(backPlume.y * 0.84 * u_intensity) * backPlume.x * 0.60;
  fireCol = mix(fireCol, blackbodyFire((wingLeft.y + impLocal * 0.35) * 0.96 * u_intensity), wingLeft.x * 0.74);
  fireCol = mix(fireCol, blackbodyFire((wingRight.y + impLocal * 0.35) * 0.96 * u_intensity), wingRight.x * 0.74);
  fireCol = mix(fireCol, blackbodyFire((mainPlume.y + impLocal * 0.48) * 1.10 * u_intensity), mainPlume.x * 0.90);

  col += fireCol;

  // 5. Foreground Crossed Firewood Logs (partially occluding the flame base so fire wraps AROUND the wood!)
  vec4 centerLog = renderFirewoodLog(
    p,
    vec2(-0.34 * logScale, 0.056),
    vec2( 0.35 * logScale, 0.064),
    0.042, u_seed + 9.3, t, flickerLight, u_coalGlow, u_intensity, 1.05
  );
  vec4 frontLogL = renderFirewoodLog(
    p,
    vec2(-0.50 * logScale, 0.026),
    vec2(-0.04 * logScale, 0.132),
    0.044, u_seed + 15.6, t, flickerLight, u_coalGlow, u_intensity, 0.85
  );
  vec4 frontLogR = renderFirewoodLog(
    p,
    vec2( 0.52 * logScale, 0.024),
    vec2( 0.05 * logScale, 0.126),
    0.045, u_seed + 22.8, t, flickerLight, u_coalGlow, u_intensity, 0.85
  );

  // Soft fiery glow bleeding around the foreground log silhouettes
  col = mix(col, centerLog.rgb + fireCol * 0.16, centerLog.a * 0.96);
  col = mix(col, frontLogL.rgb + fireCol * 0.14, frontLogL.a * 0.97);
  col = mix(col, frontLogR.rgb + fireCol * 0.14, frontLogR.a * 0.97);

  // 6. Foreground Licking Flame Tongues (wrapping OVER the front logs for true 3D depth!)
  vec2 frontLick  = realisticFlamePlume(p, y, t * 1.24, wEff * 0.58, hEff * 0.80, turbEff * 1.24, u_seed + 14.2, cos(t * 0.72) * 0.045, effWind);
  vec2 frontLick2 = realisticFlamePlume(p, y - 0.015, t * 1.32, wEff * 0.36, hEff * 0.54, turbEff * 1.30, u_seed + 35.1, sin(t * 0.95) * 0.11, effWind);
  col += blackbodyFire((frontLick.y + impLocal * 0.45) * 1.04 * u_intensity) * frontLick.x * 0.66;
  col += blackbodyFire((frontLick2.y + impLocal * 0.40) * 0.96 * u_intensity) * frontLick2.x * 0.48;

  // 7. Rich 5-Layer Rising Sparks & Embers
  float eBoost = u_embers + u_impulseAmt * 1.45;
  vec3 sparks = vec3(0.0);
  sparks += emberLayer(p, y, t * 0.85,  6.5, 0.38, u_seed + 2.1,  effWind * 0.85, 0.78) * 1.15;
  sparks += emberLayer(p, y, t * 1.12, 11.5, 0.56, u_seed + 8.4,  effWind * 1.05, 0.74) * 1.10;
  sparks += emberLayer(p, y, t * 1.38, 17.0, 0.74, u_seed + 15.9, effWind * 1.22, 0.72) * 0.95;
  sparks += emberLayer(p, y, t * 1.62, 26.0, 0.88, u_seed + 24.3, effWind * 1.35, 0.73) * 0.78;
  sparks += emberLayer(p, y, t * 1.95, 36.0, 1.04, u_seed + 33.7, effWind * 1.48, 0.76) * 0.62;

  col += sparks * eBoost;

  outColor = vec4(max(col, vec3(0.0)), 1.0);
}
`;

export const COMPOSITE_FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 outColor;

uniform sampler2D u_scene;
uniform sampler2D u_prevFrame;
uniform vec2 u_resolution;
uniform float u_time;
uniform float u_bloom;
uniform float u_trail;
uniform float u_haze;

const float TAU = 6.28318530718;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec3 acesToneMap(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

void main() {
  vec2 texel = 1.0 / max(u_resolution, vec2(1.0));

  // Subtle physical rising heat-haze shimmer in the air above the flames
  float upperMask = smoothstep(0.26, 0.84, v_uv.y);
  vec2 hazeOff = vec2(
    sin(v_uv.y * 44.0 - u_time * 9.5 + v_uv.x * 13.0),
    cos(v_uv.x * 38.0 - u_time * 7.8 + v_uv.y * 19.0)
  ) * texel * 1.5 * u_haze * upperMask;

  vec2 uv = clamp(v_uv + hazeOff, vec2(0.001), vec2(0.999));
  vec3 cur = texture(u_scene, uv).rgb;

  // Photographic dual-ring warm optical halation around bright flames & sparks
  vec3 bloomNear = vec3(0.0);
  vec3 bloomWide = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    float a = float(i) * (TAU / 8.0);
    vec2 dir = vec2(cos(a), sin(a));
    vec3 s1 = texture(u_scene, clamp(uv + dir * texel * 4.0, vec2(0.001), vec2(0.999))).rgb;
    vec3 s2 = texture(u_scene, clamp(uv + dir * texel * 14.0, vec2(0.001), vec2(0.999))).rgb;
    bloomNear += max(s1 - vec3(0.32), vec3(0.0));
    bloomWide += max(s2 - vec3(0.18), vec3(0.0));
  }
  bloomNear *= 0.125;
  bloomWide *= 0.125;

  // Silky camera shutter trail so abundant sparks leave natural delicate streaks
  vec3 prev = texture(u_prevFrame, clamp(v_uv - vec2(0.0, texel.y * 1.0), vec2(0.001), vec2(0.999))).rgb;
  vec3 hdr = mix(cur, max(cur, prev * 0.93), clamp(u_trail, 0.0, 0.42));

  hdr += bloomNear * u_bloom * 0.40 + bloomWide * vec3(1.18, 0.68, 0.30) * u_bloom * 0.32;

  // Subtle dark hearth vignette
  vec2 ctr = v_uv - vec2(0.5, 0.38);
  float vig = smoothstep(1.08, 0.24, length(ctr * vec2(1.04, 0.94)));
  hdr *= mix(0.68, 1.0, vig);

  vec3 ldr = acesToneMap(hdr * 1.06);
  ldr = pow(max(ldr, vec3(0.0001)), vec3(0.96));

  // Delicate cinema micro-grain preventing dark gradient banding
  float grain = (hash12(gl_FragCoord.xy + fract(u_time) * 100.0) - 0.5) * 0.016;
  outColor = vec4(clamp(ldr + grain, 0.0, 1.0), 1.0);
}
`;

export const BLIT_FRAGMENT_SHADER = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 outColor;
uniform sampler2D u_tex;
void main() {
  outColor = vec4(clamp(texture(u_tex, v_uv).rgb, 0.0, 1.0), 1.0);
}
`;
