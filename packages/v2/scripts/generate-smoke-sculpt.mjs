import { writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { bakeHeadSmoke } from "./bake-head-smoke.mjs";
import space from "../src/features/mist-portfolio/scene/sculpt-space.json" with { type: "json" };
import {
  BufferGeometry,
  CatmullRomCurve3,
  Vector3,
  BufferAttribute,
  DataUtils,
  MeshBasicMaterial,
} from "three";
import { MarchingCubes } from "three/addons/objects/MarchingCubes.js";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";

// Sculpt an original, continuous volume from the profile icon's silhouette.
// Export a smooth GLB surface and RGBA distance data used to seed the edge wisps.
// Keep dimensions and bounds in sync with scene/sculpt-volume.ts.
const dimensions = space.dimensions;
const { minimum, extent } = space;
const bytes = new Uint16Array(
  dimensions[0] * dimensions[1] * dimensions[2] * 4
);
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const blend = (a, b, k) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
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
// The reference's centreline bends back toward the forehead at the tail.
// A radius keyed only by z cannot represent that turn. Sweep an elliptical
// cross-section along a continuous curve while retaining the existing head.
const spineControls = [
  [0.08, -0.75, 0.61, 1.02, 0.57],
  [0.186, -1.83, 0.56, 0.84, 0.5],
  [0.36, -2.905, 0.46, 0.66, 0.41],
  [0.842, -3.91, 0.32, 0.42, 0.28],
  [1.53, -4.307, 0.18, 0.25, 0.17],
  [2.13, -4.203, 0.105, 0.13, 0.11],
  [2.295, -3.861, 0.07, 0.085, 0.085],
];
const spine = new CatmullRomCurve3(
  spineControls.map(([y, z]) => new Vector3(0, y, z))
);
const spineLength = spine.getLength();
const radiiAt = (t) => {
  const u = t * (spineControls.length - 1),
    i = Math.min(spineControls.length - 2, Math.floor(u)),
    f = u - i;
  const before = spineControls[Math.max(0, i - 1)],
    a = spineControls[i],
    b = spineControls[i + 1],
    after = spineControls[Math.min(spineControls.length - 1, i + 2)];
  return [2, 3, 4].map((channel) =>
    Math.max(
      0.025,
      (2 * f ** 3 - 3 * f * f + 1) * a[channel] +
        (f ** 3 - 2 * f * f + f) * (b[channel] - before[channel]) * 0.5 +
        (-2 * f ** 3 + 3 * f * f) * b[channel] +
        (f ** 3 - f * f) * (after[channel] - a[channel]) * 0.5
    )
  );
};
const spineSteps = 64;
const spineSegments = Array.from({ length: spineSteps }, (_, i) => {
  const a = spine.getPoint(i / spineSteps),
    b = spine.getPoint((i + 1) / spineSteps);
  const dy = b.y - a.y,
    dz = b.z - a.z,
    length = Math.hypot(dy, dz);
  const ra = radiiAt(i / spineSteps),
    rb = radiiAt((i + 1) / spineSteps);
  return {
    y: a.y,
    z: a.z,
    dy,
    dz,
    length,
    ny: -dz / length,
    nz: dy / length,
    ra,
    rb,
    maxRadius: Math.max(...ra, ...rb) + 0.02,
    index: i,
  };
});
const curvedTrunk = (x, y, z) => {
  let closest = Infinity,
    selected = spineSegments[0],
    fraction = 0;
  // Find the centreline first, then evaluate one continuous cross-section.
  // Unioning short elliptical capsules scalloped the surface at every join.
  for (const segment of spineSegments) {
    const f = clamp(
      ((y - segment.y) * segment.dy + (z - segment.z) * segment.dz) /
        segment.length ** 2,
      0,
      1
    );
    const py = y - segment.y - segment.dy * f,
      pz = z - segment.z - segment.dz * f;
    const distance = py * py + pz * pz;
    if (distance < closest) {
      closest = distance;
      selected = segment;
      fraction = f;
    }
  }
  const s = selected,
    f = fraction,
    progress = (s.index + f) / spineSteps;
  const py = y - s.y - s.dy * f,
    pz = z - s.z - s.dz * f;
  const radial = py * s.ny + pz * s.nz;
  const rx = s.ra[0] + (s.rb[0] - s.ra[0]) * f;
  const side = radial < 0 ? 2 : 1,
    ry = s.ra[side] + (s.rb[side] - s.ra[side]) * f;
  const capRadius = Math.min(rx, ry);
  const axial =
    progress === 0 || progress === 1 ? (py * s.dy + pz * s.dz) / s.length : 0;
  return [
    (Math.hypot(x / rx, radial / ry, axial / capRadius) - 1) * capRadius,
    progress,
  ];
};
// Thin, curved fluke lobes in their own 3D frame. The lifted tail twists the
// plane of the flukes; using world-Y thickness made them flattened spikes.
const sculptFin = (rootPosition, tip, planeNormal, width, thickness, bow) => {
  const root = new Vector3(...rootPosition),
    end = new Vector3(...tip);
  const axis = end.clone().sub(root).normalize();
  const side = new Vector3().crossVectors(planeNormal, axis).normalize();
  const control = root.clone().lerp(end, 0.5).addScaledVector(side, bow);
  // Solve the closest point on the actual quadratic curve. A chain of short
  // capsules left notches along the thin leading and trailing edges.
  const a = root.toArray();
  const b = control.clone().sub(root).multiplyScalar(2).toArray();
  const c = end.clone().add(root).addScaledVector(control, -2).toArray();
  const span = end.clone().sub(root),
    lengthSquared = span.lengthSq();
  const normal = planeNormal.clone().normalize();
  return (x, y, z) => {
    const px = x - a[0],
      py = y - a[1],
      pz = z - a[2];
    let t = clamp(
      (px * span.x + py * span.y + pz * span.z) / lengthSquared,
      0,
      1
    );
    for (let i = 0; i < 5; i++) {
      const qx = b[0] * t + c[0] * t * t - px,
        qy = b[1] * t + c[1] * t * t - py,
        qz = b[2] * t + c[2] * t * t - pz;
      const tx = b[0] + 2 * c[0] * t,
        ty = b[1] + 2 * c[1] * t,
        tz = b[2] + 2 * c[2] * t;
      const denominator =
        tx * tx + ty * ty + tz * tz + 2 * (qx * c[0] + qy * c[1] + qz * c[2]);
      t = clamp(
        t - (qx * tx + qy * ty + qz * tz) / Math.max(denominator, 0.001),
        0,
        1
      );
    }
    const qx = px - b[0] * t - c[0] * t * t,
      qy = py - b[1] * t - c[1] * t * t,
      qz = pz - b[2] * t - c[2] * t * t;
    let tx = b[0] + 2 * c[0] * t,
      ty = b[1] + 2 * c[1] * t,
      tz = b[2] + 2 * c[2] * t;
    const length = Math.hypot(tx, ty, tz);
    tx /= length;
    ty /= length;
    tz /= length;
    let sx = normal.y * tz - normal.z * ty,
      sy = normal.z * tx - normal.x * tz,
      sz = normal.x * ty - normal.y * tx;
    const sideLength = Math.hypot(sx, sy, sz);
    sx /= sideLength;
    sy /= sideLength;
    sz /= sideLength;
    const nx = ty * sz - tz * sy,
      ny = tz * sx - tx * sz,
      nz = tx * sy - ty * sx;
    const u = qx * sx + qy * sy + qz * sz,
      v = qx * nx + qy * ny + qz * nz;
    const cap = t === 0 || t === 1 ? qx * tx + qy * ty + qz * tz : 0;
    const sine = Math.sin(Math.PI * t);
    const radius = 0.025 + width * sine ** 0.8 * (1 - t * 0.22),
      depth = 0.022 + thickness * sine ** 0.65;
    return (
      (Math.hypot(u / radius, v / depth, cap / depth) - 1) *
      Math.min(radius, depth)
    );
  };
};
const [leftFluke, rightFluke, pectoral] = space.appendages.map(
  ({ root, tip, normal, width, thickness, bow }) =>
    sculptFin(
      root,
      tip,
      new Vector3(...normal).normalize(),
      width,
      thickness,
      bow
    )
);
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
  const [curveDistance, progress] =
    z < -0.55 ? curvedTrunk(x, y, z) : [trunk, 0];
  const t = clamp((-z - 0.55) / 0.85, 0, 1),
    curveWeight = t * t * (3 - 2 * t);
  const connected = trunk * (1 - curveWeight) + curveDistance * curveWeight;
  const body = Math.max(connected, (progress - 0.35) * spineLength);
  const peduncle = Math.max(connected, (0.2 - progress) * spineLength);
  const fluke = Math.min(leftFluke(x, y, z), rightFluke(x, y, z));
  const fin = pectoral(x, y, z);
  return [body, blend(peduncle, fluke, 0.16), fin];
};

// Check actual thickness inside the new curved torso before serializing it.
for (const [y, z] of [
  [0.36, -2.905],
  [0.842, -3.91],
]) {
  const parts = shape(0, y, z);
  if (Math.min(parts[0], parts[1]) > -0.2)
    throw new Error("Curved torso lost its solid interior");
}

for (let z = 0; z < dimensions[2]; z++)
  for (let y = 0; y < dimensions[1]; y++)
    for (let x = 0; x < dimensions[0]; x++) {
      const px = minimum[0] + ((x + 0.5) / dimensions[0]) * extent[0];
      const py = minimum[1] + ((y + 0.5) / dimensions[1]) * extent[1];
      const pz = minimum[2] + ((z + 0.5) / dimensions[2]) * extent[2];
      const parts = shape(px, py, pz);
      const eye =
        0.32 *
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
          -(((py - mouthY) / 0.035) ** 2 + ((pz - mouthZ) / 0.075) ** 2)
        ) *
        Math.max(0, 1 - (Math.abs(px) / 0.5) ** 4) *
        0.2;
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
const resolution = 128;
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
      const fin = pectoral(Math.abs(px), py, pz);
      cubes.field[(z * resolution + y) * resolution + x] = -blend(
        blend(parts[0], parts[1], 0.08),
        fin,
        0.12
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
const mesh = mergeVertices(source, 1e-5);
mesh.computeVertexNormals();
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
