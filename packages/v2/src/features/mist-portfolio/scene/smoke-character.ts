import * as THREE from "three";

import { articulation } from "./sculpt-motion";

const fragmentShader = /* glsl */ `
  precision highp sampler3D;
  uniform sampler3D uField;
  uniform sampler3D uNoise;
  uniform sampler3D uHeadSmoke;
  uniform vec3 uCamera;
  uniform vec3 uLight;
  uniform float uReferenceHead;
  ${articulation}
  uniform float uDissolve;
  varying vec3 vLocal;
  const vec3 boxMin=vec3(-3.,-2.2,-4.4);
  const vec3 boxMax=vec3(3.,2.8,3.);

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
    float eyeDensity=exp(-dot(eye,eye)*1.7)*.65;
    float mouthY=-.065+.1*pow(p.x/.62,2.)+.05*exp(-pow((p.x-.05)/.22,2.));
    float mouthZ=.65+1.03*sqrt(max(0.,1.-pow(p.x/.72,2.)-pow((mouthY-.15)/.7,2.)));
    float mouth=exp(-pow((p.y-mouthY)/.022,2.)-pow((p.z-mouthZ)/.06,2.));
    mouth*=max(0.,1.-pow(abs(p.x)/.62,6.))*.45;
    return max(eyeDensity,mouth);
  }
  float partDistance(vec3 p,float part){
    if(part<.5)return sampleParts(p).r;
    if(part<1.5)return sampleParts(tailPose(p,-1.,uTime)).g;
    p=finPose(p,-1.,uTime);p.x=abs(p.x);
    return sampleParts(p).b;
  }
  vec4 field(vec3 p){
    vec4 body=sampleParts(p);
    float tail=sampleParts(tailPose(p,-1.,uTime)).g;
    vec3 finPosition=finPose(p,-1.,uTime);finPosition.x=abs(finPosition.x);
    float fin=sampleParts(finPosition).b;
    float part=0.,closest=body.r;
    if(tail<closest){part=1.;closest=tail;}
    if(fin<closest){part=2.;closest=fin;}
    return vec4(blend(blend(body.r,tail,.25),fin,.16),faceAbsorption(p),part,closest);
  }
  vec3 flow(vec3 p) {
    vec3 turbulence=texture(uNoise,p*.065+vec3(0.,-uTime*.001,uTime*.002)).rgb-.5;
    vec3 fine=texture(uNoise,p*.17+vec3(uTime*.003,0.,-uTime*.004)).rgb-.5;
    float head=smoothstep(.6,1.55,p.z);
    p+=turbulence*mix(.13+uDissolve*.15,.045,head)+fine*mix(.022,.009,head);
    return p;
  }
  void main() {
    vec3 origin=uCamera;
    vec3 direction=normalize(vLocal-uCamera);
    vec3 inverseDirection=1./direction;
    vec3 t0=(vec3(-3.2,-3.4,-4.8)-origin)*inverseDirection,t1=(vec3(3.2,4.,3.2)-origin)*inverseDirection;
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
      // The reference-volume pass replaces this region completely. Avoid
      // integrating a second dense medium only to multiply it by zero.
      if(uReferenceHead>.5&&q.z>-.65){
        t+=.04;
        if(t>far)break;
        continue;
      }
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
        float core=inside*mix(.10,.26,head)*coherence;
        float veil=shell*mix(.12+wisps*2.8,.8+wisps*2.2,head)*coherence;
        float density=(core+veil)*(1.-uDissolve*(.35+tail*.5));
        float normalLight=clamp((partDistance(q+uLight*.06,shape.z)-shape.w)/.06,-1.,1.);
        float illumination=.2+.95*pow(max(0.,normalLight),.7);
        float face=shape.y*(1.-uDissolve*.45)*(.45+.55*coherence);
        vec3 scattering=vec3((core*.32+veil*illumination)/max(core+veil,.001))*(1.-face*.9);
        vec3 headUv=(q-vec3(-1.,-1.1,-1.5))/vec3(2.,2.6,3.4);
        if(all(greaterThanEqual(headUv,vec3(0.)))&&all(lessThanEqual(headUv,vec3(1.)))){
          vec2 medium=texture(uHeadSmoke,headUv).rg;
          float headBlend=smoothstep(-1.5,-.8,q.z);
          density=mix(density,medium.r*2.25,headBlend);
          scattering=mix(scattering,vec3(medium.g*1.02+.115)*(1.-face*.45),headBlend);
          float grain=texture(uNoise,q*vec3(.8,.8,.3)+warp*.15).r-.5;
          scattering*=1.+grain*.38*exp(-abs(shape.x)*16.)*headBlend;
        }
        float reference=smoothstep(-1.5,-.65,q.z)*uReferenceHead;
        density*=1.-reference;
        face*=1.-reference;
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
  shared: { uTime: { value: number }; uDissolve: { value: number } },
  referenceHead = false
) => {
  const geometry = new THREE.BoxGeometry(6.4, 7.4, 8);
  geometry.translate(0, 0.3, -0.8);
  const uniforms = {
    ...shared,
    uField: { value: field },
    uNoise: { value: texture },
    uHeadSmoke: { value: headSmoke },
    uCamera: { value: new THREE.Vector3() },
    uLight: { value: new THREE.Vector3() },
    uReferenceHead: { value: referenceHead ? 1 : 0 },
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
