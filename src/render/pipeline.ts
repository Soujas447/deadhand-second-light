import * as THREE from 'three';
import { SKY_GLSL, type SkyUniforms } from './sky';

/**
 * Custom HDR film pipeline:
 *   scene (HalfFloat, MSAA, depth texture)
 *     -> ATMOSPHERE: analytic sky for empty pixels, exponential height fog with
 *        sun + Second Light in-scattering, screen-space light shafts
 *     -> BLOOM: soft-knee threshold + dual-filter down/up chain
 *     -> FINAL: exposure, ACES filmic, lift/gamma/gain grade, split toning,
 *        heat shimmer, chromatic fringe, vignette, grain, 2.39:1 letterbox, fades
 */
export interface Quality {
  name: 'high' | 'medium' | 'low';
  pixelRatio: number;
  msaa: number;
  shadowMap: number;
  shaftSamples: number;
  bloomLevels: number;
  dust: number;
  terrainSegments: number;
}

export const QUALITY: Record<Quality['name'], Quality> = {
  high: { name: 'high', pixelRatio: 1.5, msaa: 4, shadowMap: 4096, shaftSamples: 40, bloomLevels: 6, dust: 2600, terrainSegments: 420 },
  medium: { name: 'medium', pixelRatio: 1.0, msaa: 2, shadowMap: 2048, shaftSamples: 24, bloomLevels: 5, dust: 1600, terrainSegments: 300 },
  low: { name: 'low', pixelRatio: 0.75, msaa: 0, shadowMap: 1024, shaftSamples: 12, bloomLevels: 4, dust: 700, terrainSegments: 200 },
};

const VERT = /* glsl */ `varying vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

class FullscreenPass {
  readonly mesh: THREE.Mesh;
  private readonly cam = new THREE.Camera();
  constructor(readonly material: THREE.ShaderMaterial) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
  }
  render(r: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget | null) {
    r.setRenderTarget(target);
    r.render(this.mesh, this.cam);
  }
}

export interface GradeParams {
  exposure: number;
  bloom: number;
  lift: THREE.Color;
  gamma: THREE.Color;
  gain: THREE.Color;
  saturation: number;
  contrast: number;
  shadowTint: THREE.Color;
  highTint: THREE.Color;
  vignette: number;
  grain: number;
  shimmer: number;
  aberration: number;
  fade: number; // 0 = image, 1 = full fade colour
  fadeColor: THREE.Color;
  letterbox: number; // 0..1 how much of the 2.39 bars are present
}

export interface AtmosParams {
  fogColor: THREE.Color;
  fogDensity: number;
  fogFalloff: number;
  inscatter: number;
  shafts: number;
  shaftColor: THREE.Color;
  /** world-space direction of the light that casts shafts */
  shaftDir: THREE.Vector3;
}

export class Pipeline {
  private scene!: THREE.WebGLRenderTarget;
  private atmosRT!: THREE.WebGLRenderTarget;
  private bloomDown: THREE.WebGLRenderTarget[] = [];
  private bloomUp: THREE.WebGLRenderTarget[] = [];
  private atmos: FullscreenPass;
  private prefilter: FullscreenPass;
  private down: FullscreenPass;
  private up: FullscreenPass;
  private final: FullscreenPass;
  private w = 1;
  private h = 1;

  constructor(private renderer: THREE.WebGLRenderer, private quality: Quality, sky: SkyUniforms) {
    this.atmos = new FullscreenPass(
      new THREE.ShaderMaterial({
        defines: { SHAFT_SAMPLES: quality.shaftSamples },
        uniforms: {
          ...sky,
          tColor: { value: null },
          tDepth: { value: null },
          uInvProj: { value: new THREE.Matrix4() },
          uCamWorld: { value: new THREE.Matrix4() },
          uCamPos: { value: new THREE.Vector3() },
          uFogColor: { value: new THREE.Color() },
          uFogDensity: { value: 0.0004 },
          uFogFalloff: { value: 0.004 },
          uInscatter: { value: 1 },
          uShafts: { value: 0.5 },
          uShaftColor: { value: new THREE.Color(1, 0.7, 0.4) },
          uLightUV: { value: new THREE.Vector2(0.5, 0.5) },
          uLightOn: { value: 1 },
          uTexel: { value: new THREE.Vector2() },
        },
        vertexShader: VERT,
        fragmentShader: /* glsl */ `
          ${SKY_GLSL}
          uniform sampler2D tColor; uniform sampler2D tDepth;
          uniform mat4 uInvProj; uniform mat4 uCamWorld; uniform vec3 uCamPos;
          uniform vec3 uFogColor; uniform float uFogDensity; uniform float uFogFalloff; uniform float uInscatter;
          uniform float uShafts; uniform vec3 uShaftColor; uniform vec2 uLightUV; uniform float uLightOn; uniform vec2 uTexel;
          varying vec2 vUv;

          vec3 worldAt(vec2 uv, float d) {
            vec4 v = uInvProj * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
            v /= v.w;
            return (uCamWorld * v).xyz;
          }
          float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }

          void main() {
            float d = texture2D(tDepth, vUv).x;
            bool isSky = d >= 0.999999;
            vec3 wp = worldAt(vUv, isSky ? 0.9999 : d);
            vec3 rd = normalize(wp - uCamPos);
            float dist = isSky ? 9000.0 : length(wp - uCamPos);
            // Sky pixels keep any additive, depth-less light drawn over them (strikes, beacons); the scene clears to black.
            vec3 base = isSky ? skyColor(rd) + texture2D(tColor, vUv).rgb : texture2D(tColor, vUv).rgb;

            // Exponential height fog (analytic integral along the view ray).
            float b = uFogFalloff;
            float ry = abs(rd.y) < 1e-4 ? 1e-4 : rd.y;
            float fogInt = uFogDensity * exp(-b * uCamPos.y) * (1.0 - exp(-b * ry * dist)) / (b * ry);
            float fog = 1.0 - exp(-max(fogInt, 0.0));
            if (isSky) fog *= 0.22;

            float mu = max(dot(rd, uSunDir), 0.0);
            float s2 = max(dot(rd, uSecondDir), 0.0);
            vec3 inscat = uFogColor
              + uSunColor * uSunIntensity * pow(mu, 7.0) * 0.9 * uInscatter
              + uSecondColor * uSecondIntensity * pow(s2, mix(14.0, 0.6, uSecondRadius)) * 1.4;
            vec3 col = mix(base, inscat, fog);

            // Screen-space light shafts: march toward the light, accumulating unoccluded sky.
            if (uShafts > 0.0 && uLightOn > 0.0) {
              vec2 delta = (vUv - uLightUV) / float(SHAFT_SAMPLES) * 0.92;
              vec2 uv = vUv - delta * ign(gl_FragCoord.xy);
              float illum = 1.0; float acc = 0.0;
              for (int i = 0; i < SHAFT_SAMPLES; i++) {
                uv -= delta;
                float sd = texture2D(tDepth, clamp(uv, 0.0, 1.0)).x;
                float lit = sd >= 0.999999 ? 1.0 : 0.0;
                acc += lit * illum;
                illum *= 0.965;
              }
              acc /= float(SHAFT_SAMPLES);
              float falloff = 1.0 - smoothstep(0.0, 0.9, length((vUv - uLightUV) * vec2(uTexel.y / uTexel.x, 1.0)));
              col += uShaftColor * acc * uShafts * falloff * 1.6;
            }
            gl_FragColor = vec4(col, 1.0);
          }`,
      }),
    );

    this.prefilter = new FullscreenPass(
      new THREE.ShaderMaterial({
        uniforms: { tIn: { value: null }, uThreshold: { value: 1.6 }, uKnee: { value: 0.8 }, uTexel: { value: new THREE.Vector2() } },
        vertexShader: VERT,
        fragmentShader: /* glsl */ `uniform sampler2D tIn; uniform float uThreshold; uniform float uKnee; uniform vec2 uTexel; varying vec2 vUv;
          void main(){
            vec3 c = (texture2D(tIn, vUv + uTexel * vec2(-1,-1)).rgb + texture2D(tIn, vUv + uTexel * vec2(1,-1)).rgb
                    + texture2D(tIn, vUv + uTexel * vec2(-1,1)).rgb + texture2D(tIn, vUv + uTexel * vec2(1,1)).rgb) * 0.25;
            c = min(c, vec3(64.0));
            float br = max(c.r, max(c.g, c.b));
            float soft = clamp(br - uThreshold + uKnee, 0.0, 2.0 * uKnee);
            soft = soft * soft / (4.0 * uKnee + 1e-4);
            float contrib = max(soft, br - uThreshold) / max(br, 1e-4);
            gl_FragColor = vec4(c * contrib, 1.0);
          }`,
      }),
    );
    this.down = new FullscreenPass(
      new THREE.ShaderMaterial({
        uniforms: { tIn: { value: null }, uTexel: { value: new THREE.Vector2() } },
        vertexShader: VERT,
        fragmentShader: /* glsl */ `uniform sampler2D tIn; uniform vec2 uTexel; varying vec2 vUv;
          void main(){ vec2 o = uTexel;
            vec3 s = texture2D(tIn, vUv).rgb * 4.0;
            s += texture2D(tIn, vUv + vec2(-o.x, -o.y)).rgb + texture2D(tIn, vUv + vec2(o.x, -o.y)).rgb
               + texture2D(tIn, vUv + vec2(-o.x, o.y)).rgb + texture2D(tIn, vUv + vec2(o.x, o.y)).rgb;
            gl_FragColor = vec4(s / 8.0, 1.0); }`,
      }),
    );
    this.up = new FullscreenPass(
      new THREE.ShaderMaterial({
        uniforms: { tIn: { value: null }, tPrev: { value: null }, uTexel: { value: new THREE.Vector2() }, uHasPrev: { value: 0 } },
        vertexShader: VERT,
        fragmentShader: /* glsl */ `uniform sampler2D tIn; uniform sampler2D tPrev; uniform vec2 uTexel; uniform float uHasPrev; varying vec2 vUv;
          void main(){ vec2 o = uTexel;
            vec3 s = texture2D(tIn, vUv + vec2(-o.x * 2.0, 0.0)).rgb + texture2D(tIn, vUv + vec2(o.x * 2.0, 0.0)).rgb
               + texture2D(tIn, vUv + vec2(0.0, -o.y * 2.0)).rgb + texture2D(tIn, vUv + vec2(0.0, o.y * 2.0)).rgb;
            s += (texture2D(tIn, vUv + vec2(-o.x, o.y)).rgb + texture2D(tIn, vUv + vec2(o.x, o.y)).rgb
               + texture2D(tIn, vUv + vec2(-o.x, -o.y)).rgb + texture2D(tIn, vUv + vec2(o.x, -o.y)).rgb) * 2.0;
            s /= 12.0;
            if (uHasPrev > 0.5) s += texture2D(tPrev, vUv).rgb;
            gl_FragColor = vec4(s, 1.0); }`,
      }),
    );

    this.final = new FullscreenPass(
      new THREE.ShaderMaterial({
        uniforms: {
          tScene: { value: null }, tBloom: { value: null },
          uBloom: { value: 0.6 }, uExposure: { value: 1 },
          uLift: { value: new THREE.Color(0, 0, 0) }, uGamma: { value: new THREE.Color(1, 1, 1) }, uGain: { value: new THREE.Color(1, 1, 1) },
          uSat: { value: 1 }, uContrast: { value: 1 },
          uShadowTint: { value: new THREE.Color(0, 0, 0) }, uHighTint: { value: new THREE.Color(0, 0, 0) },
          uVignette: { value: 0.4 }, uGrain: { value: 0.04 }, uTime: { value: 0 },
          uShimmer: { value: 0 }, uCA: { value: 0.6 },
          uFade: { value: 1 }, uFadeColor: { value: new THREE.Color(0, 0, 0) },
          uAspect: { value: 1.7 }, uLetterbox: { value: 1 },
        },
        vertexShader: VERT,
        fragmentShader: /* glsl */ `
          uniform sampler2D tScene; uniform sampler2D tBloom; uniform float uBloom; uniform float uExposure;
          uniform vec3 uLift; uniform vec3 uGamma; uniform vec3 uGain; uniform float uSat; uniform float uContrast;
          uniform vec3 uShadowTint; uniform vec3 uHighTint; uniform float uVignette; uniform float uGrain; uniform float uTime;
          uniform float uShimmer; uniform float uCA; uniform float uFade; uniform vec3 uFadeColor; uniform float uAspect; uniform float uLetterbox;
          varying vec2 vUv;

          vec3 aces(vec3 x) {
            const mat3 i = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
            const mat3 o = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
            vec3 v = i * x;
            vec3 a = v * (v + 0.0245786) - 0.000090537;
            vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
            return clamp(o * (a / b), 0.0, 1.0);
          }
          float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
          vec3 toSRGB(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }

          void main() {
            vec2 uv = vUv;
            // Heat shimmer, strongest just above the horizon band of the frame.
            if (uShimmer > 0.0) {
              float band = smoothstep(0.25, 0.45, uv.y) * (1.0 - smoothstep(0.5, 0.7, uv.y));
              uv.x += sin(uv.y * 340.0 + uTime * 3.1) * 0.0009 * uShimmer * band;
              uv.y += sin(uv.x * 210.0 + uTime * 2.3) * 0.0006 * uShimmer * band;
            }
            vec2 cc = uv - 0.5;
            float r2 = dot(cc, cc);
            vec2 caOff = cc * r2 * 0.012 * uCA;
            vec3 col;
            col.r = texture2D(tScene, uv - caOff).r;
            col.g = texture2D(tScene, uv).g;
            col.b = texture2D(tScene, uv + caOff).b;
            col += texture2D(tBloom, uv).rgb * uBloom;
            col *= uExposure;
            col = aces(col);
            // Grade (in display-ish space after tone map)
            col = pow(max(col, 0.0), 1.0 / max(uGamma, vec3(0.01)));
            col = col * uGain + uLift * (1.0 - col);
            float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
            col = mix(vec3(l), col, uSat);
            col = (col - 0.5) * uContrast + 0.5;
            col += uShadowTint * (1.0 - smoothstep(0.0, 0.45, l)) + uHighTint * smoothstep(0.5, 1.0, l);
            // Vignette (elliptical, anamorphic)
            vec2 vv = (vUv - 0.5) * vec2(1.0, 1.25);
            col *= mix(1.0, smoothstep(0.85, 0.15, length(vv)), uVignette);
            col = clamp(col, 0.0, 1.0);
            col = mix(col, uFadeColor, clamp(uFade, 0.0, 1.0));
            vec3 outc = toSRGB(col);
            // Film grain in display space, luminance-weighted
            float g = hash(vUv * vec2(1931.0, 1783.0) + fract(uTime * 7.31)) - 0.5;
            outc += g * uGrain * (0.6 + 0.4 * (1.0 - l));
            // 2.39:1 letterbox
            float target = 2.39;
            if (uAspect < target && uLetterbox > 0.0) {
              float bar = (1.0 - uAspect / target) * 0.5 * uLetterbox;
              if (vUv.y < bar || vUv.y > 1.0 - bar) outc = vec3(0.0);
            }
            gl_FragColor = vec4(outc, 1.0);
          }`,
      }),
    );
  }

  get materials() {
    return { atmos: this.atmos.material, final: this.final.material };
  }

  setSize(w: number, h: number) {
    this.w = Math.max(1, Math.floor(w));
    this.h = Math.max(1, Math.floor(h));
    this.dispose();
    const depthTexture = new THREE.DepthTexture(this.w, this.h);
    depthTexture.type = THREE.UnsignedIntType;
    this.scene = new THREE.WebGLRenderTarget(this.w, this.h, { type: THREE.HalfFloatType, samples: this.quality.msaa, depthTexture, depthBuffer: true });
    this.atmosRT = new THREE.WebGLRenderTarget(this.w, this.h, { type: THREE.HalfFloatType, depthBuffer: false });
    let bw = this.w, bh = this.h;
    for (let i = 0; i < this.quality.bloomLevels; i++) {
      bw = Math.max(1, Math.floor(bw / 2));
      bh = Math.max(1, Math.floor(bh / 2));
      const opts = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter } as const;
      this.bloomDown.push(new THREE.WebGLRenderTarget(bw, bh, opts));
      this.bloomUp.push(new THREE.WebGLRenderTarget(bw, bh, opts));
    }
    (this.atmos.material.uniforms.uTexel!.value as THREE.Vector2).set(1 / this.w, 1 / this.h);
    this.final.material.uniforms.uAspect!.value = this.w / this.h;
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, atmos: AtmosParams, grade: GradeParams, time: number) {
    const r = this.renderer;
    r.setRenderTarget(this.scene);
    r.clear();
    r.render(scene, camera);

    // --- atmosphere
    const au = this.atmos.material.uniforms;
    au.tColor!.value = this.scene.texture;
    au.tDepth!.value = this.scene.depthTexture;
    (au.uInvProj!.value as THREE.Matrix4).copy(camera.projectionMatrixInverse);
    (au.uCamWorld!.value as THREE.Matrix4).copy(camera.matrixWorld);
    (au.uCamPos!.value as THREE.Vector3).copy(camera.position);
    (au.uFogColor!.value as THREE.Color).copy(atmos.fogColor);
    au.uFogDensity!.value = atmos.fogDensity;
    au.uFogFalloff!.value = atmos.fogFalloff;
    au.uInscatter!.value = atmos.inscatter;
    au.uShafts!.value = atmos.shafts;
    (au.uShaftColor!.value as THREE.Color).copy(atmos.shaftColor);
    const lp = camera.position.clone().addScaledVector(atmos.shaftDir, 10000).project(camera);
    const inFront = new THREE.Vector3().subVectors(camera.position.clone().addScaledVector(atmos.shaftDir, 10), camera.position).dot(camera.getWorldDirection(new THREE.Vector3())) > 0;
    (au.uLightUV!.value as THREE.Vector2).set(lp.x * 0.5 + 0.5, lp.y * 0.5 + 0.5);
    au.uLightOn!.value = inFront ? 1 : 0;
    this.atmos.render(r, this.atmosRT);

    // --- bloom
    const pf = this.prefilter.material.uniforms;
    pf.tIn!.value = this.atmosRT.texture;
    (pf.uTexel!.value as THREE.Vector2).set(0.5 / this.w, 0.5 / this.h);
    this.prefilter.render(r, this.bloomDown[0]!);
    for (let i = 1; i < this.bloomDown.length; i++) {
      const src = this.bloomDown[i - 1]!;
      const du = this.down.material.uniforms;
      du.tIn!.value = src.texture;
      (du.uTexel!.value as THREE.Vector2).set(1 / src.width, 1 / src.height);
      this.down.render(r, this.bloomDown[i]!);
    }
    const n = this.bloomDown.length;
    for (let i = n - 1; i >= 0; i--) {
      const uu = this.up.material.uniforms;
      const src = i === n - 1 ? this.bloomDown[i]! : this.bloomUp[i + 1]!;
      uu.tIn!.value = src.texture;
      uu.tPrev!.value = this.bloomDown[i]!.texture;
      uu.uHasPrev!.value = i === n - 1 ? 0 : 1;
      (uu.uTexel!.value as THREE.Vector2).set(0.5 / src.width, 0.5 / src.height);
      this.up.render(r, this.bloomUp[i]!);
    }

    // --- final
    const fu = this.final.material.uniforms;
    fu.tScene!.value = this.atmosRT.texture;
    fu.tBloom!.value = this.bloomUp[0]!.texture;
    fu.uBloom!.value = grade.bloom / n;
    fu.uExposure!.value = grade.exposure;
    (fu.uLift!.value as THREE.Color).copy(grade.lift);
    (fu.uGamma!.value as THREE.Color).copy(grade.gamma);
    (fu.uGain!.value as THREE.Color).copy(grade.gain);
    fu.uSat!.value = grade.saturation;
    fu.uContrast!.value = grade.contrast;
    (fu.uShadowTint!.value as THREE.Color).copy(grade.shadowTint);
    (fu.uHighTint!.value as THREE.Color).copy(grade.highTint);
    fu.uVignette!.value = grade.vignette;
    fu.uGrain!.value = grade.grain;
    fu.uTime!.value = time;
    fu.uShimmer!.value = grade.shimmer;
    fu.uCA!.value = grade.aberration;
    fu.uFade!.value = grade.fade;
    (fu.uFadeColor!.value as THREE.Color).copy(grade.fadeColor);
    fu.uLetterbox!.value = grade.letterbox;
    this.final.render(r, null);
  }

  dispose() {
    this.scene?.depthTexture?.dispose();
    this.scene?.dispose();
    this.atmosRT?.dispose();
    for (const t of [...this.bloomDown, ...this.bloomUp]) t.dispose();
    this.bloomDown = [];
    this.bloomUp = [];
  }
}
