// Shared deformation keeps the surface, mist, eyes and mouth swimming together.
export const noise = /* glsl */ `
  float hash(vec3 p) { p = fract(p * .3183099 + vec3(.1,.2,.3)); p *= 17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
  float noise3(vec3 p) {
    vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
    return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
      mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);
  }
  float fbm(vec3 p) { return noise3(p)*.57+noise3(p*2.07+8.)*.28+noise3(p*4.13+17.)*.15; }
`;

export const swim = /* glsl */ `
  uniform float uTime;
  uniform float uDissolve;
  vec3 swim(vec3 p) {
    float tail = 1.-smoothstep(-2.5,1.3,p.z);
    float stroke = sin(uTime*1.35+p.z*1.4);
    p.y += stroke*tail*tail*.25;
    p.x += sin(uTime*.68+p.z*.85)*tail*.09;
    float ripple = sin(p.z*3.1+uTime*.7+p.x*2.)*.026;
    p += normalize(p+vec3(.01))*ripple;
    return p;
  }
`;

export const surfaceVertex = /* glsl */ `
  ${swim}
  varying vec3 vPosition;
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    vec3 p = swim(position);
    vPosition=p;
    vNormal=normalize(normalMatrix*normal);
    vec4 mv=modelViewMatrix*vec4(p,1.);
    vView=normalize(-mv.xyz);
    gl_Position=projectionMatrix*mv;
  }
`;

export const surfaceFragment = /* glsl */ `
  ${noise}
  uniform float uTime;
  uniform float uDissolve;
  varying vec3 vPosition;
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    vec3 p=vPosition;
    float fog=fbm(p*2.25+vec3(uTime*.09,-uTime*.08,uTime*.055));
    float wisps=fbm(p*5.+vec3(-uTime*.14,uTime*.06,0.));
    float tail=1.-smoothstep(-2.6,1.5,p.z);
    float density=smoothstep(.17+uDissolve*(.16+tail*.35),.71,fog);
    float fresnel=pow(1.-abs(dot(normalize(vNormal),vView)),1.8);
    float light=.4+.6*max(0.,dot(normalize(vNormal),normalize(vec3(-.3,.8,1.))));
    float veil=.025+.16*density;
    float alpha=veil*(.75+.25*wisps)*(1.-uDissolve*.3);
    alpha*=smoothstep(.03,.7,abs(dot(vNormal,vView)));
    vec3 color=vec3(.62+.28*light+.1*fresnel);
    gl_FragColor=vec4(color,alpha);
  }
`;

export const mistVertex = /* glsl */ `
  ${noise}
  ${swim}
  uniform float uPixelRatio;
  attribute float aSeed;
  varying float vAlpha;
  void main() {
    vec3 p=swim(position);
    float tail=1.-smoothstep(-2.5,1.7,p.z);
    float drift=.05+uDissolve*.6+tail*.14;
    vec3 curl=vec3(sin(aSeed*91.+uTime*.19+p.z),cos(aSeed*61.+uTime*.23+p.x),sin(aSeed*43.+uTime*.17));
    p+=normal*(.025+drift*aSeed)+curl*drift;
    p.z-=uDissolve*aSeed*tail*.9;
    float fog=fbm(position*2.25+vec3(uTime*.09,-uTime*.08,uTime*.055));
    vAlpha=(.007+.012*fog)*(1.-uDissolve*.32);
    vec4 mv=modelViewMatrix*vec4(p,1.);
    gl_Position=projectionMatrix*mv;
    gl_PointSize=clamp((240.+aSeed*350.)*uPixelRatio/-mv.z,6.,130.);
  }
`;

export const mistFragment = /* glsl */ `
  varying float vAlpha;
  void main() {
    float d=length(gl_PointCoord-.5)*2.;
    float alpha=exp(-d*d*4.5)*(1.-smoothstep(.5,1.,d));
    gl_FragColor=vec4(vec3(.83),alpha*vAlpha);
  }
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
    float cloud=smoothstep(.38,.84,a*.6+b*.4);
    float light=exp(-length((uv-vec2(.72,.65))*vec2(1.1,1.8))*2.);
    vec3 color=vec3(.029)+vec3(cloud*.42*light);
    gl_FragColor=vec4(color,1.);
  }
`;
