import * as THREE from "three";

export const SWIM_RATE = 1.05;
const TAIL_BIAS = 0.2;
const TAIL_RANGE = 0.9;

// A full tail beat reaches below the belly, then recovers above the spine.
// The wake emitter and both GPU passes use these same joint parameters.
export const tailPosition = (time: number, result: THREE.Vector3) => {
  const angle = TAIL_BIAS + Math.sin(time * SWIM_RATE) * TAIL_RANGE;
  const y = 1.08 - 0.05,
    z = -2.74 + 1.15;
  return result.set(
    0,
    0.05 + Math.cos(angle) * y + Math.sin(angle) * z,
    -1.15 - Math.sin(angle) * y + Math.cos(angle) * z
  );
};

export const articulation = /* glsl */ `
  uniform float uTime;
  vec3 tailPose(vec3 p, float direction, float time) {
    vec3 pivot=vec3(0.,.05,-1.15);
    vec3 q=p-pivot;
    float angle=(${TAIL_BIAS.toFixed(3)}+sin(time*${SWIM_RATE.toFixed(3)})*${TAIL_RANGE.toFixed(3)})*direction;
    q.yz=mat2(cos(angle),-sin(angle),sin(angle),cos(angle))*q.yz;
    return q+pivot;
  }
  vec3 finPose(vec3 p, float direction, float time) {
    float angle=sin(time*${SWIM_RATE.toFixed(3)}-.8)*.18*sign(p.x)*direction;
    vec3 pivot=vec3(sign(p.x)*.5,-.25,.25);
    vec3 q=p-pivot;
    q.xy=mat2(cos(angle),-sin(angle),sin(angle),cos(angle))*q.xy;
    return q+pivot;
  }
  vec3 articulate(vec3 p, float direction, float lag) {
    float time=uTime-lag;
    float finZone=smoothstep(.45,.95,abs(p.x))*(1.-smoothstep(.3,.8,p.z))*(1.-smoothstep(-.6,-.1,p.y));
    float tail=(1.-smoothstep(-1.65,-.95,p.z))*(1.-finZone*smoothstep(-1.9,-1.3,p.z));
    float fin=(1.-tail)*finZone;
    return finPose(tailPose(p,direction*tail,time),direction*fin,time);
  }
`;
