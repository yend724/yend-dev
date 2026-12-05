import space from "./sculpt-space.json";
import { SWIM_RATE, TAIL_SAMPLES } from "./swim-rig";

export { SWIM_RATE } from "./swim-rig";

// Map cross-sections along the animated spine; the tail uncurls into a
// length-preserving swimming wave instead of rotating a fixed C-shaped pose.
export const articulation = /* glsl */ `
  uniform float uTime;
  float swimStart(float time) { return smoothstep(0.,1.2,time); }
  vec3 bodyPose(vec3 p, float direction, float time) {
    float rear=1.-smoothstep(-2.6,.4,p.z);
    p.y+=rear*rear*.055*sin(time*${SWIM_RATE.toFixed(3)}+.9-rear*.9)*swimStart(time)*direction;
    return p;
  }
  uniform vec4 uTailRest[${TAIL_SAMPLES}];
  uniform vec4 uTailCurrent[${TAIL_SAMPLES}];
  vec3 tailPose(vec3 p, float direction, float time) {
    if(abs(direction)<.0001) return p;
    bool forward=direction>0.;
    float closest=1e10, fraction=0.;
    int segment=0;
    for(int i=0;i<${TAIL_SAMPLES - 1};i++) {
      vec2 a=forward ? uTailRest[i].xy : uTailCurrent[i].xy;
      vec2 b=forward ? uTailRest[i+1].xy : uTailCurrent[i+1].xy;
      vec2 axis=b-a;
      float f=clamp(dot(p.yz-a,axis)/max(dot(axis,axis),.00001),0.,1.);
      vec2 offset=p.yz-mix(a,b,f);
      float d=dot(offset,offset);
      if(d<closest){closest=d;fraction=f;segment=i;}
    }
    vec4 rest=mix(uTailRest[segment],uTailRest[segment+1],fraction);
    vec4 moved=mix(uTailCurrent[segment],uTailCurrent[segment+1],fraction);
    vec4 from=forward ? rest : moved;
    vec4 to=forward ? moved : rest;
    vec2 tangent=normalize(from.zw), targetTangent=normalize(to.zw);
    vec2 offset=p.yz-from.xy;
    float along=dot(offset,tangent);
    float across=dot(offset,vec2(-tangent.y,tangent.x));
    vec2 mapped=to.xy+targetTangent*along+vec2(-targetTangent.y,targetTangent.x)*across;
    if(!forward) {
      // A curled rest pose can lie close to a distant part of the stock.
      // Reject samples which crossed into that other rest cross-section;
      // otherwise uncurled poses would contain duplicate, detached volumes.
      float restClosest=1e10, restCoordinate=0.;
      for(int i=0;i<${TAIL_SAMPLES - 1};i++) {
        vec2 a=uTailRest[i].xy, axis=uTailRest[i+1].xy-a;
        float f=clamp(dot(mapped-a,axis)/max(dot(axis,axis),.00001),0.,1.);
        vec2 offset=mapped-(a+axis*f);
        float d=dot(offset,offset);
        if(d<restClosest){restClosest=d;restCoordinate=float(i)+f;}
      }
      if(abs(restCoordinate-(float(segment)+fraction))>1.1) return vec3(100.);
    }
    return mix(p,vec3(p.x,mapped),min(abs(direction),1.));
  }
  vec3 finPose(vec3 p, float direction, float time) {
    float angle=sin(time*${SWIM_RATE.toFixed(3)}+.7)*.055*sign(p.x)*direction*swimStart(time);
    vec3 pivot=vec3(sign(p.x)*${space.finRoot[0].toFixed(3)},${space.finRoot[1].toFixed(3)},${space.finRoot[2].toFixed(3)});
    vec3 q=p-pivot;
    q.xy=mat2(cos(angle),-sin(angle),sin(angle),cos(angle))*q.xy;
    return q+pivot;
  }
  vec3 articulate(vec3 p, float direction, float lag) {
    float time=max(0.,uTime-lag);
    float finZone=smoothstep(.45,.95,abs(p.x))*(1.-smoothstep(.3,.8,p.z))*(1.-smoothstep(-.6,-.1,p.y));
    float tail=(1.-smoothstep(-2.5,-1.6,p.z))*(1.-finZone*smoothstep(-2.2,-1.5,p.z));
    float fin=(1.-tail)*finZone;
    if(direction<0.) p=bodyPose(p,direction,time);
    p=finPose(tailPose(p,direction*tail,time),direction*fin,time);
    return direction>0. ? bodyPose(p,direction,time) : p;
  }
`;
