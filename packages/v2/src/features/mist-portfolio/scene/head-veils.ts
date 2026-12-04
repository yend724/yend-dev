import * as THREE from "three";

import { articulation } from "./sculpt-motion";
import { noise as proceduralNoise } from "./shaders";

// Wide, softly feathered smoke ribbons across the forehead and shoulders only.
// The density volume carries the silhouette; these carry the larger visible folds.
export const createHeadVeils = (
  geometry: THREE.BufferGeometry,
  noise: THREE.Data3DTexture,
  shared: { uTime: { value: number }; uDissolve: { value: number } }
) => {
  const material = new THREE.ShaderMaterial({
    uniforms: { ...shared, uNoise: { value: noise } },
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      precision highp sampler3D;
      ${articulation}
      uniform sampler3D uNoise;
      uniform float uDissolve;
      attribute float aSeed;
      attribute float aAge;
      attribute float aSide;
      varying float vCross;
      varying float vAlpha;
      varying float vAge;
      varying float vSeed;
      void main(){
        float head=smoothstep(-.5,.65,position.z);
        vec3 p=articulate(position,1.,aAge*.45);
        p+=normal*sin(aAge*10.+aSeed*21.+uTime*.3)*.008;
        vec4 mv=modelViewMatrix*vec4(p,1.);
        vec3 n=normalize(normalMatrix*normal);
        float cosine=dot(n,normalize(-mv.xyz));
        float facing=smoothstep(-.35,.15,cosine);
        float rim=pow(1.-abs(cosine),2.);
        float coherence=smoothstep(.2,.7,texture(uNoise,position*.035+vec3(-uTime*.0015,uTime*.002,0.)).b);
        vec3 eye=vec3((abs(position.x)-.64)/.15,(position.y-.31)/.14,(position.z-1.05)/.18);
        float faceKeep=1.-exp(-dot(eye,eye))*.8;
        float crest=smoothstep(.15,.75,position.y);
        float detached=step(.82,aSeed);
        vAlpha=pow(sin(aAge*3.14159),.5)*(.10+aSeed*.26)*head*facing*coherence*faceKeep*(.18+crest*.82)*(.4+rim*3.)*(1.-detached*.75);
        vCross=aSide;
        vAge=aAge;
        vSeed=aSeed;
        gl_Position=projectionMatrix*mv;
      }
    `,
    fragmentShader: /* glsl */ `
      ${proceduralNoise}
      varying float vCross;
      varying float vAlpha;
      varying float vAge;
      varying float vSeed;
      void main(){
        // Stretched turbulent membranes contain many fine folds, rather than
        // a uniform bright line down the middle of every ribbon.
        float bend=fbm(vec3(vAge*3.,vCross*3.,vSeed*17.))-.5;
        float cross=vCross+bend*.25+sin(vAge*9.+vSeed*13.)*.18;
        float edge=1.-smoothstep(.65,1.,abs(vCross));
        float folds=fbm(vec3(vAge*8.,cross*9.,vSeed*31.));
        float detail=noise3(vec3(vAge*12.,cross*55.,vSeed*47.));
        float veil=exp(-pow(cross*1.8,2.))*(.08+folds*.75);
        float filament=exp(-pow((cross+.2)*14.,2.))*.20;
        gl_FragColor=vec4(vec3(.9),vAlpha*edge*(veil+filament+pow(detail,5.)*.12));
      }
    `,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  return { mesh, dispose: () => material.dispose() };
};
