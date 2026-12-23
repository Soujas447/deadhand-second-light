import * as THREE from 'three';
import { CameraRig, FIGURE_POS } from './cameraRig';
import { createMonolith, MONOLITH, type MonolithHandles } from './monolith';
import { Pipeline, QUALITY, type Quality } from './pipeline';
import { createBeacons, createDust, createFigure, type Beacons, type Dust } from './props';
import { createEnvSkyScene, createSkyUniforms, type SkyUniforms } from './sky';
import { createTerrain } from './terrain';
import { Strikes } from './strikes';
import { Cities } from './cities';
import { softDot } from './textures';
import { BASE, approach, cloneParams, type VisualParams } from './visualDirector';

/**
 * Assembles the single environment and renders it. Owns no game logic: it is
 * driven entirely by VisualParams targets and camera shot commands.
 */
export class World {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly rig: CameraRig;
  readonly params: VisualParams = cloneParams(BASE);
  target: VisualParams = cloneParams(BASE);
  /** How fast params chase the target (1/s). The director changes this for cuts. */
  rate = 0.8;
  frozen = false;

  private pipeline: Pipeline;
  private sky: SkyUniforms;
  private sun: THREE.DirectionalLight;
  private second: THREE.DirectionalLight;
  private hemi: THREE.HemisphereLight;
  private monolith: MonolithHandles;
  private dust: Dust;
  private beacons: Beacons;
  readonly strikes = new Strikes(softDot(64));
  readonly cities = new Cities(softDot(64));
  private terrainMat: THREE.MeshStandardMaterial;
  private envScene: THREE.Scene;
  private pmrem: THREE.PMREMGenerator;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private envTimer = 0;
  private time = 0;
  readonly quality: Quality;

  constructor(canvas: HTMLCanvasElement, quality: Quality) {
    this.quality = quality;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality.pixelRatio));
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.autoClear = false;

    this.camera = new THREE.PerspectiveCamera(26, 16 / 9, 0.5, 30000);
    this.rig = new CameraRig(this.camera);

    this.sky = createSkyUniforms();
    this.pipeline = new Pipeline(this.renderer, quality, this.sky);
    this.envScene = createEnvSkyScene(this.sky);
    this.pmrem = new THREE.PMREMGenerator(this.renderer);

    const terrain = createTerrain(quality.terrainSegments);
    this.terrainMat = terrain.material as THREE.MeshStandardMaterial;
    this.scene.add(terrain);

    this.monolith = createMonolith();
    this.scene.add(this.monolith.group);

    const fig = createFigure();
    fig.position.copy(FIGURE_POS).add(new THREE.Vector3(0, -0.06, 0));
    fig.rotation.y = Math.atan2(-FIGURE_POS.x, -FIGURE_POS.z) + Math.PI;
    this.scene.add(fig);

    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(quality.shadowMap, quality.shadowMap);
    const sc = this.sun.shadow.camera;
    sc.left = -1700; sc.right = 1700; sc.top = 1700; sc.bottom = -1700; sc.near = 10; sc.far = 9000;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 1.2;
    this.sun.target.position.set(-250, 0, 900);
    this.scene.add(this.sun, this.sun.target);

    this.second = new THREE.DirectionalLight(0xffffff, 0);
    this.second.position.set(0, 60, -4000);
    this.scene.add(this.second);

    this.hemi = new THREE.HemisphereLight(0x8a6a50, 0x1a120c, 0.3);
    this.scene.add(this.hemi);

    this.dust = createDust(quality.dust);
    this.scene.add(this.dust.points);
    this.beacons = createBeacons();
    this.scene.add(this.beacons.points);
    this.scene.add(this.strikes.group);
    this.scene.add(this.cities.group);

    // Second Light direction: from the figure through the slit, just above the plinth.
    const sd = new THREE.Vector3(0, 46, MONOLITH.position.z).sub(FIGURE_POS).normalize();
    this.sky.uSecondDir.value.copy(sd);

    this.resize();
    this.apply(0);
    this.bakeEnv();
  }

  private resScale = 1;

  /** Performance governor hook: lowers internal render resolution only. */
  setResolutionScale(s: number) {
    this.resScale = s;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.quality.pixelRatio) * s);
    this.resize();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.quality.pixelRatio) * this.resScale);
    this.renderer.setSize(w, h, false);
    const pr = this.renderer.getPixelRatio();
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.pipeline.setSize(w * pr, h * pr);
  }

  private bakeEnv() {
    this.envRT?.dispose();
    this.envRT = this.pmrem.fromScene(this.envScene, 0, 0.1, 1000);
    this.scene.environment = this.envRT.texture;
  }

  /** Copy current params into all scene objects and uniforms. */
  private apply(dt: number) {
    const p = this.params;
    const s = this.sky;
    const el = THREE.MathUtils.degToRad(p.sunElevation), az = THREE.MathUtils.degToRad(p.sunAzimuth);
    s.uSunDir.value.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize();
    s.uSunColor.value.copy(p.sunColor);
    s.uSunIntensity.value = p.sunIntensity;
    s.uZenith.value.copy(p.zenith);
    s.uHorizon.value.copy(p.horizon);
    s.uGround.value.copy(p.ground);
    s.uHorizonGlowColor.value.copy(p.horizonGlowColor);
    s.uHorizonGlow.value = p.horizonGlow;
    s.uSecondColor.value.copy(p.secondColor);
    s.uSecondIntensity.value = p.secondIntensity;
    s.uSecondRadius.value = p.secondRadius;
    s.uStars.value = p.stars;
    s.uTime.value = this.time;

    this.sun.color.copy(p.sunColor);
    this.sun.intensity = p.sunLight;
    this.sun.position.copy(this.sun.target.position).addScaledVector(s.uSunDir.value, 5000);
    this.second.color.copy(p.secondColor);
    this.second.intensity = p.secondIntensity * 0.6;
    this.second.position.copy(s.uSecondDir.value).multiplyScalar(4000);
    this.hemi.intensity = p.ambient;
    this.hemi.color.copy(p.horizon).multiplyScalar(1.4);
    this.monolith.setSeams(p.seams);
    this.monolith.setSlit(p.slitColor, p.slitIntensity);
    this.monolith.material.envMapIntensity = p.envIntensity * 0.4;
    this.terrainMat.envMapIntensity = p.envIntensity * 0.3;
    this.dust.update(dt, this.camera, p.wind, p.dustBright, p.sunColor);
    this.beacons.update(this.time, p.beaconColor, p.beaconIntensity, p.beaconFlicker);
    this.rig.drift = p.drift;
  }

  /** Snap current params to target (for cuts). */
  snap() {
    const t = this.target;
    for (const k of Object.keys(t) as (keyof VisualParams)[]) {
      const v = t[k];
      if (v instanceof THREE.Color) (this.params[k] as THREE.Color).copy(v);
      else (this.params[k] as number) = v as number;
    }
  }

  frame(dt: number) {
    if (!this.frozen) this.time += dt;
    approach(this.params, this.target, dt, this.rate);
    this.rig.update(this.frozen ? 0 : dt);
    this.strikes.visibility = Math.max(0, 1 - this.params.fade) * (this.frozen ? 0 : 1);
    this.strikes.update(this.frozen ? 0 : dt, this.camera);
    this.cities.visibility = this.strikes.visibility;
    this.cities.update(this.frozen ? 0 : dt, this.renderer.domElement.height);
    this.apply(this.frozen ? 0 : dt);
    this.envTimer += dt;
    if (this.envTimer > 3.0) {
      this.envTimer = 0;
      this.bakeEnv();
    }
    const p = this.params;
    this.pipeline.render(
      this.scene,
      this.camera,
      { fogColor: p.fogColor, fogDensity: p.fogDensity, fogFalloff: p.fogFalloff, inscatter: p.inscatter, shafts: p.shafts, shaftColor: p.shaftColor, shaftDir: p.secondIntensity > 0.3 ? this.sky.uSecondDir.value : this.sky.uSunDir.value },
      p,
      this.time,
    );
  }
}

export function pickQuality(): Quality {
  const q = new URLSearchParams(location.search).get('q');
  if (q === 'high' || q === 'medium' || q === 'low') return QUALITY[q];
  // Heuristic: small screens / low core counts start at medium; runtime governor can drop further.
  const cores = navigator.hardwareConcurrency || 4;
  const mobile = /Mobi|Android/i.test(navigator.userAgent);
  if (mobile) return QUALITY.low;
  if (cores <= 4) return QUALITY.medium;
  return QUALITY.high;
}
