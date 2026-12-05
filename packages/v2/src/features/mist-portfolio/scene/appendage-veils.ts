import * as THREE from "three";

import { articulation } from "./sculpt-motion";
import space from "./sculpt-space.json";

// Carry fine smoke folds across both faces of the sculpt's thin appendages.
// These surfaces use the very same curve and cross-section as the 3D field.
export const createAppendageVeils = (
  texture: THREE.Texture,
  shared: { uTime: { value: number }; uDissolve: { value: number } }
) => {
  const positions: number[] = [],
    normals: number[] = [],
    uv: number[] = [],
    joints: number[] = [],
    indices: number[] = [];
  const along = 64,
    across = 24;
  for (const spec of space.appendages) {
    const root = new THREE.Vector3(...spec.root),
      tip = new THREE.Vector3(...spec.tip),
      plane = new THREE.Vector3(...spec.normal).normalize();
    const axis = tip.clone().sub(root).normalize();
    const side = new THREE.Vector3().crossVectors(plane, axis).normalize();
    const control = root.clone().lerp(tip, 0.5).addScaledVector(side, spec.bow);
    const curve = new THREE.QuadraticBezierCurve3(root, control, tip);
    for (const mirror of spec.joint === "fin" ? [-1, 1] : [1]) {
      for (const face of [-1, 1]) {
        const first = positions.length / 3;
        for (let j = 0; j <= along; j++) {
          const t = j / along,
            sine = Math.sin(Math.PI * t);
          const center = curve.getPoint(t),
            tangent = curve.getTangent(t);
          const lateral = new THREE.Vector3()
            .crossVectors(plane, tangent)
            .normalize();
          const normal = new THREE.Vector3()
            .crossVectors(tangent, lateral)
            .normalize();
          const radius = 0.025 + spec.width * sine ** 0.8 * (1 - t * 0.22);
          const depth = 0.022 + spec.thickness * sine ** 0.65;
          for (let k = 0; k <= across; k++) {
            const u = (k / across) * 2 - 1;
            const p = center.clone().addScaledVector(lateral, u * radius);
            p.addScaledVector(
              normal,
              face * (depth * Math.sqrt(Math.max(0, 1 - u * u)) + 0.012)
            );
            p.x *= mirror;
            positions.push(...p.toArray());
            normals.push(
              normal.x * face * mirror,
              normal.y * face,
              normal.z * face
            );
            uv.push(t, u);
            joints.push(spec.joint === "fin" ? 2 : 1);
            if (j < along && k < across) {
              const a = first + j * (across + 1) + k,
                b = a + across + 1;
              indices.push(a, b, a + 1, a + 1, b, b + 1);
            }
          }
        }
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3)
  );
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute("aJoint", new THREE.Float32BufferAttribute(joints, 1));
  geometry.setIndex(indices);
  const material = new THREE.ShaderMaterial({
    uniforms: { ...shared, uSmokeTexture: { value: texture } },
    transparent: true,
    depthWrite: false,
    depthTest: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      ${articulation}
      attribute float aJoint;
      varying vec2 vUv;
      varying float vFacing;
      void main() {
        vec3 p=aJoint>1.5 ? finPose(position,1.,uTime) : tailPose(position,1.,uTime);
        vec3 offset=position+normal*.01;
        offset=aJoint>1.5 ? finPose(offset,1.,uTime) : tailPose(offset,1.,uTime);
        p=bodyPose(p,1.,uTime);
        offset=bodyPose(offset,1.,uTime);
        vec4 mv=modelViewMatrix*vec4(p,1.);
        vec3 n=normalize(normalMatrix*(offset-p));
        vFacing=smoothstep(-.1,.3,dot(n,normalize(-mv.xyz)));
        vUv=uv;
        gl_Position=projectionMatrix*mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uSmokeTexture;
      uniform float uTime;
      uniform float uDissolve;
      varying vec2 vUv;
      varying float vFacing;
      void main() {
        float s=.05+vUv.x*.9;
        float t=.56-.18*sin(s*3.14159)+vUv.y*.3;
        t+=sin(s*8.+uTime*.22)*.012;
        float smoke=texture2D(uSmokeTexture,vec2(s,t)).r;
        float edge=1.-smoothstep(.65,1.,abs(vUv.y));
        float taper=pow(max(0.,sin(vUv.x*3.14159)),.5);
        float alpha=(1.-exp(-pow(smoke,.9)*1.5))*edge*taper*vFacing*(1.-uDissolve*.65);
        gl_FragColor=vec4(vec3(.75),alpha);
      }
    `,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  return {
    mesh,
    dispose: () => {
      geometry.dispose();
      material.dispose();
    },
  };
};
