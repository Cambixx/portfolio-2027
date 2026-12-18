// Shaders del hero. Todos trabajan con valores "en crudo" (sin gestión de color
// de three): los colores llegan ya como sRGB y salen tal cual.

/** Simplex noise 3D de Ian McEwan / Ashima Arts (licencia MIT). */
const simplex3d = /* glsl */ `
vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x) { return mod289(((x * 34.0) + 10.0) * x); }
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
  p0 *= norm.x;
  p1 *= norm.y;
  p2 *= norm.z;
  p3 *= norm.w;
  vec4 m = max(0.5 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 105.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}
`;

// ---------------------------------------------------------------------------
// Simulación de partículas (GPGPU), con las mismas fuerzas que el sistema
// "volume particles" de igloo.inc. Un pase escribe a la vez posición
// (location 0) y velocidad (location 1). El espacio es el de la caja
// contenedora (centrada, en unidades del modelo del logo).

export const simVertex = /* glsl */ `
void main() {
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export const simFragment = /* glsl */ `
precision highp float;
precision highp sampler3D;

layout(location = 0) out highp vec4 outPos;
layout(location = 1) out highp vec4 outVel;

uniform sampler2D tPos;
uniform sampler2D tVel;
uniform sampler2D tOrig;
uniform sampler2D uFluid;
uniform sampler3D tVolume;
uniform float uGather;      // > 1 al cambiar de forma: atracción más fuerte
uniform float uScatter;     // 0–1: se deshace en polvo hacia su sitio de reposo
uniform sampler2D tTarget;       // puntos (xyz + tono) de la figura animada
uniform sampler2D tTargetNormal; // y sus normales
uniform sampler2D tTargetPrev;   // los puntos en el fotograma anterior
uniform float uCarry;            // 0–1: cuánto viajan con su punto
uniform int uSamples;            // cuántos puntos tiene
uniform float uFigure;           // 1 = la forma es una figura, no el logo
uniform float uFigurePull;       // 0–1: cuánto siguen las partículas a la figura
uniform float uTurbulence;       // 0–1: revuelo al cambiar de forma

uniform mat4 uMVP;
uniform vec3 uRight;
uniform vec3 uUp;
uniform vec3 uBox;
uniform vec3 uTexel;
uniform float uDistScale;
uniform float uRotation;
uniform vec3 uLightDir;
uniform float uVelRange;
uniform float uTime;
uniform float uDt;
uniform float uInteract;
uniform float uShowNoise;
uniform float uHole;   // radio del hueco de entrada (alto de pantalla = 1); 0 = sin hueco
uniform float uAspect; // ancho / alto de la pantalla

${simplex3d}

vec4 hash41(float p) {
  vec4 p4 = fract(vec4(p) * vec4(0.1031, 0.1030, 0.0973, 0.1099));
  p4 += dot(p4, p4.wzxy + 33.33);
  return fract((p4.xxyz + p4.yzzw) * p4.zywx);
}

mat3 rotateY(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c);
}

// Aleatorios con enteros (PCG3D). hash41 pierde decimales con identificadores
// grandes y su media no queda centrada: el polvo se iba hacia un lado.
vec3 random3(ivec2 id) {
  highp uvec3 v = uvec3(uvec2(id), 7u) * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return vec3(v >> 8u) / 16777216.0;
}

// Distancia con signo (unidades de la caja; > 0 fuera del logo).
float sdf(vec3 p) {
  return (texture(tVolume, p).r * 2.0 - 1.0) * uDistScale;
}

void main() {
  ivec2 id = ivec2(gl_FragCoord.xy);
  vec4 pos = texelFetch(tPos, id, 0);
  vec4 vel = texelFetch(tVel, id, 0);
  vec4 orig = texelFetch(tOrig, id, 0);
  vec4 rnd = hash41(float(id.x * 7919 + id.y * 104729) + 0.5);

  // Muestra el volumen (que gira dentro de la caja).
  mat3 rot = rotateY(uRotation);
  vec3 samplePos = rot * pos.xyz / uBox + 0.5;
  // Distancia y gradiente con 4 lecturas (tetraedro) en vez de 7: un vóxel en
  // cada dirección, así que las cuatro distancias están en las mismas unidades.
  vec2 k = vec2(1.0, -1.0);
  float d0 = sdf(samplePos + k.xyy * uTexel);
  float d1 = sdf(samplePos + k.yyx * uTexel);
  float d2 = sdf(samplePos + k.yxy * uTexel);
  float d3 = sdf(samplePos + k.xxx * uTexel);
  float dist = (d0 + d1 + d2 + d3) * 0.25;
  vec3 g = k.xyy * d0 + k.yyx * d1 + k.yxy * d2 + k.xxx * d3;
  // Gradiente de vuelta al espacio de la partícula; si el campo está saturado,
  // hacia el centro.
  vec3 grad = length(g) > 1e-6 ? normalize(g) * rot : normalize(pos.xyz + 1e-5);

  // Interacción con el fluido (Rust/WASM, en espacio de pantalla).
  // vel.w es lo "revuelta" que está la partícula (0..1): sube al instante y se
  // apaga despacio, para que vuelva a su sitio sin prisa.
  float stirred = vel.w;
  vec4 clip = uMVP * vec4(pos.xyz, 1.0);
  vec2 uvScreen = clip.xy / clip.w * 0.5 + 0.5;
  // En alturas de pantalla por segundo (128 = reposo).
  vec2 flow = (texture(uFluid, uvScreen).rg * 255.0 - 128.0) / 127.0 * uVelRange;
  flow.x *= uAspect;
  float flowLength = length(flow);
  flow *= min(1.0, 3.5 / max(flowLength, 1e-4));
  // Todas se dejan llevar (también las de detrás: el trazo atraviesa la forma),
  // pero cada una a su ritmo, así se deshace en polvo y no en una mancha.
  vec3 dust = random3(id);
  float grip = 0.6 + 0.8 * dust.x;
  float stir = smoothstep(0.04, 0.7, flowLength) * uInteract;
  vec3 disp = uRight * flow.x + uUp * flow.y;
  vel.xyz += disp * 0.0013 * grip * uDt * uInteract;
  vel.xyz += (dust.yzx - 0.5) * 0.00055 * stir * uDt;
  // Donde el fluido es fuerte, la atracción hacia la forma se invierte y las
  // expulsa: se abre un canal en la forma en vez de pelar su capa exterior.
  float invFluidStrength = clamp(1.0 - flowLength * 0.75 * uInteract, -0.6, 1.0);

  // Entrada en la caja: las partículas que quedan dentro del hueco (en
  // pantalla, centrado) salen empujadas hacia fuera y no vuelven mientras
  // sigan dentro, como cuando las aparta el cursor.
  if (uHole > 0.0) {
    vec2 d = (uvScreen - 0.5) * vec2(uAspect, 1.0);
    // Cada partícula ve el borde un poco distinto: un aro de polvo, no un corte.
    float r = length(d) + (dust.z - 0.5) * 0.2 * uHole;
    float inHole = 1.0 - smoothstep(uHole * 0.7, uHole, r);
    vec2 dir = r > 1e-4 ? d / r : vec2(1.0, 0.0);
    vel.xyz += (uRight * dir.x + uUp * dir.y) * 0.0018 * (0.6 + 0.8 * rnd.x) * inHole * uDt;
    vel.z += 0.0012 * (rnd.y - 0.5) * inHole * uDt;
    invFluidStrength *= 1.0 - inHole;
  }

  // Figura animada: cada partícula tiene un sitio junto a un punto de su
  // superficie (repartidas alrededor y algo hacia dentro, para dar cuerpo).
  vec3 goal = vec3(0.0);
  vec3 motion = vec3(0.0); // lo que se ha movido ese sitio en este fotograma
  float figureShade = 0.0;
  // Cada partícula llega a la figura en su momento: un goteo, no un salto.
  float pull = smoothstep(rnd.z * 0.6, rnd.z * 0.6 + 0.4, uFigurePull);
  if (uFigure > 0.0) {
    int i = id.y * textureSize(tPos, 0).x + id.x;
    int s = i % uSamples;
    int row = textureSize(tTarget, 0).x;
    vec4 target = texelFetch(tTarget, ivec2(s % row, s / row), 0);
    vec3 n = texelFetch(tTargetNormal, ivec2(s % row, s / row), 0).xyz;
    vec4 r = hash41(float(i) + 0.25);
    vec3 jitter = r.xyz - 0.5;
    jitter -= n * dot(jitter, n);
    float depth = r.w * r.w;
    goal = (target.xyz + jitter * 0.012 - n * depth * 0.014) * rot;
    motion = (target.xyz - texelFetch(tTargetPrev, ivec2(s % row, s / row), 0).xyz) * rot;
    float facing = dot(uLightDir, n * rot);
    float lit = max(0.0, (facing + 0.45) / 1.45) + max(0.0, -facing) * 0.15;
    // El tono (textura original y sombra de contacto) distingue las partes.
    figureShade = min(1.2, lit * (1.0 - 0.6 * depth) * (0.48 + 1.1 * target.w));
  }

  // Ruido.
  float force1 = (0.0002 * (0.7 + 0.3 * rnd.z) + 0.0004 * uShowNoise) * (1.0 - 0.85 * pull) + 0.00045 * uTurbulence;
  vec3 q = pos.xyz * 7.0;
  float t = uTime * (1.0 + 0.7 * rnd.y) * 0.35;
  vec3 noise = vec3(
    snoise(q + vec3(0.0, t, 0.0)),
    snoise(q + vec3(31.4, 0.0, t)),
    snoise(q + vec3(t, 17.7, 47.2))
  );
  // Lo revuelto se arremolina en jirones.
  vel.xyz += noise * (force1 + 0.0006 * stir) * uDt;

  // Hacia la posición original (aleatoria dentro de la caja).
  // Al cambiar de forma (uScatter) tira más fuerte: la forma se deshace en
  // polvo repartido por la caja y así la nueva recibe partículas por todas partes.
  vel.xyz += (orig.xyz - pos.xyz) * (0.001 / uGather * (1.0 - uFigure) + 0.006 * uScatter) * uDt * invFluidStrength;

  // Hacia la superficie: solo empuja a las que están fuera del volumen.
  float force2 = 0.0015 * (0.7 + 0.3 * rnd.w) * uGather * (1.0 - uScatter) * (1.0 - uFigure);
  float signForce = dist > 0.0 ? -0.6 : 0.0;
  vel.xyz += grad * force2 * signForce * uDt * invFluidStrength * (1.0 - 0.75 * stirred);

  // Cerca del cristal, lo que flota se frena en vez de aplastarse contra él.
  vec3 over = max(abs(pos.xyz) - (uBox * 0.5 - vec3(0.14, 0.1, 0.04)), 0.0) * sign(pos.xyz);
  vel.xyz -= over * 0.045 * stirred * uDt;

  // Fricción: las revueltas planean más antes de pararse.
  vel.xyz *= pow(mix(0.9, 0.935, stirred * (1.0 - uTurbulence)), uDt);
  pos.xyz += vel.xyz * uDt;

  // Se revuelve con el cursor o cuando va deprisa (morph, hueco de entrada).
  float now = max(smoothstep(0.004, 0.012, length(vel.xyz)), stir * min(1.0, 0.35 + 0.5 * grip));
  stirred = max(now, stirred * pow(0.974, uDt));

  // Seguir a la figura. Las revueltas se sueltan y vuelven poco a poco.
  if (pull > 0.0) {
    float loose = stirred;
    float follow = pull * max(invFluidStrength, 0.0) * (1.0 - 0.93 * loose) * (0.08 + 0.18 * rnd.w);
    pos.xyz += motion * uCarry * pull * (1.0 - loose);
    pos.xyz = mix(pos.xyz, goal, 1.0 - pow(max(1.0 - follow, 0.0), uDt));
  }

  // Confinadas en la caja.
  vec3 half_ = uBox * 0.5 - 0.004;
  pos.xyz = clamp(pos.xyz, -half_, half_);

  // Sombra: difuso envolvente con la normal del volumen (GPU Gems, cap. 16)
  // más un rebote; las partículas del interior quedan oscuras.
  float dp = dot(uLightDir, grad);
  float wrapDiffuse = max(0.0, (dp + 0.25) / 1.25) + max(0.0, -dp) * 0.1;
  float targetShadow = mix(wrapDiffuse * 0.2, wrapDiffuse, smoothstep(-0.04, -0.001, dist));
  targetShadow = mix(targetShadow, figureShade, pull);
  pos.a = mix(targetShadow, pos.a, uShowNoise * 0.9);

  vel.w = stirred;

  outPos = pos;
  outVel = vel;
}
`;

// ---------------------------------------------------------------------------
// Pose de una figura animada (figures.ts): skinning de sus puntos con las
// matrices del instante actual (tres filas por hueso).

export const poseFragment = /* glsl */ `
precision highp float;

layout(location = 0) out highp vec4 outPos;
layout(location = 1) out highp vec4 outNormal;

uniform sampler2D tRest;       // posición en reposo (xyz) y tono
uniform sampler2D tRestNormal;
uniform sampler2D tJoints;
uniform sampler2D tWeights;
uniform sampler2D tPalette;    // 3 × huesos

void main() {
  ivec2 id = ivec2(gl_FragCoord.xy);
  vec4 rest = texelFetch(tRest, id, 0);
  vec3 n = texelFetch(tRestNormal, id, 0).xyz;
  ivec4 joints = ivec4(texelFetch(tJoints, id, 0) + 0.5);
  vec4 weights = texelFetch(tWeights, id, 0);
  vec4 h = vec4(rest.xyz, 1.0);
  vec3 pos = vec3(0.0);
  vec3 normal = vec3(0.0);
  for (int k = 0; k < 4; k++) {
    if (weights[k] <= 0.0) continue;
    vec4 r0 = texelFetch(tPalette, ivec2(0, joints[k]), 0);
    vec4 r1 = texelFetch(tPalette, ivec2(1, joints[k]), 0);
    vec4 r2 = texelFetch(tPalette, ivec2(2, joints[k]), 0);
    pos += weights[k] * vec3(dot(r0, h), dot(r1, h), dot(r2, h));
    normal += weights[k] * vec3(dot(r0.xyz, n), dot(r1.xyz, n), dot(r2.xyz, n));
  }
  outPos = vec4(pos, rest.w);
  outNormal = vec4(normalize(normal + 1e-6), 0.0);
}
`;

// ---------------------------------------------------------------------------
// Render: cada punto es una esfera falsa iluminada, en plata.

export const particlesVertex = /* glsl */ `
attribute vec2 aRef;

uniform sampler2D tPos;
uniform sampler2D tVel;
uniform float uSize;
uniform float uResY;

varying float vShadow;
varying float vVel;

void main() {
  vec4 posData = texture2D(tPos, aRef);
  vec4 velData = texture2D(tVel, aRef);
  vec4 mv = modelViewMatrix * vec4(posData.xyz, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize / length(mv.xyz) * (uResY / 1300.0);

  vShadow = posData.w;
  vVel = velData.w;
}
`;

export const particlesFragment = /* glsl */ `
uniform vec3 uLightDir;
uniform vec3 uSilver;
uniform vec3 uGlow;
uniform float uAlpha;
uniform float uInitialGlow;

varying float vShadow;
varying float vVel;

float fit(float x, float a, float b, float c, float d) {
  return mix(c, d, clamp((x - a) / (b - a), 0.0, 1.0));
}

void main() {
  vec2 uv = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(uv, uv);
  if (r2 > 1.0 || uAlpha < 0.001) discard;

  // Normal de una esfera vista de frente.
  vec3 n = vec3(uv.x, -uv.y, sqrt(1.0 - r2));
  float lightShadow = max(0.0, dot(normalize(uLightDir), n));
  float ramp = lightShadow * vShadow;

  // De la sombra a la luz. uGlow es el tono de la cara iluminada: más oscuro
  // que el papel, para que la luz se vea sobre el fondo claro.
  vec3 color = mix(uSilver * 0.2, uGlow, pow(ramp, 0.8));
  // Las revueltas se vuelven niebla: mismo color, más claras y translúcidas.
  float mist = fit(vVel, 0.1, 0.9, 0.0, 1.0);
  color = mix(color, uGlow, mist * 0.65);
  float alpha = max(uInitialGlow, 1.0 - 0.45 * mist);
  color = mix(color, vec3(1.0), uInitialGlow * 0.85);

  gl_FragColor = vec4(clamp(color, 0.0, 1.0), alpha * uAlpha);
}
`;
