/**
 * Web Audio soundtrack + UI effects for Sound Wrapped.
 * Synthesizes warm ambient pads and subtle count-up/transition cues directly
 * in the browser without external audio files.
 */

const CHORD_DURATION = 4.6;
const CHORDS = [
  { voices: [146.83, 220.0, 277.18, 329.63, 369.99], bell: [659.25, 880.0] }, // Dmaj9
  { voices: [123.47, 185.0, 220.0, 277.18, 293.66], bell: [739.99, 987.77] }, // Bm9
  { voices: [98.0, 146.83, 185.0, 246.94, 293.66], bell: [587.33, 783.99] }, // Gmaj7
  { voices: [110.0, 164.81, 185.0, 246.94, 277.18], bell: [659.25, 830.61] }, // A6/9
] as const;

const INCREMENT_NOTES = [587.33, 659.25, 739.99, 880.0, 987.77] as const;

interface AmbientEngine {
  ctx: AudioContext;
  master: GainNode;
  sfxBus: GainNode;
  padBus: GainNode;
  lfo: OscillatorNode;
  noise: AudioBuffer | null;
  nextTime: number;
  chordIndex: number;
  timer: number;
  scheduled: boolean;
}

export class WrappedAudioController {
  private ambient: AmbientEngine | null = null;
  private enabled = false;
  private reduceMotion = false;
  private lastIncrementAt = 0;
  private unlockBound = false;

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
  }

  isRunning(): boolean {
    return Boolean(this.ambient && this.enabled);
  }

  start(): 'started' | 'unsupported' | 'failed' {
    if (typeof window === 'undefined') return 'unsupported';
    const win = window as Window & { webkitAudioContext?: typeof AudioContext };
    const AudioCtx = window.AudioContext ?? win.webkitAudioContext;
    if (!AudioCtx) return 'unsupported';

    this.enabled = true;

    if (this.ambient) {
      if (this.ambient.ctx.state === 'suspended') this.armAudioUnlock();
      this.tryResumeAmbient();
      return 'started';
    }

    let ctx: AudioContext;
    try {
      ctx = new AudioCtx();
    } catch {
      this.enabled = false;
      return 'failed';
    }

    const master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);

    const sfxBus = ctx.createGain();
    sfxBus.gain.value = 1.0;
    sfxBus.connect(master);

    const padBus = ctx.createGain();
    padBus.gain.value = 0.72;

    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 900;
    lowpass.Q.value = 0.5;

    const dry = ctx.createGain();
    dry.gain.value = 1;
    const wet = ctx.createGain();
    wet.gain.value = 0.28;
    const delay = ctx.createDelay(1.2);
    delay.delayTime.value = 0.46;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.34;

    padBus.connect(lowpass);
    lowpass.connect(dry);
    dry.connect(master);
    lowpass.connect(delay);
    delay.connect(feedback);
    feedback.connect(delay);
    delay.connect(wet);
    wet.connect(master);

    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.frequency.value = 0.06;
    lfoGain.gain.value = 170;
    lfo.connect(lfoGain);
    lfoGain.connect(lowpass.frequency);
    lfo.start();

    this.ambient = {
      ctx,
      master,
      sfxBus,
      padBus,
      lfo,
      noise: null,
      nextTime: 0,
      chordIndex: 0,
      timer: 0,
      scheduled: false,
    };

    const now = ctx.currentTime;
    master.gain.setValueAtTime(0, now);
    master.gain.linearRampToValueAtTime(0.42, now + 1.4);

    if (ctx.state === 'suspended') {
      this.armAudioUnlock();
    }
    this.tryResumeAmbient();
    return 'started';
  }

  stop(): void {
    this.enabled = false;
    this.disarmAudioUnlock();
    if (!this.ambient) return;

    const local = this.ambient;
    this.ambient = null;
    window.clearTimeout(local.timer);

    try {
      const now = local.ctx.currentTime;
      local.master.gain.cancelScheduledValues(now);
      local.master.gain.setValueAtTime(local.master.gain.value, now);
      local.master.gain.linearRampToValueAtTime(0.0001, now + 0.35);
    } catch {
      // Ignore cleanup errors from a closed context.
    }

    window.setTimeout(() => {
      try {
        local.lfo.stop();
      } catch {
        // Ignore.
      }
      try {
        void local.ctx.close();
      } catch {
        // Ignore.
      }
    }, 420);
  }

  handleVisibilityChange(hidden: boolean): void {
    if (!this.ambient) return;
    if (hidden) {
      window.clearTimeout(this.ambient.timer);
      this.ambient.ctx.suspend().catch(() => {});
    } else if (this.enabled) {
      this.ambient.ctx
        .resume()
        .then(() => {
          if (!this.ambient || !this.enabled) return;
          window.clearTimeout(this.ambient.timer);
          this.ambient.nextTime = this.ambient.ctx.currentTime + 0.1;
          this.scheduleNextChord();
        })
        .catch(() => {});
    }
  }

  playWhoosh(): void {
    if (!this.enabled || !this.ambient || this.ambient.ctx.state !== 'running' || this.reduceMotion) {
      return;
    }
    const { ctx, sfxBus } = this.ambient;
    const buffer = this.getNoiseBuffer();
    if (!buffer) return;

    const now = ctx.currentTime;
    const source = ctx.createBufferSource();
    source.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 0.9;
    filter.frequency.setValueAtTime(420, now);
    filter.frequency.exponentialRampToValueAtTime(1600, now + 0.16);
    filter.frequency.exponentialRampToValueAtTime(560, now + 0.36);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.055, now + 0.055);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(sfxBus);
    source.start(now);
    source.stop(now + 0.4);
  }

  playCountIncrement(progress: number): void {
    if (!this.enabled || !this.ambient || this.ambient.ctx.state !== 'running' || this.reduceMotion) {
      return;
    }
    const nowMs = performance.now();
    if (nowMs - this.lastIncrementAt < 45) return;
    this.lastIncrementAt = nowMs;

    const { ctx, sfxBus } = this.ambient;
    const start = ctx.currentTime + 0.005;
    const step = Math.min(
      INCREMENT_NOTES.length - 1,
      Math.floor(Math.max(0, Math.min(0.999, progress)) * INCREMENT_NOTES.length),
    );

    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(INCREMENT_NOTES[step], start);

    const gain = ctx.createGain();
    const peak = 0.055 + progress * 0.045;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(peak, start + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.062);

    osc.connect(gain);
    gain.connect(sfxBus);
    osc.start(start);
    osc.stop(start + 0.07);
  }

  playSparkle(): void {
    if (!this.enabled || !this.ambient || this.ambient.ctx.state !== 'running' || this.reduceMotion) {
      return;
    }
    const { ctx, sfxBus } = this.ambient;
    const now = ctx.currentTime + 0.01;
    [880, 1174.66, 1567.98].forEach((freq, index) => {
      const start = now + index * 0.055;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.038, start + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.42);

      osc.connect(gain);
      gain.connect(sfxBus);
      osc.start(start);
      osc.stop(start + 0.45);
    });
  }

  playFinale(): void {
    if (!this.enabled || !this.ambient || this.ambient.ctx.state !== 'running' || this.reduceMotion) {
      return;
    }
    const { ctx, sfxBus } = this.ambient;
    const now = ctx.currentTime + 0.02;
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, index) => {
      const start = now + index * 0.09;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.048, start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.9);

      osc.connect(gain);
      gain.connect(sfxBus);
      osc.start(start);
      osc.stop(start + 0.95);
    });
  }

  private getNoiseBuffer(): AudioBuffer | null {
    if (!this.ambient) return null;
    if (this.ambient.noise) return this.ambient.noise;
    const { ctx } = this.ambient;
    const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.45), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
    this.ambient.noise = buffer;
    return buffer;
  }

  private playChord(chord: (typeof CHORDS)[number], time: number): void {
    if (!this.ambient) return;
    const { ctx, padBus } = this.ambient;
    const attack = 0.95;
    const releaseStart = Math.max(attack + 0.6, CHORD_DURATION - 1.15);
    const stopAt = time + CHORD_DURATION + 0.35;

    chord.voices.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx === 0 ? 'sine' : 'triangle';
      osc.frequency.value = freq;
      osc.detune.value = idx % 2 === 0 ? -4 : 4;

      const gain = ctx.createGain();
      const level = idx === 0 ? 0.075 : Math.max(0.032, 0.052 - idx * 0.003);
      gain.gain.setValueAtTime(0.0001, time);
      gain.gain.linearRampToValueAtTime(level, time + attack);
      gain.gain.setValueAtTime(level, time + releaseStart);
      gain.gain.linearRampToValueAtTime(0.0001, stopAt);

      osc.connect(gain);
      gain.connect(padBus);
      osc.start(time);
      osc.stop(stopAt + 0.05);
    });

    chord.bell.forEach((freq, idx) => {
      const onset = time + 0.55 + idx * 1.55;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, onset);
      gain.gain.linearRampToValueAtTime(0.028, onset + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, onset + 2.2);

      osc.connect(gain);
      gain.connect(padBus);
      osc.start(onset);
      osc.stop(onset + 2.3);
    });
  }

  private scheduleNextChord = (): void => {
    if (!this.ambient || !this.enabled) return;
    const { ctx } = this.ambient;
    if (this.ambient.nextTime < ctx.currentTime + 0.05) {
      this.ambient.nextTime = ctx.currentTime + 0.08;
    }
    const chord = CHORDS[this.ambient.chordIndex % CHORDS.length];
    try {
      this.playChord(chord, this.ambient.nextTime);
    } catch {
      return;
    }
    this.ambient.chordIndex += 1;
    this.ambient.nextTime += CHORD_DURATION;
    const wait = Math.max(60, (this.ambient.nextTime - ctx.currentTime - 0.65) * 1000);
    this.ambient.timer = window.setTimeout(this.scheduleNextChord, wait);
  };

  private startPadSchedule(): void {
    if (!this.ambient || this.ambient.scheduled) return;
    this.ambient.scheduled = true;
    window.clearTimeout(this.ambient.timer);
    this.ambient.nextTime = this.ambient.ctx.currentTime + 0.1;
    this.scheduleNextChord();
  }

  private tryResumeAmbient(): void {
    if (!this.ambient) return;
    if (this.ambient.ctx.state === 'running') {
      this.startPadSchedule();
      return;
    }
    this.ambient.ctx
      .resume()
      .then(() => {
        if (!this.ambient || !this.enabled) return;
        this.startPadSchedule();
      })
      .catch(() => {});
  }

  private onUnlock = (): void => {
    this.disarmAudioUnlock();
    this.tryResumeAmbient();
  };

  private armAudioUnlock(): void {
    if (this.unlockBound || typeof document === 'undefined') return;
    this.unlockBound = true;
    document.addEventListener('pointerdown', this.onUnlock, true);
    document.addEventListener('keydown', this.onUnlock, true);
  }

  private disarmAudioUnlock(): void {
    if (!this.unlockBound || typeof document === 'undefined') return;
    this.unlockBound = false;
    document.removeEventListener('pointerdown', this.onUnlock, true);
    document.removeEventListener('keydown', this.onUnlock, true);
  }
}
