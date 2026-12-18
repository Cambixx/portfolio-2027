// Sonidos del portfolio, generados con Web Audio (sin archivos de audio).
// Cada sonido se puede programar en un AudioContext real o en uno offline (para
// medir niveles). Es un script clásico para que la prueba abra con doble clic.
(function () {
  const TAU = Math.PI * 2;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

  // Aleatorio con semilla: los sonidos salen iguales en cada carga.
  const seeded = (seed) => {
    let s = seed >>> 0;
    return () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  window.createSounds = function (ctx) {
    const sr = ctx.sampleRate;
    const random = seeded(7);

    // Salida: un compresor suave como red de seguridad.
    const out = ctx.createGain();
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.ratio.value = 6;
    limiter.attack.value = 0.004;
    limiter.release.value = 0.2;
    out.connect(limiter).connect(ctx.destination);

    const buffer = (seconds, fill, channels = 1) => {
      const b = ctx.createBuffer(channels, Math.floor(seconds * sr), sr);
      for (let c = 0; c < channels; c++) fill(b.getChannelData(c), c);
      return b;
    };
    const white = buffer(2, (d) => {
      for (let i = 0; i < d.length; i++) d[i] = random() * 2 - 1;
    });
    const pink = buffer(3, (d) => {
      let a = 0, b = 0, c = 0;
      for (let i = 0; i < d.length; i++) {
        const w = random() * 2 - 1;
        a = 0.99765 * a + w * 0.099046;
        b = 0.963 * b + w * 0.2965164;
        c = 0.57 * c + w * 1.0526913;
        d[i] = (a + b + c + w * 0.1848) * 0.16;
      }
    });
    // Arena: muchos granos diminutos.
    const sand = buffer(3, (d) => {
      for (let g = 0; g < 1500; g++) {
        const at = Math.floor(random() * d.length);
        const len = Math.floor((0.0008 + random() * 0.004) * sr);
        const amp = random() ** 2.2 * 0.6;
        let prev = 0;
        for (let i = 0; i < len; i++) {
          const w = random() * 2 - 1;
          d[(at + i) % d.length] += (w - prev) * amp * Math.exp((-5 * i) / len);
          prev = w;
        }
      }
    }, 2);
    // Cristales: toques de campana sueltos, en una escala pentatónica.
    const SCALE = [1174.7, 1318.5, 1568, 1760, 2093, 2349, 2637, 3136, 3520];
    const crystals = buffer(4, (d) => {
      for (let g = 0; g < 80; g++) {
        const at = Math.floor(random() * d.length);
        const f = SCALE[Math.floor(random() * SCALE.length)];
        const len = Math.floor((0.12 + random() * 0.35) * sr);
        const amp = 0.08 + random() * 0.2;
        for (let i = 0; i < len; i++) {
          const t = i / sr;
          const bell = Math.sin(TAU * f * t) + 0.35 * Math.sin(TAU * f * 2.76 * t) * Math.exp(-t * 20);
          d[(at + i) % d.length] += amp * Math.exp(-t * 14) * Math.min(1, t * 600) * bell;
        }
      }
    }, 2);

    // Reverberación corta, para dar sitio.
    const reverb = ctx.createConvolver();
    reverb.buffer = buffer(1.6, (d) => {
      for (let i = 0; i < d.length; i++) d[i] = (random() * 2 - 1) * (1 - i / d.length) ** 3.2;
    }, 2);
    const wet = ctx.createGain();
    wet.gain.value = 0.5;
    reverb.connect(wet).connect(out);

    const gain = (value, to = out) => {
      const g = ctx.createGain();
      g.gain.value = value;
      g.connect(to);
      return g;
    };
    const filter = (type, freq, q, to) => {
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      f.connect(to);
      return f;
    };
    const source = (buf, to, loop = true) => {
      const s = ctx.createBufferSource();
      s.buffer = buf;
      s.loop = loop;
      s.connect(to);
      return s;
    };
    const send = (node, amount) => node.connect(gain(amount, reverb));
    const envelope = (param, t, attack, peak, release) => {
      param.setValueAtTime(0.0001, t);
      param.linearRampToValueAtTime(peak, t + attack);
      param.exponentialRampToValueAtTime(0.0001, t + attack + release);
    };
    /** Nota corta de oscilador, con glissando opcional. */
    const tone = (t, { freq, peak, release, attack = 0.002, type = 'sine', glide, glideTime, verb = 0, to = out }) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(freq, t);
      if (glide) o.frequency.exponentialRampToValueAtTime(glide, t + glideTime);
      const g = gain(0, to);
      envelope(g.gain, t, attack, peak, release);
      o.connect(g);
      if (verb) send(g, verb);
      o.start(t);
      o.stop(t + attack + release + 0.05);
    };
    /** Golpe de ruido filtrado, con barrido opcional. */
    const burst = (t, { freq, peak, release, attack = 0.002, q = 1, type = 'bandpass', buf = white, sweep, sweepTime, verb = 0, to = out }) => {
      const g = gain(0, to);
      const f = filter(type, freq, q, g);
      if (sweep) {
        f.frequency.setValueAtTime(freq, t);
        f.frequency.exponentialRampToValueAtTime(sweep, t + sweepTime);
      }
      const s = source(buf, f);
      envelope(g.gain, t, attack, peak, release);
      if (verb) send(g, verb);
      s.start(t, random() * (buf.duration - 0.1));
      s.stop(t + attack + release + 0.05);
    };

    // ——— Cursor sobre las partículas (continuo, sigue la velocidad) ———
    function cursor(variant) {
      const pan = ctx.createStereoPanner();
      pan.connect(out);
      const level = gain(0, pan);
      const spec = {
        A: { buf: sand, type: 'lowpass', q: 0.5, peak: 1.35, freq: [1800, 9000], rate: [0.7, 1.35] },
        B: { buf: pink, type: 'bandpass', q: 0.9, peak: 0.75, freq: [260, 1700], rate: [0.9, 1.1] },
        C: { buf: crystals, type: 'highpass', q: 0.5, peak: 0.36, freq: [900, 900], rate: [0.8, 1.15] },
      }[variant];
      const f = filter(spec.type, spec.freq[0], spec.q, level);
      const s = source(spec.buf, f);
      if (variant === 'C') send(level, 0.6);
      s.start();
      const mix = ([a, b], k) => a + (b - a) * k;
      let last = 0;
      return {
        move(speed, x = 0, t = ctx.currentTime) {
          const k = clamp(speed, 0, 1);
          // Sube deprisa y se apaga despacio, como las partículas al volver.
          level.gain.setTargetAtTime(spec.peak * k ** 1.3, t, k > last ? 0.03 : 0.22);
          f.frequency.setTargetAtTime(mix(spec.freq, k), t, 0.08);
          s.playbackRate.setTargetAtTime(mix(spec.rate, k), t, 0.1);
          pan.pan.setTargetAtTime(clamp(x, -1, 1) * 0.7, t, 0.1);
          last = k;
        },
        stop() {
          level.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
          s.stop(ctx.currentTime + 0.4);
        },
      };
    }

    // ——— Cambio de figura (dura lo que el morph: ~1,4 s) ———
    function morph(variant, t = ctx.currentTime + 0.02) {
      if (variant === 'A') {
        const g = gain(0);
        const f = filter('bandpass', 260, 0.8, g);
        const s = source(pink, f);
        f.frequency.setValueAtTime(260, t);
        f.frequency.exponentialRampToValueAtTime(1900, t + 0.6);
        f.frequency.exponentialRampToValueAtTime(420, t + 1.5);
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(0.65, t + 0.55);
        g.gain.linearRampToValueAtTime(0, t + 1.55);
        send(g, 0.6);
        s.start(t);
        s.stop(t + 1.7);
      } else if (variant === 'B') {
        const g = gain(0);
        const f = filter('lowpass', 1500, 0.4, g);
        const s = source(sand, f);
        s.playbackRate.setValueAtTime(0.5, t);
        s.playbackRate.linearRampToValueAtTime(1.4, t + 0.5);
        s.playbackRate.linearRampToValueAtTime(0.7, t + 1.3);
        f.frequency.setValueAtTime(1500, t);
        f.frequency.exponentialRampToValueAtTime(8000, t + 0.5);
        f.frequency.exponentialRampToValueAtTime(1800, t + 1.4);
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(1.2, t + 0.35);
        g.gain.linearRampToValueAtTime(0.55, t + 0.95);
        g.gain.linearRampToValueAtTime(0, t + 1.45);
        send(g, 0.35);
        s.start(t);
        s.stop(t + 1.6);
        tone(t + 1.18, { freq: 150, glide: 70, glideTime: 0.12, peak: 0.18, attack: 0.008, release: 0.22 });
      } else {
        [293.66, 440, 554.37, 659.25].forEach((freq, i) => {
          tone(t + i * 0.09, { freq, peak: 0.07, attack: 0.35, release: 1.1, verb: 0.8 });
          tone(t + i * 0.09, { freq: freq * 1.003, type: 'triangle', peak: 0.025, attack: 0.4, release: 0.9 });
        });
        burst(t, { buf: pink, freq: 500, sweep: 1600, sweepTime: 0.8, peak: 0.14, attack: 0.5, release: 0.8 });
      }
    }

    // ——— Entrada al túnel (sigue el scroll) ———
    function tunnel(variant) {
      const level = gain(0);
      const running = [];
      let peak, update;
      if (variant === 'A') {
        const f = filter('lowpass', 220, 0.9, level);
        running.push(source(pink, f));
        const gust = ctx.createOscillator(); // ráfagas
        gust.frequency.value = 0.7;
        const depth = ctx.createGain();
        depth.gain.value = 140;
        gust.connect(depth).connect(f.frequency);
        running.push(gust);
        peak = 0.3;
        update = (p, t) => f.frequency.setTargetAtTime(220 + 2600 * p * p, t, 0.1);
      } else {
        const f = filter('lowpass', 110, 5, level);
        const low = [55, 82.6, 110.4].map((freq) => {
          const o = ctx.createOscillator();
          o.type = 'sawtooth';
          o.frequency.value = freq;
          o.connect(gain(0.3, f));
          return o;
        });
        const air = filter('bandpass', 700, 1.4, level);
        running.push(...low, source(pink, air));
        peak = 0.25;
        update = (p, t) => {
          f.frequency.setTargetAtTime(110 + 900 * p, t, 0.12);
          air.frequency.setTargetAtTime(700 + 3000 * p, t, 0.12);
          for (const o of low) o.detune.setTargetAtTime(p * 500, t, 0.15);
        };
      }
      send(level, 0.4);
      for (const node of running) node.start();
      return {
        set(progress, speed, t = ctx.currentTime) {
          const p = clamp(progress, 0, 1);
          // Suena en mitad del recorrido y sobre todo mientras te mueves.
          const bell = Math.sin(Math.PI * p) ** 0.8;
          level.gain.setTargetAtTime(peak * bell * (0.3 + 0.7 * clamp(speed, 0, 1)), t, 0.12);
          update(p, t);
        },
        stop() {
          level.gain.setTargetAtTime(0, ctx.currentTime, 0.06);
          for (const node of running) node.stop(ctx.currentTime + 0.5);
        },
      };
    }

    // ——— Notas a mano: un trazo de ruido por cada trazo del boli ———
    function pencil(variant, t = ctx.currentTime + 0.02, strokes = 20) {
      const marker = variant === 'B';
      let at = t;
      const stroke = (duration, level) => {
        const g = gain(0);
        const f = filter('bandpass', marker ? 2400 : 4800, marker ? 2.5 : 0.7, g);
        const hp = filter('highpass', marker ? 1200 : 2200, 0.5, f);
        const s = source(marker ? pink : white, hp);
        // Presión irregular a lo largo del trazo.
        const curve = new Float32Array(24);
        for (let i = 0; i < 23; i++) {
          curve[i] = level * Math.sin((Math.PI * (i + 0.5)) / 24) ** 0.5 * (marker ? 0.85 + 0.15 * random() : 0.35 + 0.65 * random());
        }
        g.gain.setValueCurveAtTime(curve, at, duration);
        s.start(at, random());
        s.stop(at + duration + 0.01);
        at += duration;
      };
      const base = marker ? 0.6 : 0.2;
      for (let i = 0; i < strokes; i++) {
        stroke(0.04 + random() * 0.09, base * (0.6 + 0.5 * random()));
        at += 0.012 + random() * 0.03 + (random() < 0.15 ? 0.12 : 0);
      }
      at += 0.15; // la flecha
      stroke(0.5, base);
      at += 0.04;
      stroke(0.13, base);
      return at - t;
    }

    // ——— Baloncesto ———
    function hit(t, level, to = out) {
      tone(t, { freq: 165, glide: 72, glideTime: 0.09, peak: 0.5 * level, release: 0.2, verb: 0.25, to });
      tone(t, { freq: 540, glide: 460, glideTime: 0.05, peak: 0.08 * level, release: 0.07, to });
      burst(t, { freq: 1300, q: 0.8, peak: 0.25 * level, release: 0.035, verb: 0.2, to });
    }
    function bounce(variant, t = ctx.currentTime + 0.02) {
      const plan = variant === 'A'
        ? [[0, 0.8], [0.52, 0.75], [1.04, 0.85], [1.56, 1]]
        : [[0, 1], [0.62, 0.7], [1.1, 0.48], [1.46, 0.32], [1.72, 0.2], [1.9, 0.12]];
      for (const [delay, level] of plan) hit(t + delay, level);
    }
    const net = (t, level = 1) =>
      burst(t, { freq: 6500, sweep: 1700, sweepTime: 0.28, q: 0.9, peak: 0.75 * level, attack: 0.03, release: 0.3, verb: 0.3 });
    const rim = (t, level = 1) => {
      for (const [freq, a] of [[415, 0.5], [1130, 0.35], [1870, 0.22], [2710, 0.12]]) {
        tone(t, { freq, peak: 0.24 * a * level, release: 0.45 * a + 0.08, verb: 0.3 });
      }
      burst(t, { freq: 2600, q: 1.2, peak: 0.2 * level, release: 0.04 });
    };
    function hoop(variant, t = ctx.currentTime + 0.02) {
      if (variant === 'A') return net(t);
      if (variant === 'B') {
        rim(t, 0.8);
        net(t + 0.11);
        return;
      }
      // Mate: golpe seco, el aro vibrando, la red y el balón cayendo.
      tone(t, { freq: 120, glide: 50, glideTime: 0.15, peak: 0.55, release: 0.35, verb: 0.3 });
      rim(t, 1.2);
      rim(t + 0.09, 0.5);
      rim(t + 0.17, 0.3);
      net(t + 0.07, 0.8);
      hit(t + 0.65, 0.7);
      hit(t + 1.15, 0.45);
    }

    // ——— Salsa: clave de son 3-2 a 180 ppm, 8 s ———
    function salsa(variant, t = ctx.currentTime + 0.05) {
      const bus = gain(1);
      send(bus, 0.25);
      const step = 60 / 180 / 2; // corchea
      const cycles = 3;
      for (let c = 0; c < cycles; c++) {
        const start = t + c * 16 * step;
        for (const s of [0, 3, 6, 10, 12]) {
          tone(start + s * step, { freq: 2500, peak: 0.34, release: 0.07, to: bus });
          tone(start + s * step, { freq: 3750, peak: 0.07, release: 0.035, to: bus });
        }
        for (let bar = 0; bar < 2 && variant !== 'A'; bar++) {
          const at = start + bar * 8 * step;
          // Conga (tumbao): un golpe seco y dos abiertos.
          burst(at + 2 * step, { freq: 950, q: 3, peak: 0.55, release: 0.05, to: bus });
          for (const s of [6, 7]) tone(at + s * step, { freq: 205, glide: 172, glideTime: 0.1, peak: 0.29, release: 0.2, to: bus });
          for (const s of [0, 4]) burst(at + s * step, { freq: 500, q: 2, peak: 0.09, release: 0.04, to: bus });
          if (variant === 'C') {
            for (const s of [0, 2, 4, 6]) {
              const accent = s % 4 === 0 ? 0.11 : 0.065;
              tone(at + s * step, { freq: 562, type: 'square', peak: accent * 0.6, release: 0.13, to: bus });
              tone(at + s * step, { freq: 845, type: 'square', peak: accent * 0.4, release: 0.09, to: bus });
            }
          }
        }
      }
      return {
        duration: cycles * 16 * step,
        stop: () => bus.gain.setTargetAtTime(0, ctx.currentTime, 0.03),
      };
    }

    return { out, cursor, morph, tunnel, pencil, bounce, hoop, salsa };
  };
})();
