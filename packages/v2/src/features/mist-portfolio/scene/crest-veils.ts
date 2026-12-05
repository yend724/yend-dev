import * as THREE from "three";

import sculptSpace from "./sculpt-space.json";

// Deliberate long folds over the forehead and shoulder. Sample the sculpt itself
// so the folds follow its rounded cap instead of crossing the face as straight lines.
export const createCrestVeils = (field: THREE.Data3DTexture) => {
  const [nx, ny, nz] = sculptSpace.dimensions;
  const source = field.image.data as Uint16Array;
  const density = Float32Array.from({ length: nx * ny * nz }, (_, i) =>
    THREE.DataUtils.fromHalfFloat(source[i * 4])
  );
  const sample = (p: THREE.Vector3) => {
    const x = THREE.MathUtils.clamp(((p.x + 3) / 6) * nx - 0.5, 0, nx - 1.001),
      y = THREE.MathUtils.clamp(
        ((p.y - sculptSpace.minimum[1]) / sculptSpace.extent[1]) * ny - 0.5,
        0,
        ny - 1.001
      ),
      z = THREE.MathUtils.clamp(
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
            density[((iz + dz) * ny + iy + dy) * nx + ix + dx] *
            (dx ? x - ix : 1 - x + ix) *
            (dy ? y - iy : 1 - y + iy) *
            (dz ? z - iz : 1 - z + iz);
    return value;
  };
  const gradient = (p: THREE.Vector3) =>
    new THREE.Vector3(
      sample(p.clone().add(new THREE.Vector3(0.035, 0, 0))) -
        sample(p.clone().add(new THREE.Vector3(-0.035, 0, 0))),
      sample(p.clone().add(new THREE.Vector3(0, 0.035, 0))) -
        sample(p.clone().add(new THREE.Vector3(0, -0.035, 0))),
      sample(p.clone().add(new THREE.Vector3(0, 0, 0.035))) -
        sample(p.clone().add(new THREE.Vector3(0, 0, -0.035)))
    ).normalize();
  // Author a few recognizable flows against the fixed reference view, then
  // intersect every guide with the actual sculpt. The result is 3D geometry;
  // no pixels from the character reference are sampled in the scene.
  const camera = new THREE.PerspectiveCamera(35, 1280 / 720, 0.1, 60);
  camera.position.set(0, 0.4, 12);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const rotation = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(-0.1, 0.95, 0)
  );
  rotation.premultiply(
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 0.45)
  );
  const inverse = new THREE.Matrix4()
    .compose(
      new THREE.Vector3(-0.65, 0, 0),
      rotation,
      new THREE.Vector3(1.43, 1.43, 1.43)
    )
    .invert();
  const origin = camera.position.clone().applyMatrix4(inverse);
  const intersect = (screen: THREE.Vector3) => {
    const target = new THREE.Vector3(
      screen.x / 640 - 1,
      1 - screen.y / 360,
      0.5
    ).unproject(camera);
    const direction = target
      .sub(camera.position)
      .normalize()
      .transformDirection(inverse);
    let distance = 0,
      closestDistance = Infinity;
    const point = new THREE.Vector3(),
      closest = new THREE.Vector3();
    for (let step = 0; step < 240 && distance < 18; step++) {
      point.copy(origin).addScaledVector(direction, distance);
      const d = sample(point);
      if (d < closestDistance) {
        closestDistance = d;
        closest.copy(point);
      }
      if (d < 0.002) break;
      distance += Math.max(0.012, Math.min(d * 0.8, 0.2));
    }
    closest.addScaledVector(gradient(closest), -sample(closest));
    return closest;
  };
  const guides = [
    [
      [388, 335],
      [454, 264],
      [530, 203],
      [610, 169],
      [681, 166],
      [733, 193],
    ],
    [
      [416, 303],
      [474, 250],
      [551, 207],
      [623, 187],
      [695, 189],
      [746, 226],
    ],
    [
      [391, 335],
      [461, 292],
      [526, 243],
      [594, 207],
      [661, 201],
      [724, 218],
    ],
    [
      [453, 271],
      [497, 226],
      [568, 185],
      [631, 161],
      [685, 170],
      [717, 191],
    ],
    [
      [449, 287],
      [505, 265],
      [554, 231],
      [616, 209],
      [676, 217],
      [729, 247],
    ],
    [
      [498, 232],
      [556, 196],
      [610, 181],
      [666, 185],
      [710, 211],
      [747, 249],
    ],
    [
      [408, 325],
      [463, 283],
      [513, 243],
      [559, 204],
      [614, 179],
      [667, 171],
    ],
    [
      [433, 308],
      [479, 254],
      [532, 206],
      [599, 164],
      [663, 155],
      [709, 176],
    ],
    [
      [470, 274],
      [519, 236],
      [576, 203],
      [633, 177],
      [687, 182],
      [732, 215],
    ],
    [
      [452, 340],
      [508, 297],
      [565, 266],
      [627, 240],
      [686, 239],
      [739, 265],
    ],
    [
      [462, 358],
      [520, 326],
      [579, 305],
      [635, 284],
      [691, 277],
      [748, 278],
    ],
    [
      [490, 350],
      [553, 327],
      [613, 309],
      [669, 298],
      [723, 285],
      [760, 270],
    ],
  ];
  const selected = [0, 1, 3, 5, 7, 9, 10, 11].map((index) => ({
    guide: guides[index],
    opacity: index >= 9 ? 0.55 : index === 3 || index === 5 ? 0.2 : 1,
    lift: 0,
  }));
  selected.push(
    {
      guide: [
        [487, 453],
        [548, 422],
        [610, 391],
        [664, 358],
        [712, 321],
        [752, 284],
      ],
      opacity: 0.22,
      lift: 0,
    },
    {
      guide: [
        [330, 385],
        [400, 337],
        [476, 297],
        [552, 261],
        [620, 243],
        [685, 245],
      ],
      opacity: 0.85,
      lift: 0,
    },
    {
      guide: [
        [352, 320],
        [429, 255],
        [507, 201],
        [584, 162],
        [664, 148],
        [735, 183],
      ],
      opacity: 0.09,
      lift: 0.35,
    },
    {
      guide: [
        [404, 274],
        [472, 228],
        [539, 185],
        [611, 150],
        [682, 160],
        [739, 199],
      ],
      opacity: 0.06,
      lift: 0.5,
    }
  );
  selected.push({
    guide: [
      [733, 199],
      [756, 236],
      [770, 271],
      [756, 318],
      [718, 361],
      [680, 392],
    ],
    opacity: 0.18,
    lift: 0,
  });
  const steps = 96,
    columns = 16;
  const positions: number[] = [],
    normals: number[] = [],
    seeds: number[] = [],
    opacities: number[] = [],
    ages: number[] = [],
    sides: number[] = [],
    indices: number[] = [];
  selected.forEach(({ guide, opacity, lift: detachedLift }, i) => {
    // Interpolate in 3D between the surface anchors. Casting every individual
    // vertex at a grazing silhouette creates jumps between near/far surfaces.
    const curve = new THREE.CatmullRomCurve3(
      guide.map(([x, y]) => intersect(new THREE.Vector3(x, y, 0)))
    );
    const centers = Array.from({ length: steps + 1 }, (_, j) => {
      const point = curve.getPoint(j / steps);
      for (let projection = 0; projection < 3; projection++)
        point.addScaledVector(gradient(point), -sample(point));
      return point;
    });
    const first = positions.length / 3;
    // Adding a new veil must not rearrange the texture on existing ones.
    const seed = 0.24 + ((i % 12) / 12) * 0.56;
    for (let j = 0; j <= steps; j++) {
      const t = j / steps,
        center = centers[j],
        normal = gradient(center);
      const tangent = centers[Math.min(steps, j + 1)]
        .clone()
        .sub(centers[Math.max(0, j - 1)])
        .normalize();
      const lateral = new THREE.Vector3()
        .crossVectors(normal, tangent)
        .normalize();
      const width =
        (0.3 + (i % 3) * 0.12) *
        (0.5 + Math.sin(t * Math.PI) * 0.5) *
        (detachedLift > 0 ? 1.6 : 1);
      for (let k = 0; k <= columns; k++) {
        const cross = (k / columns) * 2 - 1;
        const point = center.clone().addScaledVector(lateral, cross * width);
        const surfaceNormal = gradient(point);
        for (let projection = 0; projection < 3; projection++)
          point.addScaledVector(gradient(point), -sample(point));
        const drift = detachedLift * Math.pow(1 - t, 1.2);
        const lift =
          0.015 +
          drift +
          (i % 4) * 0.009 +
          Math.sin(t * Math.PI) ** 2 *
            (0.028 + Math.sin(t * 11 + cross * 3.2 + i) * 0.026);
        point.addScaledVector(surfaceNormal, lift);
        // Vapor peels backward into the wake; a uniform normal offset would
        // make another concentric outline around the forehead.
        point.z -= drift * 1.3;
        point.y += drift * 0.9;
        point.x += Math.sin(t * 5 + i) * drift * 0.3;
        positions.push(...point.toArray());
        normals.push(...surfaceNormal.toArray());
        seeds.push(seed);
        opacities.push(opacity);
        ages.push(t);
        sides.push(cross);
        if (j < steps && k < columns) {
          const a = first + j * (columns + 1) + k,
            b = a + columns + 1;
          indices.push(a, b, a + 1, a + 1, b, b + 1);
        }
      }
    }
  });
  // The guide view authors one side of the head. Continue those folds around
  // the opposite side so turning in 3D does not reveal an untextured cap.
  // Blend across the centre rather than doubling the brightness at the crown.
  const vertices = opacities.length;
  for (let i = 0; i < vertices; i++) {
    const x = positions[i * 3];
    const opacity =
      opacities[i] * (1 - THREE.MathUtils.smoothstep(x, -0.2, 0.2));
    opacities[i] = opacity;
    positions.push(-x, positions[i * 3 + 1], positions[i * 3 + 2]);
    normals.push(-normals[i * 3], normals[i * 3 + 1], normals[i * 3 + 2]);
    seeds.push(seeds[i] + 0.137);
    opacities.push(opacity);
    ages.push(ages[i]);
    sides.push(sides[i]);
  }
  const triangleIndices = indices.length;
  for (let i = 0; i < triangleIndices; i += 3)
    indices.push(
      indices[i] + vertices,
      indices[i + 2] + vertices,
      indices[i + 1] + vertices
    );
  const geometry = new THREE.BufferGeometry();
  for (const [name, values, size] of [
    ["position", positions, 3],
    ["normal", normals, 3],
    ["aSeed", seeds, 1],
    ["aOpacity", opacities, 1],
    ["aAge", ages, 1],
    ["aSide", sides, 1],
  ] as const)
    geometry.setAttribute(name, new THREE.Float32BufferAttribute(values, size));
  geometry.setIndex(indices);

  return geometry;
};
