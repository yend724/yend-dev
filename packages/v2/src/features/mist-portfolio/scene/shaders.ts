import { articulation } from "./sculpt-motion";

export const noise = /* glsl */ `
  float hash(vec3 p) { p = fract(p * .3183099 + vec3(.1,.2,.3)); p *= 17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
  float noise3(vec3 p) {
    vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
    return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
      mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);
  }
  float fbm(vec3 p) { return noise3(p)*.57+noise3(p*2.07+8.)*.28+noise3(p*4.13+17.)*.15; }
`;

// Integrate light through a sculpted density field; there is no opaque skin.
export const volumeVertex = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv=uv; gl_Position=vec4(position.xy,0.,1.); }
`;

export const volumeFragment = /* glsl */ `
  precision highp sampler3D;
  uniform sampler3D uField;
  uniform sampler3D uNoise;
  uniform mat4 uInverseModel;
  uniform mat4 uCameraMatrix;
  uniform mat4 uInverseProjection;
  uniform vec3 uLight;
  ${articulation}
  uniform float uDissolve;
  varying vec2 vUv;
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
    return vec4(blend(blend(body.r,tail,.25),fin,.16),body.a,part,closest);
  }
  vec3 flow(vec3 p) {
    vec3 turbulence=texture(uNoise,p*.065+vec3(0.,-uTime*.001,uTime*.002)).rgb-.5;
    vec3 fine=texture(uNoise,p*.17+vec3(uTime*.003,0.,-uTime*.004)).rgb-.5;
    float head=smoothstep(.6,1.55,p.z);
    p+=turbulence*mix(.26+uDissolve*.3,.055,head)+fine*mix(.035,.012,head);
    return p;
  }
  void main() {
    vec4 cameraRay=uInverseProjection*vec4(vUv*2.-1.,1.,1.);
    vec3 worldDirection=mat3(uCameraMatrix)*normalize(cameraRay.xyz/cameraRay.w);
    vec3 origin=(uInverseModel*uCameraMatrix*vec4(0.,0.,0.,1.)).xyz;
    vec3 direction=normalize(mat3(uInverseModel)*worldDirection);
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
    for(int i=0;i<180;i++) {
      vec3 p=origin+direction*t;
      vec3 q=flow(p);
      vec4 shape=field(q);
      float stepSize=clamp(abs(shape.x)*.8,.018,.55);
      if(shape.x<.28) {
        vec3 uv=q*vec3(.14,.13,.025)+vec3(0.,uTime*.0015,-uTime*.003);
        vec3 warp=texture(uNoise,uv*.43).rgb-.5;
        float broad=texture(uNoise,uv+warp*.085).r;
        float detail=texture(uNoise,uv*3.1+warp*.08).g;
        float thread=pow(detail,2.);
        float wisps=smoothstep(.3,.75,broad*.6+detail*.4)*(.2+thread*.8);
        float inside=1.-smoothstep(-.13,.04,shape.x);
        float cloud=texture(uNoise,q*.045+vec3(-uTime*.0015,uTime*.002,0.)).b;
        float head=smoothstep(.65,1.6,q.z);
        float coherence=mix(smoothstep(.25,.66,cloud),.8,head*.85);
        float shell=exp(-abs(shape.x+.015+(broad-.5)*mix(.09,.02,head))*mix(28.,40.,head));
        float tail=1.-smoothstep(-2.7,1.3,q.z);
        float core=inside*mix(.035,.2,head)*coherence;
        float veil=shell*mix(.03+wisps*4.,.6+wisps*1.3,head)*coherence;
        float density=(core+veil)*(1.-uDissolve*(.35+tail*.5));
        float normalLight=clamp((partDistance(q+uLight*.06,shape.z)-shape.w)/.06,-1.,1.);
        float illumination=.2+.95*pow(max(0.,normalLight),.7);
        float face=shape.y*(1.-uDissolve*.45)*(.45+.55*coherence);
        vec3 scattering=vec3((core*.32+veil*illumination)/max(core+veil,.001))*(1.-face*.9);
        float extinction=density+face*3.;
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
export const trailVertex = /* glsl */ `
  precision highp sampler3D;
  ${articulation}
  uniform float uDissolve;
  uniform sampler3D uNoise;
  attribute float aSeed;
  attribute float aAge;
  attribute float aSide;
  attribute vec3 aTangent;
  varying float vCross;
  varying float vAlpha;
  void main() {
    float length=aAge*(.3+aSeed*.7+uDissolve*.6);
    vec3 p=articulate(position,1.,aAge*.45);
    p+=normal*(.015+length*length*.2);
    p.z-=length*uDissolve*.35;
    p.x+=sin(length*4.+aSeed*19.+uTime*.28)*length*.06;
    p.y+=sin(length*5.+aSeed*29.+uTime*.31)*length*.06+length*.09;
    vec4 mv=modelViewMatrix*vec4(p,1.);
    float facing=smoothstep(-.1,.5,dot(normalize(normalMatrix*normal),normalize(-mv.xyz)));
    float coherence=smoothstep(.27,.65,texture(uNoise,position*.045+vec3(-uTime*.0015,uTime*.002,0.)).b);
    float head=smoothstep(.7,1.65,position.z);
    vAlpha=sin(aAge*3.14159)*(.018+aSeed*.04)*(1.-uDissolve*.2)*facing*coherence*(1.-head*.6);
    vec3 tangent=normalize(normalMatrix*aTangent);
    vec3 width=normalize(cross(tangent,normalize(-mv.xyz)));
    mv.xyz+=width*aSide*(.009+aSeed*.026);
    vCross=aSide;
    gl_Position=projectionMatrix*mv;
  }
`;
export const trailFragment = /* glsl */ `
  varying float vAlpha;
  varying float vCross;
  void main() { gl_FragColor=vec4(vec3(.8),vAlpha*exp(-vCross*vCross*4.)); }
`;

export const fogVertex = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv=uv; gl_Position=vec4(position.xy,1.,1.); }
`;

export const fogFragment = /* glsl */ `
  ${noise}
  uniform float uTime;
  uniform float uAspect;
  uniform sampler2D uFluid;
  uniform vec2 uFluidTexel;
  varying vec2 vUv;
  void main() {
    vec2 uv=vUv;
    vec2 p=uv*vec2(uAspect,1.);
    float a=fbm(vec3(p*2.4+vec2(-uTime*.009,uTime*.006),uTime*.012));
    float b=fbm(vec3(p*4.3+a,6.+uTime*.015));
    float cloud=smoothstep(.3,.79,a*.6+b*.4);
    float dye=texture2D(uFluid,uv).r;
    float dx=texture2D(uFluid,uv+vec2(uFluidTexel.x,0.)).r-dye;
    float dy=texture2D(uFluid,uv+vec2(0.,uFluidTexel.y)).r-dye;
    float refraction=length(vec2(dx,dy));
    float reading=(1.-smoothstep(.2,.6,uv.y))*(1.-smoothstep(.12,.6,uv.x));
    if(uAspect<.8)reading=1.-smoothstep(.25,.6,uv.y);
    float current=min(.11,dye*.48+refraction*.8);
    vec3 color=vec3(.025+cloud*.035+current*(1.-reading*.8));
    gl_FragColor=vec4(color,1.);
  }
`;

// Full-page water currents, visible as a faint suspended tracer. Only the
// fluid solver transports it; the low-contrast depth underneath stays still.
export const pageFogFragment = /* glsl */ `
  ${noise}
  uniform float uTime;
  uniform float uAspect;
  uniform sampler2D uFluid;
  uniform vec2 uFluidTexel;
  varying vec2 vUv;
  void main(){
    vec2 p=vUv*vec2(uAspect,1.);
    float a=fbm(vec3(p*1.7,0.));
    float b=fbm(vec3(p*3.2+a*.8,6.));
    float cloud=smoothstep(.25,.8,a*.65+b*.35);
    float dye=texture2D(uFluid,vUv).r*.4;
    dye+=texture2D(uFluid,vUv+vec2(uFluidTexel.x,0.)).r*.15;
    dye+=texture2D(uFluid,vUv-vec2(uFluidTexel.x,0.)).r*.15;
    dye+=texture2D(uFluid,vUv+vec2(0.,uFluidTexel.y)).r*.15;
    dye+=texture2D(uFluid,vUv-vec2(0.,uFluidTexel.y)).r*.15;
    float haze=1.-exp(-dye*5.);
    float reading=(1.-smoothstep(.18,.6,vUv.y))*(1.-smoothstep(.15,.65,vUv.x));
    if(uAspect<.8)reading=1.-smoothstep(.2,.65,vUv.y);
    float light=.023+cloud*.031+haze*.13*(1.-reading*.45);
    gl_FragColor=vec4(vec3(light),1.);
  }
`;
