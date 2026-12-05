import * as THREE from "three";

import space from "./sculpt-space.json";

export const SWIM_RATE = 1.1;
export const TAIL_SAMPLES = 16;

// Preserve the length of the tail stock while a wave travels toward the flukes.
// Both the volume and its surface veils use these same moving cross-sections.
export const createTailRig = () => {
  const spine = new THREE.CatmullRomCurve3(
    space.spine.map(([y, z]) => new THREE.Vector3(0, y, z))
  );
  spine.arcLengthDivisions = 512;
  const rest = Array.from({ length: TAIL_SAMPLES }, (_, i) =>
    spine.getPointAt(i / (TAIL_SAMPLES - 1))
  );
  const current = rest.map((point) => point.clone());
  const lengths = rest.slice(1).map((point, i) => point.distanceTo(rest[i]));
  const distance = [0];
  lengths.forEach((length) => distance.push(distance.at(-1)! + length));
  const root = 1.65;
  const length = distance.at(-1)! - root;
  const frames = (points: THREE.Vector3[], result: THREE.Vector4[]) => {
    for (let i = 0; i < TAIL_SAMPLES; i++) {
      const before = points[Math.max(0, i - 1)],
        after = points[Math.min(TAIL_SAMPLES - 1, i + 1)];
      const dy = after.y - before.y,
        dz = after.z - before.z;
      const magnitude = Math.hypot(dy, dz);
      result[i].set(points[i].y, points[i].z, dy / magnitude, dz / magnitude);
    }
  };
  const restFrames = rest.map(() => new THREE.Vector4());
  const currentFrames = rest.map(() => new THREE.Vector4());
  frames(rest, restFrames);
  const update = (time: number) => {
    const start = THREE.MathUtils.smoothstep(time, 0, 2.4);
    current[0].copy(rest[0]);
    for (let i = 1; i < TAIL_SAMPLES; i++) {
      const progress = THREE.MathUtils.clamp(
        (distance[i] - root) / length,
        0,
        1
      );
      const restAngle = Math.atan2(
        rest[i].y - rest[i - 1].y,
        rest[i - 1].z - rest[i].z
      );
      const wave =
        0.68 * progress ** 0.85 * Math.sin(time * SWIM_RATE - progress * 1.05);
      const blend = start * THREE.MathUtils.smoothstep(progress, 0, 0.35);
      const angle = THREE.MathUtils.lerp(restAngle, wave, blend);
      current[i].set(
        0,
        current[i - 1].y + Math.sin(angle) * lengths[i - 1],
        current[i - 1].z - Math.cos(angle) * lengths[i - 1]
      );
    }
    frames(current, currentFrames);
  };
  update(0);
  return {
    uniforms: {
      uTailRest: { value: restFrames },
      uTailCurrent: { value: currentFrames },
    },
    update,
  };
};
