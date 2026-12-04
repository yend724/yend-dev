import * as THREE from "three";

// The trails follow the same 3D body, then gradually drift away from its surface.
export const createTrails = (field: THREE.Data3DTexture, mobile: boolean) => {
  const data = field.image.data as Uint8Array;
  const read = (x: number, y: number, z: number) =>
    data[((z * 80 + y) * 96 + x) * 2];
  const distance = (p: THREE.Vector3) => {
    const x = THREE.MathUtils.clamp(((p.x + 3) / 6) * 96 - 0.5, 0, 94.999);
    const y = THREE.MathUtils.clamp(((p.y + 2.2) / 5) * 80 - 0.5, 0, 78.999);
    const z = THREE.MathUtils.clamp(
      ((p.z + 4.4) / 7.4) * 128 - 0.5,
      0,
      126.999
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
    probe.x += 0.04;
    const x1 = distance(probe);
    probe.x -= 0.08;
    const x0 = distance(probe);
    probe.copy(p);
    probe.y += 0.04;
    const y1 = distance(probe);
    probe.y -= 0.08;
    const y0 = distance(probe);
    probe.copy(p);
    probe.z += 0.04;
    const z1 = distance(probe);
    probe.z -= 0.08;
    const z0 = distance(probe);
    return n.set(x1 - x0, y1 - y0, z1 - z0).normalize();
  };
  const candidates: number[] = [];
  for (let z = 1; z < 127; z++)
    for (let y = 1; y < 79; y++)
      for (let x = 1; x < 95; x++) {
        if (Math.abs(read(x, y, z) - 127.5) > 2) continue;
        candidates.push(x, y, z);
      }
  const count = mobile ? 900 : 1800,
    steps = 18;
  const positions = new Float32Array(count * steps * 2 * 3);
  const normals = new Float32Array(positions.length);
  const seeds = new Float32Array(count * steps * 2);
  const ages = new Float32Array(seeds.length);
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
      -3 + ((x + 0.5) / 96) * 6,
      -2.2 + ((y + 0.5) / 80) * 5,
      -4.4 + ((z + 0.5) / 128) * 7.4
    );
    gradient(point, normal);
    const randomSeed = random(),
      length = 0.4 + randomSeed * 1.1;
    direction.set((randomSeed - 0.5) * 0.16, 0.09, -1).normalize();
    for (let j = 0; j < steps; j++) {
      previous.copy(point);
      previousNormal.copy(normal);
      const age = (j + 1) / steps;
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
      for (let end = 0; end < 2; end++) {
        const vertex = (i * steps + j) * 2 + end;
        (end ? point : previous).toArray(positions, vertex * 3);
        (end ? normal : previousNormal).toArray(normals, vertex * 3);
        seeds[vertex] = randomSeed;
        ages[vertex] = (j + end) / steps;
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 1));
  geometry.setAttribute("aAge", new THREE.BufferAttribute(ages, 1));
  return geometry;
};
