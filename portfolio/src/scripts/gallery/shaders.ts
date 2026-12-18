// Shaders de la galería de proyectos. Cada imagen es un plano dibujado en
// píxeles CSS exactamente encima de su caja en el DOM, y se deforma con el
// scroll (idea estudiada en orchestrated.nl):
// - estiramiento: el borde que va delante queda fijo y la cola se retrasa,
//   más por el centro que por las esquinas, como una tela elástica;
// - campana: al entrar por la franja inferior de la pantalla los lados se
//   abren, más cuanto más rápido es el scroll;
// - ondas: una onda sube por la imagen con el scroll y sombrea los pliegues.

export const galleryVertex = /* glsl */ `
uniform vec4 uRect;      // izquierda, arriba, ancho, alto (px CSS, y hacia abajo)
uniform vec2 uViewport;  // px CSS
uniform float uStretch;  // con signo: > 0 bajando
uniform float uActivity; // |velocidad| suavizada, 0..1
uniform float uPhase;    // avanza con la distancia recorrida
uniform float uTime;

varying vec2 vUv;
varying float vShade;

const float PI = 3.14159265;
const float BAND = 0.32;   // alto de la franja inferior donde se abre la campana

void main() {
  vUv = uv;
  float yTop = 1.0 - uv.y;
  float px = uRect.x + uv.x * uRect.z;
  float py = uRect.y + yTop * uRect.w;

  // Estiramiento elástico.
  float s = abs(uStretch);
  float dir = uStretch < 0.0 ? -1.0 : 1.0;
  float trail = uStretch < 0.0 ? 1.0 - yTop : yTop;
  py += dir * s * uRect.w * trail * (1.0 + 0.7 * sin(uv.x * PI));
  px += (0.5 - uv.x) * uRect.z * 0.18 * s * trail * trail;

  // Campana al entrar por abajo.
  float f = py / uViewport.y;
  float z = clamp((f - (1.0 - BAND)) / BAND, 0.0, 1.0);
  float zone = pow(z * z * (3.0 - 2.0 * z), 1.6);
  float organic = 1.0 + 0.12 * sin(f * 6.0 - uTime * 0.8 + (uv.x - 0.5) * 2.2);
  float flare = mix(0.05, 0.38, uActivity);
  px += (uv.x - 0.5) * uRect.z * flare * zone * organic;

  // Ondas que suben por la imagen.
  float strength = uActivity * zone;
  float arg = yTop * 1.6 * 2.0 * PI + uPhase;
  py += 0.045 * strength * uRect.w * sin(arg);
  px += 0.016 * strength * uRect.w * sin(arg * 0.7 + uv.x * PI);
  vShade = 0.22 * strength * cos(arg);

  gl_Position = vec4(px / uViewport.x * 2.0 - 1.0, 1.0 - py / uViewport.y * 2.0, 0.0, 1.0);
}
`;

export const galleryFragment = /* glsl */ `
uniform sampler2D uMap;
uniform vec2 uImageSize;
uniform vec4 uRect;
uniform float uHover;
uniform float uReveal;

varying vec2 vUv;
varying float vShade;

void main() {
  // object-fit: cover, con un poco de zoom al pasar el ratón.
  float rectAspect = uRect.z / uRect.w;
  float imageAspect = uImageSize.x / uImageSize.y;
  vec2 scale = rectAspect > imageAspect
    ? vec2(1.0, imageAspect / rectAspect)
    : vec2(rectAspect / imageAspect, 1.0);
  scale *= 1.0 - 0.06 * uHover;
  vec2 uv = (vUv - 0.5) * scale + 0.5;
  vec3 color = texture2D(uMap, uv).rgb;

  // En reposo en gris; el color vuelve al pasar el ratón.
  float gray = dot(color, vec3(0.2126, 0.7152, 0.0722));
  color = mix(vec3(gray), color, uHover);
  color *= 1.0 + vShade;

  // Entrada: se descubre de abajo arriba.
  if (vUv.y > uReveal * 1.02) discard;

  gl_FragColor = vec4(color, 1.0);
}
`;
