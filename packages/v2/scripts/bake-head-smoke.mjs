import { writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { ImprovedNoise } from "three/addons/math/ImprovedNoise.js";
import { Euler, Quaternion, Vector3 } from "three";

// High-resolution smoke medium for the current head/shoulder study.
// Keep bounds and encoding in sync with smoke-character.ts and sculpt-volume.ts.
export const bakeHeadSmoke = async (shape) => {
  const size = 128,
    minimum = [-1, -1.1, -1.5],
    extent = [2, 2.6, 3.4];
  const density = new Float32Array(size ** 3);
  const bytes = new Uint8Array(size ** 3 * 2);
  const noise = new ImprovedNoise();
  const clamp = (x) => Math.max(0, Math.min(1, x));
  const smooth = (x, a, b) => {
    const t = clamp((x - a) / (b - a));
    return t * t * (3 - 2 * t);
  };
  const blend = (a, b, k) => {
    const h = Math.max(k - Math.abs(a - b), 0) / k;
    return Math.min(a, b) - h * h * k * 0.25;
  };
  for (let z = 0; z < size; z++)
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const px = minimum[0] + ((x + 0.5) / size) * extent[0],
          py = minimum[1] + ((y + 0.5) / size) * extent[1],
          pz = minimum[2] + ((z + 0.5) / size) * extent[2];
        const [body, tail, fin] = shape(Math.abs(px), py, pz);
        const sdf = blend(blend(body, tail, 0.08), fin, 0.12);
        if (sdf > 0.32) continue;
        const wx = noise.noise(px * 0.65 + 3, py * 0.65, pz * 0.65);
        const wy = noise.noise(px * 0.65, py * 0.65 + 7, pz * 0.65 + 4);
        const wz = noise.noise(px * 0.65 + 8, py * 0.65 + 2, pz * 0.65);
        const qx = px * 2.8 + wx * 0.55,
          qy = py * 2.8 + wy * 0.55,
          qz = pz * 0.65 + wz * 0.25;
        const fold =
          noise.noise(qx, qy, qz) +
          noise.noise(qx * 2.15 + 7, qy * 2.15, qz * 2.15) * 0.25;
        const sheet = Math.exp(-(((fold + 0.02) * 9) ** 2));
        const ridge =
          Math.exp(
            -(((noise.noise(qx * 3 + 4, qy * 3 + 7, qz * 3) + 0.08) * 15) ** 2)
          ) * sheet;
        const coherence =
          0.8 + 0.2 * noise.noise(px * 0.7 + 14, py * 0.7, pz * 0.7 + 7);
        const coreMask = 1 - smooth(sdf, -0.065, 0.02);
        const veilMask = 1 - smooth(sdf, -0.08, 0.13);
        const boundary =
          Math.exp(-((sdf / 0.035) ** 2)) *
          (0.25 + sheet * 0.35 + ridge * 0.12);
        const hazeDistance =
          sdf + noise.noise(qx * 0.6 + 8, qy * 0.6, qz * 0.6) * 0.04;
        const haze =
          Math.exp(-((Math.max(0, hazeDistance) / 0.2) ** 2)) *
          smooth(sdf, -0.06, 0.04) *
          smooth(py, 0.25, 0.8) *
          (0.12 + sheet * 0.08);
        density[(z * size + y) * size + x] =
          (coreMask * 0.34 +
            veilMask * (sheet * 0.1 + ridge * 0.04) +
            boundary +
            haze) *
          coherence;
      }
  const sample = (x, y, z) => {
    if (
      x < 0 ||
      y < 0 ||
      z < 0 ||
      x >= size - 1 ||
      y >= size - 1 ||
      z >= size - 1
    )
      return 0;
    const ix = Math.floor(x),
      iy = Math.floor(y),
      iz = Math.floor(z),
      fx = x - ix,
      fy = y - iy,
      fz = z - iz;
    let value = 0;
    for (let dz = 0; dz < 2; dz++)
      for (let dy = 0; dy < 2; dy++)
        for (let dx = 0; dx < 2; dx++)
          value +=
            density[((iz + dz) * size + iy + dy) * size + ix + dx] *
            (dx ? fx : 1 - fx) *
            (dy ? fy : 1 - fy) *
            (dz ? fz : 1 - fz);
    return value;
  };
  // Directional transmittance for the fixed main study view; no surface normal lighting.
  const rotation = new Quaternion().setFromEuler(new Euler(-0.1, 0.95, 0));
  rotation.premultiply(
    new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 0.45)
  );
  const light = new Vector3(-0.45, 1, -0.8)
    .normalize()
    .applyQuaternion(rotation.invert());
  const fillLight = new Vector3(0.9, 0.65, 0.1)
    .normalize()
    .applyQuaternion(rotation);
  const step = 0.105;
  const dx = ((light.x * step) / extent[0]) * size,
    dy = ((light.y * step) / extent[1]) * size,
    dz = ((light.z * step) / extent[2]) * size;
  const fillDx = ((fillLight.x * step) / extent[0]) * size,
    fillDy = ((fillLight.y * step) / extent[1]) * size,
    fillDz = ((fillLight.z * step) / extent[2]) * size;
  for (let z = 0; z < size; z++)
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const index = (z * size + y) * size + x,
          d = density[index];
        if (d < 0.001) continue;
        let depth = 0,
          fillDepth = 0;
        for (let i = 1; i <= 18; i++) {
          depth += sample(x + dx * i, y + dy * i, z + dz * i) * step;
          fillDepth +=
            sample(x + fillDx * i, y + fillDy * i, z + fillDz * i) * step;
        }
        const py = minimum[1] + ((y + 0.5) / size) * extent[1];
        const pz = minimum[2] + ((z + 0.5) / size) * extent[2];
        const forehead = smooth(py, 0.25, 0.7) * smooth(pz, 0.95, 1.55);
        bytes[index * 2] = Math.round(clamp(d / 2.25) * 255);
        bytes[index * 2 + 1] = Math.round(
          clamp(
            Math.exp(-depth * 5.5) +
              Math.exp(-fillDepth * 4.5) * forehead * 0.65
          ) * 255
        );
      }
  const compressed = gzipSync(bytes, { level: 9 });
  await writeFile(
    new URL("../public/assets/sunameri-study/head-smoke.bin", import.meta.url),
    bytes
  );
  await writeFile(
    new URL(
      "../public/assets/sunameri-study/head-smoke.bin.gz",
      import.meta.url
    ),
    compressed
  );
  console.log(
    `Head smoke: ${size}³ RG8, ${bytes.length} bytes, gzip ${compressed.length} bytes`
  );
};
