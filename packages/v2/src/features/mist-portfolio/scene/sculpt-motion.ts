import * as THREE from "three";

import space from "./sculpt-space.json";

export const SWIM_RATE = 1.05;
const TAIL_RANGE = 1.3;
const tailAngle = (time: number) =>
  (1 - Math.cos(time * SWIM_RATE)) * TAIL_RANGE * 0.5;

// Bend progressively from the torso into the raised tail. Radius from the
// pivot is invariant under this rotation, so the inverse field deformation
// and forward wisps agree without pulling the joint away from the body.
export const tailPosition = (time: number, result: THREE.Vector3) => {
  const y = space.tailRoot[1] - space.tailPivot[1],
    z = space.tailRoot[2] - space.tailPivot[2];
  const flex = THREE.MathUtils.smoothstep(Math.hypot(y, z), 0.8, 2.5);
  const angle = tailAngle(time) * flex;
  return result.set(
    0,
    space.tailPivot[1] + Math.cos(angle) * y + Math.sin(angle) * z,
    space.tailPivot[2] - Math.sin(angle) * y + Math.cos(angle) * z
  );
};

export const articulation = /* glsl */ `
  uniform float uTime;
  vec3 tailPose(vec3 p, float direction, float time) {
    vec3 pivot=vec3(${space.tailPivot.map((n) => n.toFixed(3)).join(",")});
    vec3 q=p-pivot;
    float flex=smoothstep(.8,2.5,length(q.yz));
    float angle=(1.-cos(time*${SWIM_RATE.toFixed(3)}))*${(TAIL_RANGE * 0.5).toFixed(3)}*direction*flex;
    q.yz=mat2(cos(angle),-sin(angle),sin(angle),cos(angle))*q.yz;
    return q+pivot;
  }
  vec3 finPose(vec3 p, float direction, float time) {
    float angle=sin(time*${SWIM_RATE.toFixed(3)})*.16*sign(p.x)*direction;
    vec3 pivot=vec3(sign(p.x)*${space.finRoot[0].toFixed(3)},${space.finRoot[1].toFixed(3)},${space.finRoot[2].toFixed(3)});
    vec3 q=p-pivot;
    q.xy=mat2(cos(angle),-sin(angle),sin(angle),cos(angle))*q.xy;
    return q+pivot;
  }
  vec3 articulate(vec3 p, float direction, float lag) {
    float time=uTime-lag;
    float finZone=smoothstep(.45,.95,abs(p.x))*(1.-smoothstep(.3,.8,p.z))*(1.-smoothstep(-.6,-.1,p.y));
    float tail=(1.-smoothstep(-2.5,-1.6,p.z))*(1.-finZone*smoothstep(-2.2,-1.5,p.z));
    float fin=(1.-tail)*finZone;
    return finPose(tailPose(p,direction*tail,time),direction*fin,time);
  }
`;
