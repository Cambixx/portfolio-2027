// Materiales de la escena de proyectos. Los colores van ya en el espacio de
// pantalla (el renderer no convierte) y son los de la web: papel, tinta y
// petróleo.
import { CARD_H, CARD_RADIUS, CARD_W, COLUMN } from './geometry';

const COMMON = /* glsl */ `
  const vec3 PAPER = vec3(0.945, 0.941, 0.925);
  const vec3 INK = vec3(0.086);
  const vec3 ACCENT = vec3(0.0, 0.447, 0.478);
  const vec3 AQUA = vec3(0.624, 0.769, 0.776);
  float hash(vec2 p) {
    vec3 q = fract(p.xyx * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
`;

const ROUNDED = /* glsl */ `
  const vec2 SIZE = vec2(${CARD_W.toFixed(2)}, ${CARD_H.toFixed(2)});
  const float RADIUS = ${CARD_RADIUS.toFixed(2)};
  float roundedBox(vec2 p) {
    vec2 q = abs(p) - SIZE * 0.5 + RADIUS;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - RADIUS;
  }
`;

// El papel milimetrado de la web, para que el cristal tenga qué deformar. Solo
// se dibuja en la textura de "lo que hay detrás".
export const paperVertex = /* glsl */ `
  void main() {
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

export const paperFragment = /* glsl */ `
  uniform vec2 uSize;    // del lienzo, en px CSS
  uniform vec2 uOrigin;  // esquina superior izquierda, en px del documento
  uniform vec2 uTarget;  // de la textura, en px
  ${COMMON}
  float line(float v, float every) {
    float d = mod(v, every);
    return 1.0 - smoothstep(0.4, 1.8, min(d, every - d));
  }
  void main() {
    vec2 px = uOrigin + vec2(gl_FragCoord.x, uTarget.y - gl_FragCoord.y) / uTarget * uSize;
    float big = max(line(px.x, 64.0), line(px.y, 64.0));
    float small = max(line(px.x, 8.0), line(px.y, 8.0));
    vec3 grid = vec3(0.66, 0.70, 0.69);
    gl_FragColor = vec4(mix(PAPER, grid, max(big * 0.62, small * 0.12)), 1.0);
  }
`;

export const cardVertex = /* glsl */ `
  varying vec3 vObject;
  varying vec3 vObjectNormal;
  varying vec3 vNormalW;
  varying vec3 vView;
  void main() {
    vObject = position;
    vObjectNormal = normal;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vNormalW = mat3(modelMatrix) * normal;
    vView = cameraPosition - world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

export const cardFragment = /* glsl */ `
  uniform sampler2D tBehind;  // lo que hay detrás del cristal
  uniform sampler2D tTitle;
  uniform sampler2D tHint;    // "Ver web ↗", común a todas
  uniform vec2 uResolution;
  uniform float uSeed;
  uniform float uFocus;       // 1 = tarjeta de delante
  uniform float uHover;
  uniform float uDim;         // fuera del filtro
  uniform float uAlpha;       // entrada
  uniform float uSpeed;       // giro: interferencia
  uniform float uRing;        // foco del teclado
  uniform float uTime;
  uniform float uDistance;    // de la cámara a la tarjeta de delante
  uniform vec2 uPointer;      // cursor en coordenadas de la tarjeta (0..1)
  varying vec3 vObject;
  varying vec3 vObjectNormal;
  varying vec3 vNormalW;
  varying vec3 vView;
  ${COMMON}
  ${ROUNDED}

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
  }

  // Ruido muy suave (quíntico) con su pendiente: (valor, d/dx, d/dy).
  vec3 noised(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + 1.0);
    float k = a - b - c + d;
    return vec3(a + (b - a) * u.x + (c - a) * u.y + k * u.x * u.y, du * (vec2(b - a, c - a) + k * u.yx));
  }

  // Lo de detrás, desviado; los tres canales se separan un pelo, como en un
  // prisma.
  vec3 through(vec2 screen, vec2 offset, float blur) {
    return vec3(
      textureLod(tBehind, screen + offset * 1.025, blur).r,
      textureLod(tBehind, screen + offset, blur).g,
      textureLod(tBehind, screen + offset * 0.975, blur).b
    );
  }

  void main() {
    vec3 n = normalize(vNormalW);
    vec3 v = normalize(vView);
    float fresnel = pow(1.0 - abs(dot(n, v)), 2.0);
    vec2 screen = gl_FragCoord.xy / uResolution;
    float near = clamp(uDistance / length(vView), 0.4, 1.4); // lo lejano desvía menos
    vec2 aspect = vec2(uResolution.y / uResolution.x, 1.0);
    float grain = hash(gl_FragCoord.xy + fract(uTime * 0.37) * 61.0) - 0.5;
    vec3 col;

    if (abs(vObjectNormal.z) > 0.999) {
      float front = step(0.0, vObjectNormal.z);
      vec2 uv = vObject.xy / SIZE + 0.5;
      float sdf = roundedBox(vObject.xy); // negativo dentro
      vec2 e = vec2(0.02, 0.0);
      vec2 out2d = normalize(vec2(
        roundedBox(vObject.xy + e.xy) - roundedBox(vObject.xy - e.xy),
        roundedBox(vObject.xy + e.yx) - roundedBox(vObject.xy - e.yx)
      ) + 1e-5);

      // Onda del cursor.
      vec2 d = (uv - uPointer) * vec2(1.6, 1.0);
      float touch = uHover * exp(-dot(d, d) * 14.0);
      vec2 ripple = normalize(d + 1e-5) * sin(length(d) * 40.0 - uTime * 6.0) * touch;
      // Interferencia mientras gira: filas que se descuadran.
      float row = floor(uv.y * 30.0);
      float tear = step(1.0 - uSpeed * 0.3, hash(vec2(row, floor(uTime * 16.0))));
      vec2 glitch = vec2(tear * (hash(vec2(row, 7.0)) - 0.5) * 0.09 * uSpeed, 0.0);

      // Relieve del vidrio: ondas anchas que se mueven muy despacio.
      vec2 p = vObject.xy * 1.9 + uSeed * 3.0;
      float t = uTime * 0.09;
      vec3 wide = noised(p + vec2(t, t * 0.6));
      vec3 fine = noised(mat2(0.8, -0.6, 0.6, 0.8) * p * 2.1 - vec2(t * 0.8, t));
      float h = wide.x + 0.35 * fine.x;
      vec2 slope = wide.yz + 0.35 * 2.1 * (mat2(0.8, 0.6, -0.6, 0.8) * fine.yz);

      // El borde hace de lente: tira de lo que hay fuera hacia dentro.
      float lens = smoothstep(-0.34, -0.02, sdf);
      vec2 offset = (slope * 0.02 - out2d * lens * lens * 0.085 + ripple * 0.016) * near;
      offset = offset * aspect + glitch * 0.3;
      offset += vec2(grain, hash(gl_FragCoord.yx) - 0.5) * 0.0035; // esmerilado
      col = through(screen, offset, mix(0.85, 0.15, lens));

      // Lechoso y con un velo petróleo que sube desde abajo.
      col = mix(col, vec3(0.975, 0.978, 0.972), 0.11 + 0.11 * uFocus * front);
      col = mix(col, AQUA, 0.17 * (1.0 - uv.y) + 0.06);
      // Vetas de luz dentro del vidrio, que siguen al relieve.
      float vein = pow(1.0 - abs(noise(p * 0.8 + slope * 0.5 - t) * 2.0 - 1.0), 6.0);
      col += vein * 0.028;
      col -= smoothstep(0.55, 1.35, h) * 0.045;
      // Reflejos: una banda de luz y otra de sombra en diagonal.
      float diagonal = uv.x * 0.75 + uv.y;
      col += smoothstep(0.2, 0.0, abs(diagonal - 1.42 - 0.12 * sin(uTime * 0.25 + uSeed))) * 0.11;
      col -= smoothstep(0.3, 0.0, abs(diagonal - 0.42)) * 0.035;

      // Bisel: claro arriba a la izquierda, petróleo abajo a la derecha.
      float lit = dot(out2d, vec2(-0.6, 0.8));
      float band = smoothstep(-0.14, -0.1, sdf);
      vec3 rim = mix(vec3(0.40, 0.55, 0.58), vec3(1.0), smoothstep(-0.5, 0.85, lit));
      col = mix(col, rim, band * (0.36 + 0.46 * smoothstep(-0.06, -0.01, sdf)));
      col += (1.0 - smoothstep(0.0, 0.012, abs(sdf + 0.125))) * 0.3;
      col = mix(col, ACCENT, uRing * band);

      if (front > 0.5) {
        float reveal = uHover * uFocus;
        // Título: un poco por delante del vidrio; al pasar el ratón sube y deja sitio.
        vec2 at = uv + v.xy * 0.014 + ripple * 0.002 + glitch * 1.5 - vec2(0.0, 0.05 * reveal);
        vec4 title = texture2D(tTitle, at);
        float split = 0.012 * uSpeed;
        if (split > 0.0001) {
          vec4 a = texture2D(tTitle, at + vec2(split, 0.0));
          vec4 b = texture2D(tTitle, at - vec2(split, 0.0));
          col = mix(col, ACCENT, a.a * (1.0 - smoothstep(0.5, 0.8, a.g)) * 0.55);
          col = mix(col, AQUA * 0.8, b.a * (1.0 - smoothstep(0.5, 0.8, b.g)) * 0.7);
        }
        col = mix(col, title.rgb, title.a * (0.55 + 0.45 * uFocus) * (1.0 - 0.75 * uDim));
        vec4 hint = texture2D(tHint, uv + v.xy * 0.007);
        col = mix(col, hint.rgb, hint.a * reveal);
      }
      col += grain * 0.05;
    } else {
      // Canto: el grosor del vidrio, con brillos.
      vec2 offset = n.xy * 0.06 * near * aspect;
      col = through(screen, offset, 0.6);
      float light = max(dot(n, normalize(vec3(-0.55, 0.75, 0.45))), 0.0);
      col = mix(col, mix(vec3(0.34, 0.50, 0.53), vec3(0.93, 0.96, 0.96), light), 0.7);
      col += pow(light, 14.0) * 0.45 + fresnel * 0.12;
      col = mix(col, ACCENT, uRing * 0.8);
      col += grain * 0.035;
    }

    col = mix(col, PAPER, uDim * 0.7);
    float fog = smoothstep(uDistance + 2.0, uDistance + 13.0, length(vView));
    gl_FragColor = vec4(mix(col, PAPER, fog * 0.7), uAlpha);
  }
`;

// Sombra suave de cada tarjeta sobre el papel.
export const shadowVertex = /* glsl */ `
  varying vec2 vPoint;
  varying float vDistance;
  void main() {
    vPoint = position.xy;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vDistance = -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;

export const shadowFragment = /* glsl */ `
  uniform float uDim;
  uniform float uAlpha;
  uniform float uDistance;
  varying vec2 vPoint;
  varying float vDistance;
  ${ROUNDED}
  void main() {
    float shade = 1.0 - smoothstep(-0.45, 0.6, roundedBox(vPoint));
    float fade = (1.0 - 0.8 * uDim) * (1.0 - smoothstep(uDistance + 1.0, uDistance + 9.0, vDistance));
    gl_FragColor = vec4(0.02, 0.16, 0.18, shade * 0.17 * fade * uAlpha);
  }
`;

// Partículas de la columna: las mismas esferas que las de la portada (plata en
// sombra, petróleo claro en la luz).
export const columnVertex = /* glsl */ `
  uniform float uTime;
  uniform float uEnter;
  uniform float uRise;
  uniform float uSpin;
  uniform float uScale;
  uniform float uAspect;
  uniform vec2 uMouse;
  uniform float uDistance;
  uniform float uLeave;  // salida: la columna se vuelve la regla de Experiencia
  uniform vec2 uLineA;   // extremos de esa línea, en NDC
  uniform vec2 uLineB;
  uniform vec2 uPx;      // un px CSS, en NDC
  uniform float uDpr;
  attribute vec4 aSeed;
  varying float vShade;
  varying float vFade;
  varying float vHaze;
  const float COLUMN = ${COLUMN.toFixed(1)};

  void main() {
    float loose = aSeed.w;
    float flow = fract(aSeed.x + uTime * mix(0.005, 0.0015, loose));
    float y = mod(flow * COLUMN + uRise, COLUMN) - COLUMN * 0.5;
    float phase = aSeed.y * 2.0944;
    vec3 p;
    if (loose < 0.5) {
      float twist = y * (0.42 + 0.2 * aSeed.y) + phase + uSpin;
      float radius = 0.72 + 0.34 * sin(y * 0.55 + phase * 2.0);
      // La hebra engorda y adelgaza a lo largo.
      float swell = 0.5 + 0.9 * abs(sin(y * 1.15 + phase * 1.7 + uTime * 0.12));
      p = vec3(cos(twist) * radius, y, sin(twist) * radius) + position * swell;
      p += 0.045 * vec3(sin(uTime * 0.8 + aSeed.x * 90.0), cos(uTime * 0.6 + aSeed.x * 70.0), sin(uTime * 0.7 + aSeed.x * 50.0));
      vec3 side = normalize(position + vec3(cos(twist), 0.0, sin(twist)) * 0.08);
      vShade = 0.5 + 0.5 * dot(side, normalize(vec3(-0.5, 0.75, 0.6)));
    } else {
      float turn = uSpin * 0.4 + uTime * 0.012;
      float c = cos(turn);
      float s = sin(turn);
      p = vec3(position.x * c - position.z * s, y, position.x * s + position.z * c);
      vShade = 0.6 + 0.4 * fract(aSeed.x * 17.0);
    }

    // Entrada: suben en remolino hasta su hebra, las de abajo primero.
    float wait = clamp((p.y + 4.5) / 9.0, 0.0, 1.0) * 0.6 + fract(aSeed.x * 57.0) * 0.15;
    float arrive = clamp(uEnter * 1.75 - wait, 0.0, 1.0);
    float gap = pow(1.0 - arrive, 3.0);
    float swirl = gap * (2.4 + aSeed.z);
    p.xz = mat2(cos(swirl), sin(swirl), -sin(swirl), cos(swirl)) * p.xz * (1.0 + gap * 2.2);
    p.y -= gap * 2.5;

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vec4 clip = projectionMatrix * mv;
    // El cursor aparta las partículas.
    vec2 ndc = clip.xy / clip.w;
    vec2 away = (ndc - uMouse) * vec2(uAspect, 1.0);
    float push = exp(-dot(away, away) * 24.0);
    mv.xy += normalize(away + 1e-4) * push * 0.6;
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aSeed.z * uScale / -mv.z * (1.0 - 0.25 * push);

    // Se desvanecen arriba y abajo, y con la distancia.
    vFade = (1.0 - smoothstep(0.7, 0.98, abs(ndc.y))) * smoothstep(2.0, 4.5, -mv.z) * (loose > 0.5 ? 0.7 : 1.0);
    vFade *= smoothstep(0.0, 0.35, arrive);
    vHaze = smoothstep(uDistance + 3.0, uDistance + 14.0, -mv.z);

    // Salida: cada partícula viaja a su punto de la línea y el hilo se aprieta
    // hasta quedar como la regla. Las de abajo se apartan primero, que por ahí
    // sube el título de la sección siguiente.
    if (uLeave > 0.0) {
      vec2 from = gl_Position.xy / gl_Position.w;
      float t = clamp(0.5 - from.y * 0.5, 0.0, 1.0);
      float form = clamp((uLeave - 0.06) / 0.54, 0.0, 1.0);
      float k = smoothstep(0.0, 1.0, clamp(form * 1.55 - (1.0 - t) * 0.4 - fract(aSeed.x * 57.0) * 0.15, 0.0, 1.0));
      vec2 dir = normalize((uLineB - uLineA) / uPx);
      float width = mix(34.0, 4.0, smoothstep(0.55, 0.92, uLeave));
      vec2 to = mix(uLineA, uLineB, t) + vec2(-dir.y, dir.x) * position.x * width * uPx;
      gl_Position.xy = mix(from, to, k) * gl_Position.w;
      gl_PointSize = mix(gl_PointSize, aSeed.z * 2.4 * uDpr, k);
      float onScreen = step(abs(from.y), 1.0) * (1.0 - loose);
      vFade = mix(vFade, onScreen, k) * (1.0 - loose * smoothstep(0.0, 0.3, uLeave)) * (1.0 - smoothstep(0.86, 1.0, uLeave));
      vHaze *= 1.0 - k;
    }
  }
`;

export const columnFragment = /* glsl */ `
  varying float vShade;
  varying float vFade;
  varying float vHaze;
  ${COMMON}
  void main() {
    vec2 uv = gl_PointCoord * 2.0 - 1.0;
    float r2 = dot(uv, uv);
    if (r2 > 1.0) discard;
    vec3 n = vec3(uv.x, -uv.y, sqrt(1.0 - r2));
    float ramp = max(0.0, dot(normalize(vec3(-0.5, 0.75, 0.6)), n)) * vShade;
    vec3 silver = vec3(0.773, 0.788, 0.816);
    vec3 color = mix(silver * 0.36, AQUA, pow(ramp, 0.7));
    color = mix(color, PAPER, vHaze * 0.65);
    gl_FragColor = vec4(color, vFade * (1.0 - smoothstep(0.7, 1.0, r2)));
  }
`;
