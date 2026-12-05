import * as THREE from "three";
import { ImprovedNoise } from "three/addons/math/ImprovedNoise.js";

import sculptSpace from "./sculpt-space.json";

// The trails follow the same 3D body, then gradually drift away from its surface.
export const createSculptTrails = (
  field: THREE.Data3DTexture,
  mobile: boolean
) => {
  const [nx, ny, nz] = sculptSpace.dimensions;
  const encoded = field.image.data as Uint16Array;
  const data = Float32Array.from(
    encoded,
    (value) => (THREE.DataUtils.fromHalfFloat(value) + 1) * 127.5
  );
  const blend = (a: number, b: number, k: number) => {
    const h = Math.max(k - Math.abs(a - b), 0) / k;
    return Math.min(a, b) - h * h * k * 0.25;
  };
  const read = (x: number, y: number, z: number) => {
    const index = ((z * ny + y) * nx + x) * 4;
    const mirror = ((z * ny + y) * nx + (nx - 1 - x)) * 4;
    return blend(
      blend(data[index], data[index + 1], 0.08 * 127.5),
      Math.min(data[index + 2], data[mirror + 2]),
      0.12 * 127.5
    );
  };
  const distance = (p: THREE.Vector3) => {
    const x = THREE.MathUtils.clamp(((p.x + 3) / 6) * nx - 0.5, 0, nx - 1.001);
    const y = THREE.MathUtils.clamp(
      ((p.y - sculptSpace.minimum[1]) / sculptSpace.extent[1]) * ny - 0.5,
      0,
      ny - 1.001
    );
    const z = THREE.MathUtils.clamp(
      ((p.z - sculptSpace.minimum[2]) / sculptSpace.extent[2]) * nz - 0.5,
      0,
      nz - 1.001
    );
    const ix = Math.floor(x),
      iy = Math.floor(y),
      iz = Math.floor(z);
    let value = 0;
    for (let dz = 0; dz < 2; dz++)
      for (let dy = 0; dy < 2; dy++)
        for (let dx = 0; dx < 2; dx++)
          value +=
            read(ix + dx, iy + dy, iz + dz) *
            (dx ? x - ix : 1 - x + ix) *
            (dy ? y - iy : 1 - y + iy) *
            (dz ? z - iz : 1 - z + iz);
    return (value / 255) * 2 - 1;
  };
  const probe = new THREE.Vector3();
  const gradient = (p: THREE.Vector3, n: THREE.Vector3) => {
    probe.copy(p);
    probe.x += 0.09;
    const x1 = distance(probe);
    probe.x -= 0.18;
    const x0 = distance(probe);
    probe.copy(p);
    probe.y += 0.09;
    const y1 = distance(probe);
    probe.y -= 0.18;
    const y0 = distance(probe);
    probe.copy(p);
    probe.z += 0.09;
    const z1 = distance(probe);
    probe.z -= 0.18;
    const z0 = distance(probe);
    return n.set(x1 - x0, y1 - y0, z1 - z0).normalize();
  };
  const candidates: number[] = [];
  for (let z = 1; z < nz - 1; z++)
    for (let y = 1; y < ny - 1; y++)
      for (let x = 1; x < nx - 1; x++) {
        if (Math.abs(read(x, y, z) - 127.5) > 2) continue;
        candidates.push(x, y, z);
      }
  const count = mobile ? 550 : 1000,
    steps = 24;
  const turbulence = new ImprovedNoise();
  const positions = new Float32Array(count * steps * 4 * 3);
  const normals = new Float32Array(positions.length);
  const seeds = new Float32Array(count * steps * 4);
  const ages = new Float32Array(seeds.length);
  const sides = new Float32Array(seeds.length);
  const tangents = new Float32Array(positions.length);
  const indices: number[] = [];
  let seed = 724;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const point = new THREE.Vector3(),
    normal = new THREE.Vector3();
  const direction = new THREE.Vector3(),
    tangent = new THREE.Vector3();
  const previous = new THREE.Vector3(),
    previousNormal = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    const index = Math.floor((random() * candidates.length) / 3) * 3;
    const [x, y, z] = candidates.slice(index, index + 3);
    point.set(
      -3 + ((x + 0.5) / nx) * 6,
      sculptSpace.minimum[1] + ((y + 0.5) / ny) * sculptSpace.extent[1],
      sculptSpace.minimum[2] + ((z + 0.5) / nz) * sculptSpace.extent[2]
    );
    point.x += (random() - 0.5) * 0.05;
    point.y += (random() - 0.5) * 0.05;
    point.z += (random() - 0.5) * 0.05;
    gradient(point, normal);
    const randomSeed = random(),
      length = 0.65 + randomSeed * 1.65;
    for (let j = 0; j < steps; j++) {
      previous.copy(point);
      previousNormal.copy(normal);
      const age = (j + 1) / steps;
      const head = THREE.MathUtils.smoothstep(point.z, -0.5, 0.7);
      const curl = THREE.MathUtils.lerp(1.25, 0.45, head);
      const frequency = THREE.MathUtils.lerp(1.3, 0.7, head);
      const fx = point.x * frequency,
        fy = point.y * frequency,
        fz = point.z * 0.65;
      direction
        .set(
          turbulence.noise(fx, fy, fz) * curl,
          turbulence.noise(fx + 5.2, fy + 1.3, fz + 7.1) * curl,
          -1 + turbulence.noise(fx + 9.4, fy + 3.7, fz + 2.1) * 0.5
        )
        .normalize();
      tangent
        .copy(direction)
        .addScaledVector(normal, -direction.dot(normal))
        .normalize();
      point.addScaledVector(tangent, length / steps);
      gradient(point, normal);
      point.addScaledVector(
        normal,
        -(distance(point) - 0.018) * (1 - age) * (1 - age) + age * 0.007
      );
      const segmentTangent = point.clone().sub(previous).normalize();
      const first = (i * steps + j) * 4;
      for (let corner = 0; corner < 4; corner++) {
        const vertex = first + corner,
          end = corner >= 2;
        (end ? point : previous).toArray(positions, vertex * 3);
        (end ? normal : previousNormal).toArray(normals, vertex * 3);
        segmentTangent.toArray(tangents, vertex * 3);
        seeds[vertex] = randomSeed;
        ages[vertex] = (j + (end ? 1 : 0)) / steps;
        sides[vertex] = corner % 2 === 0 ? -1 : 1;
      }
      indices.push(
        first,
        first + 1,
        first + 2,
        first + 1,
        first + 3,
        first + 2
      );
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 1));
  geometry.setAttribute("aAge", new THREE.BufferAttribute(ages, 1));
  geometry.setAttribute("aSide", new THREE.BufferAttribute(sides, 1));
  geometry.setAttribute("aTangent", new THREE.BufferAttribute(tangents, 3));
  geometry.setIndex(indices);
  return geometry;
};
