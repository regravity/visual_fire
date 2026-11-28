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

// Ultra-slowly wandering autonomous fire parameters
uniform float u_height;      // 0.58 .. 1.12  Flame reach
uniform float u_width;       // 0.36 .. 0.88  Hearth spread
uniform float u_wind;        // -0.45 .. 0.45 Draft / breeze
uniform float u_turbulence;  // 0.55 .. 1.30  Curl vortex & licking turbulence
uniform float u_speed;       // 0.78 .. 1.42  Buoyant rise velocity
uniform float u_intensity;   // 0.82 .. 1.28  Thermal energy
uniform float u_embers;      // 0.85 .. 1.95  Rich rising spark density
uniform float u_smoke;       // 0.14 .. 0.58  Warm-lit rising smoke
uniform float u_blueBase;    // 0.08 .. 0.55  Oxygenated blue base flame
uniform float u_warmth;      // -0.10 .. 0.14 Fuel temperature tint

// Click flare & ember updraft impulse
uniform vec2 u_impulsePos;
uniform float u_impulseAmt;

const float TAU = 6.28318530718;

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

// 3D Simplex Noise (eliminates "scrolling wallpaper" look so flames truly evolve & curl in 3D)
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

// 4-octave evolving 3D FBM for buoyant smoke & broad eddies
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

// Sharp billowing 3D fire turbulence (creates realistic licking flame sheets & dark inner air folds)
float flameNoise3D(vec3 p) {
  float v = 0.0;
  float a = 0.54;
  for (int i = 0; i < 4; i++) {
    float n = snoise(p);
    // Slight wispy ridge bias creates crisp curling flame lips & detached flame-lets
    float billow = 0.5 + 0.5 * n;
    float wisp = 1.0 - abs(n);
    v += a * mix(billow, wisp * wisp, 0.36);
    p = vec3(p.x * 2.05 + 2.7, p.y * 1.98 + 1.3, p.z * 1.88 + 4.2);
    a *= 0.48;
  }
  return v;
}

// Photographic blackbody radiation curve calibrated to real wood campfire footage
vec3 blackbodyFire(float temp, float warmthShift) {
  float t = clamp(temp, 0.0, 1.6);
  vec3 c0 = vec3(0.00, 0.00, 0.00);
  vec3 c1 = vec3(0.36, 0.018, 0.002);  // Deep glowing crimson lip
  vec3 c2 = vec3(0.98, 0.13, 0.008);   // Rich fiery red-orange
  vec3 c3 = vec3(1.32, 0.48, 0.032);   // Vivid hearth orange
  vec3 c4 = vec3(1.62, 1.04, 0.20);    // Blazing molten yellow-gold
  vec3 c5 = vec3(2.15, 1.98, 1.56);    // Incandescent white-gold core

  vec3 col;
  if (t < 0.18) {
    col = mix(c0, c1, smoothstep(0.0, 0.18, t));
  } else if (t < 0.42) {
    col = mix(c1, c2, smoothstep(0.18, 0.42, t));
  } else if (t < 0.68) {
    col = mix(c2, c3, smoothstep(0.42, 0.68, t));
  } else if (t < 0.96) {
    col = mix(c3, c4, smoothstep(0.68, 0.96, t));
  } else {
    col = mix(c4, c5, smoothstep(0.96, 1.48, t));
  }

  col.r *= 1.0 + warmthShift * 0.2;
  col.g *= 1.0 + warmthShift * 0.1;
  col.b *= 1.0 - warmthShift * 0.15;
  return max(col, vec3(0.0));
}

// Evaluates a physically grounded, sharp-edged volumetric campfire plume using true 3D evolving noise
// Returns vec2(alphaShape, internalTemperature)
vec2 realisticFlamePlume(
  vec2 p,
  float y,
  float t,
  float widthScale,
  float heightScale,
  float turbScale,
  float seedOff,
  float xBias
) {
  float ySafe = clamp(y, 0.0001, 1.25);
  float hNorm = ySafe / max(0.3, heightScale);

  // Horizontal wind bend & gentle buoyant S-curve oscillation
  float breeze = u_wind * pow(ySafe, 1.38) * 0.62;
  float sway = sin(ySafe * 3.8 - t * 2.2 + seedOff) * 0.038 * pow(ySafe, 1.2) * turbScale;
  float x = p.x - xBias - breeze - sway;

  // True 3D buoyant curl advection: coordinates twist & fold organically as gas rises
  float riseT = t * 1.65;
  float morphT = t * 0.58 + seedOff * 1.7;
  vec3 advP = vec3(x * 2.1, ySafe * 1.85 - riseT * 0.82, morphT);

  float curlX = snoise(advP);
  float curlY = snoise(advP + vec3(7.3, -3.1, 4.7));
  float curl2 = snoise(advP * 2.15 + vec3(curlX * 0.65, -riseT * 0.5, 2.3));

  // Turbulence ramps smoothly from grounded fuel base up to licking, separating tips
  float turbAmp = mix(0.10, 1.18, pow(ySafe, 0.76)) * turbScale;
  vec2 warped = vec2(
    x + (curlX * 0.21 + curl2 * 0.075) * turbAmp,
    ySafe + curlY * 0.12 * turbAmp
  );

  // Multi-scale 3D flame density with fine curling eddies
  float nMain = flameNoise3D(vec3(warped.x * 2.9, warped.y * 2.45 - riseT * 1.12, morphT * 1.15));
  float nFine = fbm3D(vec3(warped.x * 6.4 + curlX * 0.7, warped.y * 5.2 - riseT * 1.68, morphT * 1.55));
  float nPocket = snoise(vec3(warped.x * 4.5, warped.y * 3.6 - riseT * 1.32, morphT * 1.3 + 9.2));

  // Uneven campfire plume silhouette (broad burning base, tapering into lively licking tongues)
  float baseW = max(0.11, widthScale * (1.0 - 0.72 * pow(clamp(hNorm, 0.0001, 1.3), 0.84)));
  baseW *= 0.90 + 0.14 * snoise(vec3(x * 2.0, t * 1.4, seedOff));

  float radial = abs(warped.x) / max(0.045, baseW);
  float vFade = 1.0 - smoothstep(0.02, 1.05, hNorm);

  // Combine plume volume with turbulent erosion so outer tips pinch off into detached flame-lets
  float shape = (1.0 - radial * radial) * vFade;
  float turbBlend = nMain * 0.66 + nFine * 0.34;
  float erosionStrength = mix(0.24, 0.92, smoothstep(0.04, 0.82, hNorm));
  float rawField = shape + (turbBlend - 0.50) * erosionStrength * (0.35 + 0.65 * vFade);

  // CRISP photographic flame boundary (real fire has sharp luminous edges, not blurry fog!)
  float alpha = smoothstep(0.12, 0.29, rawField) * smoothstep(-0.01, 0.045, y);

  // Internal realistic fire temperature:
  // Cooler dark-orange pockets folded inside + blazing yellow-white incandescent inner sheets!
  float coreHeat = smoothstep(0.14, 0.82, rawField);
  float hotRibbons = smoothstep(0.32, 0.88, nMain * 0.65 + (1.0 - abs(nPocket)) * 0.45);
  float coolFold = smoothstep(-0.15, 0.65, nPocket);
  // Real fire is hottest in lower-mid core and cools toward crimson-orange at the high tips
  float heightCooling = mix(1.18, 0.58, smoothstep(0.12, 0.95, hNorm));
  float temp = coreHeat * (0.58 + 0.62 * hotRibbons) * mix(0.76, 1.12, coolFold) * heightCooling;

  return vec2(alpha, clamp(temp, 0.0, 1.55));
}

// Cinema-realistic rising spark/ember layer with velocity-aligned motion streak + hot incandescent core
vec3 emberLayer(vec2 p, float y, float t, float density, float riseRate, float seedOff, float wind, float spawnThresh) {
  float h = clamp(y, 0.001, 1.25);

  // Organic swirling buoyant trajectory for each ember
  float swirlPhase = h * 5.2 - t * 1.7 + seedOff * 2.1 + p.x * 2.4;
  float swayX = sin(swirlPhase) * 0.075 * h + sin(swirlPhase * 1.73 + 1.4) * 0.03 * h;
  vec2 ep = vec2(p.x - wind * pow(h, 1.28) * 0.78 - swayX, y - t * riseRate);

  vec2 g = ep * density;
  vec2 id = floor(g);
  vec2 f = fract(g) - 0.5;
  vec2 rnd = hash22(id + seedOff * 19.7);

  float spawn = step(spawnThresh, rnd.x);
  vec2 pos = (rnd - 0.5) * 0.72;
  vec2 dv = f - pos;

  // Orient motion-blur streak along the actual rising wind+sway velocity vector
  float vx = wind * 0.85 * pow(h, 0.35) + cos(swirlPhase) * 0.32;
  float vy = max(0.35, riseRate * 1.15);
  float ang = atan(vx, vy);
  float ca = cos(ang);
  float sa = sin(ang);
  vec2 rdv = mat2(ca, -sa, sa, ca) * dv;

  // Crisp bright hot ember head + softer trailing orange streak
  float sz = mix(0.016, 0.052, pow(max(rnd.y, 0.0001), 2.0));
  vec2 streakUV = vec2(rdv.x, rdv.y * 0.34);
  float dCore = length(rdv);
  float dStreak = length(streakUV);

  float head = exp(-(dCore * dCore) / max(0.00005, sz * sz * 0.65));
  float tail = exp(-(dStreak * dStreak) / max(0.00009, sz * sz * 1.35));

  // Realistic oxygen-fed tumbling flicker (embers brighten & dim as they spin in hot air)
  float flicker = 0.30 + 0.70 * pow(max(0.5 + 0.5 * sin(t * (4.5 + rnd.y * 10.5) + rnd.x * TAU * 9.0), 0.0001), 1.6);
  // Wide thermal updraft cone so sparks float far and wide across the dark night air
  float cone = exp(-pow((p.x - wind * h * 0.58) / max(0.28, u_width * (0.95 + h * 1.45)), 2.0));
  float heightFade = smoothstep(0.02, 0.16, y) * smoothstep(1.04, 0.25, y);

  // Embers cool slightly from blazing gold-white near fire to glowing orange-red higher up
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

  // Smooth click flare boost
  float impX = (u_impulsePos.x - 0.5) * aspect;
  float impDist = length(vec2((p.x - impX) * 1.1, (y - max(0.16, u_impulsePos.y)) * 0.85));
  float impLocal = exp(-impDist * impDist * 4.2) * u_impulseAmt;

  float hEff = u_height + u_impulseAmt * 0.15;
  float wEff = u_width + u_impulseAmt * 0.09;
  float turbEff = u_turbulence + u_impulseAmt * 0.26;

  // 1. Dark night air + subtle fire-lit rising smoke wisps
  vec3 smokeP = vec3(p.x * 1.55 - u_wind * y * 0.85, y * 1.35 - t * 0.46, t * 0.22 + u_seed);
  float smokeN = fbm3D(smokeP + vec3(fbm3D(smokeP * 1.6) * 0.55, 0.0, 0.0));
  float smokeCone = exp(-pow((p.x - u_wind * y * 0.55) / max(0.34, wEff * (1.15 + y * 0.95)), 2.0));
  float smokeMask = smoothstep(0.28, 0.86, smokeN) * smokeCone * smoothstep(0.16, 0.68, y) * smoothstep(1.04, 0.58, y);

  float flickerLight = 0.88 + 0.12 * sin(t * 7.2) * sin(t * 4.1 + 1.1);
  vec3 col = vec3(0.008, 0.003, 0.002);
  // Warm hearth light cast into the darkness & catching drifting smoke above
  float ambientGlow = exp(-dot(vec2(p.x * 0.92, (y - 0.16) * 1.25), vec2(p.x * 0.92, (y - 0.16) * 1.25)) * 2.1);
  col += vec3(0.20, 0.045, 0.009) * ambientGlow * u_intensity * flickerLight;
  col += vec3(0.26, 0.075, 0.022) * smokeMask * u_smoke * flickerLight * (1.0 - y * 0.48);

  // 2. Multi-Layer Realistic Volumetric Campfire Plumes (true 3D evolving flame sheets!)
  vec2 backPlume  = realisticFlamePlume(p, y, t * 0.84, wEff * 1.16, hEff * 1.04, turbEff * 0.90, u_seed + 1.3, 0.0);
  vec2 mainPlume  = realisticFlamePlume(p, y, t * 1.04, wEff * 0.88, hEff * 0.98, turbEff * 1.08, u_seed + 6.9, sin(t * 0.55) * 0.025);
  vec2 frontLick  = realisticFlamePlume(p, y, t * 1.24, wEff * 0.62, hEff * 0.82, turbEff * 1.24, u_seed + 14.2, cos(t * 0.72) * 0.045);
  vec2 wingLeft   = realisticFlamePlume(p, y, t * 1.12, wEff * 0.46, hEff * 0.70, turbEff * 1.12, u_seed + 21.7, -wEff * 0.38);
  vec2 wingRight  = realisticFlamePlume(p, y, t * 1.16, wEff * 0.46, hEff * 0.72, turbEff * 1.12, u_seed + 28.5, wEff * 0.38);

  // Volumetric compositing preserving sharp flame lips & deep internal fiery contrast
  vec3 fireCol = vec3(0.0);
  fireCol += blackbodyFire(backPlume.y * 0.82 * u_intensity, u_warmth) * backPlume.x * 0.58;
  fireCol = mix(fireCol, blackbodyFire((wingLeft.y + impLocal * 0.35) * 0.96 * u_intensity, u_warmth), wingLeft.x * 0.72);
  fireCol = mix(fireCol, blackbodyFire((wingRight.y + impLocal * 0.35) * 0.96 * u_intensity, u_warmth), wingRight.x * 0.72);
  fireCol = mix(fireCol, blackbodyFire((mainPlume.y + impLocal * 0.48) * 1.08 * u_intensity, u_warmth), mainPlume.x * 0.88);
  // Translucent hot foreground licking tongues add luminous internal depth
  fireCol += blackbodyFire((frontLick.y + impLocal * 0.45) * 1.02 * u_intensity, u_warmth) * frontLick.x * 0.62;

  float totalAlpha = clamp(max(max(backPlume.x, mainPlume.x), max(frontLick.x, max(wingLeft.x, wingRight.x))), 0.0, 1.0);
  col += fireCol;

  // 3. Subtle Realistic Oxygenated Blue Fuel Reaction Whisper at the lowest base
  float blueEnv = exp(-pow(y / 0.085, 2.0)) * exp(-pow(p.x / max(0.14, wEff * 0.62), 2.0));
  float blueFlick = 0.6 + 0.4 * snoise(vec3(p.x * 8.0, y * 14.0 - t * 3.2, t * 1.4));
  float blueMask = blueEnv * blueFlick * totalAlpha * u_blueBase;
  col += vec3(0.08, 0.26, 0.95) * blueMask * 0.55;

  // 4. Grounded Glowing Ember & Charred Wood Hearth Bed at the bottom edge
  float moundH = 0.045 + 0.025 * fbm3D(vec3(p.x * 4.5, 1.0, u_seed * 0.2));
  float hearthMask = smoothstep(moundH + 0.022, moundH - 0.015, y) * exp(-pow(p.x / max(0.28, wEff * 1.25), 2.0));
  float coalCrack = smoothstep(0.32, 0.84, fbm3D(vec3(p.x * 13.0, y * 24.0, t * 0.18 + u_seed)));
  vec3 charredWood = vec3(0.03, 0.01, 0.008);
  vec3 glowingCoal = vec3(1.45, 0.34, 0.035) * coalCrack * (0.72 + 0.28 * flickerLight) * u_intensity;
  col = mix(col, charredWood + glowingCoal + fireCol * 0.35, hearthMask * 0.85);

  // 5. Rich 5-Layer Rising Sparks & Embers (abundant, crisp, motion-streaked across the whole frame!)
  float eBoost = u_embers + u_impulseAmt * 1.45;
  vec3 sparks = vec3(0.0);
  // Layer 1: Hero larger slow-drifting glowing cinders
  sparks += emberLayer(p, y, t * 0.85,  6.5, 0.38, u_seed + 2.1,  u_wind * 0.85, 0.78) * 1.15;
  // Layer 2: Bright mid-size rising campfire sparks
  sparks += emberLayer(p, y, t * 1.12, 11.5, 0.56, u_seed + 8.4,  u_wind * 1.05, 0.74) * 1.10;
  // Layer 3: Fast swirling secondary embers
  sparks += emberLayer(p, y, t * 1.38, 17.0, 0.74, u_seed + 15.9, u_wind * 1.22, 0.72) * 0.95;
  // Layer 4: Abundant fine glowing ash sparks
  sparks += emberLayer(p, y, t * 1.62, 26.0, 0.88, u_seed + 24.3, u_wind * 1.35, 0.73) * 0.78;
  // Layer 5: Extra dense micro-spark dust drifting high into the dark air
  sparks += emberLayer(p, y, t * 1.95, 36.0, 1.04, u_seed + 33.7, u_wind * 1.48, 0.76) * 0.62;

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
