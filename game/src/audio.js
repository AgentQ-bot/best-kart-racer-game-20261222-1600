// Tiny WebAudio synth for Bramble Bay Kart GP: engine hum, pickups, boosts,
// countdown beeps and a finish fanfare. No audio files, nothing to load.
// Everything is muted-safe: if the browser refuses an AudioContext the game
// simply plays silently.

export class SoundBank {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engineOsc = null;
    this.engineGain = null;
  }

  // Must be called from a user gesture at least once.
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
      // Engine: two detuned saws through a low-pass, pitch follows speed.
      this.engineOsc = this.ctx.createOscillator();
      this.engineOsc.type = 'sawtooth';
      this.engineOsc.frequency.value = 70;
      const sub = this.ctx.createOscillator();
      sub.type = 'square';
      sub.frequency.value = 35;
      const filt = this.ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.value = 620;
      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0;
      this.engineOsc.connect(filt);
      sub.connect(filt);
      filt.connect(this.engineGain);
      this.engineGain.connect(this.master);
      this.engineOsc.start();
      sub.start();
      this.engineSub = sub;
    } catch (e) {
      this.ctx = null;
    }
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.5;
  }

  engine(speedFrac, racing) {
    if (!this.ctx || !this.engineOsc) return;
    const t = this.ctx.currentTime;
    const f = 62 + Math.abs(speedFrac) * 190;
    this.engineOsc.frequency.setTargetAtTime(f, t, 0.06);
    this.engineSub.frequency.setTargetAtTime(f / 2, t, 0.06);
    this.engineGain.gain.setTargetAtTime(racing && !this.muted ? 0.045 : 0, t, 0.12);
  }

  tone(freq, dur, type = 'sine', vol = 0.16, slideTo = null, delay = 0) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t0 + dur);
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(vol, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  noise(dur, vol = 0.12, freq = 900) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.value = freq;
    const gain = this.ctx.createGain();
    gain.gain.value = vol;
    src.connect(filt); filt.connect(gain); gain.connect(this.master);
    src.start(t0);
  }

  beep(final) { this.tone(final ? 880 : 440, final ? 0.5 : 0.22, 'square', 0.12); }
  pickup() { this.tone(880, 0.12, 'sine', 0.14); this.tone(1318, 0.18, 'sine', 0.14, null, 0.07); }
  coin() { this.tone(1568, 0.1, 'triangle', 0.12); this.tone(2093, 0.16, 'triangle', 0.1, null, 0.05); }
  boost() { this.noise(0.55, 0.16, 1400); this.tone(220, 0.5, 'sawtooth', 0.05, 660); }
  slip() { this.tone(900, 0.45, 'sine', 0.14, 180); }
  bump() { this.noise(0.12, 0.14, 300); this.tone(110, 0.14, 'sine', 0.14, 60); }
  shield() { this.tone(520, 0.3, 'sine', 0.12, 780); }
  lap(final) {
    this.tone(659, 0.16, 'triangle', 0.15);
    this.tone(880, 0.16, 'triangle', 0.15, null, 0.13);
    if (final) this.tone(1175, 0.3, 'triangle', 0.16, null, 0.26);
  }
  fanfare() {
    [523, 659, 784, 1047, 784, 1047].forEach((f, i) =>
      this.tone(f, i === 5 ? 0.7 : 0.22, 'triangle', 0.16, null, i * 0.16));
  }
}
