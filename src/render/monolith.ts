import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { monolithMaps } from './textures';

/**
 * The hero asset: two colossal obsidian slabs separated by a narrow slit.
 * The slit is the visual thesis of the game — the Second Light emerges through it.
 *
 * Dimensions (metres): each slab 84 w x 560 h x 38 d, gap 7 m, on a low plinth.
 */
export const MONOLITH = {
  slabW: 84,
  height: 560,
  depth: 38,
  gap: 7,
  position: new THREE.Vector3(0, 0, 0),
};

export interface MonolithHandles {
  group: THREE.Group;
  material: THREE.MeshPhysicalMaterial;
  slitMaterial: THREE.MeshBasicMaterial;
  /** 0..1 vermilion inlay intensity */
  setSeams(v: number): void;
  /** HDR colour of the slit core */
  setSlit(color: THREE.Color, intensity: number): void;
}

export function createMonolith(): MonolithHandles {
  const { slabW, height, depth, gap } = MONOLITH;
  const maps = monolithMaps(256, 1024);
  maps.normal.repeat.set(1, 1);

  const material = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0.012, 0.012, 0.014),
    roughness: 0.14,
    metalness: 0.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.12,
    reflectivity: 0.6,
    normalMap: maps.normal,
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughnessMap: maps.rough,
    emissive: new THREE.Color(0.85, 0.12, 0.04),
    emissiveMap: maps.seams,
    emissiveIntensity: 0,
    envMapIntensity: 0.4,
  });

  const group = new THREE.Group();
  group.name = 'monolith';
  const slabGeo = new RoundedBoxGeometry(slabW, height, depth, 5, 3.2);
  // UVs: map texture once over the face height; RoundedBox gives 0..1 per face.
  for (const side of [-1, 1]) {
    const slab = new THREE.Mesh(slabGeo, material);
    slab.position.set(side * (slabW / 2 + gap / 2), height / 2, 0);
    // Very slight inward lean: monumental, not mechanical.
    slab.rotation.z = side * -0.0035;
    slab.castShadow = true;
    slab.receiveShadow = true;
    group.add(slab);
  }

  // Plinth: broad, low, rougher stone.
  const plinthMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.035, 0.032, 0.03), roughness: 0.85, normalMap: maps.normal, normalScale: new THREE.Vector2(0.4, 0.4) });
  const plinth = new THREE.Mesh(new RoundedBoxGeometry(slabW * 2 + gap + 60, 10, depth + 70, 2, 2), plinthMat);
  plinth.position.y = -0.5;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  group.add(plinth);
  const step = new THREE.Mesh(new RoundedBoxGeometry(slabW * 2 + gap + 140, 4, depth + 150, 2, 1.5), plinthMat);
  step.position.y = -3.2;
  step.receiveShadow = true;
  group.add(step);

  // The slit core: an unlit HDR strip deep inside the gap. Invisible (black) until lit.
  const slitMaterial = new THREE.MeshBasicMaterial({ color: new THREE.Color(0, 0, 0), toneMapped: false });
  const slit = new THREE.Mesh(new THREE.PlaneGeometry(gap * 0.9, height - 12), slitMaterial);
  slit.position.set(0, height / 2 + 4, -depth * 0.25);
  group.add(slit);

  group.position.copy(MONOLITH.position);

  return {
    group,
    material,
    slitMaterial,
    setSeams(v: number) {
      material.emissiveIntensity = v * 6.0;
    },
    setSlit(color: THREE.Color, intensity: number) {
      slitMaterial.color.copy(color).multiplyScalar(intensity);
    },
  };
}
