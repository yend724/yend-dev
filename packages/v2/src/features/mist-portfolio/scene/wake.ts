import * as THREE from "three";

import { SWIM_RATE, tailPosition } from "./motion";

// Each packet stays in world space after a tail stroke, even while the guide turns away.
export const createWake = (time: { value: number }, mobile: boolean) => {
  const packets = 12,
    strands = mobile ? 20 : 32,
    steps = 48;
  const count = packets * strands;
  const geometry = new THREE.InstancedBufferGeometry();
  const vertices = new Float32Array((steps + 1) * 2 * 3);
  const progress = new Float32Array((steps + 1) * 2);
  const cross = new Float32Array(progress.length);
  const indices: number[] = [];
  for (let i = 0; i <= steps; i++) {
    for (let side = 0; side < 2; side++) {
      progress[i * 2 + side] = i / steps;
      cross[i * 2 + side] = side * 2 - 1;
    }
    if (i < steps) {
      const k = i * 2;
      indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  geometry.setAttribute("position", new THREE.BufferAttribute(vertices, 3));
  geometry.setAttribute("aProgress", new THREE.BufferAttribute(progress, 1));
  geometry.setAttribute("aCross", new THREE.BufferAttribute(cross, 1));
  geometry.setIndex(indices);
  const origin = new THREE.InstancedBufferAttribute(
    new Float32Array(count * 3),
    3
  );
  const side = new THREE.InstancedBufferAttribute(
    new Float32Array(count * 3),
    3
  );
  const up = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
  const born = new THREE.InstancedBufferAttribute(
    new Float32Array(count).fill(-100),
    1
  );
  const seed = new THREE.InstancedBufferAttribute(new Float32Array(count), 1);
  for (let i = 0; i < count; i++) seed.setX(i, ((i * 157 + 73) % 997) / 997);
  geometry.setAttribute("aOrigin", origin);
  geometry.setAttribute("aSide", side);
  geometry.setAttribute("aUp", up);
  geometry.setAttribute("aBorn", born);
  geometry.setAttribute("aSeed", seed);
  geometry.instanceCount = count;
  const material = new THREE.ShaderMaterial({
    uniforms: { uTime: time },
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform float uTime;
      attribute float aProgress,aCross,aBorn,aSeed;
      attribute vec3 aOrigin,aSide,aUp;
      varying float vCross,vAlpha,vProgress,vSeed;
      void main(){
        float age=uTime-aBorn;
        vec3 back=-normalize(cross(aSide,aUp));
        float phase=aSeed*6.283185;
        float theta=phase+aProgress*(1.2+aSeed*1.8)-age*(.14+aSeed*.08);
        float radius=.14+age*(.22+aSeed*.09);
        radius+=sin(theta*2.+aSeed*31.)*.05*age;
        vec3 radial=aSide*cos(theta)+aUp*sin(theta);
        vec3 p=aOrigin+back*age*.45+radial*radius;
        p+=aUp*(sin(theta*3.+age*.35+phase)*.04*age+age*.015);
        p+=back*sin(theta*2.+phase)*age*.06;
        vec3 tangent=normalize(-aSide*sin(theta)+aUp*cos(theta));
        vec3 width=normalize(cross(tangent,cameraPosition-p));
        p+=width*aCross*(.012+aSeed*.025+age*.005)*sin(aProgress*3.14159);
        vCross=aCross; vProgress=aProgress; vSeed=aSeed;
        vAlpha=.035*smoothstep(0.,.5,age)*pow(max(0.,1.-age/8.),2.);
        if(age<0.||age>8.)vAlpha=0.;
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vCross,vAlpha,vProgress,vSeed;
      void main(){
        float edge=exp(-vCross*vCross*5.);
        float ends=sin(vProgress*3.14159);
        float folds=.6+.4*sin(vProgress*22.+vSeed*40.);
        gl_FragColor=vec4(vec3(.72),vAlpha*edge*ends*folds);
      }
    `,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  let packet = 0,
    lastBirth = -1;
  const point = new THREE.Vector3(),
    x = new THREE.Vector3(),
    y = new THREE.Vector3();
  return {
    mesh,
    update: (elapsed: number, matrix: THREE.Matrix4) => {
      // Emit while the tail drives downward; the return stroke leaves the wake to disperse.
      if (elapsed - lastBirth < 0.7 || Math.cos(elapsed * SWIM_RATE) < 0.4)
        return;
      lastBirth = elapsed;
      tailPosition(elapsed, point).applyMatrix4(matrix);
      x.set(1, 0, 0).transformDirection(matrix);
      y.set(0, 1, 0).transformDirection(matrix);
      for (let j = 0; j < strands; j++) {
        const index = packet * strands + j;
        origin.setXYZ(index, point.x, point.y, point.z);
        side.setXYZ(index, x.x, x.y, x.z);
        up.setXYZ(index, y.x, y.y, y.z);
        born.setX(index, elapsed);
      }
      for (const attribute of [origin, side, up, born])
        attribute.needsUpdate = true;
      packet = (packet + 1) % packets;
    },
    dispose: () => {
      geometry.dispose();
      material.dispose();
    },
  };
};
