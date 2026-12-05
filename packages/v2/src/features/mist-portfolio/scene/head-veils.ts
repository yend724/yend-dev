import * as THREE from "three";

import { articulation } from "./sculpt-motion";

// Wide, softly feathered smoke ribbons across the forehead and shoulders only.
// The density volume carries the silhouette; these carry the larger visible folds.
export const createHeadVeils = (
  geometry: THREE.BufferGeometry,
  noise: THREE.Data3DTexture,
  smokeTexture: THREE.Texture,
  shared: { uTime: { value: number }; uDissolve: { value: number } }
) => {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      ...shared,
      uNoise: { value: noise },
      uSmokeTexture: { value: smokeTexture },
    },
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      precision highp sampler3D;
      ${articulation}
      uniform sampler3D uNoise;
      uniform float uDissolve;
      attribute float aSeed;
      attribute float aAge;
      attribute float aSide;
      attribute float aOpacity;
      varying float vCross;
      varying float vAlpha;
      varying float vAge;
      varying float vSeed;
      varying float vLight;
      void main(){
        float head=smoothstep(-1.4,-.2,position.z);
        vec3 p=articulate(position,1.,aAge*.45);
        p+=normal*sin(aAge*10.+aSeed*21.+uTime*.3)*.008;
        vec4 mv=modelViewMatrix*vec4(p,1.);
        vec3 n=normalize(normalMatrix*normal);
        float cosine=dot(n,normalize(-mv.xyz));
        float facing=smoothstep(-.05,.3,cosine);
        float rim=pow(1.-abs(cosine),2.);
        float coherence=.6+.4*texture(uNoise,position*.035+vec3(-uTime*.0015,uTime*.002,0.)).b;
        vec3 eye=vec3((abs(position.x)-.64)/.15,(position.y-.31)/.14,(position.z-1.05)/.18);
        float faceKeep=1.-exp(-dot(eye,eye))*.8;
        float crest=smoothstep(.15,.75,position.y);
        vLight=min(1.,.4+crest*.6+rim*.25);
        float crown=smoothstep(.75,1.1,position.y)*smoothstep(0.,.6,position.z);
        vAlpha=pow(sin(aAge*3.14159),.5)*(.31+aSeed*.22)*head*facing*coherence*faceKeep*(.5+crest*.5)*(.65+rim*.6)*aOpacity*(1.+crown*.55);
        vCross=aSide;
        vAge=aAge;
        vSeed=aSeed;
        gl_Position=projectionMatrix*mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uSmokeTexture;
      uniform float uTime;
      varying float vCross;
      varying float vAlpha;
      varying float vAge;
      varying float vSeed;
      varying float vLight;
      void main(){
        float s=mix(vAge,1.-vAge,step(.5,fract(vSeed*7.)));
        s=.05+s*.9;
        float t=.56-.18*sin(s*3.14159)+vCross*.32;
        t+=sin(vAge*9.+vSeed*21.+uTime*.15)*.012;
        float density=texture2D(uSmokeTexture,vec2(s,t)).r*.65;
        density+=(texture2D(uSmokeTexture,vec2(s,t-.006)).r+texture2D(uSmokeTexture,vec2(s,t+.006)).r)*.15;
        density+=(texture2D(uSmokeTexture,vec2(s,t-.014)).r+texture2D(uSmokeTexture,vec2(s,t+.014)).r)*.025;
        float edge=1.-smoothstep(.7,1.,abs(vCross));
        float alpha=1.-exp(-pow(density,1.05)*vAlpha*edge*3.5);
        gl_FragColor=vec4(vec3(vLight),alpha);
      }
    `,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  return { mesh, dispose: () => material.dispose() };
};
