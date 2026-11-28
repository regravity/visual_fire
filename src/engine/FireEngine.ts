import {
  BLIT_FRAGMENT_SHADER,
  COMPOSITE_FRAGMENT_SHADER,
  FIRE_FRAGMENT_SHADER,
  FULLSCREEN_VERTEX_SHADER,
} from './fireShaders';
import { FireParamSnapshot } from './FireAudioEngine';

export type ArrowDirection = 'up' | 'down' | 'left' | 'right';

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

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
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

  // Click / arrow flare impulse state
  private impulseX = 0.5;
  private impulseY = 0.32;
  private impulseAmt = 0;

  // 18 diverse physical & optical campfire parameters (all preserve authentic natural fire color)
  private params: Record<string, WanderingParam> = {
    height:     { value: 0.88, target: 0.90, min: 0.55, max: 1.18, lerpRate: 0.068, timer: 14.0, minHold: 11.0, maxHold: 26.0 },
    width:      { value: 0.58, target: 0.60, min: 0.36, max: 0.88, lerpRate: 0.056, timer: 18.0, minHold: 14.0, maxHold: 32.0 },
    wind:       { value: 0.03, target: -0.08, min: -0.50, max: 0.50, lerpRate: 0.085, timer: 15.0, minHold: 10.0, maxHold: 24.0 },
    gust:       { value: 0.38, target: 0.48, min: 0.05, max: 1.00, lerpRate: 0.065, timer: 16.0, minHold: 12.0, maxHold: 28.0 },
    turbulence: { value: 0.92, target: 0.98, min: 0.50, max: 1.45, lerpRate: 0.070, timer: 16.0, minHold: 12.0, maxHold: 28.0 },
    vortex:     { value: 0.88, target: 0.96, min: 0.35, max: 1.35, lerpRate: 0.064, timer: 17.0, minHold: 12.0, maxHold: 30.0 },
    licking:    { value: 0.86, target: 0.95, min: 0.35, max: 1.40, lerpRate: 0.066, timer: 15.0, minHold: 11.0, maxHold: 26.0 },
    speed:      { value: 1.04, target: 1.08, min: 0.72, max: 1.48, lerpRate: 0.060, timer: 20.0, minHold: 14.0, maxHold: 32.0 },
    intensity:  { value: 1.06, target: 1.10, min: 0.78, max: 1.35, lerpRate: 0.072, timer: 13.0, minHold: 11.0, maxHold: 25.0 },
    flicker:    { value: 0.82, target: 0.92, min: 0.35, max: 1.35, lerpRate: 0.070, timer: 14.0, minHold: 10.0, maxHold: 24.0 },
    coalGlow:   { value: 1.02, target: 1.08, min: 0.50, max: 1.45, lerpRate: 0.052, timer: 21.0, minHold: 15.0, maxHold: 36.0 },
    embers:     { value: 1.38, target: 1.50, min: 0.75, max: 2.20, lerpRate: 0.064, timer: 17.0, minHold: 12.0, maxHold: 28.0 },
    emberSize:  { value: 1.00, target: 1.06, min: 0.65, max: 1.45, lerpRate: 0.054, timer: 22.0, minHold: 16.0, maxHold: 36.0 },
    swirl:      { value: 0.92, target: 1.02, min: 0.40, max: 1.45, lerpRate: 0.060, timer: 18.0, minHold: 13.0, maxHold: 30.0 },
    smoke:      { value: 0.32, target: 0.36, min: 0.12, max: 0.62, lerpRate: 0.048, timer: 22.0, minHold: 16.0, maxHold: 38.0 },
    bloom:      { value: 0.72, target: 0.76, min: 0.45, max: 1.05, lerpRate: 0.055, timer: 19.0, minHold: 14.0, maxHold: 32.0 },
    trail:      { value: 0.24, target: 0.26, min: 0.12, max: 0.38, lerpRate: 0.050, timer: 20.0, minHold: 15.0, maxHold: 34.0 },
    haze:       { value: 0.68, target: 0.74, min: 0.30, max: 1.15, lerpRate: 0.055, timer: 18.0, minHold: 14.0, maxHold: 32.0 },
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

  private nudgeParam(key: string, deltaFraction: number, immediateRatio = 0.42): void {
    const p = this.params[key];
    if (!p) return;
    const span = p.max - p.min;
    const delta = span * deltaFraction;
    p.target = clamp(p.target + delta, p.min, p.max);
    p.value = clamp(p.value + delta * immediateRatio, p.min, p.max);
    p.timer = randRange(p.minHold, p.maxHold);
  }

  /**
   * Keyboard arrow key control:
   * - Up / Down: stoke or calm fire intensity, height, coal glow, speed, embers
   * - Left / Right: steer wind draft, gusts, swirl, turbulence, licking
   * - Shift + Up / Down: adjust embers density, ember size, swirl, haze, bloom
   * - Shift + Left / Right: adjust hearth width, vortex roll-up, licking, flicker, smoke
   */
  public nudgeByArrow(direction: ArrowDirection, shiftKey = false): void {
    if (!shiftKey) {
      if (direction === 'up') {
        this.nudgeParam('height', 0.14);
        this.nudgeParam('intensity', 0.13);
        this.nudgeParam('coalGlow', 0.12);
        this.nudgeParam('speed', 0.10);
        this.nudgeParam('embers', 0.12);
        this.nudgeParam('flicker', 0.08);
        this.impulseX = 0.5 + (Math.random() - 0.5) * 0.18;
        this.impulseY = 0.25;
        this.impulseAmt = Math.min(1.0, this.impulseAmt + 0.35);
      } else if (direction === 'down') {
        this.nudgeParam('height', -0.14);
        this.nudgeParam('intensity', -0.13);
        this.nudgeParam('speed', -0.10);
        this.nudgeParam('embers', -0.12);
        this.nudgeParam('flicker', -0.08);
        this.nudgeParam('coalGlow', -0.05);
      } else if (direction === 'right') {
        this.nudgeParam('wind', 0.14, 0.52);
        this.nudgeParam('gust', 0.10);
        this.nudgeParam('turbulence', 0.07);
        this.nudgeParam('swirl', 0.08);
        this.nudgeParam('licking', 0.06);
      } else if (direction === 'left') {
        this.nudgeParam('wind', -0.14, 0.52);
        this.nudgeParam('gust', 0.10);
        this.nudgeParam('turbulence', 0.07);
        this.nudgeParam('swirl', 0.08);
        this.nudgeParam('licking', 0.06);
      }
    } else {
      if (direction === 'up') {
        this.nudgeParam('embers', 0.16);
        this.nudgeParam('emberSize', 0.14);
        this.nudgeParam('swirl', 0.14);
        this.nudgeParam('haze', 0.12);
        this.nudgeParam('bloom', 0.10);
        this.nudgeParam('trail', 0.10);
      } else if (direction === 'down') {
        this.nudgeParam('embers', -0.16);
        this.nudgeParam('emberSize', -0.14);
        this.nudgeParam('swirl', -0.14);
        this.nudgeParam('haze', -0.12);
        this.nudgeParam('bloom', -0.10);
        this.nudgeParam('trail', -0.10);
      } else if (direction === 'right') {
        this.nudgeParam('width', 0.14);
        this.nudgeParam('vortex', 0.14);
        this.nudgeParam('licking', 0.14);
        this.nudgeParam('flicker', 0.12);
        this.nudgeParam('smoke', 0.12);
      } else if (direction === 'left') {
        this.nudgeParam('width', -0.14);
        this.nudgeParam('vortex', -0.14);
        this.nudgeParam('licking', -0.14);
        this.nudgeParam('flicker', -0.12);
        this.nudgeParam('smoke', -0.12);
      }
    }
  }

  /**
   * Called on user click: immediately assigns fresh organic random target values
   * across all 18 physical campfire parameters and triggers a flare / spark updraft.
   */
  public triggerClickShift(normX: number, normY: number): void {
    this.impulseX = clamp(normX, 0.05, 0.95);
    this.impulseY = clamp(normY, 0.05, 0.95);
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
    this.params.wind.target = clamp(
      (normX - 0.5) * 0.85 + randRange(-0.2, 0.2),
      this.params.wind.min,
      this.params.wind.max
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
      gust: this.params.gust.value,
      turbulence: this.params.turbulence.value,
      vortex: this.params.vortex.value,
      licking: this.params.licking.value,
      speed: this.params.speed.value,
      intensity: this.params.intensity.value,
      flicker: this.params.flicker.value,
      coalGlow: this.params.coalGlow.value,
      embers: this.params.embers.value,
      emberSize: this.params.emberSize.value,
      swirl: this.params.swirl.value,
      smoke: this.params.smoke.value,
      impulseAmt: this.impulseAmt,
      impulseX: this.impulseX,
    };
  }

  public step(dt: number): void {
    const safeDt = Math.min(dt, 0.08);
    if (!this.paused) {
      this.time += safeDt;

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

    // Pass 1: Campfire Logs + Volumetric Realistic Fire -> sceneFBO
    const fp = this.fireProg;
    gl.useProgram(fp);
    gl.uniform2f(gl.getUniformLocation(fp, 'u_resolution'), this.width, this.height);
    gl.uniform1f(gl.getUniformLocation(fp, 'u_time'), this.time);
    gl.uniform1f(gl.getUniformLocation(fp, 'u_seed'), this.seed);
    gl.uniform1f(gl.getUniformLocation(fp, 'u_height'), this.params.height.value);
    gl.uniform1f(gl.getUniformLocation(fp, 'u_width'), this.params.width.value);
    gl.uniform1f(gl.getUniformLocation(fp, 'u_wind'), this.params.wind.value);
    gl.uniform1f(gl.getUniformLocation(fp, 'u_gust'), this.params.gust.value);
    gl.uniform1f(gl.getUniformLocation(fp, 'u_turbulence'), this.params.turbulence.value);
    gl.uniform1f(gl.getUniformLocation(fp, 'u_vortex'), this.params.vortex.value);
    gl.uniform1f(gl.getUniformLocation(fp, 'u_licking'), this.params.licking.value);
    gl.uniform1f(gl.getUniformLocation(fp, 'u_speed'), this.params.speed.value);
    gl.uniform1f(gl.getUniformLocation(fp, 'u_intensity'), this.params.intensity.value);
    gl.uniform1f(gl.getUniformLocation(fp, 'u_flicker'), this.params.flicker.value);
    gl.uniform1f(gl.getUniformLocation(fp, 'u_coalGlow'), this.params.coalGlow.value);
    gl.uniform1f(gl.getUniformLocation(fp, 'u_embers'), this.params.embers.value);
    gl.uniform1f(gl.getUniformLocation(fp, 'u_emberSize'), this.params.emberSize.value);
    gl.uniform1f(gl.getUniformLocation(fp, 'u_swirl'), this.params.swirl.value);
    gl.uniform1f(gl.getUniformLocation(fp, 'u_smoke'), this.params.smoke.value);
    gl.uniform2f(gl.getUniformLocation(fp, 'u_impulsePos'), this.impulseX, this.impulseY);
    gl.uniform1f(gl.getUniformLocation(fp, 'u_impulseAmt'), this.impulseAmt);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneFBO.fb);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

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
