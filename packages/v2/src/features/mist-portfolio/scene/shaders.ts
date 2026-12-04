export const noise = /* glsl */ `
  float hash(vec3 p) { p = fract(p * .3183099 + vec3(.1,.2,.3)); p *= 17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
  float noise3(vec3 p) {
    vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
    return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
      mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);
  }
  float fbm(vec3 p) { return noise3(p)*.57+noise3(p*2.07+8.)*.28+noise3(p*4.13+17.)*.15; }
`;

// The same articulated 3D motion is used by the volume and trailing wisps.
export const articulation = /* glsl */ `
  uniform float uTime;
  vec3 articulate(vec3 p, float direction, float lag) {
    float tail=1.-smoothstep(-2.65,-.65,p.z);
    float angle=sin((uTime-lag)*1.35)*.16*tail*direction;
    vec3 pivot=vec3(0.,.05,-1.15);
    vec3 q=p-pivot;
    q.yz=mat2(cos(angle),-sin(angle),sin(angle),cos(angle))*q.yz;
    p=q+pivot;
    float fin=smoothstep(.55,1.25,abs(p.x))*(1.-smoothstep(1.,1.5,p.y));
    angle=sin((uTime-lag)*1.35-.8)*.14*fin*sign(p.x)*direction;
    pivot=vec3(sign(p.x)*.5,-.25,.25);
    q=p-pivot;
    q.xy=mat2(cos(angle),-sin(angle),sin(angle),cos(angle))*q.xy;
    p=q+pivot;
    return p;
  }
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

  vec2 field(vec3 p) {
    vec3 uv=(p-boxMin)/(boxMax-boxMin);
    if(any(lessThan(uv,vec3(0.)))||any(greaterThan(uv,vec3(1.)))) return vec2(1.,0.);
    vec2 f=texture(uField,uv).rg;
    return vec2(f.r*2.-1.,f.g);
  }
  vec3 flow(vec3 p) {
    p=articulate(p,-1.,0.);
    vec3 turbulence=texture(uNoise,p*.065+vec3(0.,-uTime*.001,uTime*.002)).rgb-.5;
    p+=turbulence*(.1+uDissolve*.25);
    return p;
  }
  void main() {
    vec4 cameraRay=uInverseProjection*vec4(vUv*2.-1.,1.,1.);
    vec3 worldDirection=mat3(uCameraMatrix)*normalize(cameraRay.xyz/cameraRay.w);
    vec3 origin=(uInverseModel*uCameraMatrix*vec4(0.,0.,0.,1.)).xyz;
    vec3 direction=normalize(mat3(uInverseModel)*worldDirection);
    vec3 inverseDirection=1./direction;
    vec3 t0=(boxMin-origin)*inverseDirection,t1=(boxMax-origin)*inverseDirection;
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
      vec2 shape=field(q);
      float stepSize=clamp(abs(shape.x)*.8,.018,.55);
      if(shape.x<.18) {
        vec3 uv=q*vec3(.14,.13,.025)+vec3(0.,uTime*.0015,-uTime*.003);
        vec3 warp=texture(uNoise,uv*.43).rgb-.5;
        float broad=texture(uNoise,uv+warp*.085).r;
        float detail=texture(uNoise,uv*3.1+warp*.08).g;
        float thread=pow(.5+.5*sin(shape.x*100.+broad*12.+detail*3.),4.);
        float wisps=smoothstep(.3,.75,broad*.6+detail*.4)*(.2+thread*.8);
        float inside=1.-smoothstep(-.13,.04,shape.x);
        float shell=exp(-abs(shape.x+.025+(broad-.5)*.04)*23.);
        float tail=1.-smoothstep(-2.7,1.3,q.z);
        float core=inside*.36;
        float veil=shell*(.08+wisps*2.2);
        float density=(core+veil)*(1.-uDissolve*(.35+tail*.5));
        float normalLight=clamp((field(q+uLight*.045).x-shape.x)/.045,-1.,1.);
        float illumination=.24+1.05*pow(max(0.,normalLight),.7);
        float face=shape.y*(1.-uDissolve*.65);
        vec3 scattering=vec3((core*.32+veil*illumination)/max(core+veil,.001))*(1.-face*.9);
        float extinction=density+face*.8;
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
  ${articulation}
  uniform float uDissolve;
  attribute float aSeed;
  attribute float aAge;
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
    vAlpha=sin(aAge*3.14159)*(.01+aSeed*.025)*(1.-uDissolve*.2)*facing;
    gl_Position=projectionMatrix*mv;
  }
`;
export const trailFragment = /* glsl */ `
  varying float vAlpha;
  void main() { gl_FragColor=vec4(vec3(.8),vAlpha); }
`;

export const fogVertex = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv=uv; gl_Position=vec4(position.xy,1.,1.); }
`;

export const fogFragment = /* glsl */ `
  ${noise}
  uniform float uTime;
  uniform float uAspect;
  varying vec2 vUv;
  void main() {
    vec2 uv=vUv;
    vec2 p=vec2(uv.x*uAspect,uv.y);
    float a=fbm(vec3(p*2.4+vec2(-uTime*.009,uTime*.006),uTime*.012));
    float b=fbm(vec3(p*5.+a*1.5,6.+uTime*.015));
    float cloud=smoothstep(.3,.79,a*.6+b*.4);
    float light=exp(-length((uv-vec2(.72,.65))*vec2(1.1,1.8))*2.);
    float ribbon=pow(.5+.5*sin((a*.6+b*.4)*28.+uv.y*9.-uv.x*2.),10.);
    vec3 color=vec3(.029)+vec3((cloud*.32+ribbon*.025)*light);
    gl_FragColor=vec4(color,1.);
  }
`;
