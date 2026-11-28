import {
  BLIT_FRAGMENT_SHADER,
  COMPOSITE_FRAGMENT_SHADER,
  FIRE_FRAGMENT_SHADER,
  FULLSCREEN_VERTEX_SHADER,
} from './fireShaders';
import { FireParamSnapshot } from './FireAudioEngine';

interface FBO {
  fb: WebGLFramebuffer;
  tex: WebGLTexture;
}

interface WanderingParam {
  value: number;
  target: number;
  min: number;
  max: number;
  lerpRate: number;
  timer: number;
  minHold: number;
  maxHold: number;
}

function randRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

export class RealisticFireEngine {
  private gl: WebGL2RenderingContext;
  private canvas: HTMLCanvasElement;
  private vao: WebGLVertexArrayObject;
  private fireProg: WebGLProgram;
  private compProg: WebGLProgram;
  private blitProg: WebGLProgram;

  private sceneFBO: FBO | null = null;
  private trailA: FBO | null = null;
  private trailB: FBO | null = null;
  private trailIdx = 0;
  private trailReady = false;

  private width = 2;
  private height = 2;
  private useHalfFloat = false;

  private time = 0;
  private seed = Math.random() * 100;
  private paused = false;

  // Click impulse state
  private impulseX = 0.5;
  private impulseY = 0.35;
  private impulseAmt = 0;

  // Autonomous ultra-slowly wandering fire parameters (gradual meditative evolution over tens of seconds)
  private params: Record<string, WanderingParam> = {
    height:     { value: 0.86, target: 0.88, min: 0.60, max: 1.10, lerpRate: 0.065, timer: 14.0, minHold: 12.0, maxHold: 28.0 },
    width:      { value: 0.58, target: 0.60, min: 0.36, max: 0.88, lerpRate: 0.055, timer: 18.0, minHold: 14.0, maxHold: 32.0 },
    wind:       { value: 0.04, target: -0.10, min: -0.44, max: 0.44, lerpRate: 0.080, timer: 15.0, minHold: 11.0, maxHold: 26.0 },
    turbulence: { value: 0.90, target: 0.96, min: 0.58, max: 1.28, lerpRate: 0.068, timer: 16.0, minHold: 12.0, maxHold: 30.0 },
    speed:      { value: 1.02, target: 1.06, min: 0.78, max: 1.38, lerpRate: 0.058, timer: 20.0, minHold: 15.0, maxHold: 34.0 },
    intensity:  { value: 1.06, target: 1.08, min: 0.84, max: 1.28, lerpRate: 0.072, timer: 13.0, minHold: 11.0, maxHold: 25.0 },
    embers:     { value: 1.35, target: 1.48, min: 0.90, max: 2.05, lerpRate: 0.062, timer: 17.0, minHold: 12.0, maxHold: 28.0 },
    smoke:      { value: 0.34, target: 0.38, min: 0.14, max: 0.58, lerpRate: 0.048, timer: 22.0, minHold: 16.0, maxHold: 38.0 },
    blueBase:   { value: 0.32, target: 0.36, min: 0.08, max: 0.54, lerpRate: 0.052, timer: 21.0, minHold: 15.0, maxHold: 36.0 },
    warmth:     { value: 0.02, target: 0.04, min: -0.10, max: 0.14, lerpRate: 0.045, timer: 24.0, minHold: 18.0, maxHold: 42.0 },
    bloom:      { value: 0.72, target: 0.76, min: 0.48, max: 1.04, lerpRate: 0.055, timer: 19.0, minHold: 14.0, maxHold: 32.0 },
    trail:      { value: 0.24, target: 0.26, min: 0.14, max: 0.36, lerpRate: 0.050, timer: 20.0, minHold: 15.0, maxHold: 34.0 },
    haze:       { value: 0.65, target: 0.70, min: 0.32, max: 1.05, lerpRate: 0.055, timer: 18.0, minHold: 14.0, maxHold: 32.0 },
  };

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    if (!gl) {
      throw new Error('WebGL2 context could not be initialized.');
    }
    this.gl = gl;
    this.useHalfFloat = Boolean(
      gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float')
    );

    const vao = gl.createVertexArray();
    if (!vao) throw new Error('Failed to create VAO');
    this.vao = vao;

    const vs = this.compile(gl.VERTEX_SHADER, FULLSCREEN_VERTEX_SHADER);
    this.fireProg = this.link(vs, FIRE_FRAGMENT_SHADER);
    this.compProg = this.link(vs, COMPOSITE_FRAGMENT_SHADER);
    this.blitProg = this.link(vs, BLIT_FRAGMENT_SHADER);
    gl.deleteShader(vs);

    this.resize(canvas.clientWidth || window.innerWidth, canvas.clientHeight || window.innerHeight);
  }

  private compile(type: number, source: string): WebGLShader {
    const gl = this.gl;
    const sh = gl.createShader(type);
    if (!sh) throw new Error('Could not create shader');
    gl.shaderSource(sh, source);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(sh) || 'Shader compile failed';
      gl.deleteShader(sh);
      throw new Error(log);
    }
    return sh;
  }

  private link(vs: WebGLShader, fsSource: string): WebGLProgram {
    const gl = this.gl;
    const fs = this.compile(gl.FRAGMENT_SHADER, fsSource);
    const prog = gl.createProgram();
    if (!prog) throw new Error('Could not create program');
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(prog) || 'Program link failed';
      gl.deleteProgram(prog);
      throw new Error(log);
    }
    return prog;
  }

  private createFBO(w: number, h: number): FBO {
    const gl = this.gl;
    const tex = gl.createTexture();
    const fb = gl.createFramebuffer();
    if (!tex || !fb) throw new Error('Failed to allocate FBO');

    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    const internalFormat = this.useHalfFloat ? gl.RGBA16F : gl.RGBA8;
    const type = this.useHalfFloat ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, w, h, 0, gl.RGBA, type, null);

    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE && this.useHalfFloat) {
      this.useHalfFloat = false;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    }
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return { fb, tex };
  }

  private deleteFBO(f: FBO | null): void {
    if (!f) return;
    this.gl.deleteFramebuffer(f.fb);
    this.gl.deleteTexture(f.tex);
  }

  public resize(cssW: number, cssH: number): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    const nw = Math.max(2, Math.floor(cssW * dpr));
    const nh = Math.max(2, Math.floor(cssH * dpr));
    if (nw === this.width && nh === this.height && this.sceneFBO) return;

    this.width = nw;
    this.height = nh;
    this.canvas.width = nw;
    this.canvas.height = nh;

    this.deleteFBO(this.sceneFBO);
    this.deleteFBO(this.trailA);
    this.deleteFBO(this.trailB);
    this.sceneFBO = this.createFBO(nw, nh);
    this.trailA = this.createFBO(nw, nh);
    this.trailB = this.createFBO(nw, nh);
    this.trailReady = false;
  }

  /**
   * Called on user click: immediately assigns fresh organic random target values
   * across all fire parameters and triggers a physical flare / spark updraft at the click position.
   */
  public triggerClickShift(normX: number, normY: number): void {
    this.impulseX = Math.max(0.05, Math.min(0.95, normX));
    this.impulseY = Math.max(0.05, Math.min(0.95, normY));
    this.impulseAmt = 1.0;

    for (const key of Object.keys(this.params)) {
      const p = this.params[key];
      let next = randRange(p.min, p.max);
      if (Math.abs(next - p.value) < (p.max - p.min) * 0.25) {
        next = randRange(p.min, p.max);
      }
      p.target = next;
      p.timer = randRange(p.minHold, p.maxHold);
    }
    this.params.wind.target = Math.max(
      this.params.wind.min,
      Math.min(this.params.wind.max, (normX - 0.5) * 0.8 + randRange(-0.2, 0.2))
    );
  }

  public togglePause(): boolean {
    this.paused = !this.paused;
    return this.paused;
  }

  public getParams(): FireParamSnapshot {
    return {
      height: this.params.height.value,
      width: this.params.width.value,
      wind: this.params.wind.value,
      turbulence: this.params.turbulence.value,
      speed: this.params.speed.value,
      intensity: this.params.intensity.value,
      embers: this.params.embers.value,
      smoke: this.params.smoke.value,
      blueBase: this.params.blueBase.value,
      warmth: this.params.warmth.value,
      impulseAmt: this.impulseAmt,
      impulseX: this.impulseX,
    };
  }

  public step(dt: number): void {
    const safeDt = Math.min(dt, 0.08);
    if (!this.paused) {
      this.time += safeDt;

      // Ultra-slow organic drift when idle; graceful boosted transition right after a click
      for (const key of Object.keys(this.params)) {
        const p = this.params[key];
        p.timer -= safeDt;
        if (p.timer <= 0) {
          p.target = randRange(p.min, p.max);
          p.timer = randRange(p.minHold, p.maxHold);
        }
        const rate = p.lerpRate + this.impulseAmt * 0.95;
        p.value += (p.target - p.value) * (1.0 - Math.exp(-rate * safeDt));
      }

      this.impulseAmt *= Math.exp(-1.45 * safeDt);
      if (this.impulseAmt < 0.001) this.impulseAmt = 0;
    }

    this.render();
  }

  private render(): void {
    const gl = this.gl;
    if (!this.sceneFBO || !this.trailA || !this.trailB) return;

    gl.bindVertexArray(this.vao);
    gl.viewport(0, 0, this.width, this.height);

    // Pass 1: Volumetric Realistic Fire -> sceneFBO
    const fp = this.fireProg;
    gl.useProgram(fp);
    gl.uniform2f(gl.getUniformLocation(fp, 'u_resolution'), this.width, this.height);
    gl.uniform1f(gl.getUniformLocation(fp, 'u_time'), this.time);
    gl.uniform1f(gl.getUniformLocation(fp, 'u_seed'), this.seed);
    gl.uniform1f(gl.getUniformLocation(fp, 'u_height'), this.params.height.value);
    gl.uniform1f(gl.getUniformLocation(fp, 'u_width'), this.params.width.value);
    gl.uniform1f(gl.getUniformLocation(fp, 'u_wind'), this.params.wind.value);
    gl.uniform1f(gl.getUniformLocation(fp, 'u_turbulence'), this.params.turbulence.value);
    gl.uniform1f(gl.getUniformLocation(fp, 'u_speed'), this.params.speed.value);
    gl.uniform1f(gl.getUniformLocation(fp, 'u_intensity'), this.params.intensity.value);
    gl.uniform1f(gl.getUniformLocation(fp, 'u_embers'), this.params.embers.value);
    gl.uniform1f(gl.getUniformLocation(fp, 'u_smoke'), this.params.smoke.value);
    gl.uniform1f(gl.getUniformLocation(fp, 'u_blueBase'), this.params.blueBase.value);
    gl.uniform1f(gl.getUniformLocation(fp, 'u_warmth'), this.params.warmth.value);
    gl.uniform2f(gl.getUniformLocation(fp, 'u_impulsePos'), this.impulseX, this.impulseY);
    gl.uniform1f(gl.getUniformLocation(fp, 'u_impulseAmt'), this.impulseAmt);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneFBO.fb);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Copy HDR fire into trailWrite for next frame's silky shutter persistence
    const trailRead = this.trailIdx === 0 ? this.trailA : this.trailB;
    const trailWrite = this.trailIdx === 0 ? this.trailB : this.trailA;

    // Pass 2: Optical Bloom + Heat Haze + Filmic ACES Composite -> Screen
    const cp = this.compProg;
    gl.useProgram(cp);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sceneFBO.tex);
    gl.uniform1i(gl.getUniformLocation(cp, 'u_scene'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, trailRead.tex);
    gl.uniform1i(gl.getUniformLocation(cp, 'u_prevFrame'), 1);
    gl.uniform2f(gl.getUniformLocation(cp, 'u_resolution'), this.width, this.height);
    gl.uniform1f(gl.getUniformLocation(cp, 'u_time'), this.time);
    gl.uniform1f(gl.getUniformLocation(cp, 'u_bloom'), this.params.bloom.value);
    gl.uniform1f(gl.getUniformLocation(cp, 'u_trail'), this.trailReady ? this.params.trail.value : 0.0);
    gl.uniform1f(gl.getUniformLocation(cp, 'u_haze'), this.params.haze.value);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Update trailWrite with current HDR sceneFBO
    gl.useProgram(this.blitProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sceneFBO.tex);
    gl.uniform1i(gl.getUniformLocation(this.blitProg, 'u_tex'), 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, trailWrite.fb);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.trailReady = true;
    this.trailIdx = 1 - this.trailIdx;
  }

  public dispose(): void {
    const gl = this.gl;
    this.deleteFBO(this.sceneFBO);
    this.deleteFBO(this.trailA);
    this.deleteFBO(this.trailB);
    gl.deleteProgram(this.fireProg);
    gl.deleteProgram(this.compProg);
    gl.deleteProgram(this.blitProg);
    gl.deleteVertexArray(this.vao);
  }
}
