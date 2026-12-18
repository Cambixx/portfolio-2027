// Shaders de la intro: los arcos son partículas con el mismo sistema que el
// logo del hero (fuerzas de "volume particles" de igloo.inc), pero su forma es
// un campo de distancias analítico: anillos partidos en bloques.

const hash = /* glsl */ `
float hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}
vec4 hash41(float p) {
  vec4 p4 = fract(vec4(p) * vec4(0.1031, 0.1030, 0.0973, 0.1099));
  p4 += dot(p4, p4.wzxy + 33.33);
  return fract((p4.xxyz + p4.yzzw) * p4.zywx);
}
`;

/** Ruido de valor 3D barato para la turbulencia. */
const noise = /* glsl */ `
float vhash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float vnoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(vhash(i), vhash(i + vec3(1, 0, 0)), f.x), mix(vhash(i + vec3(0, 1, 0)), vhash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(vhash(i + vec3(0, 0, 1)), vhash(i + vec3(1, 0, 1)), f.x), mix(vhash(i + vec3(0, 1, 1)), vhash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
vec3 noise3(vec3 p) {
  return vec3(vnoise(p), vnoise(p + vec3(31.4, 7.1, 3.3)), vnoise(p + vec3(5.9, 47.2, 19.7))) * 2.0 - 1.0;
}
`;

/**
 * SDF de los arcos. Cada anillo (en z = -i · uGap) tiene un aro exterior de
 * bloques casi cerrado y un aro interior con pocos bloques y huecos grandes.
 * Cada bloque se desplaza un poco según su índice ("roto").
 */
const rings = /* glsl */ `
uniform float uGap;
uniform vec3 uSpin; // giro de cada anillo

float sdRoundBox(vec3 p, vec3 b, float r) {
  vec3 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r;
}

// Aro partido en 'count' bloques de radio R, ancho radial W y fondo D.
float shatteredRing(vec3 p, float R, float W, float D, float count, float gapFrac, float jitter, float seed) {
  float a = atan(p.y, p.x);
  float step_ = 6.2831853 / count;
  float id = floor((a + 3.1415927) / step_);
  vec4 h = hash41(id * 7.13 + seed);
  float local = mod(a + 3.1415927, step_) - step_ * 0.5;
  float r = length(p.xy);
  // Cada bloque: un poco más largo o corto, desplazado en radio y en fondo.
  float halfSpan = step_ * 0.5 * (1.0 - gapFrac * (0.6 + 0.8 * h.x));
  float radial = r - (R + (h.y - 0.5) * W * jitter);
  float depth = p.z - (h.z - 0.5) * D * jitter * 2.0;
  vec3 q = vec3(local * r, radial, depth);
  return sdRoundBox(q, vec3(halfSpan * r, W * 0.5, D * 0.5), min(W, D) * 0.28);
}

mat2 rot2(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat2(c, s, -s, c);
}

float ringSet(vec3 p, float i, float spin) {
  // Cada arco, más pequeño que el anterior y con los bloques girados, para
  // que los huecos no coincidan al mirar a través de ellos.
  float scale = 1.0 - i * 0.17;
  vec3 q = p / scale;
  q.z += i * uGap / scale;
  vec3 outer = q;
  outer.xy = rot2(spin + i * 0.31) * outer.xy;
  float d = shatteredRing(outer, 4.2, 1.1, 1.2, 10.0, 0.06, 0.12, i * 3.0 + 1.0);
  vec3 inner = q;
  inner.z += 1.2;
  inner.xy = rot2(-spin * 2.5) * inner.xy;
  d = min(d, shatteredRing(inner, 2.0, 0.42, 0.55, 5.0, 0.5, 0.5, i * 5.0 + 11.0));
  return d * scale;
}

float sdf(vec3 p) {
  float d = ringSet(p, 0.0, uSpin.x);
  d = min(d, ringSet(p, 1.0, uSpin.y));
  d = min(d, ringSet(p, 2.0, uSpin.z));
  return d;
}
`;

export const simVertex = /* glsl */ `
void main() {
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export const simFragment = /* glsl */ `
precision highp float;

layout(location = 0) out highp vec4 outPos;
layout(location = 1) out highp vec4 outVel;

uniform sampler2D tPos;
uniform sampler2D tVel;
uniform sampler2D tOrig;
uniform float uTime;
uniform float uDt;
uniform float uShowNoise;
uniform vec3 uLightDir;

${hash}
${noise}
${rings}

void main() {
  ivec2 id = ivec2(gl_FragCoord.xy);
  vec4 pos = texelFetch(tPos, id, 0);
  vec4 vel = texelFetch(tVel, id, 0);
  vec4 orig = texelFetch(tOrig, id, 0);
  vec4 rnd = hash41(float(id.x * 7919 + id.y * 104729) + 0.5);

  // Distancia y gradiente con 4 evaluaciones (tetraedro) en vez de 7.
  const float e = 0.02;
  vec2 k = vec2(1.0, -1.0);
  float d0 = sdf(pos.xyz + k.xyy * e);
  float d1 = sdf(pos.xyz + k.yyx * e);
  float d2 = sdf(pos.xyz + k.yxy * e);
  float d3 = sdf(pos.xyz + k.xxx * e);
  float dist = (d0 + d1 + d2 + d3) * 0.25;
  vec3 g = k.xyy * d0 + k.yyx * d1 + k.yxy * d2 + k.xxx * d3;
  vec3 grad = length(g) > 1e-6 ? normalize(g) : vec3(0.0, 0.0, 1.0);

  // Las mismas fuerzas que el logo, a la escala de los anillos.
  float force1 = 0.0004 * (0.7 + 0.3 * rnd.z) + 0.003 * uShowNoise;
  vel.xyz += noise3(pos.xyz * 1.4 + vec3(0.0, 0.0, uTime * (0.3 + 0.2 * rnd.y))) * force1 * uDt;
  vel.xyz += (orig.xyz - pos.xyz) * 0.00015 * uDt;
  float force2 = 0.014 * (0.7 + 0.3 * rnd.w);
  // A diferencia del logo, los arcos son grandes: las partículas de dentro
  // también salen hacia la superficie, para formar una piel densa.
  float signForce = dist > 0.0 ? -0.6 : 0.35 * clamp(-dist / 0.08, 0.0, 1.0);
  vel.xyz += grad * force2 * signForce * uDt;
  vel.xyz *= pow(0.9, uDt);
  pos.xyz += vel.xyz * uDt;

  // Sombra: difuso envolvente con la luz principal, más la luz que sale del
  // centro de cada anillo hacia sus caras interiores.
  float dp = dot(uLightDir, grad);
  float wrapDiffuse = max(0.0, (dp + 0.25) / 1.25) + max(0.0, -dp) * 0.1;
  vec2 radial = normalize(pos.xy + 1e-4);
  float innerGlow = max(0.0, dot(grad.xy, -radial)) * 0.75;
  float lit = min(1.0, wrapDiffuse * 0.7 + innerGlow);
  float targetShadow = mix(lit * 0.2, lit, smoothstep(-0.25, -0.005, dist));
  pos.a = mix(targetShadow, abs(pos.a), uShowNoise * 0.9);
  // Las que quedan lejos de los arcos se marcan como polvo (signo negativo).
  if (dist > 0.25) pos.a = -max(pos.a, 0.001);
  vel.w = mix(length(vel.xyz), vel.w, pow(1.0 - 0.035, uDt));

  outPos = pos;
  outVel = vel;
}
`;

export const particlesVertex = /* glsl */ `
attribute vec2 aRef;
uniform sampler2D tPos;
uniform sampler2D tVel;
uniform float uSize;
uniform float uResY;
varying float vShadow;
varying float vVel;
varying float vDepth;
varying float vDust;

void main() {
  vec4 posData = texture2D(tPos, aRef);
  vec4 mv = modelViewMatrix * vec4(posData.xyz, 1.0);
  gl_Position = projectionMatrix * mv;
  vDepth = -mv.z;
  gl_PointSize = vDepth > 0.05 ? uSize / length(mv.xyz) * (uResY / 1300.0) : 0.0;
  vShadow = abs(posData.w);
  vDust = posData.w < 0.0 ? 1.0 : 0.0;
  vVel = texture2D(tVel, aRef).w;
  if (vDust > 0.5) gl_PointSize *= 0.6;
}
`;

export const particlesFragment = /* glsl */ `
uniform vec3 uLightDir;
uniform vec3 uSilver;
uniform vec3 uFast;
uniform vec3 uFog;
uniform vec2 uFogRange;
uniform float uAlpha;
varying float vShadow;
varying float vVel;
varying float vDepth;
varying float vDust;

void main() {
  vec2 uv = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(uv, uv);
  if (r2 > 1.0 || uAlpha < 0.001) discard;
  vec3 n = vec3(uv.x, -uv.y, sqrt(1.0 - r2));
  float lightShadow = max(0.0, dot(normalize(uLightDir), n));
  float ramp = lightShadow * vShadow;
  vec3 color = mix(uSilver * 0.1, uSilver * 1.35, pow(ramp, 1.1));
  color = mix(color, uFast, pow(clamp((vVel - 0.02) / 0.04, 0.0, 1.0), 2.0));
  // Niebla hacia el fondo.
  color = mix(color, uFog, smoothstep(uFogRange.x, uFogRange.y, vDepth));
  gl_FragColor = vec4(clamp(color, 0.0, 1.0), uAlpha * (1.0 - vDust * 0.65));
}
`;

// Campo de fuerza: disco con una trama de triángulos que aparece a parches.
export const forcefieldVertex = /* glsl */ `
varying vec2 vUv;
varying float vDepth;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;

export const forcefieldFragment = /* glsl */ `
uniform float uTime;
uniform float uSeed;
uniform float uAlpha;
uniform vec3 uColor;
varying vec2 vUv;
varying float vDepth;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

// Distancia a las aristas de una rejilla de triángulos equiláteros.
float triangleLines(vec2 p) {
  vec2 q = vec2(p.x + p.y * 0.57735, p.y * 1.1547);
  vec2 f = fract(q);
  float d = min(min(f.x, f.y), min(1.0 - f.x, 1.0 - f.y));
  return min(d, abs(f.x - f.y) * 0.7071);
}

void main() {
  vec2 c = vUv - 0.5;
  float r = length(c) * 2.0;
  if (r > 1.0) discard;

  // Zonas que se encienden y apagan con el tiempo.
  float n = noise(c * 4.0 + uSeed) * noise(c * 9.0 - uSeed + uTime * 0.15);
  n = sin(n * 12.0 + uTime * 0.9 - r * 8.0) * 0.5 + 0.5;
  float cells = smoothstep(0.55, 0.75, n);

  vec2 p = c * 14.0 + vec2(noise(c * 6.0 + uSeed), noise(c * 6.0 - uSeed)) * 0.6;
  float lines = 1.0 - smoothstep(0.0, 0.025, triangleLines(p));

  float alpha = lines * cells * 0.45 + cells * 0.04;
  alpha += smoothstep(0.6, 1.0, r) * 0.08;
  alpha *= 1.0 - smoothstep(0.9, 1.0, r);
  alpha *= smoothstep(1.2, 4.0, vDepth) * uAlpha;
  gl_FragColor = vec4(uColor, alpha);
}
`;
