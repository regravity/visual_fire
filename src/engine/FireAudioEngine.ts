export interface FireParamSnapshot {
  height: number;
  width: number;
  wind: number;
  turbulence: number;
  speed: number;
  intensity: number;
  embers: number;
  smoke: number;
  blueBase: number;
  warmth: number;
  impulseAmt: number;
  impulseX: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function norm(v: number, min: number, max: number): number {
  return clamp((v - min) / Math.max(0.0001, max - min), 0, 1);
}

export class FireAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private roarGain: GainNode | null = null;
  private roarFilter: BiquadFilterNode | null = null;
  private roarBand: BiquadFilterNode | null = null;

  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windPan: StereoPannerNode | null = null;

  private droneGain: GainNode | null = null;
  private droneFilter: BiquadFilterNode | null = null;
  private droneOsc1: OscillatorNode | null = null;
  private droneOsc2: OscillatorNode | null = null;
  private droneOsc3: OscillatorNode | null = null;
  private shimmerGain: GainNode | null = null;

  private crackleBus: GainNode | null = null;
  private whiteNoiseBuf: AudioBuffer | null = null;

  private started = false;
  private muted = false;
  private paused = false;
  private crackleAccum = 0;

  public isRunning(): boolean {
    return Boolean(this.ctx && this.ctx.state === 'running' && this.started);
  }

  public isMuted(): boolean {
    return this.muted;
  }

  private createNoiseBuffer(ctx: AudioContext, seconds: number, color: 'white' | 'pink' | 'brown'): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      let lastOut = 0;

      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        if (color === 'white') {
          data[i] = white;
        } else if (color === 'pink') {
          b0 = 0.99886 * b0 + white * 0.0555179;
          b1 = 0.99332 * b1 + white * 0.0750759;
          b2 = 0.96900 * b2 + white * 0.1538520;
          b3 = 0.86650 * b3 + white * 0.3104856;
          b4 = 0.55000 * b4 + white * 0.5329522;
          b5 = -0.7616 * b5 - white * 0.0168980;
          data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
          b6 = white * 0.115926;
        } else {
          lastOut = (lastOut + 0.028 * white) / 1.028;
          data[i] = lastOut * 3.1;
        }
      }
    }
    return buffer;
  }

  private initGraph(): void {
    if (this.ctx) return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    // Gentle soft-clipping / limiting compressor for warm analog headroom
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.knee.value = 18;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.008;
    compressor.release.value = 0.18;

    const master = ctx.createGain();
    master.gain.value = 0.0001;
    master.connect(compressor);
    compressor.connect(ctx.destination);
    this.masterGain = master;

    this.whiteNoiseBuf = this.createNoiseBuffer(ctx, 2.0, 'white');
    const pinkBuf = this.createNoiseBuffer(ctx, 5.0, 'pink');
    const brownBuf = this.createNoiseBuffer(ctx, 6.0, 'brown');

    // 1. Deep Hearth Flame Roar (Brown noise -> Lowpass + warm mid bandpass)
    const roarSrc = ctx.createBufferSource();
    roarSrc.buffer = brownBuf;
    roarSrc.loop = true;

    const roarFilter = ctx.createBiquadFilter();
    roarFilter.type = 'lowpass';
    roarFilter.frequency.value = 190;
    roarFilter.Q.value = 1.2;

    const roarBand = ctx.createBiquadFilter();
    roarBand.type = 'peaking';
    roarBand.frequency.value = 95;
    roarBand.Q.value = 1.1;
    roarBand.gain.value = 5.0;

    const roarGain = ctx.createGain();
    roarGain.gain.value = 0.36;

    roarSrc.connect(roarFilter);
    roarFilter.connect(roarBand);
    roarBand.connect(roarGain);
    roarGain.connect(master);
    roarSrc.start();

    this.roarFilter = roarFilter;
    this.roarBand = roarBand;
    this.roarGain = roarGain;

    // 2. Wind Draft & Rising Air Rush (Pink noise -> Bandpass -> Stereo Panner)
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = pinkBuf;
    windSrc.loop = true;

    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 380;
    windFilter.Q.value = 2.8;

    const windPan = ctx.createStereoPanner();
    windPan.pan.value = 0;

    const windGain = ctx.createGain();
    windGain.gain.value = 0.08;

    windSrc.connect(windFilter);
    windFilter.connect(windPan);
    windPan.connect(windGain);
    windGain.connect(master);
    windSrc.start();

    this.windFilter = windFilter;
    this.windPan = windPan;
    this.windGain = windGain;

    // 3. Crackle & Ember Spark Bus
    const crackleBus = ctx.createGain();
    crackleBus.gain.value = 0.62;
    crackleBus.connect(master);
    this.crackleBus = crackleBus;

    // 4. Subtle Warm Ambient Thermal Synth Resonance (soft fifth harmonics reacting to warmth & blueBase)
    const droneFilter = ctx.createBiquadFilter();
    droneFilter.type = 'lowpass';
    droneFilter.frequency.value = 260;
    droneFilter.Q.value = 0.9;

    const droneGain = ctx.createGain();
    droneGain.gain.value = 0.055;

    const osc1 = ctx.createOscillator();
    osc1.type = 'triangle';
    osc1.frequency.value = 73.42; // D2 warm fundamental

    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.value = 110.0; // A2 fifth

    const osc3 = ctx.createOscillator();
    osc3.type = 'sine';
    osc3.frequency.value = 220.0; // A3 ethereal blue-flame harmonic

    const shimmerGain = ctx.createGain();
    shimmerGain.gain.value = 0.16;

    osc1.connect(droneFilter);
    osc2.connect(droneFilter);
    osc3.connect(shimmerGain);
    shimmerGain.connect(droneFilter);
    droneFilter.connect(droneGain);
    droneGain.connect(master);

    osc1.start();
    osc2.start();
    osc3.start();

    this.droneFilter = droneFilter;
    this.droneGain = droneGain;
    this.droneOsc1 = osc1;
    this.droneOsc2 = osc2;
    this.droneOsc3 = osc3;
    this.shimmerGain = shimmerGain;

    this.started = true;
  }

  public async unlock(): Promise<boolean> {
    this.initGraph();
    if (!this.ctx || !this.masterGain) return false;
    if (this.ctx.state === 'suspended') {
      try {
        await this.ctx.resume();
      } catch {
        return false;
      }
    }
    this.syncMasterGain(1.1);
    return this.ctx.state === 'running';
  }

  private syncMasterGain(rampSeconds = 0.35): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const target = this.muted || this.paused ? 0.0001 : 0.85;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(target, now, Math.max(0.04, rampSeconds * 0.35));
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    this.syncMasterGain(0.3);
    return this.muted;
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
    this.syncMasterGain(0.35);
  }

  // Synthesize a single authentic wood crackle or ember spark snap
  private triggerCrackle(intensity: number, panHint?: number, isPop = false): void {
    if (!this.ctx || !this.crackleBus || !this.whiteNoiseBuf || this.ctx.state !== 'running') return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuf;
    const offset = Math.random() * Math.max(0.1, this.whiteNoiseBuf.duration - 0.1);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    if (isPop) {
      // Warm woody resin pop
      filter.frequency.value = 650 + Math.random() * 1150;
      filter.Q.value = 3.2 + Math.random() * 4.0;
    } else {
      // Crisp high ember spark snap
      filter.frequency.value = 2400 + Math.random() * 5200;
      filter.Q.value = 2.0 + Math.random() * 4.5;
    }

    const env = ctx.createGain();
    const dur = isPop ? 0.018 + Math.random() * 0.028 : 0.005 + Math.random() * 0.014;
    const peak = (isPop ? 0.24 : 0.16) * (0.45 + Math.random() * 0.85) * clamp(intensity, 0.35, 1.8);
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peak, now + 0.0015);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    const pan = ctx.createStereoPanner();
    pan.pan.value = clamp(
      panHint !== undefined ? panHint + (Math.random() - 0.5) * 0.35 : (Math.random() * 2 - 1) * 0.78,
      -0.92,
      0.92
    );

    src.connect(filter);
    filter.connect(env);
    env.connect(pan);
    pan.connect(this.crackleBus);

    src.start(now, offset, dur + 0.02);
    src.stop(now + dur + 0.03);
  }

  // Called on click: organic gust whoosh + sudden cluster of crackling sparks at click stereo position
  public triggerClickFlare(normX: number): void {
    if (!this.ctx || !this.crackleBus || !this.whiteNoiseBuf || this.ctx.state !== 'running') return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const panVal = clamp((normX - 0.5) * 1.4, -0.85, 0.85);

    // Warm flare gust whoosh
    const src = ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuf;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.6;
    filter.frequency.setValueAtTime(160, now);
    filter.frequency.exponentialRampToValueAtTime(640, now + 0.16);
    filter.frequency.exponentialRampToValueAtTime(180, now + 1.15);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.28, now + 0.12);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 1.25);

    const pan = ctx.createStereoPanner();
    pan.pan.value = panVal;

    src.connect(filter);
    filter.connect(env);
    env.connect(pan);
    pan.connect(this.crackleBus);
    src.start(now, Math.random() * 0.5, 1.3);
    src.stop(now + 1.32);

    // Burst of 5-7 crisp sparks scattered over 0.6s
    const count = 5 + Math.floor(Math.random() * 3);
    for (let i = 0; i < count; i++) {
      const delayMs = 25 + Math.random() * 520;
      window.setTimeout(() => {
        if (!this.paused && !this.muted) {
          this.triggerCrackle(1.25, panVal, i % 3 === 0);
        }
      }, delayMs);
    }
  }

  public update(p: FireParamSnapshot, dt: number): void {
    if (!this.ctx || this.ctx.state !== 'running' || this.paused || this.muted) return;
    const now = this.ctx.currentTime;

    const hN = norm(p.height, 0.6, 1.1);
    const wN = norm(p.width, 0.36, 0.88);
    const turbN = norm(p.turbulence, 0.58, 1.28);
    const spdN = norm(p.speed, 0.78, 1.38);
    const intN = norm(p.intensity, 0.84, 1.28);
    const embN = norm(p.embers, 0.9, 2.05);
    const smkN = norm(p.smoke, 0.14, 0.58);
    const blueN = norm(p.blueBase, 0.08, 0.54);
    const warmN = norm(p.warmth, -0.1, 0.14);

    // Organic real-time flame flicker LFO
    const flutter =
      Math.sin(now * (5.2 + spdN * 4.5)) * 0.5 +
      Math.sin(now * (11.7 + turbN * 6.0)) * 0.3 +
      Math.sin(now * 2.3) * 0.2;

    // 1. Flame Roar mapped to height, intensity, turbulence, and width
    if (this.roarFilter && this.roarGain && this.roarBand) {
      const roarCut = 115 + hN * 145 + intN * 85 + turbN * 55 + p.impulseAmt * 140 + flutter * (22 + turbN * 28);
      this.roarFilter.frequency.setTargetAtTime(clamp(roarCut, 70, 620), now, 0.08);
      this.roarBand.frequency.setTargetAtTime(75 + wN * 45 + hN * 25, now, 0.12);

      const roarVol = (0.24 + intN * 0.22 + hN * 0.14 + wN * 0.08 + p.impulseAmt * 0.18) * (0.9 + flutter * 0.12);
      this.roarGain.gain.setTargetAtTime(clamp(roarVol, 0.08, 0.72), now, 0.09);
    }

    // 2. Wind Draft mapped to wind direction/strength, smoke, and turbulence
    if (this.windFilter && this.windGain && this.windPan) {
      const windMag = clamp(Math.abs(p.wind) / 0.44, 0, 1);
      const windFreq = 240 + windMag * 560 + turbN * 160 + p.impulseAmt * 220 + flutter * 35;
      this.windFilter.frequency.setTargetAtTime(clamp(windFreq, 180, 1400), now, 0.12);
      this.windFilter.Q.setTargetAtTime(2.0 + windMag * 3.5, now, 0.15);
      this.windPan.pan.setTargetAtTime(clamp(p.wind * 1.65, -0.85, 0.85), now, 0.14);

      const windVol = 0.035 + windMag * 0.18 + smkN * 0.06 + p.impulseAmt * 0.09;
      this.windGain.gain.setTargetAtTime(clamp(windVol, 0.02, 0.34), now, 0.12);
    }

    // 3. Subtle Warm Thermal Synth Harmonics mapped to warmth, height, blueBase, and intensity
    if (this.droneFilter && this.droneGain && this.droneOsc1 && this.droneOsc2 && this.droneOsc3 && this.shimmerGain) {
      // Gentle micro-pitch breathing with warmth & wind
      const baseHz = 65.41 * (1.0 + warmN * 0.12 + hN * 0.04); // Warm C2..D2 range
      this.droneOsc1.frequency.setTargetAtTime(baseHz, now, 0.4);
      this.droneOsc2.frequency.setTargetAtTime(baseHz * 1.498 + p.wind * 1.2, now, 0.4);
      this.droneOsc3.frequency.setTargetAtTime(baseHz * 3.004 - p.wind * 1.8, now, 0.4);

      const droneCut = 175 + warmN * 190 + hN * 140 + blueN * 240 + p.impulseAmt * 180;
      this.droneFilter.frequency.setTargetAtTime(clamp(droneCut, 120, 950), now, 0.25);

      const droneVol = 0.038 + intN * 0.035 + wN * 0.022 + p.impulseAmt * 0.025;
      this.droneGain.gain.setTargetAtTime(clamp(droneVol, 0.02, 0.12), now, 0.25);

      // Blue oxygenated base flame brings in a delicate ethereal upper fifth shimmer
      this.shimmerGain.gain.setTargetAtTime(0.04 + blueN * 0.32, now, 0.25);
    }

    // 4. Stochastic Wood Crackles & Spark Snaps driven by embers, turbulence, and intensity
    const cracklesPerSec = 2.8 + embN * 8.5 + turbN * 2.8 + p.impulseAmt * 7.5;
    this.crackleAccum += Math.min(dt, 0.08) * cracklesPerSec;
    while (this.crackleAccum >= 1.0) {
      this.crackleAccum -= 1.0;
      if (Math.random() < 0.72) {
        const isPop = Math.random() < 0.22 + intN * 0.12;
        const windPanBias = clamp(p.wind * 0.9, -0.5, 0.5);
        this.triggerCrackle(0.65 + embN * 0.75 + intN * 0.3, windPanBias, isPop);
      }
    }
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.started = false;
  }
}
