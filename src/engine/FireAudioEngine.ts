export interface FireParamSnapshot {
  height: number;
  width: number;
  wind: number;
  gust: number;
  turbulence: number;
  vortex: number;
  licking: number;
  speed: number;
  intensity: number;
  flicker: number;
  coalGlow: number;
  embers: number;
  emberSize: number;
  swirl: number;
  smoke: number;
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

  // Layer 1: Deep hearth flame roar
  private roarGain: GainNode | null = null;
  private roarFilter: BiquadFilterNode | null = null;
  private roarBand: BiquadFilterNode | null = null;

  // Layer 2: Organic flame-tongue lapping / "fwoosh-flup" turbulence
  private lapGain: GainNode | null = null;
  private lapFilter: BiquadFilterNode | null = null;
  private lapPan: StereoPannerNode | null = null;

  // Layer 3: Night wind draft & updraft rush
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windPan: StereoPannerNode | null = null;

  // Layer 4: Heated wood sap hiss & glowing coal sizzle
  private hissGain: GainNode | null = null;
  private hissFilter: BiquadFilterNode | null = null;

  // Layer 5: 3-tier crackles, resin pops & wood fiber splits
  private crackleBus: GainNode | null = null;
  private whiteNoiseBuf: AudioBuffer | null = null;

  private started = false;
  private muted = false;
  private paused = false;
  private crackleAccum = 0;
  private lapPhase = Math.random() * 100;
  private lapTarget = 0.5;
  private lapEnv = 0.5;
  private lapTimer = 0;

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
          lastOut = (lastOut + 0.025 * white) / 1.025;
          data[i] = lastOut * 3.2;
        }
      }
    }
    return buffer;
  }

  private createSoftClipCurve(): Float32Array<ArrayBuffer> {
    const samples = 2048;
    const curve = new Float32Array(new ArrayBuffer(samples * 4));
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      curve[i] = Math.tanh(x * 1.45);
    }
    return curve;
  }

  private initGraph(): void {
    if (this.ctx) return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    // Warm microphone-like dynamic saturation + gentle limiting
    const saturator = ctx.createWaveShaper();
    saturator.curve = this.createSoftClipCurve();
    saturator.oversample = '2x';

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -13;
    compressor.knee.value = 16;
    compressor.ratio.value = 3.5;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.14;

    const master = ctx.createGain();
    master.gain.value = 0.0001;
    master.connect(saturator);
    saturator.connect(compressor);
    compressor.connect(ctx.destination);
    this.masterGain = master;

    this.whiteNoiseBuf = this.createNoiseBuffer(ctx, 2.5, 'white');
    const pinkBuf = this.createNoiseBuffer(ctx, 5.5, 'pink');
    const brownBuf = this.createNoiseBuffer(ctx, 7.0, 'brown');

    // 1. Deep Hearth Flame Roar (low sub-rumble of buoyant combustion)
    const roarSrc = ctx.createBufferSource();
    roarSrc.buffer = brownBuf;
    roarSrc.loop = true;

    const roarHP = ctx.createBiquadFilter();
    roarHP.type = 'highpass';
    roarHP.frequency.value = 32;

    const roarFilter = ctx.createBiquadFilter();
    roarFilter.type = 'lowpass';
    roarFilter.frequency.value = 155;
    roarFilter.Q.value = 0.9;

    const roarBand = ctx.createBiquadFilter();
    roarBand.type = 'peaking';
    roarBand.frequency.value = 88;
    roarBand.Q.value = 1.0;
    roarBand.gain.value = 4.5;

    const roarGain = ctx.createGain();
    roarGain.gain.value = 0.34;

    roarSrc.connect(roarHP);
    roarHP.connect(roarFilter);
    roarFilter.connect(roarBand);
    roarBand.connect(roarGain);
    roarGain.connect(master);
    roarSrc.start();

    this.roarFilter = roarFilter;
    this.roarBand = roarBand;
    this.roarGain = roarGain;

    // 2. Flame-Tongue Lapping / "Fwoosh-Flup" Layer (mid-low turbulent air flutter)
    const lapSrc = ctx.createBufferSource();
    lapSrc.buffer = brownBuf;
    lapSrc.loop = true;
    lapSrc.playbackRate.value = 1.18;

    const lapFilter = ctx.createBiquadFilter();
    lapFilter.type = 'bandpass';
    lapFilter.frequency.value = 210;
    lapFilter.Q.value = 1.6;

    const lapPan = ctx.createStereoPanner();
    lapPan.pan.value = 0;

    const lapGain = ctx.createGain();
    lapGain.gain.value = 0.16;

    lapSrc.connect(lapFilter);
    lapFilter.connect(lapPan);
    lapPan.connect(lapGain);
    lapGain.connect(master);
    lapSrc.start(0, 1.7);

    this.lapFilter = lapFilter;
    this.lapPan = lapPan;
    this.lapGain = lapGain;

    // 3. Night Wind Draft & Rising Air Rush (stereo-panned pink noise)
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = pinkBuf;
    windSrc.loop = true;

    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 360;
    windFilter.Q.value = 2.4;

    const windPan = ctx.createStereoPanner();
    windPan.pan.value = 0;

    const windGain = ctx.createGain();
    windGain.gain.value = 0.06;

    windSrc.connect(windFilter);
    windFilter.connect(windPan);
    windPan.connect(windGain);
    windGain.connect(master);
    windSrc.start();

    this.windFilter = windFilter;
    this.windPan = windPan;
    this.windGain = windGain;

    // 4. Heated Wood Sap Hiss & Glowing Coal Sizzle
    const hissSrc = ctx.createBufferSource();
    hissSrc.buffer = pinkBuf;
    hissSrc.loop = true;

    const hissFilter = ctx.createBiquadFilter();
    hissFilter.type = 'bandpass';
    hissFilter.frequency.value = 4600;
    hissFilter.Q.value = 1.8;

    const hissGain = ctx.createGain();
    hissGain.gain.value = 0.022;

    hissSrc.connect(hissFilter);
    hissFilter.connect(hissGain);
    hissGain.connect(master);
    hissSrc.start(0, 2.1);

    this.hissFilter = hissFilter;
    this.hissGain = hissGain;

    // 5. 3-Tier Crackle, Resin Pop & Deep Wood Split Bus
    const crackleBus = ctx.createGain();
    crackleBus.gain.value = 0.78;
    crackleBus.connect(master);
    this.crackleBus = crackleBus;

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
    this.syncMasterGain(0.9);
    return this.ctx.state === 'running';
  }

  private syncMasterGain(rampSeconds = 0.35): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const target = this.muted || this.paused ? 0.0001 : 0.90;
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

  // Synthesize authentic 3-tier campfire wood crackles:
  // 'micro': crisp bark/ember tick (2-7ms, 3.5-9.5kHz)
  // 'pop':   sap/resin burst (10-24ms, 900-2400Hz + sharp transient)
  // 'split': deep charred wood fiber crack (24-52ms, 260-680Hz)
  private triggerCrackle(
    intensity: number,
    panHint: number | undefined,
    kind: 'micro' | 'pop' | 'split',
    delaySec = 0
  ): void {
    if (!this.ctx || !this.crackleBus || !this.whiteNoiseBuf || this.ctx.state !== 'running') return;
    const ctx = this.ctx;
    const start = ctx.currentTime + delaySec;

    const src = ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuf;
    const offset = Math.random() * Math.max(0.1, this.whiteNoiseBuf.duration - 0.12);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';

    let dur: number;
    let peak: number;

    if (kind === 'split') {
      filter.frequency.value = 260 + Math.random() * 440;
      filter.Q.value = 2.6 + Math.random() * 2.8;
      dur = 0.024 + Math.random() * 0.030;
      peak = 0.34 * (0.55 + Math.random() * 0.7) * clamp(intensity, 0.4, 1.7);
    } else if (kind === 'pop') {
      filter.frequency.value = 900 + Math.random() * 1550;
      filter.Q.value = 2.8 + Math.random() * 3.8;
      dur = 0.011 + Math.random() * 0.015;
      peak = 0.28 * (0.45 + Math.random() * 0.85) * clamp(intensity, 0.4, 1.7);
    } else {
      filter.frequency.value = 3400 + Math.random() * 6000;
      filter.Q.value = 1.6 + Math.random() * 3.8;
      dur = 0.0025 + Math.random() * 0.0065;
      peak = 0.19 * (0.35 + Math.random() * 0.9) * clamp(intensity, 0.35, 1.8);
    }

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(peak, start + 0.0009);
    env.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    const pan = ctx.createStereoPanner();
    pan.pan.value = clamp(
      panHint !== undefined ? panHint + (Math.random() - 0.5) * 0.38 : (Math.random() * 2 - 1) * 0.72,
      -0.90,
      0.90
    );

    src.connect(filter);
    filter.connect(env);
    env.connect(pan);
    pan.connect(this.crackleBus);

    src.start(start, offset, dur + 0.02);
    src.stop(start + dur + 0.03);

    // Real burning wood frequently produces tight micro-doublets (8-28ms apart)
    if (delaySec === 0 && kind === 'micro' && Math.random() < 0.32) {
      this.triggerCrackle(intensity * 0.72, pan.pan.value, 'micro', 0.008 + Math.random() * 0.022);
    } else if (delaySec === 0 && kind === 'split' && Math.random() < 0.45) {
      this.triggerCrackle(intensity * 0.8, pan.pan.value, 'pop', 0.012 + Math.random() * 0.025);
    }
  }

  // Called on click: organic gust whoosh + sudden cluster of crackling sparks at click stereo position
  public triggerClickFlare(normX: number): void {
    if (!this.ctx || !this.crackleBus || !this.whiteNoiseBuf || this.ctx.state !== 'running') return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const panVal = clamp((normX - 0.5) * 1.4, -0.85, 0.85);

    const src = ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuf;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.4;
    filter.frequency.setValueAtTime(140, now);
    filter.frequency.exponentialRampToValueAtTime(520, now + 0.14);
    filter.frequency.exponentialRampToValueAtTime(150, now + 1.05);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.24, now + 0.10);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 1.15);

    const pan = ctx.createStereoPanner();
    pan.pan.value = panVal;

    src.connect(filter);
    filter.connect(env);
    env.connect(pan);
    pan.connect(this.crackleBus);
    src.start(now, Math.random() * 0.5, 1.2);
    src.stop(now + 1.22);

    const count = 6 + Math.floor(Math.random() * 4);
    for (let i = 0; i < count; i++) {
      const delaySec = 0.02 + Math.random() * 0.48;
      const kind = i === 0 ? 'pop' : Math.random() < 0.25 ? 'pop' : 'micro';
      this.triggerCrackle(1.25, panVal, kind, delaySec);
    }
  }

  // Subtle physical audio cue when adjusting campfire via arrow keys
  public triggerArrowCue(dir: 'up' | 'down' | 'left' | 'right'): void {
    if (!this.ctx || this.ctx.state !== 'running' || this.paused || this.muted) return;
    if (dir === 'up') {
      this.triggerCrackle(1.15, (Math.random() - 0.5) * 0.4, 'pop', 0.01);
      this.triggerCrackle(0.95, (Math.random() - 0.5) * 0.5, 'micro', 0.045);
    } else if (dir === 'left' || dir === 'right') {
      const pan = dir === 'left' ? -0.55 : 0.55;
      this.triggerCrackle(0.85, pan, 'micro', 0.015);
    }
  }

  public update(p: FireParamSnapshot, dt: number): void {
    if (!this.ctx || this.ctx.state !== 'running' || this.paused || this.muted) return;
    const now = this.ctx.currentTime;
    const safeDt = Math.min(dt, 0.08);

    const hN = norm(p.height, 0.55, 1.18);
    const wN = norm(p.width, 0.36, 0.88);
    const gustN = clamp(p.gust, 0, 1);
    const turbN = norm(p.turbulence, 0.50, 1.45);
    const vorN = norm(p.vortex, 0.35, 1.35);
    const lickN = norm(p.licking, 0.35, 1.40);
    const spdN = norm(p.speed, 0.72, 1.48);
    const intN = norm(p.intensity, 0.78, 1.35);
    const flickN = norm(p.flicker, 0.35, 1.35);
    const coalN = norm(p.coalGlow, 0.50, 1.45);
    const embN = norm(p.embers, 0.75, 2.20);
    const smkN = norm(p.smoke, 0.12, 0.62);

    // Irregular stochastic flame-lapping envelope (avoids robotic sine LFOs)
    this.lapPhase += safeDt * (3.2 + spdN * 3.8);
    this.lapTimer -= safeDt;
    if (this.lapTimer <= 0) {
      this.lapTarget = 0.25 + Math.random() * 0.75;
      this.lapTimer = 0.06 + Math.random() * (0.20 - flickN * 0.08);
    }
    this.lapEnv += (this.lapTarget - this.lapEnv) * (1.0 - Math.exp(-(9.0 + flickN * 7.0) * safeDt));

    const flutter =
      Math.sin(this.lapPhase * 1.7) * 0.42 +
      Math.sin(this.lapPhase * 3.9 + 1.3) * 0.33 +
      (this.lapEnv - 0.5) * 0.85;

    // 1. Deep Hearth Roar
    if (this.roarFilter && this.roarGain && this.roarBand) {
      const roarCut =
        92 + hN * 115 + intN * 78 + turbN * 48 + gustN * 35 + p.impulseAmt * 130 + flutter * (24 + flickN * 26);
      this.roarFilter.frequency.setTargetAtTime(clamp(roarCut, 60, 480), now, 0.07);
      this.roarBand.frequency.setTargetAtTime(72 + wN * 40 + hN * 24, now, 0.12);

      const roarVol =
        (0.22 + intN * 0.24 + hN * 0.15 + wN * 0.09 + p.impulseAmt * 0.16) * (0.86 + this.lapEnv * 0.28);
      this.roarGain.gain.setTargetAtTime(clamp(roarVol, 0.07, 0.72), now, 0.08);
    }

    // 2. Flame-Tongue Lapping / "Fwoosh-Flup" Air Turbulence
    if (this.lapFilter && this.lapGain && this.lapPan) {
      const lapFreq = 145 + vorN * 110 + lickN * 85 + turbN * 75 + this.lapEnv * 115 + p.impulseAmt * 140;
      this.lapFilter.frequency.setTargetAtTime(clamp(lapFreq, 110, 560), now, 0.06);
      this.lapFilter.Q.setTargetAtTime(1.2 + vorN * 1.1, now, 0.12);
      this.lapPan.pan.setTargetAtTime(clamp(p.wind * 0.85 + Math.sin(this.lapPhase * 0.9) * 0.22, -0.75, 0.75), now, 0.10);

      const lapVol = (0.06 + turbN * 0.12 + lickN * 0.08 + intN * 0.09 + p.impulseAmt * 0.12) * (0.45 + this.lapEnv * 0.95);
      this.lapGain.gain.setTargetAtTime(clamp(lapVol, 0.02, 0.42), now, 0.06);
    }

    // 3. Night Wind Draft & Gusts
    if (this.windFilter && this.windGain && this.windPan) {
      const gustOsc = 0.5 + 0.5 * Math.sin(now * 0.75 + 1.1) * Math.sin(now * 1.85);
      const windMag = clamp(Math.abs(p.wind) / 0.50 + gustN * gustOsc * 0.45, 0, 1.25);
      const windFreq = 220 + windMag * 520 + turbN * 140 + p.impulseAmt * 180 + flutter * 30;
      this.windFilter.frequency.setTargetAtTime(clamp(windFreq, 160, 1250), now, 0.12);
      this.windFilter.Q.setTargetAtTime(1.8 + windMag * 2.8, now, 0.15);
      this.windPan.pan.setTargetAtTime(clamp(p.wind * 1.6, -0.88, 0.88), now, 0.12);

      const windVol = 0.025 + windMag * 0.16 + smkN * 0.05 + p.impulseAmt * 0.08;
      this.windGain.gain.setTargetAtTime(clamp(windVol, 0.015, 0.32), now, 0.12);
    }

    // 4. Heated Wood Sap Hiss & Glowing Coal Sizzle
    if (this.hissFilter && this.hissGain) {
      const hissMod = 0.65 + 0.35 * Math.sin(now * 1.4) * Math.sin(now * 3.1 + 0.8);
      this.hissFilter.frequency.setTargetAtTime(3400 + coalN * 2400 + intN * 1200, now, 0.25);
      const hissVol = (0.008 + coalN * 0.024 + intN * 0.014) * hissMod;
      this.hissGain.gain.setTargetAtTime(clamp(hissVol, 0.004, 0.055), now, 0.2);
    }

    // 5. Stochastic 3-Tier Wood Crackles, Resin Pops & Deep Log Splits
    const cracklesPerSec = 3.2 + embN * 9.0 + coalN * 3.8 + turbN * 2.4 + p.impulseAmt * 8.0;
    this.crackleAccum += safeDt * cracklesPerSec;
    while (this.crackleAccum >= 1.0) {
      this.crackleAccum -= 1.0;
      if (Math.random() < 0.74) {
        const r = Math.random();
        const splitChance = 0.035 + coalN * 0.045 + intN * 0.03;
        const popChance = splitChance + 0.18 + intN * 0.12;
        const kind: 'micro' | 'pop' | 'split' =
          r < splitChance ? 'split' : r < popChance ? 'pop' : 'micro';
        const windPanBias = clamp(p.wind * 0.75, -0.45, 0.45);
        this.triggerCrackle(0.65 + embN * 0.65 + coalN * 0.35 + intN * 0.25, windPanBias, kind);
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
