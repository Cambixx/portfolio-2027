// Partículas de la carretera. Cada una tiene tres sitios (en la regla, en la
// calzada y en la cota) y viaja de uno a otro. Encima, el cursor las arrastra
// con el mismo fluido que las figuras de la portada: su desvío y su velocidad se
// guardan de un fotograma a otro (transform feedback). Son las mismas esferas:
// plata en sombra, petróleo claro en la luz.

export const VERTEX = /* glsl */ `#version 300 es
  layout(location = 0) in vec4 aRoad;   // lado, altura, avance, tipo
  layout(location = 1) in vec3 aJitter; // desvío x, y, avance dentro del tramo
  layout(location = 2) in vec4 aRnd;
  layout(location = 3) in vec4 aState;  // desvío del cursor (xy) y su velocidad (zw)
  layout(location = 4) in float aStirred;
  uniform vec2 uRes;      // px CSS
  uniform float uDpr, uAspect, uHalf, uHeight, uTime, uTravel, uSpeed, uCurve;
  uniform float uIn, uOut, uLoose, uFade, uYears, uDt, uFlowRange;
  uniform vec2 uVanish;
  uniform vec2 uRulerA, uRulerB, uGlider, uTickDir;
  uniform vec2 uCotaA, uCotaB, uStopDir;
  uniform sampler2D uFluid;
  out vec4 tfState;
  out float tfStirred;
  out float vShade;
  out float vAlpha;
  out float vAccent;
  out float vMist;
  const float DEPTH = 42.0;
  const float FOCAL = 1.6;

  vec2 ndc(vec2 px) {
    return vec2(px.x / uRes.x * 2.0 - 1.0, 1.0 - px.y / uRes.y * 2.0);
  }
  float ease(float t) {
    t = clamp(t, 0.0, 1.0);
    return t * t * (3.0 - 2.0 * t);
  }

  void main() {
    float type = aRoad.w;
    float seed = fract(aRnd.x * 13.7 + aRnd.y * 7.1);
    // La regla se desenrolla de arriba abajo; la cota se traza de un extremo a otro.
    float toRoad = ease(uIn * 1.8 - (aRnd.x * 0.55 + seed * 0.25));
    float toCota = ease(uOut * 1.8 - (aRnd.x * 0.45 + seed * 0.35));

    // En la regla: la línea, el indicador del puesto y las marcas de los años.
    vec2 ruler;
    if (aRnd.w < 0.55) {
      ruler = mix(uRulerA, uRulerB, aRnd.x) + uTickDir * (aRnd.y - 0.5) * 1.2;
    } else if (aRnd.w < 0.82) {
      ruler = mix(uRulerA, uRulerB, mix(uGlider.x, uGlider.y, aRnd.x)) + uTickDir * (aRnd.y - 0.5) * 8.0;
    } else {
      ruler = mix(uRulerA, uRulerB, floor(aRnd.x * (uYears + 1.0)) / uYears) + uTickDir * aRnd.y * 11.0;
    }
    ruler += (vec2(aRnd.y, aRnd.z) - 0.5) * 30.0 * uLoose;

    // En la carretera, en perspectiva. Con velocidad, los tramos se estiran.
    float along = mod(aRoad.z + aJitter.z * (1.0 + uSpeed * 0.8) - uTravel, DEPTH);
    float z = 1.1 + along;
    vec2 world = vec2(aRoad.x * uHalf + aJitter.x + uCurve * along * along, aRoad.y + aJitter.y - uHeight);
    // La cámara se inclina en las curvas.
    float roll = uCurve * 9.0;
    vec2 seen = mat2(cos(roll), sin(roll), -sin(roll), cos(roll)) * (world * FOCAL / z);
    vec2 road = seen * vec2(1.0 / uAspect, 1.0) + uVanish;

    // En la cota: la línea y sus dos topes.
    float part = fract(aRnd.w * 7.31);
    vec2 cota = part < 0.86
      ? mix(uCotaA, uCotaB, aRnd.x) + uStopDir * (aRnd.y - 0.5) * 1.3
      : mix(uCotaA, uCotaB, step(0.5, aRnd.x)) + uStopDir * (aRnd.y - 0.5) * 22.0;

    // De un sitio a otro, abriéndose en arco.
    float angle = aRnd.z * 6.2832;
    vec2 arc = vec2(cos(angle), sin(angle)) * sqrt(aRnd.y) * vec2(0.45, 0.32);
    vec2 p = mix(ndc(ruler), road, toRoad) + arc * sin(toRoad * 3.14159);
    p = mix(p, ndc(cota), toCota) + arc * sin(toCota * 3.14159) * 0.6;

    // El cursor: igual que en la portada. El desvío va en unidades de alto.
    vec2 toNdc = vec2(1.0 / uAspect, 1.0);
    vec2 here = p + aState.xy * toNdc;
    vec2 uv = here * 0.5 + 0.5;
    vec2 flow = vec2(0.0);
    if (uv == clamp(uv, 0.0, 1.0)) flow = (textureLod(uFluid, uv, 0.0).rg * 255.0 - 128.0) / 127.0 * uFlowRange;
    flow.x *= uAspect;
    float strength = length(flow);
    flow *= min(1.0, 3.5 / max(strength, 1e-4));
    // Cada una a su ritmo: se deshace en polvo, no en una mancha.
    vec3 dust = fract(aRnd.zyx * vec3(91.7, 57.3, 31.9));
    float grip = 0.6 + 0.8 * dust.x;
    float stir = smoothstep(0.04, 0.7, strength);
    vec2 velocity = aState.zw;
    velocity += flow * 0.0017 * grip * uDt;
    velocity += (dust.yz - 0.5) * 0.0011 * stir * uDt;
    velocity += vec2(sin(here.y * 17.0 + uTime * 1.7 + aRnd.x * 6.0), cos(here.x * 13.0 - uTime * 1.3 + aRnd.y * 6.0)) * 0.0009 * stir * uDt;
    velocity *= pow(mix(0.9, 0.935, aStirred), uDt);
    vec2 offset = aState.xy + velocity * uDt;
    // Vuelven poco a poco; mientras el fluido es fuerte, ni lo intentan.
    float back = (0.03 + 0.07 * grip) * (1.0 - 0.93 * aStirred) * clamp(1.0 - strength * 0.75, 0.0, 1.0);
    offset *= pow(1.0 - back, uDt);
    float now = max(smoothstep(0.004, 0.014, length(velocity)), stir * min(1.0, 0.35 + 0.5 * grip));
    tfStirred = max(now, aStirred * pow(0.974, uDt));
    tfState = vec4(offset, velocity);
    vMist = tfStirred;
    gl_Position = vec4(p + offset * toNdc, 0.0, 1.0);

    float diameter = type < 0.5 ? 0.032 : type < 1.5 ? 0.025 : type < 2.5 ? 0.03 : type < 3.5 ? 0.018 : 0.014;
    float near = clamp(diameter * FOCAL / z * uRes.y * 0.5, 1.2, 14.0) * (0.6 + aRnd.z * 0.8);
    float thin = 1.4 + aRnd.z * 1.4;
    gl_PointSize = mix(mix(thin, near, toRoad), thin, toCota) * uDpr;

    // Los hitos, el polvo y el asfalto solo existen en la carretera; lo lejano se pierde.
    float inRoad = toRoad * (1.0 - toCota);
    float fog = (1.0 - smoothstep(DEPTH * 0.35, DEPTH * 0.95, along)) * smoothstep(0.0, 0.7, along);
    float only = type > 1.5 ? inRoad * (type > 3.5 ? 0.55 : 1.0) : 1.0;
    vAlpha = uFade * only * mix(1.0, fog, inRoad);
    vShade = 0.5 + 0.5 * aRnd.y;
    // En los extremos toman el petróleo de lo que sustituyen en la página.
    float glider = step(0.55, aRnd.w) * step(aRnd.w, 0.82);
    vAccent = glider * (1.0 - toRoad) + step(part, 0.86) * toCota;
  }
`;

export const FRAGMENT = /* glsl */ `#version 300 es
  precision mediump float;
  in float vShade;
  in float vAlpha;
  in float vAccent;
  in float vMist;
  out vec4 color;
  void main() {
    vec2 uv = gl_PointCoord * 2.0 - 1.0;
    float r2 = dot(uv, uv);
    if (r2 > 1.0 || vAlpha < 0.004) discard;
    vec3 n = vec3(uv.x, -uv.y, sqrt(1.0 - r2));
    float light = max(0.0, dot(normalize(vec3(-0.5, 0.75, 0.6)), n)) * vShade;
    vec3 aqua = vec3(0.624, 0.769, 0.776);
    vec3 rgb = mix(vec3(0.773, 0.788, 0.816) * 0.36, aqua, pow(light, 0.7));
    rgb = mix(rgb, vec3(0.0, 0.447, 0.478), vAccent);
    // Las revueltas se vuelven niebla: mismo color, más claras y translúcidas.
    float mist = clamp((vMist - 0.1) / 0.8, 0.0, 1.0);
    rgb = mix(rgb, aqua, mist * 0.65);
    float a = vAlpha * (1.0 - smoothstep(0.7, 1.0, r2)) * (1.0 - 0.45 * mist);
    color = vec4(rgb * a, a);
  }
`;
