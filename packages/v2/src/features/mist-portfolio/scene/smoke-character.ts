import * as THREE from "three";

import { articulation } from "./sculpt-motion";
import space from "./sculpt-space.json";

const fragmentShader = /* glsl */ `
  precision highp sampler3D;
  uniform sampler3D uField;
  uniform sampler3D uNoise;
  uniform sampler3D uHeadSmoke;
  uniform vec3 uCamera;
  uniform vec3 uLight;
  ${articulation}
  uniform float uDissolve;
  varying vec3 vLocal;
  const vec3 boxMin=vec3(${space.minimum.map((n) => n.toFixed(3)).join(",")});
  const vec3 boxMax=vec3(${space.minimum.map((n, i) => (n + space.extent[i]).toFixed(3)).join(",")});

  vec4 sampleParts(vec3 p){
    vec3 uv=(p-boxMin)/(boxMax-boxMin);
    if(any(lessThan(uv,vec3(0.)))||any(greaterThan(uv,vec3(1.)))) return vec4(1.,1.,1.,0.);
    return texture(uField,uv);
  }
  float blend(float a,float b,float k){
    float h=max(k-abs(a-b),0.)/k;
    return min(a,b)-h*h*k*.25;
  }
  float faceAbsorption(vec3 p){
    vec3 eye=vec3((abs(p.x)-.64)/.1,(p.y-.31)/.09,(p.z-1.05)/.13);
    float eyeDensity=exp(-dot(eye,eye)*1.7)*.48;
    float mouthY=-.065+.1*pow(p.x/.62,2.)+.05*exp(-pow((p.x-.05)/.22,2.));
    float mouthZ=.65+1.03*sqrt(max(0.,1.-pow(p.x/.72,2.)-pow((mouthY-.15)/.7,2.)));
    float mouth=exp(-pow((p.y-mouthY)/.035,2.)-pow((p.z-mouthZ)/.075,2.));
    mouth*=max(0.,1.-pow(abs(p.x)/.5,4.))*.24;
    return max(eyeDensity,mouth);
  }
  float partDistance(vec3 p,float part){
    p=bodyPose(p,-1.,uTime);
    if(part<.5)return sampleParts(p).r;
    if(part<1.5)return p.z< -1.1 ? sampleParts(tailPose(p,-1.,uTime)).g : 1.;
    p=finPose(p,-1.,uTime);p.x=abs(p.x);
    return sampleParts(p).b;
  }
  vec4 field(vec3 p){
    p=bodyPose(p,-1.,uTime);
    vec4 body=sampleParts(p);
    float tail=p.z< -1.1 ? sampleParts(tailPose(p,-1.,uTime)).g : 1.;
    vec3 finPosition=finPose(p,-1.,uTime);finPosition.x=abs(finPosition.x);
    float fin=sampleParts(finPosition).b;
    float part=0.,closest=body.r;
    if(tail<closest){part=1.;closest=tail;}
    if(fin<closest){part=2.;closest=fin;}
    return vec4(blend(blend(body.r,tail,.08),fin,.12),faceAbsorption(p),part,closest);
  }
  vec3 flow(vec3 p) {
    vec3 turbulence=texture(uNoise,p*.065+vec3(0.,-uTime*.001,uTime*.002)).rgb-.5;
    vec3 fine=texture(uNoise,p*.17+vec3(uTime*.003,0.,-uTime*.004)).rgb-.5;
    float head=smoothstep(.6,1.55,p.z);
    float thin=max(smoothstep(.55,.95,abs(p.x)),1.-smoothstep(-2.8,-1.5,p.z));
    p+=turbulence*mix(mix(.13+uDissolve*.15,.045,head),.035,thin)+fine*mix(.022,.009,max(head,thin));
    return p;
  }
  void main() {
    vec3 origin=uCamera;
    vec3 direction=normalize(vLocal-uCamera);
    vec3 inverseDirection=1./direction;
    vec3 t0=(vec3(-3.4,-3.5,-8.2)-origin)*inverseDirection,t1=(vec3(3.4,4.1,3.4)-origin)*inverseDirection;
    vec3 nearBounds=min(t0,t1),farBounds=max(t0,t1);
    float near=max(max(nearBounds.x,nearBounds.y),nearBounds.z);
    float far=min(min(farBounds.x,farBounds.y),farBounds.z);
    if(far<=max(near,0.)) discard;
    near=max(near,0.);
    float t=near;
    vec3 radiance=vec3(0.);
    float transmission=1.;
    for(int i=0;i<220;i++) {
      vec3 p=origin+direction*t;
      vec3 q=flow(p);
      vec4 shape=field(q);
      float stepSize=(shape.x<.32 && q.z>-1.5) ? .016 : clamp(abs(shape.x)*.8,.022,.55);
      if(shape.x<.28) {
        vec3 uv=q*vec3(.14,.13,.025)+vec3(0.,uTime*.0015,-uTime*.003);
        vec3 warp=texture(uNoise,uv*.43).rgb-.5;
        float front=smoothstep(.65,1.6,q.z);
        float broad=texture(uNoise,uv+warp*mix(.085,.04,front)).r;
        float detail=texture(uNoise,uv*3.1+warp*mix(.08,.035,front)).g;
        float thread=pow(detail,2.);
        float wisps=smoothstep(.3,.75,broad*.6+detail*.4)*(.2+thread*.8);
        float inside=1.-smoothstep(-.13,.04,shape.x);
        float cloud=texture(uNoise,q*.045+vec3(-uTime*.0015,uTime*.002,0.)).b;
        float head=smoothstep(.65,1.6,q.z);
        float coherence=mix(.55+smoothstep(.25,.66,cloud)*.45,.9,head*.85);
        float shell=exp(-abs(shape.x+.015+(broad-.5)*mix(.09,.05,head))*mix(28.,25.,head));
        float tail=1.-smoothstep(-2.7,1.3,q.z);
        float appendage=step(1.5,shape.z);
        float core=inside*mix(mix(.10,.26,head),.2,appendage)*coherence;
        float veil=shell*mix(.38+wisps*3.,.8+wisps*2.2,head)*coherence*mix(1.,.45,appendage);
        float density=(core+veil)*(1.-uDissolve*(.35+tail*.5))*mix(1.,1.3,appendage);
        float normalLight=clamp((partDistance(q+uLight*.06,shape.z)-shape.w)/.06,-1.,1.);
        float illumination=mix(.2,.42,appendage)+.95*pow(max(0.,normalLight),.7);
        float face=shape.y*(1.-uDissolve*.45)*(.45+.55*coherence);
        vec3 scattering=vec3((core*.32+veil*illumination)/max(core+veil,.001))*(1.-face*.9);
        vec3 headUv=(bodyPose(q,-1.,uTime)-vec3(-1.,-1.1,-1.5))/vec3(2.,2.6,3.4);
        if(all(greaterThanEqual(headUv,vec3(0.)))&&all(lessThanEqual(headUv,vec3(1.)))){
          vec2 medium=texture(uHeadSmoke,headUv).rg;
          float headBlend=smoothstep(-1.5,-.8,q.z);
          density=mix(density,medium.r*2.25,headBlend);
          scattering=mix(scattering,vec3(medium.g*1.02+.115)*(1.-face*.45),headBlend);
          float grain=texture(uNoise,q*vec3(.8,.8,.3)+warp*.15).r-.5;
          scattering*=1.+grain*.38*exp(-abs(shape.x)*16.)*headBlend;
        }
        float extinction=density+face*1.35;
        float alpha=1.-exp(-extinction*stepSize*3.);
        radiance+=transmission*alpha*scattering*density/max(extinction,.001);
        transmission*=1.-alpha;
        if(transmission<.018) break;
      }
      t+=stepSize;
      if(t>far) break;
    }
    float alpha=1.-transmission;
    if(alpha<.003) discard;
    gl_FragColor=vec4(radiance/max(alpha,.001),alpha);
  }
`;

// Integrate through the sculpted 3D density. No opaque surface or stacked shells.
export const createSmokeCharacter = (
  field: THREE.Data3DTexture,
  texture: THREE.Data3DTexture,
  headSmoke: THREE.Data3DTexture,
  shared: { uTime: { value: number }; uDissolve: { value: number } }
) => {
  const geometry = new THREE.BoxGeometry(6.8, 7.6, 11.6);
  geometry.translate(0, 0.3, -2.4);
  const uniforms = {
    ...shared,
    uField: { value: field },
    uNoise: { value: texture },
    uHeadSmoke: { value: headSmoke },
    uCamera: { value: new THREE.Vector3() },
    uLight: { value: new THREE.Vector3() },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    side: THREE.BackSide,
    vertexShader: `varying vec3 vLocal; void main(){vLocal=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  const inverse = new THREE.Matrix4(),
    rotation = new THREE.Quaternion();
  const light = new THREE.Vector3(-0.4, 1, 0.6).normalize();
  mesh.onBeforeRender = (_renderer, _scene, camera) => {
    inverse.copy(mesh.matrixWorld).invert();
    uniforms.uCamera.value
      .setFromMatrixPosition(camera.matrixWorld)
      .applyMatrix4(inverse);
    mesh.getWorldQuaternion(rotation).invert();
    uniforms.uLight.value.copy(light).applyQuaternion(rotation);
  };
  return {
    mesh,
    dispose: () => {
      geometry.dispose();
      material.dispose();
    },
  };
};
