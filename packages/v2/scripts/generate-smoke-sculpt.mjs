import { writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { bakeHeadSmoke } from "./bake-head-smoke.mjs";
import {
  BufferGeometry,
  BufferAttribute,
  DataUtils,
  MeshBasicMaterial,
} from "three";
import { MarchingCubes } from "three/addons/objects/MarchingCubes.js";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";

// Sculpt an original, continuous volume from the profile icon's silhouette.
// Export a smooth GLB surface and RGBA distance data used to seed the edge wisps.
// Keep dimensions and bounds in sync with scene/sculpt-volume.ts.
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

// A single loft carries the back and belly continuously into the tail stock.
// [longitudinal position, half width, upper height, centre height, lower height]
// The forehead is full above the eye; the jaw is a much shallower continuation
// of the belly. A symmetric cap gave the study a tall, triangular face.
const stations = [
  [-3.25, 0.075, 0.09, 1.06, 0.09],
  [-2.9, 0.12, 0.145, 0.93, 0.145],
  [-2.5, 0.18, 0.23, 0.66, 0.23],
  [-2.0, 0.29, 0.42, 0.35, 0.32],
  [-1.4, 0.46, 0.76, 0.14, 0.44],
  [-0.75, 0.61, 1.02, 0.08, 0.57],
  [0, 0.7, 1.08, 0.12, 0.67],
  [0.65, 0.72, 1.05, 0.15, 0.7],
  [1.05, 0.71, 0.88, 0.26, 0.59],
  [1.28, 0.59, 0.76, 0.27, 0.51],
  [1.47, 0.34, 0.46, 0.23, 0.31],
  [1.58, 0.005, 0.01, 0.18, 0.01],
];
const profile = (z, channel) => {
  let i = 0;
  while (i < stations.length - 2 && z > stations[i + 1][0]) i++;
  const a = stations[i],
    b = stations[i + 1];
  const before = stations[Math.max(0, i - 1)],
    after = stations[Math.min(stations.length - 1, i + 2)];
  const span = b[0] - a[0],
    t = clamp((z - a[0]) / span, 0, 1);
  const m0 = ((b[channel] - before[channel]) / (b[0] - before[0])) * span;
  const m1 = ((after[channel] - a[channel]) / (after[0] - a[0])) * span;
  return (
    (2 * t * t * t - 3 * t * t + 1) * a[channel] +
    (t * t * t - 2 * t * t + t) * m0 +
    (-2 * t * t * t + 3 * t * t) * b[channel] +
    (t * t * t - t * t) * m1
  );
};
const shape = (x, y, z) => {
  const rx = Math.max(0.005, profile(z, 1));
  const cy = profile(z, 3);
  const ry = Math.max(0.01, profile(z, y < cy ? 4 : 2));
  // A true ellipsoidal end cap has a round nose. Interpolating a radius
  // down to zero with a finite slope would produce a cone at the forehead.
  const capHeight = y < 0.15 ? 0.7 : 1.05;
  const capX = x / 0.72,
    capY = (y - 0.15) / capHeight,
    capZ = (z - 0.65) / 1.03;
  const k0 = Math.hypot(capX, capY, capZ);
  const k1 = Math.hypot(capX / 0.72, capY / capHeight, capZ / 1.03);
  const cap = (k0 * (k0 - 1)) / Math.max(k1, 0.0001);
  const trunk =
    z > 0.65
      ? cap
      : Math.max(
          (Math.hypot(x / rx, (y - cy) / ry) - 1) * Math.min(rx, ry),
          -3.25 - z
        );
  const body = Math.max(trunk, -1.65 - z);
  const peduncle = Math.max(trunk, z + 1.05);
  const fluke = leaf(
    Math.abs(x),
    y,
    z,
    [0, 1.06, -3.2],
    [1.25, 1.37, -3.78],
    0.33,
    0.105,
    0.1
  );
  const fin = leaf(
    x,
    y,
    z,
    [0.48, -0.27, 0.43],
    [1.48, -1.4, -1.65],
    0.34,
    0.12,
    -0.13
  );
  return [body, blend(peduncle, fluke, 0.16), fin];
};

for (let z = 0; z < dimensions[2]; z++)
  for (let y = 0; y < dimensions[1]; y++)
    for (let x = 0; x < dimensions[0]; x++) {
      const px = minimum[0] + ((x + 0.5) / dimensions[0]) * extent[0];
      const py = minimum[1] + ((y + 0.5) / dimensions[1]) * extent[1];
      const pz = minimum[2] + ((z + 0.5) / dimensions[2]) * extent[2];
      const parts = shape(px, py, pz);
      const eye =
        0.65 *
        Math.exp(
          -(
            ((Math.abs(px) - 0.64) / 0.1) ** 2 +
            ((py - 0.31) / 0.09) ** 2 +
            ((pz - 1.05) / 0.13) ** 2
          ) * 1.7
        );
      const mouthY =
        -0.065 +
        0.1 * (px / 0.62) ** 2 +
        0.05 * Math.exp(-(((px - 0.05) / 0.22) ** 2));
      const mouthZ =
        0.65 +
        1.03 *
          Math.sqrt(
            Math.max(0, 1 - (px / 0.72) ** 2 - ((mouthY - 0.15) / 0.7) ** 2)
          );
      const mouth =
        Math.exp(
          -(((py - mouthY) / 0.022) ** 2 + ((pz - mouthZ) / 0.06) ** 2)
        ) *
        Math.max(0, 1 - (Math.abs(px) / 0.62) ** 6) *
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
  new URL(
    "../public/assets/sunameri-study/sunameri-volume.bin",
    import.meta.url
  ),
  raw
);
await writeFile(
  new URL(
    "../public/assets/sunameri-study/sunameri-volume.bin.gz",
    import.meta.url
  ),
  compressed
);
console.log(
  `Wrote ${bytes.byteLength} bytes (${dimensions.join(" × ")}, RGBA16F), gzip ${compressed.byteLength} bytes`
);

// Export the same sculpt as a GLB for independent geometry inspection.
// The browser integrates smoke through the distance field produced above.
const resolution = 96;
const cubes = new MarchingCubes(
  resolution,
  new MeshBasicMaterial(),
  false,
  false,
  60000
);
cubes.isolation = 0;
for (let z = 0; z < resolution; z++)
  for (let y = 0; y < resolution; y++)
    for (let x = 0; x < resolution; x++) {
      const px = minimum[0] + (x / resolution) * extent[0];
      const py = minimum[1] + (y / resolution) * extent[1];
      const pz = minimum[2] + (z / resolution) * extent[2];
      const parts = shape(px, py, pz);
      const fin = shape(Math.abs(px), py, pz)[2];
      cubes.field[(z * resolution + y) * resolution + x] = -blend(
        blend(parts[0], parts[1], 0.25),
        fin,
        0.16
      );
    }
cubes.update();
if (!cubes.count || cubes.count > 180000)
  throw new Error("Invalid character mesh size");
const positions = cubes.positionArray.slice(0, cubes.count * 3);
const normals = cubes.normalArray.slice(0, cubes.count * 3);
for (let i = 0; i < positions.length; i += 3) {
  for (let axis = 0; axis < 3; axis++) {
    positions[i + axis] =
      minimum[axis] + (positions[i + axis] + 1) * 0.5 * extent[axis];
    normals[i + axis] /= extent[axis];
  }
  const length = Math.hypot(normals[i], normals[i + 1], normals[i + 2]);
  if (!Number.isFinite(length) || length < 1e-6)
    throw new Error("Invalid sculpt normal");
  for (let axis = 0; axis < 3; axis++) normals[i + axis] /= length;
}
const source = new BufferGeometry();
source.setAttribute("position", new BufferAttribute(positions, 3));
source.setAttribute("normal", new BufferAttribute(normals, 3));
const mesh = mergeVertices(source, 1e-5);
mesh.computeBoundingBox();
const pos = mesh.getAttribute("position").array;
const norm = mesh.getAttribute("normal").array;
const index = mesh.index.array;
const arrays = [pos, norm, index],
  views = [];
let offset = 0;
const chunks = arrays.map((array) => {
  const data = Buffer.from(array.buffer, array.byteOffset, array.byteLength);
  views.push({ buffer: 0, byteOffset: offset, byteLength: data.length });
  const padded = Buffer.alloc(Math.ceil(data.length / 4) * 4);
  data.copy(padded);
  offset += padded.length;
  return padded;
});
const binary = Buffer.concat(chunks);
const gltf = {
  asset: { version: "2.0", generator: "YEND.DEV procedural sunameri" },
  scene: 0,
  scenes: [{ nodes: [0] }],
  nodes: [{ mesh: 0, name: "Sunameri" }],
  meshes: [
    {
      primitives: [
        { attributes: { POSITION: 0, NORMAL: 1 }, indices: 2, material: 0 },
      ],
    },
  ],
  materials: [
    {
      name: "Sculpt inspection",
      pbrMetallicRoughness: {
        baseColorFactor: [0.94, 0.94, 0.94, 1],
        metallicFactor: 0,
        roughnessFactor: 0.5,
      },
    },
  ],
  buffers: [{ byteLength: binary.length }],
  bufferViews: views,
  accessors: [
    {
      bufferView: 0,
      componentType: 5126,
      count: pos.length / 3,
      type: "VEC3",
      min: mesh.boundingBox.min.toArray(),
      max: mesh.boundingBox.max.toArray(),
    },
    {
      bufferView: 1,
      componentType: 5126,
      count: norm.length / 3,
      type: "VEC3",
    },
    {
      bufferView: 2,
      componentType: index.BYTES_PER_ELEMENT === 2 ? 5123 : 5125,
      count: index.length,
      type: "SCALAR",
    },
  ],
};
const jsonBytes = Buffer.from(JSON.stringify(gltf));
const json = Buffer.alloc(Math.ceil(jsonBytes.length / 4) * 4, 32);
jsonBytes.copy(json);
const header = Buffer.alloc(12);
header.writeUInt32LE(0x46546c67, 0);
header.writeUInt32LE(2, 4);
header.writeUInt32LE(28 + json.length + binary.length, 8);
const jsonHeader = Buffer.alloc(8);
jsonHeader.writeUInt32LE(json.length, 0);
jsonHeader.writeUInt32LE(0x4e4f534a, 4);
const binHeader = Buffer.alloc(8);
binHeader.writeUInt32LE(binary.length, 0);
binHeader.writeUInt32LE(0x004e4942, 4);
const glb = Buffer.concat([header, jsonHeader, json, binHeader, binary]);
await writeFile(
  new URL("../public/assets/sunameri-study/sunameri.glb", import.meta.url),
  glb
);
console.log(
  `Sculpt: ${pos.length / 3} vertices, ${index.length / 3} triangles, ${glb.length} bytes`
);
source.dispose();
mesh.dispose();
cubes.geometry.dispose();
cubes.material.dispose();

await bakeHeadSmoke(shape);
