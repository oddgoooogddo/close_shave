// Procedural WebAudio tactile sound engine (zero external audio files).
// Synthesizes hair-shave rasp, soapy bare glide, against-grain snag,
// razor-burn sizzle, comedic nick flinch + toilet-paper slap, rinse flick,
// silicone wobble squish, and level-clear chimes.

import { clamp } from './math.js';

export class TactileAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.noiseBuffer = null;
    this.lastBurnTime = 0;
    this.lastSquishTime = 0;
    this.lastGlideTime = 0;
    this.lastSnagTime = 0;
  }

  unlock() {
    if (this.muted) return;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this._buildNoiseBuffer();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  setMuted(m) {
    this.muted = m;
  }

  _buildNoiseBuffer() {
    const sr = this.ctx.sampleRate;
    const len = sr * 1.5;
    const buf = this.ctx.createBuffer(1, len, sr);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
  }

  _ready() {
    if (this.muted || !this.ctx || this.ctx.state !== 'running' || !this.noiseBuffer) {
      return false;
    }
    return true;
  }

  // Crisp ASMR hair-cutting rasp scaled by hair count, coarseness, and grain alignment
  playHairCut(count, coarseness, grainQuality) {
    if (!this._ready()) return;
    const now = this.ctx.currentTime;
    const intensity = clamp(Math.sqrt(count) * 0.14, 0.08, 0.42);

    // Filtered noise burst for razor-blade micro-rasp
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    // Fine fuzz = higher airy crispness; coarse curls = lower crunchier rasp
    const baseFreq = 4600 - coarseness * 2300 + (Math.random() - 0.5) * 450;
    filter.frequency.setValueAtTime(baseFreq, now);
    filter.Q.setValueAtTime(1.8 + coarseness * 1.6, now);

    const gain = this.ctx.createGain();
    const dur = 0.045 + coarseness * 0.03;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(intensity * (0.75 + 0.45 * coarseness), now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);

    src.start(now, Math.random() * 1.2, dur + 0.01);

    // Tiny crisp pluck-tick for coarse hairs snapping cleanly
    if (coarseness > 0.35 && Math.random() < 0.65) {
      const osc = this.ctx.createOscillator();
      const og = this.ctx.createGain();
      osc.type = 'triangle';
      const p0 = 1400 - coarseness * 550 + Math.random() * 400;
      osc.frequency.setValueAtTime(p0, now);
      osc.frequency.exponentialRampToValueAtTime(p0 * 0.45, now + 0.018);
      og.gain.setValueAtTime(intensity * 0.18 * (grainQuality < 0.2 ? 1.4 : 0.8), now);
      og.gain.exponentialRampToValueAtTime(0.0001, now + 0.02);
      osc.connect(og);
      og.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.022);
    }
  }

  // Silky soapy glide when passing over already smooth skin
  playSoapyGlide(speed) {
    if (!this._ready()) return;
    const now = this.ctx.currentTime;
    if (now - this.lastGlideTime < 0.075) return;
    this.lastGlideTime = now;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(3200, now);
    const gain = this.ctx.createGain();
    const amp = clamp(speed * 0.04, 0.01, 0.065);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(amp, now + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(now, Math.random() * 1.1, 0.08);
  }

  // Rubbery snag stutter when dragging against coarse curly grain
  playSnag(coarseness) {
    if (!this._ready()) return;
    const now = this.ctx.currentTime;
    if (now - this.lastSnagTime < 0.11) return;
    this.lastSnagTime = now;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(160 + coarseness * 70, now);
    osc.frequency.exponentialRampToValueAtTime(82, now + 0.085);

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(520, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.11 + coarseness * 0.06, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.095);

    osc.connect(lp);
    lp.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  // Sharp stinging "tssss!" hiss when causing razor burn
  playRazorBurn() {
    if (!this._ready()) return;
    const now = this.ctx.currentTime;
    if (now - this.lastBurnTime < 0.14) return;
    this.lastBurnTime = now;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(5800, now);
    bp.frequency.exponentialRampToValueAtTime(3400, now + 0.16);
    bp.Q.setValueAtTime(3.2, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.22, now + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.17);

    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(now, Math.random() * 1.0, 0.18);
  }

  // Comedic zero-blood nick: squishy outraged flinch + tiny "eep!" + papery tissue slap!
  playNickAndTissue() {
    if (!this._ready()) return;
    const now = this.ctx.currentTime;

    // 1. Outraged squishy boing-flinch
    const boing = this.ctx.createOscillator();
    const bg = this.ctx.createGain();
    boing.type = 'sine';
    boing.frequency.setValueAtTime(220, now);
    boing.frequency.exponentialRampToValueAtTime(420, now + 0.065);
    boing.frequency.exponentialRampToValueAtTime(145, now + 0.24);
    bg.gain.setValueAtTime(0.0001, now);
    bg.gain.linearRampToValueAtTime(0.24, now + 0.012);
    bg.gain.exponentialRampToValueAtTime(0.0001, now + 0.26);
    boing.connect(bg);
    bg.connect(this.ctx.destination);
    boing.start(now);
    boing.stop(now + 0.27);

    // 2. Crisp dry papery "thwip!" 75ms later as the tiny toilet paper square slaps on
    const tSlap = now + 0.075;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1950, tSlap);
    bp.Q.setValueAtTime(1.4, tSlap);
    const sg = this.ctx.createGain();
    sg.gain.setValueAtTime(0.0001, tSlap);
    sg.gain.linearRampToValueAtTime(0.28, tSlap + 0.006);
    sg.gain.exponentialRampToValueAtTime(0.0001, tSlap + 0.065);
    src.connect(bp);
    bp.connect(sg);
    sg.connect(this.ctx.destination);
    src.start(tSlap, Math.random() * 0.9, 0.08);
  }

  // Crisp mechanical snap when switching razor cartridge width (S / M / L)
  playBladeSwitch(sizeIdx) {
    if (!this._ready()) return;
    const now = this.ctx.currentTime;
    const pitch = [920, 720, 540][sizeIdx] || 720;

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(pitch, now);
    osc.frequency.exponentialRampToValueAtTime(pitch * 1.45, now + 0.032);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.14, now + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  // Tactile whipped shaving-foam spray + bubbly lather fizz
  playFoamSpray() {
    if (!this._ready()) return;
    const now = this.ctx.currentTime;

    // Creamy filtered aerosol mist sweep
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1400, now);
    bp.frequency.exponentialRampToValueAtTime(4200, now + 0.16);
    bp.frequency.exponentialRampToValueAtTime(2200, now + 0.34);
    bp.Q.setValueAtTime(1.1, now);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.22, now + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.36);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.ctx.destination);
    src.start(now, Math.random() * 0.8, 0.38);

    // 3 tiny cheerful bubbly pops
    for (let i = 0; i < 3; i++) {
      const t = now + 0.06 + i * 0.065;
      const osc = this.ctx.createOscillator();
      const og = this.ctx.createGain();
      osc.type = 'sine';
      const f0 = 420 + i * 190 + Math.random() * 140;
      osc.frequency.setValueAtTime(f0, t);
      osc.frequency.exponentialRampToValueAtTime(f0 * 1.9, t + 0.045);
      og.gain.setValueAtTime(0.0001, t);
      og.gain.linearRampToValueAtTime(0.075, t + 0.008);
      og.gain.exponentialRampToValueAtTime(0.0001, t + 0.055);
      osc.connect(og);
      og.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.06);
    }
  }

  // Brisk watery flick & hydration mist when rinsing a clogged razor
  playFlickRinse() {
    if (!this._ready()) return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(900, now);
    bp.frequency.exponentialRampToValueAtTime(3800, now + 0.11);
    bp.Q.setValueAtTime(2.6, now);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.25, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.ctx.destination);
    src.start(now, Math.random() * 1.0, 0.16);

    // Little bright water droplet pop
    const pop = this.ctx.createOscillator();
    const pg = this.ctx.createGain();
    pop.type = 'sine';
    pop.frequency.setValueAtTime(520, now + 0.045);
    pop.frequency.exponentialRampToValueAtTime(1180, now + 0.11);
    pg.gain.setValueAtTime(0.0001, now + 0.045);
    pg.gain.linearRampToValueAtTime(0.14, now + 0.055);
    pg.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
    pop.connect(pg);
    pg.connect(this.ctx.destination);
    pop.start(now + 0.045);
    pop.stop(now + 0.13);
  }

  // Subtle low silicone wobble thrum when spinning a jiggly blob fast
  playSquish(energy) {
    if (!this._ready()) return;
    const now = this.ctx.currentTime;
    if (now - this.lastSquishTime < 0.24 || energy < 0.45) return;
    this.lastSquishTime = now;

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    const base = 78 + clamp(energy * 26, 0, 65);
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 0.62, now + 0.18);
    const amp = clamp((energy - 0.45) * 0.09, 0.015, 0.12);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(amp, now + 0.025);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.2);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.21);
  }

  // Glossy celebratory chord when a form is cleanly shaved
  playLevelClear() {
    if (!this._ready()) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      const t = now + idx * 0.07;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.14, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.72);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.75);
    });
  }
}
