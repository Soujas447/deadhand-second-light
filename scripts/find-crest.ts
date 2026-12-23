/** Dev utility: find dune crests near the intended figure location (figure must silhouette against the distance). */
import { heightAt } from '../src/render/terrain';
const best: { x: number; z: number; h: number; prom: number }[] = [];
for (let z = 1500; z <= 2100; z += 10) for (let x = -250; x <= 250; x += 10) {
  const h = heightAt(x, z);
  // prominence toward monolith (-z) and away (+z): ground falls off in front of the figure
  const ahead = heightAt(x * 0.97, z - 60), behind = heightAt(x, z + 40);
  const prom = Math.min(h - ahead, h - behind);
  best.push({ x, z, h, prom });
}
best.sort((a, b) => b.prom - a.prom);
console.log(best.slice(0, 8).map((b) => `x=${b.x} z=${b.z} h=${b.h.toFixed(1)} prom=${b.prom.toFixed(1)}`).join('\n'));
