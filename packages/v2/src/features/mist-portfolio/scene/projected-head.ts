import * as THREE from "three";

// Material experiment: the supplied reference provides optical density for
// the sculpted smoke volume. Projection is fixed in model space, not screen space.
export const loadProjectedHead = async (signal?: AbortSignal) => {
  const imageResponse = await fetch(
    "/assets/sunameri-study/character-reference.png",
    { signal }
  );
  if (!imageResponse.ok) throw new Error("Reference material unavailable");
  const blob = await imageResponse.blob();
  signal?.throwIfAborted();
  const bitmap = await createImageBitmap(blob, {
    imageOrientation: "flipY",
    premultiplyAlpha: "none",
    colorSpaceConversion: "none",
  });
  if (signal?.aborted) {
    bitmap.close();
    signal.throwIfAborted();
  }
  const texture = new THREE.Texture(bitmap);
  texture.flipY = false;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return {
    texture,
    dispose: () => {
      texture.dispose();
      bitmap.close();
    },
  };
};

const referencePose = () => {
  const camera = new THREE.PerspectiveCamera(35, 1280 / 720, 0.1, 60);
  camera.position.set(0, 0.4, 12);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const rotation = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(-0.1, 0.95, 0)
  );
  rotation.premultiply(
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 0.45)
  );
  const pose = new THREE.Matrix4().compose(
    new THREE.Vector3(-0.65, 0, 0),
    rotation,
    new THREE.Vector3(1.43, 1.43, 1.43)
  );
  const projection = camera.projectionMatrix
    .clone()
    .multiply(camera.matrixWorldInverse)
    .multiply(pose);
  return {
    projection,
    origin: camera.position.clone().applyMatrix4(pose.clone().invert()),
  };
};

const medium = /* glsl */ `
  precision highp sampler3D;
  uniform sampler3D uField;
  uniform vec3 uReferenceOrigin;
  const vec3 boxMin=vec3(-2.,-1.8,-2.1);
  const vec3 boxMax=vec3(2.,2.4,2.4);
  vec2 bounds(vec3 origin,vec3 direction){
    vec3 a=(boxMin-origin)/direction,b=(boxMax-origin)/direction;
    vec3 near=min(a,b),far=max(a,b);
    return vec2(max(0.,max(near.x,max(near.y,near.z))),min(far.x,min(far.y,far.z)));
  }
  float bodyDistance(vec3 p){
    return texture(uField,(p-vec3(-3.,-2.2,-4.4))/vec3(6.,5.,7.4)).r;
  }

`;

// Reconstruct a thin 3D smoke volume from the reference and the sculpt's
// near-side depth. Outside the dense body, the layer grows softer and wider.
// Fine detail remains attached to this curved density field when it moves.
// This is a single-view reconstruction study, not a solved multi-view model.
export const createProjectedHead = (
  source: Awaited<ReturnType<typeof loadProjectedHead>>,
  field: THREE.Data3DTexture,
  shared: { uTime: { value: number } },
  renderer: THREE.WebGLRenderer
) => {
  const pose = referencePose();
  const referenceSurface = new THREE.WebGLRenderTarget(512, 288, {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
  });
  const calibrationGeometry = new THREE.PlaneGeometry(2, 2);
  const calibrationMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uField: { value: field },
      uReferenceOrigin: { value: pose.origin },
      uInverseProjection: { value: pose.projection.clone().invert() },
      uOrigin: { value: pose.origin },
    },
    depthTest: false,
    depthWrite: false,
    vertexShader: `varying vec2 vUv; void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader: /* glsl */ `
      ${medium}
      uniform mat4 uInverseProjection;
      uniform vec3 uOrigin;
      varying vec2 vUv;
      void main(){
        vec4 target=uInverseProjection*vec4(vUv*2.-1.,.5,1.);
        vec3 ray=normalize(target.xyz/target.w-uOrigin);
        vec2 interval=bounds(uOrigin,ray);
        vec3 surface=vec3(0.);
        float closest=10.;
        if(interval.y>interval.x){
          float t=interval.x;
          for(int i=0;i<280;i++){
            vec3 p=uOrigin+ray*t;
            float d=bodyDistance(p);
            if(d<closest){closest=d;surface=p;}
            if(d<.002)break;
            t+=clamp(d*.65,.004,.09);
            if(t>interval.y)break;
          }
        }
        gl_FragColor=vec4(surface,closest);
      }
    `,
  });
  const calibrationScene = new THREE.Scene();
  calibrationScene.add(
    new THREE.Mesh(calibrationGeometry, calibrationMaterial)
  );
  const previousTarget = renderer.getRenderTarget();
  try {
    renderer.setRenderTarget(referenceSurface);
    renderer.render(calibrationScene, new THREE.Camera());
  } finally {
    renderer.setRenderTarget(previousTarget);
    calibrationGeometry.dispose();
    calibrationMaterial.dispose();
  }
  // Each sample is a small translucent 3D smoke splat. Its depth comes from
  // the sculpt; density comes from the reference. White optical densities can
  // be composited in any order without the color sorting artifacts of surfaces.
  const columns = 800,
    rows = 600;
  const coordinates = new Float32Array(columns * rows * 2);
  for (let row = 0; row < rows; row++)
    for (let column = 0; column < columns; column++) {
      const i = (row * columns + column) * 2;
      coordinates[i] = 0.15 + ((column + 0.5) / columns) * 0.51;
      coordinates[i + 1] = 0.14 + ((row + 0.5) / rows) * 0.78;
    }
  const quad = new THREE.PlaneGeometry(2, 2);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = quad.index;
  geometry.setAttribute("position", quad.getAttribute("position"));
  geometry.setAttribute(
    "aReference",
    new THREE.InstancedBufferAttribute(coordinates, 2)
  );
  geometry.instanceCount = columns * rows;
  quad.dispose();
  const material = new THREE.ShaderMaterial({
    uniforms: {
      ...shared,
      uReferenceOrigin: { value: pose.origin },
      uReference: { value: source.texture },
      uReferenceProjection: { value: pose.projection },
      uReferenceSurface: { value: referenceSurface.texture },
      uSampleArea: { value: ((0.51 * 1280) / columns) * ((0.78 * 720) / rows) },
    },
    transparent: true,
    depthTest: false,
    depthWrite: false,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform sampler2D uReference;
      uniform sampler2D uReferenceSurface;
      uniform mat4 uReferenceProjection;
      uniform vec3 uReferenceOrigin;
      attribute vec2 aReference;
      varying vec2 vSplat;
      varying float vDensity;
      void main(){
        vec4 surface=texture2D(uReferenceSurface,aReference);
        vec3 p=surface.xyz;
        float alpha=clamp((texture2D(uReference,aReference).r-.067)/.933,0.,.995);
        float head=smoothstep(-1.5,-.65,p.z);
        float edge=1.-smoothstep(.22,.55,surface.a);
        vDensity=-log(1.-alpha)*head*edge;
        vSplat=position.xy;
        if(vDensity<.0005){gl_Position=vec4(2.,2.,2.,1.);return;}
        float seed=fract(sin(dot(aReference,vec2(127.1,311.7)))*43758.5453);
        float thickness=mix(.004,.045,smoothstep(.015,.25,surface.a));
        p+=normalize(p-uReferenceOrigin)*(seed-.5)*thickness;
        float looseness=smoothstep(.2,1.,p.y);
        p.x+=(sin(p.z*3.+uTime*.55)-sin(p.z*3.))*.018*looseness;
        p.y+=(sin(p.x*4.+p.z*2.+uTime*.4)-sin(p.x*4.+p.z*2.))*.012*looseness;
        vec4 reference=uReferenceProjection*vec4(surface.xyz,1.);
        // A 4.05-pixel radius forms the 3-sigma footprint. Convert that to
        // model units so these are actual 3D splats, not fixed-screen decals.
        float radius=reference.w*.002480;
        float scale=length(modelMatrix[0].xyz);
        vec4 center=modelViewMatrix*vec4(p,1.);
        vec3 du=texture2D(uReferenceSurface,aReference+vec2(1./512.,0.)).xyz-surface.xyz;
        vec3 dv=texture2D(uReferenceSurface,aReference+vec2(0.,1./288.)).xyz-surface.xyz;
        vec3 normal=cross(du,dv);
        normal/=max(length(normal),.000001);
        float originalFacing=max(.06,abs(dot(normal,normalize(uReferenceOrigin-surface.xyz))));
        vec3 viewNormal=normalMatrix*normal;
        viewNormal/=max(length(viewNormal),.000001);
        float currentFacing=abs(dot(viewNormal,normalize(-center.xyz)));
        float solid=1.-smoothstep(.003,.015,surface.a);
        vDensity*=mix(1.,clamp(currentFacing/originalFacing,.08,4.),solid);
        center.xy+=position.xy*radius*scale;
        gl_Position=projectionMatrix*center;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uSampleArea;
      varying vec2 vSplat;
      varying float vDensity;
      void main(){
        float gaussian=exp(-dot(vSplat,vSplat)*4.5);
        float alpha=1.-exp(-vDensity*gaussian*uSampleArea/11.451105);
        if(alpha<.0001)discard;
        gl_FragColor=vec4(vec3(1.),alpha);
      }
    `,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  return {
    mesh,
    dispose: () => {
      material.dispose();
      geometry.dispose();
      referenceSurface.dispose();
    },
  };
};
