import { writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { DataUtils } from "three";

// Sculpt an original, continuous volume from the profile icon's silhouette.
// No triangle surface is displayed. RGBA stores torso, tail, one mirrored fin, and facial shadow.
// Keep dimensions and bounds in sync with scene/volume.ts.
const dimensions = [96, 80, 128];
const minimum = [-3, -2.2, -4.4];
const extent = [6, 5, 7.4];
const bytes = new Uint16Array(
  dimensions[0] * dimensions[1] * dimensions[2] * 4
);
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const blend = (a, b, k) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
const ellipsoid = (x, y, z, rx, ry, rz) => {
  const k0 = Math.hypot(x / rx, y / ry, z / rz);
  const k1 = Math.hypot(x / (rx * rx), y / (ry * ry), z / (rz * rz));
  return (k0 * (k0 - 1)) / Math.max(k1, 0.0001);
};

// Swept leaf, with a curved centreline and a round, tapering cross-section.
const leaf = (x, y, z, root, tip, width, thickness, bow) => {
  const dx = tip[0] - root[0],
    dy = tip[1] - root[1],
    dz = tip[2] - root[2];
  const length = Math.hypot(dx, dy, dz);
  const t = clamp(
    ((x - root[0]) * dx + (y - root[1]) * dy + (z - root[2]) * dz) /
      (length * length),
    0.001,
    0.999
  );
  const sine = Math.sin(t * Math.PI);
  const px = x - root[0] - dx * t,
    py = y - root[1] - dy * t - bow * sine,
    pz = z - root[2] - dz * t;
  const side = (px * dz - pz * dx) / Math.hypot(dx, dz);
  const radius = width * Math.pow(sine, 0.65) * (1 - t * 0.35) + 0.012;
  const depth = thickness * Math.pow(sine, 0.6) + 0.012;
  const cross =
    (Math.hypot(side / radius, py / depth) - 1) * Math.min(radius, depth);
  const cap = Math.max(
    -((x - root[0]) * dx + (y - root[1]) * dy + (z - root[2]) * dz) / length,
    ((x - tip[0]) * dx + (y - tip[1]) * dy + (z - tip[2]) * dz) / length
  );
  return Math.max(cross, cap);
};

const shape = (x, y, z) => {
  let body = ellipsoid(x, y - 0.08, z - 0.48, 0.83, 0.97, 1.58);
  body = blend(body, ellipsoid(x, y + 0.04, z + 0.5, 0.57, 0.62, 0.95), 0.4);
  let tail = 1;
  for (let i = 0; i < 9; i++) {
    const t = i / 8,
      radius = 0.29 * (1 - t) + 0.085;
    tail = blend(
      tail,
      ellipsoid(
        x,
        y - (0.05 + 1.05 * t * t),
        z - (-1.35 - 1.45 * t),
        radius,
        radius * 1.1,
        0.31
      ),
      0.19
    );
  }
  tail = blend(
    tail,
    leaf(
      Math.abs(x),
      y,
      z,
      [0, 1.08, -2.74],
      [1.4, 1.57, -3.45],
      0.4,
      0.13,
      -0.04
    ),
    0.14
  );
  const fin = leaf(
    x,
    y,
    z,
    [0.48, -0.23, 0.28],
    [1.78, -1.03, -1.24],
    0.42,
    0.15,
    -0.12
  );
  return [body, tail, fin];
};

for (let z = 0; z < dimensions[2]; z++)
  for (let y = 0; y < dimensions[1]; y++)
    for (let x = 0; x < dimensions[0]; x++) {
      const px = minimum[0] + ((x + 0.5) / dimensions[0]) * extent[0];
      const py = minimum[1] + ((y + 0.5) / dimensions[1]) * extent[1];
      const pz = minimum[2] + ((z + 0.5) / dimensions[2]) * extent[2];
      const parts = shape(px, py, pz);
      const eye = Math.exp(
        -(
          ((Math.abs(px) - 0.66) / 0.13) ** 2 +
          ((py - 0.26) / 0.1) ** 2 +
          ((pz - 1.36) / 0.16) ** 2
        ) * 1.7
      );
      const mouthZ = 0.48 + 1.58 * Math.sqrt(Math.max(0, 1 - (px / 0.87) ** 2));
      const mouthY = 0.24 - 0.18 * Math.pow(Math.abs(px) / 0.65, 1.5);
      const mouth =
        Math.exp(-(((py - mouthY) / 0.035) ** 2 + ((pz - mouthZ) / 0.1) ** 2)) *
        Math.max(0, 1 - (Math.abs(px) / 0.65) ** 4) *
        0.45;
      const index = ((z * dimensions[1] + y) * dimensions[0] + x) * 4;
      for (let part = 0; part < 3; part++)
        bytes[index + part] = DataUtils.toHalfFloat(clamp(parts[part], -1, 1));
      bytes[index + 3] = DataUtils.toHalfFloat(
        clamp(Math.max(eye, mouth), 0, 1)
      );
    }
// Validate the serialized representation too: all three shapes need an interior.
for (let part = 0; part < 3; part++) {
  let interior = false;
  for (let i = part; i < bytes.length; i += 4) {
    const value = DataUtils.fromHalfFloat(bytes[i]);
    if (!Number.isFinite(value) || value < -1 || value > 1)
      throw new Error("Invalid distance encoding");
    if (value < -0.015) interior = true;
  }
  if (!interior) throw new Error(`Missing interior in joint ${part}`);
}
const raw = new Uint8Array(bytes.buffer);
const compressed = gzipSync(raw, { level: 9 });
await writeFile(
  new URL("../public/assets/mist/sunameri-volume.bin", import.meta.url),
  raw
);
await writeFile(
  new URL("../public/assets/mist/sunameri-volume.bin.gz", import.meta.url),
  compressed
);
console.log(
  `Wrote ${bytes.byteLength} bytes (${dimensions.join(" × ")}, RGBA16F), gzip ${compressed.byteLength} bytes`
);
