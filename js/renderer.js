// WebGL2 Studio Renderer:
// 1. Studio porcelain cyclorama backdrop + grounding soft shadow
// 2. Living flesh sculpture (subsurface scattering, micro-pores, fresh-shave gloss,
//    sensitive dome sheen, zero-blood goosebump razor burn, diegetic razor reticle)
// 3. Instanced 3D curved & curly hair strands with grain flow & stray-hair shimmer
// 4. 3D crinkled white toilet-paper nick squares glued to the wobbling surface
// 5. 3D safety razor with pivoting head, twin blades & visible accumulating hair clog
// 6. Falling clipped hair wisp particles

import {
  mat4FromQuat,
  mat4LookAt,
  mat4Mul,
  mat4Perspective,
  mat4FromBasisPos,
  v3Cross,
  v3Norm,
} from './math.js';

// Shared GLSL soft-body deformation matching physics.js exactly
const GLSL_DEFORM = /* glsl */ `
uniform vec3 uSway;
uniform vec3 uTwist;
uniform vec3 uSquash;
uniform vec3 uPokePos;
uniform vec3 uPokeVec;

vec3 deformPoint(vec3 p) {
  float r2 = dot(p, p);
  vec3 d = p * uSquash;
  d += uSway * (0.28 + 0.55 * r2);
  d += cross(uTwist, p) * (0.35 + 0.45 * sqrt(r2 + 0.05));
  vec3 toP = p - uPokePos;
  float w = exp(-dot(toP, toP) * 7.5);
  d += uPokeVec * w;
  return p + d;
}

vec3 deformNormal(vec3 p, vec3 n) {
  vec3 up = abs(n.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 t = normalize(cross(up, n));
  vec3 b = cross(n, t);
  float e = 0.012;
  vec3 p0 = deformPoint(p);
  vec3 dt = deformPoint(p + t * e) - p0;
  vec3 db = deformPoint(p + b * e) - p0;
  return normalize(cross(dt, db));
}
`;

// ============================================================================
// SHADERS
// ============================================================================

const BG_VS = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 vUv;
void main() {
  vec2 p = POS[gl_VertexID];
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.999, 1.0);
}
`;

const BG_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform vec2 uResolution;
uniform float uTime;
uniform float uWobble;
out vec4 outColor;

void main() {
  vec2 uv = vUv;
  float aspect = uResolution.x / max(uResolution.y, 1.0);
  vec2 centered = (uv - vec2(0.5, 0.52)) * vec2(aspect, 1.0);
  float r = length(centered);

  // Editorial warm clay-porcelain gallery cyclorama (high contrast against luminous skin!)
  vec3 centerCol = vec3(0.925, 0.870, 0.838);
  vec3 midCol = vec3(0.835, 0.752, 0.715);
  vec3 edgeCol = vec3(0.665, 0.562, 0.535);
  vec3 col = mix(centerCol, midCol, smoothstep(0.0, 0.62, r));
  col = mix(col, edgeCol, smoothstep(0.45, 1.25, r));

  // Soft warm softbox top highlight
  vec2 boxUv = (uv - vec2(0.45, 0.82)) * vec2(aspect * 0.7, 1.3);
  col += vec3(0.032, 0.024, 0.020) * exp(-dot(boxUv, boxUv) * 3.5);

  // Subtle floor shadow disc beneath the floating sculpture
  vec2 shUv = (uv - vec2(0.5, 0.21)) * vec2(aspect * 1.15, 3.8);
  float sh = exp(-dot(shUv, shUv) * (3.2 - min(uWobble, 0.8) * 0.5));
  col -= vec3(0.115, 0.092, 0.088) * sh;

  // Fine film grain to avoid banding on mobile OLED screens
  float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  col += (grain - 0.5) * 0.008;

  outColor = vec4(col, 1.0);
}
`;

const FLESH_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aSensMask; // x: sensitivity, y: initialHairMask
layout(location = 3) in vec4 aState;    // x: shaved, y: burn, z: foam, w: wetness

uniform mat4 uModel;
uniform mat4 uViewProj;
${GLSL_DEFORM}

out vec3 vRestPos;
out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec2 vSensMask;
out vec4 vState;

void main() {
  vec3 defP = deformPoint(aPos);
  vec3 defN = deformNormal(aPos, aNormal);
  // Subtle physical thickness puff where creamy shaving foam sits on skin!
  float foamLift = clamp(aState.z, 0.0, 1.0) * 0.011;
  defP += defN * foamLift;
  vec4 wp = uModel * vec4(defP, 1.0);
  vRestPos = aPos;
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(uModel) * defN);
  vSensMask = aSensMask;
  vState = aState;
  gl_Position = uViewProj * wp;
}
`;

const FLESH_FS = `#version 300 es
precision highp float;
in vec3 vRestPos;
in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec2 vSensMask;
in vec4 vState;

uniform vec3 uCamPos;
uniform vec3 uBaseCol;
uniform vec3 uSssCol;
uniform vec3 uDomeCol;
uniform float uTime;

// Diegetic razor contact reticle
uniform vec3 uRazorRestPos;
uniform float uRazorActive;   // 0..1 hover/engaged visibility
uniform float uRazorEngaged;  // 0..1 actually touching skin
uniform float uRazorDanger;   // 0..1 near sensitive dome
uniform float uRazorGrain;    // -1..1 grain alignment
uniform float uRazorRadius;   // live radius matching S / M / L blade width!

out vec4 outColor;

float hash31(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float noise3(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash31(i + vec3(0,0,0)), hash31(i + vec3(1,0,0)), f.x),
        mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x),
        mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x), f.y),
    f.z
  );
}

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(uCamPos - vWorldPos);

  float vSens = vSensMask.x;
  float follicleMask = clamp(vSensMask.y, 0.0, 1.0);
  float shaved = clamp(vState.x, 0.0, 1.0);
  float burn = clamp(vState.y, 0.0, 1.0);
  float foam = clamp(vState.z, 0.0, 1.0);
  float wet = clamp(vState.w, 0.0, 1.0);
  float sens = smoothstep(0.28, 0.72, vSens);

  // Subtle organic skin micro-pores, bubbly foam texture & water beading in rest space
  float nFine = noise3(vRestPos * 42.0);
  float nMed = noise3(vRestPos * 14.0);
  float nMacro = noise3(vRestPos * 4.2);
  float foamBubbles = noise3(vRestPos * 28.0) * 0.55 + noise3(vRestPos * 64.0) * 0.45;
  float waterBeads = smoothstep(0.68, 0.86, noise3(vRestPos * 32.0)) * wet * (1.0 - foam * 0.7);

  // Raised goosebump dots when razor-burned (zero blood, vivid across all skin tones!)
  float bumpField = noise3(vRestPos * 52.0);
  float goosebumps = smoothstep(0.52, 0.78, bumpField) * burn;

  // Perturb normal with skin pores + foam pillowy puffs + stronger goosebumps on burn
  vec3 eps = vec3(0.015, 0.0, 0.0);
  float p0 = noise3(vRestPos * 38.0) * 0.22 + smoothstep(0.50, 0.80, noise3(vRestPos * 52.0)) * burn * 1.85 + noise3(vRestPos * 26.0) * foam * 0.55;
  float px = noise3((vRestPos + eps.xyy) * 38.0) * 0.22 + smoothstep(0.50, 0.80, noise3((vRestPos + eps.xyy) * 52.0)) * burn * 1.85 + noise3((vRestPos + eps.xyy) * 26.0) * foam * 0.55;
  float py = noise3((vRestPos + eps.yxy) * 38.0) * 0.22 + smoothstep(0.50, 0.80, noise3((vRestPos + eps.yxy) * 52.0)) * burn * 1.85 + noise3((vRestPos + eps.yxy) * 26.0) * foam * 0.55;
  float pz = noise3((vRestPos + eps.yyx) * 38.0) * 0.22 + smoothstep(0.50, 0.80, noise3((vRestPos + eps.yyx) * 52.0)) * burn * 1.85 + noise3((vRestPos + eps.yyx) * 26.0) * foam * 0.55;
  vec3 microGrad = vec3(px - p0, py - p0, pz - p0) / eps.x;
  float bumpStrength = mix(0.022, 0.009, shaved) + burn * 0.12 + foam * 0.025;
  N = normalize(N - microGrad * bumpStrength);

  // Base living flesh color with subtle organic mottling
  vec3 skin = uBaseCol * (0.92 + 0.14 * nMacro);
  skin = mix(skin, uSssCol * 0.75 + uBaseCol * 0.35, (1.0 - nMed) * 0.12);

  // Subtle unshaved follicle stipple (fades cleanly when shaved!)
  float rootShadow = smoothstep(0.55, 0.82, nFine) * follicleMask * (1.0 - shaved * 0.94);
  skin *= (1.0 - rootShadow * 0.16);

  // Freshly shaved area looks velvety-clean & subtly luminous
  skin = mix(skin, skin * vec3(1.06, 1.03, 1.02) + vec3(0.022, 0.015, 0.012), shaved * 0.80);

  // Sensitive protruding domes / pearls / folds: richer glossy rosy/warm tone
  skin = mix(skin, uDomeCol, sens * 0.88);

  // Zero-blood razor burn: inflamed rosy-crimson blotches + bright raised bumpy peaks
  float blotch = smoothstep(0.24, 0.78, nMed * 0.7 + nMacro * 0.3);
  vec3 burnBase = mix(vec3(0.90, 0.20, 0.28), vec3(0.99, 0.50, 0.54), goosebumps);
  skin = mix(skin, burnBase, clamp(burn * (0.65 + 0.45 * blotch), 0.0, 0.90));

  // Creamy translucent whipped shaving foam layer (slightly thinner over sensitive domes so you can still spot them!)
  float foamEdge = smoothstep(0.08, 0.42, foam * (0.78 + 0.36 * foamBubbles));
  float foamOpacity = foamEdge * mix(0.84, 0.46, sens);
  vec3 foamCol = mix(vec3(0.94, 0.96, 0.98), vec3(1.0, 0.995, 0.99), smoothstep(0.35, 0.78, foamBubbles));
  skin = mix(skin, foamCol, foamOpacity);

  // Sculptural 3-point studio lighting with rich shadow modeling & warm SSS terminator
  vec3 Lkey = normalize(vec3(0.62, 0.74, 0.58));
  vec3 Lfill = normalize(vec3(-0.82, -0.22, 0.38));
  vec3 Lrim = normalize(vec3(-0.22, 0.66, -0.78));

  float ndlKey = dot(N, Lkey);
  float diffKey = clamp((ndlKey + 0.20) / 1.20, 0.0, 1.0);
  // Warm blood-rich subsurface scatter peak along terminator (muted under opaque foam)
  float sssBand = pow(clamp(1.0 - abs(ndlKey - 0.05), 0.0, 1.0), 2.3) * clamp(ndlKey + 0.55, 0.0, 1.0) * (1.0 - foamOpacity * 0.8);

  float diffFill = clamp((dot(N, Lfill) + 0.28) / 1.28, 0.0, 1.0);
  float rimFresnel = pow(1.0 - max(dot(N, V), 0.0), 2.9);
  float backTrans = pow(clamp(dot(V, -Lrim) * 0.5 + 0.5, 0.0, 1.0), 2.2) * rimFresnel * (1.0 - foamOpacity * 0.75);

  // Specular roughness: matte on hairy skin, silky-glossy on freshly shaved & domes, glassy wet clearcoat when hydrated!
  float gloss = mix(0.22, 0.64, shaved);
  gloss = mix(gloss, 0.86, sens);
  gloss = max(gloss, wet * 0.90);
  gloss = max(gloss, goosebumps * 0.72);
  // Foam itself is creamy-soft matte with tiny sparkling soap-bubble glints
  gloss = mix(gloss, 0.28 + 0.35 * smoothstep(0.68, 0.88, foamBubbles), foamOpacity);

  vec3 Hkey = normalize(Lkey + V);
  float specPow = mix(16.0, 96.0, gloss);
  float spec = pow(max(dot(N, Hkey), 0.0), specPow) * mix(0.08, 0.58, gloss);

  vec3 Hfill = normalize(normalize(vec3(-0.50, 0.68, 0.48)) + V);
  float spec2 = pow(max(dot(N, Hfill), 0.0), mix(12.0, 56.0, gloss)) * mix(0.04, 0.25, gloss);

  // Extra crisp wet-water clearcoat & bead sparkle when hydrated!
  float wetCoat = pow(max(dot(N, Hkey), 0.0), 120.0) * (wet * 0.48 + waterBeads * 0.55);

  vec3 col = skin * (vec3(0.22, 0.17, 0.18) + vec3(0.84, 0.77, 0.73) * diffKey + vec3(0.22, 0.19, 0.23) * diffFill);
  col += uSssCol * (sssBand * 0.28 + backTrans * (0.30 + 0.24 * sens));
  col += vec3(1.0, 0.92, 0.89) * rimFresnel * (0.14 + 0.26 * sens + 0.10 * shaved + 0.16 * wet);
  col += vec3(1.0, 0.97, 0.95) * (spec + spec2 + wetCoat);

  // Subtle glossy contour line along sensitive dome rims so obstacle borders stay readable even through foam!
  float domeEdge = smoothstep(0.34, 0.55, vSens) * (1.0 - smoothstep(0.68, 0.94, vSens));
  col += vec3(1.0, 0.64, 0.70) * domeEdge * 0.22;

  // Diegetic razor landing reticle / contact shadow on the skin
  if (uRazorActive > 0.01) {
    float distR = length(vRestPos - uRazorRestPos);
    float shadow = exp(-distR * distR * 22.0) * 0.22 * uRazorActive;
    col *= (1.0 - shadow);

    float ringRadius = uRazorRadius * mix(1.06, 0.94, uRazorEngaged);
    float ring = smoothstep(0.022, 0.005, abs(distR - ringRadius));
    vec3 goodCol = vec3(0.24, 0.88, 0.68);
    vec3 snagCol = vec3(0.98, 0.60, 0.18);
    vec3 dangerCol = vec3(0.98, 0.22, 0.34);
    vec3 ringCol = mix(snagCol, goodCol, smoothstep(-0.3, 0.4, uRazorGrain));
    ringCol = mix(ringCol, dangerCol, uRazorDanger);
    float ringAlpha = ring * uRazorActive * (0.52 + 0.45 * uRazorEngaged + 0.2 * sin(uTime * 10.0) * uRazorDanger);
    col = mix(col, ringCol, clamp(ringAlpha, 0.0, 0.92));
  }

  col = (col * (2.25 * col + 0.08)) / (col * (2.15 * col + 0.55) + 0.06);
  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

const HAIR_VS = `#version 300 es
precision highp float;
// Per-vertex strand template: x = side (-1..1), y = t (0..1 along length)
layout(location = 0) in vec2 aStrandVert;
// Per-instance attributes
layout(location = 1) in vec3 aRootPos;
layout(location = 2) in vec3 aRootNorm;
layout(location = 3) in vec3 aGrain;
layout(location = 4) in vec4 aParams; // x: length, y: curliness, z: thickness, w: seed
layout(location = 5) in vec2 aState;  // x: remainingLength (1..0), y: bend (-1..1)

uniform mat4 uModel;
uniform mat4 uViewProj;
uniform vec3 uCamPos;
uniform float uTime;
${GLSL_DEFORM}

out float vT;
out float vSeed;
out vec3 vWorldNormal;
out vec3 vWorldPos;
out float vRem;

void main() {
  float rem = aState.x;
  if (rem < 0.04) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vT = 0.0;
    vSeed = 0.0;
    vWorldNormal = vec3(0.0, 1.0, 0.0);
    vWorldPos = vec3(0.0);
    vRem = 0.0;
    return;
  }

  float side = aStrandVert.x;
  float t = aStrandVert.y;

  float baseLen = aParams.x * rem;
  float curl = aParams.y;
  float thick = aParams.z * (0.65 + 0.35 * rem);
  float seed = aParams.w;
  float bend = aState.y;

  vec3 defRoot = deformPoint(aRootPos);
  vec3 N = deformNormal(aRootPos, aRootNorm);
  // Orthogonalize grain against deformed normal
  vec3 T = normalize(aGrain - N * dot(aGrain, N) + vec3(1e-4, 0.0, 0.0));
  vec3 B = normalize(cross(N, T));

  // Organic curve & smooth corkscrew helper evaluated at parameter s
  float lift = t * (0.72 - 0.34 * t) * (1.0 - 0.25 * abs(bend));
  float flow = (t * t * 0.78 + t * 0.26 * bend);
  float breeze = sin(uTime * 2.5 + seed * 3.0) * 0.035 * t * t;

  vec3 offset = (N * lift + T * (flow + breeze)) * baseLen;
  vec3 deriv = (N * (0.72 - 0.68 * t) + T * (1.56 * t + 0.26 * bend)) * baseLen;

  // Smooth helical corkscrew curls for wavy & coarse curly levels
  if (curl > 0.02) {
    float turns = mix(3.6, 10.5, curl);
    float amp = curl * baseLen * 0.20 * smoothstep(0.04, 0.48, t);
    float ang = t * turns + seed;
    vec3 radA = B;
    vec3 radB = normalize(N * 0.72 - T * 0.48);
    offset += (radA * cos(ang) + radB * sin(ang)) * amp;
    deriv += (-radA * sin(ang) + radB * cos(ang)) * (amp * turns);
  }

  vec3 localCenter = defRoot + offset;
  vec3 worldCenter = (uModel * vec4(localCenter, 1.0)).xyz;
  vec3 worldN = normalize(mat3(uModel) * N);
  vec3 worldDir = normalize(mat3(uModel) * (deriv + vec3(1e-4, 0.0, 0.0)));

  // Fine needle-tapered ribbon billboarded smoothly along actual curve tangent
  vec3 viewDir = normalize(uCamPos - worldCenter);
  vec3 ribbonRight = normalize(cross(worldDir, viewDir) + vec3(1e-4, 0.0, 0.0));
  float width = thick * pow(max(0.06, 1.0 - t * 0.92), 0.75);

  vec3 worldPos = worldCenter + ribbonRight * (side * width);

  vT = t;
  vSeed = seed;
  vWorldPos = worldPos;
  vWorldNormal = normalize(mix(worldN, viewDir, 0.25));
  vRem = rem;
  gl_Position = uViewProj * vec4(worldPos, 1.0);
}
`;

const HAIR_FS = `#version 300 es
precision highp float;
in float vT;
in float vSeed;
in vec3 vWorldNormal;
in vec3 vWorldPos;
in float vRem;

uniform vec3 uCamPos;
uniform vec3 uHairRoot;
uniform vec3 uHairTip;
uniform float uVariegation;
uniform float uTime;
uniform float uHighlightStrays;

out vec4 outColor;

void main() {
  if (vRem < 0.04) discard;
  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(uCamPos - vWorldPos);
  vec3 L = normalize(vec3(0.58, 0.78, 0.62));
  vec3 H = normalize(L + V);

  // Per-strand natural tonal variation (makes blonde, copper ginger & multi-tone curls sparkle!)
  float hRand = fract(sin(vSeed * 43.17) * 43758.5453);
  float toneShift = mix(0.84, 1.24, hRand);
  float tipMix = clamp(smoothstep(0.05, 0.92, vT) + (hRand - 0.5) * uVariegation, 0.0, 1.0);
  vec3 base = mix(uHairRoot, uHairTip, tipMix) * mix(1.0, toneShift, 0.45 + uVariegation * 0.45);

  // Richer translucent diffuse + sunlit warm rim for luminous blonde & ginger strands
  float diff = clamp(dot(N, L) * 0.48 + 0.62, 0.28, 1.08);
  float spec = pow(max(dot(N, H), 0.0), 22.0) * (0.30 + 0.40 * sin(vT * 3.14159));
  float rim = pow(1.0 - max(dot(N, V), 0.0), 2.3) * 0.28;

  vec3 specTint = mix(vec3(0.95, 0.86, 0.74), uHairTip * 1.15 + vec3(0.25), 0.55);
  vec3 col = base * diff + specTint * (spec + rim);

  // Subtle bright champagne-gold shimmer on remaining stray hairs once close to winning
  if (uHighlightStrays > 0.01) {
    float pulse = 0.5 + 0.5 * sin(uTime * 5.8 + vSeed * 2.5);
    col += vec3(1.0, 0.85, 0.38) * uHighlightStrays * (0.38 + 0.48 * pulse) * (0.35 + 0.65 * vT);
  }

  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

// 3D Crinkled White Toilet-Paper Nick Squares (attached to wobbling blob)
const TISSUE_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aQuad; // -1..1 grid

uniform mat4 uModel;
uniform mat4 uViewProj;
uniform vec3 uPatchPos;
uniform vec3 uPatchNorm;
uniform vec3 uPatchTan;
uniform float uPatchScale;
uniform float uPatchSeed;
${GLSL_DEFORM}

out vec2 vUv;
out vec3 vWorldNormal;
out vec3 vWorldPos;

void main() {
  vec3 defCenter = deformPoint(uPatchPos);
  vec3 N = deformNormal(uPatchPos, uPatchNorm);
  vec3 T = normalize(uPatchTan - N * dot(uPatchTan, N));
  vec3 B = normalize(cross(N, T));

  // Hug curved flesh cleanly above surface (zero dome clipping!) + crinkled paper waves
  float r2 = dot(aQuad, aQuad);
  float crinkle = sin(aQuad.x * 5.2 + uPatchSeed) * cos(aQuad.y * 4.8 - uPatchSeed * 1.3) * 0.008;
  float lift = 0.032 - r2 * 0.005 + crinkle;

  vec3 localP = defCenter + (T * aQuad.x + B * aQuad.y) * uPatchScale + N * lift;
  vec4 wp = uModel * vec4(localP, 1.0);
  vUv = aQuad * 0.5 + 0.5;
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(uModel) * normalize(N + (T * cos(aQuad.x * 5.0) + B * sin(aQuad.y * 5.0)) * 0.14));
  gl_Position = uViewProj * wp;
}
`;

const TISSUE_FS = `#version 300 es
precision highp float;
in vec2 vUv;
in vec3 vWorldNormal;
in vec3 vWorldPos;
uniform float uPatchSeed;
out vec4 outColor;

void main() {
  // Subtle torn-paper fibrous edges (strictly crisp white tissue, zero blood!)
  vec2 dEdge = min(vUv, 1.0 - vUv);
  float edge = min(dEdge.x, dEdge.y);
  float tear = sin(vUv.x * 26.0 + uPatchSeed) * 0.018 + cos(vUv.y * 24.0 - uPatchSeed) * 0.018;
  if (edge + tear < 0.035) discard;

  vec3 N = normalize(vWorldNormal);
  vec3 L = normalize(vec3(0.55, 0.78, 0.68));
  float diff = clamp(dot(N, L) * 0.45 + 0.62, 0.35, 1.0);

  // Subtle quilted embossed tissue pattern + soft drop-shadow tint along torn rim
  float quilt = sin(vUv.x * 22.0) * sin(vUv.y * 22.0) * 0.035;
  float rimDark = smoothstep(0.035, 0.14, edge + tear);
  // Crisp bright white paper with faint translucent damp center (strictly zero blood!)
  float damp = exp(-dot(vUv - 0.5, vUv - 0.5) * 14.0) * 0.10;
  vec3 paper = mix(vec3(0.995, 0.990, 0.980), vec3(0.95, 0.86, 0.84), damp) + quilt;
  paper *= mix(0.84, 1.0, rimDark);

  outColor = vec4(paper * diff, 1.0);
}
`;

// Generic shaded 3D prop shader for Safety Razor + Clog Tuft
const PROP_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aColor;
layout(location = 3) in float aMetal;

uniform mat4 uModel;
uniform mat4 uViewProj;

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec3 vColor;
out float vMetal;

void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(uModel) * aNormal);
  vColor = aColor;
  vMetal = aMetal;
  gl_Position = uViewProj * wp;
}
`;

const PROP_FS = `#version 300 es
precision highp float;
in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec3 vColor;
in float vMetal;

uniform vec3 uCamPos;
uniform float uAlpha;
out vec4 outColor;

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(uCamPos - vWorldPos);
  vec3 L1 = normalize(vec3(0.55, 0.8, 0.68));
  vec3 L2 = normalize(vec3(-0.7, 0.2, 0.55));
  vec3 H1 = normalize(L1 + V);

  float diff = clamp(dot(N, L1) * 0.65 + 0.4, 0.15, 1.0);
  float fill = clamp(dot(N, L2) * 0.5 + 0.5, 0.0, 1.0) * 0.25;
  float spec = pow(max(dot(N, H1), 0.0), mix(24.0, 96.0, vMetal)) * mix(0.28, 0.95, vMetal);
  float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0) * mix(0.12, 0.55, vMetal);

  vec3 col = vColor * (diff + fill) + mix(vec3(1.0), vColor * 1.15, vMetal) * (spec + fres);
  outColor = vec4(clamp(col, 0.0, 1.0), uAlpha);
}
`;

// Falling clipped hair wisps, creamy foam puffs & sparkling water droplets
const PARTICLE_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aSeg;       // x: side (-1..1), y: along (-0.5..0.5)
layout(location = 1) in vec3 aPos;       // world pos
layout(location = 2) in vec3 aAxis;      // orientation axis + length baked in
layout(location = 3) in vec4 aColAlpha;  // rgb color + alpha
layout(location = 4) in float aWidth;    // particle width (thin wisp vs round puff/drop)

uniform mat4 uViewProj;
uniform vec3 uCamPos;
out vec4 vColAlpha;
out vec2 vLocalUv;
out float vRound;

void main() {
  if (aColAlpha.a <= 0.01) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vColAlpha = vec4(0.0);
    vLocalUv = vec2(0.0);
    vRound = 0.0;
    return;
  }
  vec3 dir = normalize(aAxis + vec3(1e-4, 0.0, 0.0));
  vec3 view = normalize(uCamPos - aPos);
  vec3 right = normalize(cross(dir, view) + vec3(1e-4, 0.0, 0.0));
  vec3 wp = aPos + aAxis * aSeg.y + right * (aSeg.x * aWidth * min(1.0, aColAlpha.a * 2.0));
  vColAlpha = aColAlpha;
  vLocalUv = vec2(aSeg.x, aSeg.y * 2.0);
  vRound = step(0.012, aWidth);
  gl_Position = uViewProj * vec4(wp, 1.0);
}
`;

const PARTICLE_FS = `#version 300 es
precision highp float;
in vec4 vColAlpha;
in vec2 vLocalUv;
in float vRound;
out vec4 outColor;
void main() {
  if (vColAlpha.a <= 0.01) discard;
  float a = vColAlpha.a;
  if (vRound > 0.5) {
    float r = length(vLocalUv);
    if (r > 1.0) discard;
    a *= smoothstep(1.0, 0.35, r);
  }
  outColor = vec4(vColAlpha.rgb, clamp(a, 0.0, 0.95));
}
`;

// ============================================================================
// PROCEDURAL 3D SAFETY RAZOR BUILDER
// ============================================================================

function pushBox(out, cx, cy, cz, sx, sy, sz, color, metal) {
  const hx = sx * 0.5, hy = sy * 0.5, hz = sz * 0.5;
  const faces = [
    { n: [0, 0, 1], v: [[-hx,-hy,hz],[hx,-hy,hz],[hx,hy,hz],[-hx,hy,hz]] },
    { n: [0, 0, -1], v: [[hx,-hy,-hz],[-hx,-hy,-hz],[-hx,hy,-hz],[hx,hy,-hz]] },
    { n: [1, 0, 0], v: [[hx,-hy,hz],[hx,-hy,-hz],[hx,hy,-hz],[hx,hy,hz]] },
    { n: [-1, 0, 0], v: [[-hx,-hy,-hz],[-hx,-hy,hz],[-hx,hy,hz],[-hx,hy,-hz]] },
    { n: [0, 1, 0], v: [[-hx,hy,hz],[hx,hy,hz],[hx,hy,-hz],[-hx,hy,-hz]] },
    { n: [0, -1, 0], v: [[-hx,-hy,-hz],[hx,-hy,-hz],[hx,-hy,hz],[-hx,-hy,hz]] },
  ];
  for (const f of faces) {
    const base = out.pos.length / 3;
    for (const v of f.v) {
      out.pos.push(cx + v[0], cy + v[1], cz + v[2]);
      out.norm.push(f.n[0], f.n[1], f.n[2]);
      out.col.push(color[0], color[1], color[2]);
      out.metal.push(metal);
    }
    out.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
}

function pushLoftedTube(out, rings, segs, metal) {
  // Each ring: { p: [x,y,z], rx, rz, col: [r,g,b] }
  // Lofted along ring centers in Y/Z plane with X = horizontal width
  const ringCount = rings.length;
  const baseIdx = out.pos.length / 3;

  for (let r = 0; r < ringCount; r++) {
    const cur = rings[r];
    const prev = rings[Math.max(0, r - 1)];
    const next = rings[Math.min(ringCount - 1, r + 1)];
    // Tangent along handle spine (in Y-Z plane)
    const ty = next.p[1] - prev.p[1];
    const tz = next.p[2] - prev.p[2];
    const tl = Math.hypot(ty, tz) || 1;
    const ny = -tz / tl;
    const nz = ty / tl;

    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const vx = cur.p[0] + ca * cur.rx;
      const vy = cur.p[1] + sa * cur.rz * ny;
      const vz = cur.p[2] + sa * cur.rz * nz;

      const nx = ca / Math.max(cur.rx, 1e-4);
      const nny = (sa / Math.max(cur.rz, 1e-4)) * ny;
      const nnz = (sa / Math.max(cur.rz, 1e-4)) * nz;
      const nl = Math.hypot(nx, nny, nnz) || 1;

      out.pos.push(vx, vy, vz);
      out.norm.push(nx / nl, nny / nl, nnz / nl);
      out.col.push(cur.col[0], cur.col[1], cur.col[2]);
      out.metal.push(cur.metal !== undefined ? cur.metal : metal);
    }
  }

  const stride = segs + 1;
  for (let r = 0; r < ringCount - 1; r++) {
    for (let i = 0; i < segs; i++) {
      const a = baseIdx + r * stride + i;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      out.idx.push(a, c, d, a, d, b);
    }
  }
}

function buildRazorMeshes() {
  // Split into morphable cartridge head (scales cleanly along X for S/M/L width!)
  // and fixed ergonomic handle (never stretched!).
  const head = { pos: [], norm: [], col: [], metal: [], idx: [] };
  const handle = { pos: [], norm: [], col: [], metal: [], idx: [] };

  const chrome = [0.64, 0.68, 0.74];
  const chromeDark = [0.42, 0.46, 0.52];
  const steel = [0.94, 0.96, 1.0];
  const mintGrip = [0.22, 0.62, 0.54];
  const mintAccent = [0.34, 0.75, 0.66];
  const soapStrip = [0.95, 0.66, 0.70];
  const darkSlot = [0.14, 0.16, 0.20];

  // Cartridge head housing (base M width = 0.44, scaled dynamically by headScaleX)
  pushBox(head, 0, 0.0, 0.036, 0.44, 0.132, 0.044, chrome, 0.88);
  pushBox(head, 0, 0.0, 0.056, 0.40, 0.092, 0.016, chromeDark, 0.92);
  pushBox(head, 0, 0.0, 0.012, 0.40, 0.076, 0.016, darkSlot, 0.25);
  pushBox(head, 0, 0.017, 0.008, 0.39, 0.014, 0.012, steel, 0.98);
  pushBox(head, 0, -0.017, 0.008, 0.39, 0.014, 0.012, steel, 0.98);
  pushBox(head, 0, -0.050, 0.014, 0.40, 0.022, 0.014, soapStrip, 0.18);
  pushBox(head, 0, 0.050, 0.014, 0.40, 0.020, 0.015, mintGrip, 0.22);

  // Smoothly curved, lofted ergonomic handle & brushed-chrome pivot neck
  const handleRings = [
    { p: [0, 0.00, 0.052], rx: 0.036, rz: 0.024, col: chromeDark, metal: 0.92 },
    { p: [0, 0.04, 0.105], rx: 0.030, rz: 0.022, col: chrome, metal: 0.92 },
    { p: [0, 0.11, 0.155], rx: 0.028, rz: 0.022, col: chrome, metal: 0.90 },
    { p: [0, 0.16, 0.185], rx: 0.034, rz: 0.028, col: chromeDark, metal: 0.90 },
    { p: [0, 0.22, 0.215], rx: 0.038, rz: 0.032, col: mintGrip, metal: 0.22 },
    { p: [0, 0.32, 0.265], rx: 0.044, rz: 0.036, col: mintAccent, metal: 0.20 },
    { p: [0, 0.44, 0.320], rx: 0.048, rz: 0.039, col: mintGrip, metal: 0.22 },
    { p: [0, 0.56, 0.372], rx: 0.044, rz: 0.035, col: mintGrip, metal: 0.22 },
    { p: [0, 0.66, 0.415], rx: 0.038, rz: 0.030, col: chrome, metal: 0.90 },
    { p: [0, 0.72, 0.440], rx: 0.024, rz: 0.020, col: chrome, metal: 0.92 },
    { p: [0, 0.74, 0.448], rx: 0.004, rz: 0.004, col: chromeDark, metal: 0.92 },
  ];
  pushLoftedTube(handle, handleRings, 14, 0.25);

  return { head, handle };
}

function buildClogTuftMesh() {
  // Small lumpy fuzz clump nestled along the twin blades (scaled by clogLevel)
  const out = { pos: [], norm: [], col: [], metal: [], idx: [] };
  const darkHair = [0.16, 0.11, 0.09];
  const pods = [
    [-0.10, 0.0, 0.014, 0.09, 0.045, 0.032],
    [0.0, 0.005, 0.016, 0.11, 0.052, 0.036],
    [0.10, -0.004, 0.014, 0.09, 0.044, 0.030],
    [-0.04, 0.012, 0.022, 0.08, 0.038, 0.028],
    [0.05, -0.010, 0.020, 0.08, 0.038, 0.028],
  ];
  for (const p of pods) {
    pushBox(out, p[0], p[1], p[2], p[3], p[4], p[5], darkHair, 0.08);
  }
  return out;
}

// ============================================================================
// RENDERER CLASS
// ============================================================================

export class StudioRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    if (!gl) {
      throw new Error('WebGL2 is required to run Close Shave.');
    }
    this.gl = gl;

    this.width = 1;
    this.height = 1;
    this.camPos = [0, 0.08, 4.35];
    this.camTarget = [0, -0.02, 0];
    this.fov = (41 * Math.PI) / 180;

    this.proj = mat4Perspective(this.fov, 1, 0.1, 30);
    this.view = mat4LookAt(this.camPos, this.camTarget, [0, 1, 0]);
    this.viewProj = mat4Mul(this.proj, this.view);

    this.programs = {
      bg: this._createProgram(BG_VS, BG_FS),
      flesh: this._createProgram(FLESH_VS, FLESH_FS),
      hair: this._createProgram(HAIR_VS, HAIR_FS),
      tissue: this._createProgram(TISSUE_VS, TISSUE_FS),
      prop: this._createProgram(PROP_VS, PROP_FS),
      particle: this._createProgram(PARTICLE_VS, PARTICLE_FS),
    };

    this._initStaticGeometry();
    this.fleshVao = null;
    this.hairVao = null;
    this.skinStateBuf = null;
    this.hairStateBuf = null;
    this.fleshIndexCount = 0;
    this.hairCount = 0;
    this.maxParticles = 420;
    this._initParticleBuffers();

    this.resize();
  }

  _compileShader(type, src) {
    const gl = this.gl;
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(s);
      gl.deleteShader(s);
      throw new Error('Shader compile failed:\n' + log);
    }
    return s;
  }

  _createProgram(vsSrc, fsSrc) {
    const gl = this.gl;
    const vs = this._compileShader(gl.VERTEX_SHADER, vsSrc);
    const fs = this._compileShader(gl.FRAGMENT_SHADER, fsSrc);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(prog);
      throw new Error('Program link failed:\n' + log);
    }
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    // Cache all active uniform locations
    const uniforms = {};
    const count = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i++) {
      const info = gl.getActiveUniform(prog, i);
      uniforms[info.name] = gl.getUniformLocation(prog, info.name);
    }
    return { prog, u: uniforms };
  }

  _initStaticGeometry() {
    const gl = this.gl;

    // 1. Empty VAO for full-screen triangle backdrop
    this.bgVao = gl.createVertexArray();

    // 2. Hair strand ribbon template (12 smooth segments => 26 verts, silky curls!)
    const segs = 12;
    const strandVerts = [];
    const strandIdx = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      strandVerts.push(-1, t, 1, t);
    }
    for (let i = 0; i < segs; i++) {
      const a = i * 2;
      strandIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    this.strandVertBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.strandVertBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(strandVerts), gl.STATIC_DRAW);

    this.strandIdxBuf = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.strandIdxBuf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(strandIdx), gl.STATIC_DRAW);
    this.strandIdxCount = strandIdx.length;

    // 3. Tissue paper 4x4 subdivided patch (-1..1)
    const grid = 4;
    const tVerts = [];
    const tIdx = [];
    for (let y = 0; y <= grid; y++) {
      for (let x = 0; x <= grid; x++) {
        tVerts.push((x / grid) * 2 - 1, (y / grid) * 2 - 1);
      }
    }
    for (let y = 0; y < grid; y++) {
      for (let x = 0; x < grid; x++) {
        const a = y * (grid + 1) + x;
        const b = a + 1;
        const c = a + (grid + 1);
        const d = c + 1;
        tIdx.push(a, b, d, a, d, c);
      }
    }
    this.tissueVao = gl.createVertexArray();
    gl.bindVertexArray(this.tissueVao);
    const tVb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, tVb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(tVerts), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const tIb = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, tIb);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(tIdx), gl.STATIC_DRAW);
    this.tissueIdxCount = tIdx.length;
    gl.bindVertexArray(null);

    // 4. Safety Razor (split morphable head + fixed handle) + Clog Tuft meshes
    const rm = buildRazorMeshes();
    this.razorHeadMesh = this._uploadPropMesh(rm.head);
    this.razorHandleMesh = this._uploadPropMesh(rm.handle);
    this.clogMesh = this._uploadPropMesh(buildClogTuftMesh());
  }

  _uploadPropMesh(data) {
    const gl = this.gl;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);

    const bindAttr = (loc, arr, size) => {
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
      return b;
    };
    bindAttr(0, data.pos, 3);
    bindAttr(1, data.norm, 3);
    bindAttr(2, data.col, 3);
    bindAttr(3, data.metal, 1);

    const ib = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(data.idx), gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao, count: data.idx.length };
  }

  _initParticleBuffers() {
    const gl = this.gl;
    this.particleVao = gl.createVertexArray();
    gl.bindVertexArray(this.particleVao);

    // Single quad strip per hair wisp particle
    const quad = new Float32Array([
      -1, -0.5, 1, -0.5, 1, 0.5,
      -1, -0.5, 1, 0.5, -1, 0.5,
    ]);
    const qb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, qb);
    gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    // Interleaved per-instance particle buffer: [px, py, pz, ax, ay, az, r, g, b, alpha, width] (11 floats)
    this.particleData = new Float32Array(this.maxParticles * 11);
    this.particleBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.particleBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.particleData.byteLength, gl.DYNAMIC_DRAW);

    const stride = 11 * 4;
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 0);
    gl.vertexAttribDivisor(1, 1);

    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, stride, 3 * 4);
    gl.vertexAttribDivisor(2, 1);

    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 4, gl.FLOAT, false, stride, 6 * 4);
    gl.vertexAttribDivisor(3, 1);

    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(4, 1, gl.FLOAT, false, stride, 10 * 4);
    gl.vertexAttribDivisor(4, 1);

    gl.bindVertexArray(null);
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.width = w;
    this.height = h;
    const aspect = w / h;
    // Frame generously on both narrow mobile portrait and wide desktop viewports
    const dist = aspect < 0.72 ? 6.25 : aspect < 1.0 ? 5.45 : 4.95;
    const yOff = aspect < 0.85 ? -0.10 : 0.04;
    this.camPos = [0, 0.10, dist];
    this.camTarget = [0, yOff, 0];
    this.proj = mat4Perspective(this.fov, aspect, 0.1, 30);
    this.view = mat4LookAt(this.camPos, this.camTarget, [0, 1, 0]);
    this.viewProj = mat4Mul(this.proj, this.view);
  }

  // Convert normalized screen coordinate (nx, ny in [-1, 1], +Y up) to world camera ray
  screenToRay(nx, ny) {
    const aspect = this.width / Math.max(this.height, 1);
    const tanHalf = Math.tan(this.fov * 0.5);

    const zx = this.camPos[0] - this.camTarget[0];
    const zy = this.camPos[1] - this.camTarget[1];
    const zz = this.camPos[2] - this.camTarget[2];
    const fz = v3Norm(zx, zy, zz); // backward
    const fx = v3Norm(...v3Cross([0, 1, 0], fz)); // right
    const fy = v3Cross(fz, fx); // up

    const dx = -fz[0] + fx[0] * nx * aspect * tanHalf + fy[0] * ny * tanHalf;
    const dy = -fz[1] + fx[1] * nx * aspect * tanHalf + fy[1] * ny * tanHalf;
    const dz = -fz[2] + fx[2] * nx * aspect * tanHalf + fy[2] * ny * tanHalf;
    return {
      origin: this.camPos,
      dir: v3Norm(dx, dy, dz),
    };
  }

  uploadSculpture(mesh) {
    const gl = this.gl;

    // Clean up prior level GPU buffers if any
    if (this._levelBuffers) {
      for (const b of this._levelBuffers) gl.deleteBuffer(b);
    }
    if (this.fleshVao) gl.deleteVertexArray(this.fleshVao);
    if (this.hairVao) gl.deleteVertexArray(this.hairVao);
    this._levelBuffers = [];

    const mkBuf = (target, data, usage) => {
      const b = gl.createBuffer();
      gl.bindBuffer(target, b);
      gl.bufferData(target, data, usage);
      this._levelBuffers.push(b);
      return b;
    };

    // 1. Flesh sculpture VAO
    this.fleshVao = gl.createVertexArray();
    gl.bindVertexArray(this.fleshVao);

    mkBuf(gl.ARRAY_BUFFER, mesh.positions, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

    mkBuf(gl.ARRAY_BUFFER, mesh.normals, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);

    mkBuf(gl.ARRAY_BUFFER, mesh.sensMask, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 0, 0);

    this.skinStateBuf = mkBuf(gl.ARRAY_BUFFER, mesh.skinState, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 0, 0);

    mkBuf(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
    this.fleshIndexCount = mesh.indices.length;
    gl.bindVertexArray(null);

    // 2. Instanced hair strands VAO
    this.hairVao = gl.createVertexArray();
    gl.bindVertexArray(this.hairVao);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.strandVertBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(0, 0);

    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.strandIdxBuf);

    mkBuf(gl.ARRAY_BUFFER, mesh.hairRoots, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(1, 1);

    mkBuf(gl.ARRAY_BUFFER, mesh.hairNormals, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(2, 1);

    mkBuf(gl.ARRAY_BUFFER, mesh.hairGrains, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 3, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(3, 1);

    mkBuf(gl.ARRAY_BUFFER, mesh.hairParams, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(4, 4, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(4, 1);

    this.hairStateBuf = mkBuf(gl.ARRAY_BUFFER, mesh.hairState, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(5);
    gl.vertexAttribPointer(5, 2, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(5, 1);

    this.hairCount = mesh.hairCount;
    gl.bindVertexArray(null);
  }

  updateDynamicState(skinState, hairState) {
    const gl = this.gl;
    if (skinState && this.skinStateBuf) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.skinStateBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, skinState);
    }
    if (hairState && this.hairStateBuf) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.hairStateBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, hairState);
    }
  }

  _setDeformUniforms(u, physics) {
    const gl = this.gl;
    const sq = physics.getEffectiveSquash();
    gl.uniform3fv(u.uSway, physics.sway);
    gl.uniform3fv(u.uTwist, physics.twist);
    gl.uniform3fv(u.uSquash, sq);
    gl.uniform3fv(u.uPokePos, physics.pokePos);
    gl.uniform3fv(u.uPokeVec, physics.pokeVec);
  }

  render(state) {
    const gl = this.gl;
    const {
      level,
      physics,
      blobQuat,
      razor,
      tissues,
      particles,
      highlightStrays,
      time,
    } = state;

    gl.viewport(0, 0, this.width, this.height);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);

    // 1. Studio cyclorama backdrop
    {
      const p = this.programs.bg;
      gl.useProgram(p.prog);
      gl.uniform2f(p.u.uResolution, this.width, this.height);
      gl.uniform1f(p.u.uTime, time);
      gl.uniform1f(p.u.uWobble, physics.energy);
      gl.bindVertexArray(this.bgVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.clear(gl.DEPTH_BUFFER_BIT);

    const modelMat = mat4FromQuat(blobQuat);

    // 2. Flesh sculpture pass
    if (this.fleshVao) {
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);
      const p = this.programs.flesh;
      gl.useProgram(p.prog);
      gl.uniformMatrix4fv(p.u.uModel, false, modelMat);
      gl.uniformMatrix4fv(p.u.uViewProj, false, this.viewProj);
      gl.uniform3fv(p.u.uCamPos, this.camPos);
      gl.uniform3fv(p.u.uBaseCol, level.palette.base);
      gl.uniform3fv(p.u.uSssCol, level.palette.sss);
      gl.uniform3fv(p.u.uDomeCol, level.palette.dome);
      gl.uniform1f(p.u.uTime, time);
      gl.uniform3fv(p.u.uRazorRestPos, razor.reticleRestPos);
      gl.uniform1f(p.u.uRazorActive, razor.reticleVis);
      gl.uniform1f(p.u.uRazorEngaged, razor.engagedBlend);
      gl.uniform1f(p.u.uRazorDanger, razor.dangerBlend);
      gl.uniform1f(p.u.uRazorGrain, razor.grainAlignment);
      gl.uniform1f(p.u.uRazorRadius, razor.reticleRadius || 0.24);
      this._setDeformUniforms(p.u, physics);

      gl.bindVertexArray(this.fleshVao);
      gl.drawElements(gl.TRIANGLES, this.fleshIndexCount, gl.UNSIGNED_INT, 0);
    }

    // 3. Instanced 3D hair strands pass
    if (this.hairVao && this.hairCount > 0) {
      gl.disable(gl.CULL_FACE);
      const p = this.programs.hair;
      gl.useProgram(p.prog);
      gl.uniformMatrix4fv(p.u.uModel, false, modelMat);
      gl.uniformMatrix4fv(p.u.uViewProj, false, this.viewProj);
      gl.uniform3fv(p.u.uCamPos, this.camPos);
      gl.uniform3fv(p.u.uHairRoot, level.palette.hairRoot);
      gl.uniform3fv(p.u.uHairTip, level.palette.hairTip);
      gl.uniform1f(p.u.uVariegation, level.hair.variegation || 0.2);
      gl.uniform1f(p.u.uTime, time);
      gl.uniform1f(p.u.uHighlightStrays, highlightStrays);
      this._setDeformUniforms(p.u, physics);

      gl.bindVertexArray(this.hairVao);
      gl.drawElementsInstanced(
        gl.TRIANGLES,
        this.strandIdxCount,
        gl.UNSIGNED_SHORT,
        0,
        this.hairCount
      );
    }

    // 4. 3D Toilet-Paper Nick Squares (zero blood, comedic tissue slap!)
    if (tissues.length > 0) {
      gl.disable(gl.CULL_FACE);
      const p = this.programs.tissue;
      gl.useProgram(p.prog);
      gl.uniformMatrix4fv(p.u.uModel, false, modelMat);
      gl.uniformMatrix4fv(p.u.uViewProj, false, this.viewProj);
      this._setDeformUniforms(p.u, physics);
      gl.bindVertexArray(this.tissueVao);

      for (let i = 0; i < tissues.length; i++) {
        const tp = tissues[i];
        const age = Math.min(1, (time - tp.createdAt) / 0.14);
        // Snappy overshoot pop-in slap
        const pop = age < 1 ? 0.55 + 0.60 * Math.sin(age * Math.PI * 0.72) : 1.0;
        gl.uniform3fv(p.u.uPatchPos, tp.restPos);
        gl.uniform3fv(p.u.uPatchNorm, tp.restNorm);
        gl.uniform3fv(p.u.uPatchTan, tp.restTan);
        gl.uniform1f(p.u.uPatchScale, tp.scale * pop);
        gl.uniform1f(p.u.uPatchSeed, tp.seed);
        gl.drawElements(gl.TRIANGLES, this.tissueIdxCount, gl.UNSIGNED_SHORT, 0);
      }
    }

    // 5. 3D Safety Razor + Visible Clog Clump
    if (razor.visible) {
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

      const p = this.programs.prop;
      gl.useProgram(p.prog);
      gl.uniformMatrix4fv(p.u.uViewProj, false, this.viewProj);
      gl.uniform3fv(p.u.uCamPos, this.camPos);

      const razorModel = mat4FromBasisPos(
        razor.right,
        razor.up,
        razor.normal,
        razor.worldPos
      );
      gl.uniform1f(p.u.uAlpha, razor.opacity);

      // 1. Ergonomic handle (unscaled width)
      gl.uniformMatrix4fv(p.u.uModel, false, razorModel);
      gl.bindVertexArray(this.razorHandleMesh.vao);
      gl.drawElements(gl.TRIANGLES, this.razorHandleMesh.count, gl.UNSIGNED_SHORT, 0);

      // 2. Morphable cartridge head (scales smoothly along blade X axis for S / M / L!)
      const headScaleX = razor.headScaleX || 1.0;
      const headMat = new Float32Array(razorModel);
      for (let k = 0; k < 3; k++) headMat[k] *= headScaleX;
      gl.uniformMatrix4fv(p.u.uModel, false, headMat);
      gl.bindVertexArray(this.razorHeadMesh.vao);
      gl.drawElements(gl.TRIANGLES, this.razorHeadMesh.count, gl.UNSIGNED_SHORT, 0);

      // 3. Visible hair-clog tuft growing across the morphing blades when clogLevel > 0.12
      if (razor.clog > 0.12) {
        const s = Math.min(1.2, (razor.clog - 0.1) * 1.25);
        const clogMat = new Float32Array(razorModel);
        for (let k = 0; k < 3; k++) {
          clogMat[k] *= (0.4 + 0.75 * s) * headScaleX;
          clogMat[4 + k] *= 0.35 + 0.85 * s;
          clogMat[8 + k] *= 0.35 + 0.9 * s;
        }
        gl.uniformMatrix4fv(p.u.uModel, false, clogMat);
        gl.bindVertexArray(this.clogMesh.vao);
        gl.drawElements(gl.TRIANGLES, this.clogMesh.count, gl.UNSIGNED_SHORT, 0);
      }
      gl.disable(gl.BLEND);
    }

    // 6. Clipped hair wisp particles
    if (particles.length > 0) {
      gl.disable(gl.CULL_FACE);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);

      const count = Math.min(particles.length, this.maxParticles);
      for (let i = 0; i < count; i++) {
        const pt = particles[i];
        const o = i * 11;
        this.particleData[o + 0] = pt.x;
        this.particleData[o + 1] = pt.y;
        this.particleData[o + 2] = pt.z;
        this.particleData[o + 3] = pt.ax;
        this.particleData[o + 4] = pt.ay;
        this.particleData[o + 5] = pt.az;
        this.particleData[o + 6] = pt.r;
        this.particleData[o + 7] = pt.g;
        this.particleData[o + 8] = pt.b;
        this.particleData[o + 9] = pt.alpha;
        this.particleData[o + 10] = pt.width;
      }

      gl.bindBuffer(gl.ARRAY_BUFFER, this.particleBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.particleData.subarray(0, count * 11));

      const p = this.programs.particle;
      gl.useProgram(p.prog);
      gl.uniformMatrix4fv(p.u.uViewProj, false, this.viewProj);
      gl.uniform3fv(p.u.uCamPos, this.camPos);

      gl.bindVertexArray(this.particleVao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, count);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }

    gl.bindVertexArray(null);
  }
}
