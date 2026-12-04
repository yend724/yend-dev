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
    pixelScale: (2 * Math.tan(THREE.MathUtils.degToRad(35) / 2)) / (720 * 1.43),
    origin: camera.position.clone().applyMatrix4(pose.clone().invert()),
  };
};

const medium = /* glsl */ `
  precision highp sampler3D;
  uniform sampler3D uField;
  uniform sampler3D uCoverageField;
  uniform vec3 uReferenceOrigin;
  const vec3 boxMin=vec3(-2.,-1.8,-2.1);
  const vec3 boxMax=vec3(2.,2.4,2.4);
  vec2 bounds(vec3 origin,vec3 direction){
    vec3 a=(boxMin-origin)/direction,b=(boxMax-origin)/direction;
    vec3 near=min(a,b),far=max(a,b);
    return vec2(max(0.,max(near.x,max(near.y,near.z))),min(far.x,min(far.y,far.z)));
  }
  float bodyDistance(sampler3D distanceField,vec3 p){
    return texture(distanceField,(p-vec3(-3.,-2.2,-4.4))/vec3(6.,5.,7.4)).r;
  }
  // Eight trilinear fetches implement a cubic B-spline reconstruction. Its
  // continuous gradient prevents outer vapor from snapping to voxel edges.
  float smoothBodyDistance(sampler3D distanceField,vec3 p){
    vec3 size=vec3(96.,80.,128.);
    vec3 grid=(p-vec3(-3.,-2.2,-4.4))/vec3(6.,5.,7.4)*size-.5;
    vec3 cell=floor(grid),f=fract(grid),one=1.-f;
    vec3 w0=one*one*one/6.;
    vec3 w1=(3.*f*f*f-6.*f*f+4.)/6.;
    vec3 w2=(-3.*f*f*f+3.*f*f+3.*f+1.)/6.;
    vec3 w3=f*f*f/6.;
    vec3 low=w0+w1,high=w2+w3;
    vec3 a=(cell-.5+w1/low)/size;
    vec3 b=(cell+1.5+w3/high)/size;
    float near=mix(mix(texture(distanceField,vec3(a.x,a.y,a.z)).r,texture(distanceField,vec3(b.x,a.y,a.z)).r,high.x),
                   mix(texture(distanceField,vec3(a.x,b.y,a.z)).r,texture(distanceField,vec3(b.x,b.y,a.z)).r,high.x),high.y);
    float far=mix(mix(texture(distanceField,vec3(a.x,a.y,b.z)).r,texture(distanceField,vec3(b.x,a.y,b.z)).r,high.x),
                  mix(texture(distanceField,vec3(a.x,b.y,b.z)).r,texture(distanceField,vec3(b.x,b.y,b.z)).r,high.x),high.y);
    return mix(near,far,high.z);
  }

`;

// The trunk distance uses the ellipse's short axis, while the forehead uses
// an ellipsoid distance. Their zero surfaces meet, but their external distance
// units differ. Correct the trunk metric for closest-point vapor placement;
// otherwise the invisible join attracts an artificial ridge of smoke.
const createCalibrationField = (field: THREE.Data3DTexture) => {
  const source = field.image.data as Uint16Array;
  const values = Float32Array.from({ length: 96 * 80 * 128 }, (_, i) =>
    THREE.DataUtils.fromHalfFloat(source[i * 4])
  );
  const data = new Uint16Array(values.length);
  for (let z = 0; z < 128; z++) {
    const pz = -4.4 + ((z + 0.5) / 128) * 7.4;
    const weight = 1 - THREE.MathUtils.smoothstep(pz, 0.65, 0.82);
    for (let y = 0; y < 80; y++)
      for (let x = 0; x < 96; x++) {
        const i = (z * 80 + y) * 96 + x;
        let distance = values[i];
        if (
          weight > 0 &&
          pz > -1.6 &&
          x > 0 &&
          x < 95 &&
          y > 0 &&
          y < 79 &&
          Math.abs(distance) < 0.8
        ) {
          const dx = (values[i + 1] - values[i - 1]) / ((2 * 6) / 96);
          const dy = (values[i + 96] - values[i - 96]) / ((2 * 5) / 80);
          const gradient = THREE.MathUtils.clamp(Math.hypot(dx, dy), 0.4, 1.2);
          distance *= THREE.MathUtils.lerp(1, 1 / gradient, weight);
        }
        data[i] = THREE.DataUtils.toHalfFloat(distance);
      }
  }
  const texture = new THREE.Data3DTexture(data, 96, 80, 128);
  texture.format = THREE.RedFormat;
  texture.type = THREE.HalfFloatType;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
};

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
  const calibrationField = createCalibrationField(field);
  const referenceSurface = new THREE.WebGLRenderTarget(512, 288, {
    // Position quantization otherwise imprints a lattice on the fine smoke.
    type:
      renderer.extensions.has("EXT_color_buffer_float") &&
      renderer.extensions.has("OES_texture_float_linear")
        ? THREE.FloatType
        : THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
  });
  const calibrationGeometry = new THREE.PlaneGeometry(2, 2);
  const calibrationMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uField: { value: calibrationField },
      uCoverageField: { value: field },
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
      vec4 locateSurface(sampler3D distanceField,vec3 ray,vec2 interval,bool smoothSurface){
        vec3 surface=vec3(0.);
        float closest=10.;
        if(interval.y>interval.x){
          float t=interval.x;
          float closestT=t;
          float previousT=t;
          for(int i=0;i<280;i++){
            vec3 p=uOrigin+ray*t;
            float d=bodyDistance(distanceField,p);
            if(smoothSurface&&d<.2)d=smoothBodyDistance(distanceField,p);
            if(d<closest){closest=d;surface=p;closestT=t;}
            if(d<(smoothSurface?0.:.002)){
              if(smoothSurface){
                // Resolve the ray/surface intersection rather than retaining
                // the last marching step: its changing step count creates
                // concentric depth bands that become visible on rotation.
                float a=previousT,b=t;
                for(int root=0;root<14;root++){
                  float mid=(a+b)*.5;
                  if(smoothBodyDistance(distanceField,uOrigin+ray*mid)>0.)a=mid;
                  else b=mid;
                }
                surface=uOrigin+ray*((a+b)*.5);
                closest=0.;
              }
              break;
            }
            previousT=t;
            t+=clamp(d*.65,.004,.09);
            if(t>interval.y)break;
          }
          // Refine missed rays instead of quantizing vapor to march samples.
          if(closest>(smoothSurface?0.:.002)&&closest<.65){
            float a=max(interval.x,closestT-.12);
            float b=min(interval.y,closestT+.12);
            for(int refinement=0;refinement<14;refinement++){
              float first=mix(a,b,1./3.);
              float second=mix(a,b,2./3.);
              if(smoothBodyDistance(distanceField,uOrigin+ray*first)<smoothBodyDistance(distanceField,uOrigin+ray*second))b=second;
              else a=first;
            }
            surface=uOrigin+ray*((a+b)*.5);
            closest=smoothBodyDistance(distanceField,surface);
          }
        }
        return vec4(surface,closest);
      }
      void main(){
        vec4 target=uInverseProjection*vec4(vUv*2.-1.,.5,1.);
        vec3 ray=normalize(target.xyz/target.w-uOrigin);
        vec2 interval=bounds(uOrigin,ray);
        vec4 surface=locateSurface(uField,ray,interval,true);
        vec4 coverage=locateSurface(uCoverageField,ray,interval,false);
        // Preserve the established reference-view coverage while correcting
        // 3D placement. A metric change must not cut holes into the source fog.
        float visible=smoothstep(-1.5,-.65,coverage.z)*(1.-smoothstep(.22,.55,coverage.a));
        gl_FragColor=vec4(surface.xyz,visible);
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
  // Regularize reference-ray depth around the silhouette. A smoke volume
  // has a gradual depth transition; an opaque first-hit surface has an
  // infinite slope at the horizon and folds into a second contour on turns.
  // Only placement is filtered. The source density and coverage stay intact.
  const filteredSurface = referenceSurface.clone();
  const depthGeometry = new THREE.PlaneGeometry(2, 2);
  const depthMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uInput: { value: referenceSurface.texture },
      uDirection: { value: new THREE.Vector2(1 / referenceSurface.width, 0) },
      uOrigin: { value: pose.origin },
    },
    depthTest: false,
    depthWrite: false,
    vertexShader: `varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uInput;
      uniform vec2 uDirection;
      uniform vec3 uOrigin;
      varying vec2 vUv;
      void main(){
        vec4 center=texture2D(uInput,vUv);
        float depth=0.,total=0.;
        for(int i=-4;i<=4;i++){
          vec4 samplePoint=texture2D(uInput,vUv+uDirection*float(i));
          float weight=exp(-float(i*i)/8.)*smoothstep(0.,.01,samplePoint.a);
          depth+=length(samplePoint.xyz-uOrigin)*weight;
          total+=weight;
        }
        vec3 p=center.xyz;
        if(total>.0001)p=uOrigin+normalize(p-uOrigin)*(depth/total);
        gl_FragColor=vec4(p,center.a);
      }
    `,
  });
  const depthScene = new THREE.Scene();
  depthScene.add(new THREE.Mesh(depthGeometry, depthMaterial));
  try {
    renderer.setRenderTarget(filteredSurface);
    renderer.render(depthScene, new THREE.Camera());
    depthMaterial.uniforms.uInput.value = filteredSurface.texture;
    depthMaterial.uniforms.uDirection.value.set(0, 1 / referenceSurface.height);
    renderer.setRenderTarget(referenceSurface);
    renderer.render(depthScene, new THREE.Camera());
  } finally {
    renderer.setRenderTarget(previousTarget);
    filteredSurface.dispose();
    depthGeometry.dispose();
    depthMaterial.dispose();
  }
  // Each sample is a small translucent 3D smoke splat. Its depth comes from
  // the sculpt; density comes from the reference. White optical densities can
  // be composited in any order without the color sorting artifacts of surfaces.
  const columns = 1000,
    rows = 750;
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
      uVaporField: { value: calibrationField },
      uReferenceProjection: { value: pose.projection },
      uReferenceSurface: { value: referenceSurface.texture },
      uSampleArea: { value: ((0.51 * 1280) / columns) * ((0.78 * 720) / rows) },
      uSmokeSigma: { value: 0.5 },
      uReferencePixelSize: { value: pose.pixelScale },
      uReferenceTexel: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
      uSurfaceTexel: {
        value: new THREE.Vector2(
          1 / referenceSurface.width,
          1 / referenceSurface.height
        ),
      },
    },
    transparent: true,
    blending: THREE.AdditiveBlending,
    premultipliedAlpha: true,
    depthTest: false,
    depthWrite: false,
    vertexShader: /* glsl */ `
      precision highp sampler3D;
      uniform sampler3D uVaporField;
      uniform float uTime;
      uniform float uSmokeSigma;
      uniform float uReferencePixelSize;
      uniform vec2 uReferenceTexel;
      uniform vec2 uSurfaceTexel;
      uniform sampler2D uReference;
      uniform sampler2D uReferenceSurface;
      uniform mat4 uReferenceProjection;
      uniform vec3 uReferenceOrigin;
      attribute vec2 aReference;
      varying vec2 vSplat;
      varying float vDensity;
      // Smooth the position field itself, not the reference density. Four
      // bilinear taps reconstruct a cubic B-spline with continuous tangents.
      vec4 referenceSurface(vec2 uv){
        vec2 grid=uv/uSurfaceTexel-.5;
        vec2 cell=floor(grid),f=fract(grid),one=1.-f;
        vec2 w0=one*one*one/6.;
        vec2 w1=(3.*f*f*f-6.*f*f+4.)/6.;
        vec2 w2=(-3.*f*f*f+3.*f*f+3.*f+1.)/6.;
        vec2 w3=f*f*f/6.;
        vec2 low=w0+w1,high=w2+w3;
        vec2 a=(cell-.5+w1/low)*uSurfaceTexel;
        vec2 b=(cell+1.5+w3/high)*uSurfaceTexel;
        return mix(mix(texture2D(uReferenceSurface,a),texture2D(uReferenceSurface,vec2(b.x,a.y)),high.x),
                   mix(texture2D(uReferenceSurface,vec2(a.x,b.y)),texture2D(uReferenceSurface,b),high.x),high.y);
      }
      void main(){
        vec4 surface=referenceSurface(aReference);
        vec3 p=surface.xyz;
        float alpha=clamp((texture2D(uReference,aReference).r-.067)/.933,0.,.995);
        vDensity=-log(1.-alpha)*surface.a;
        vSplat=position.xy;
        if(vDensity<.0005){gl_Position=vec4(2.,2.,2.,1.);return;}
        vec3 sourceDirection=normalize(p-uReferenceOrigin);
        float distance=texture(uVaporField,(p-vec3(-3.,-2.2,-4.4))/vec3(6.,5.,7.4)).r;
        float depthSigma=mix(.003,.12,smoothstep(.01,.2,distance));
        float looseness=smoothstep(.2,1.,p.y);
        p.x+=(sin(p.z*3.+uTime*.55)-sin(p.z*3.))*.018*looseness;
        p.y+=(sin(p.x*4.+p.z*2.+uTime*.4)-sin(p.x*4.+p.z*2.))*.012*looseness;
        vec4 reference=uReferenceProjection*vec4(surface.xyz,1.);
        // Three standard deviations bound the footprint in model units.
        float radius=reference.w*uReferencePixelSize*uSmokeSigma*3.;
        float scale=length(modelMatrix[0].xyz);
        vec4 center=modelViewMatrix*vec4(p,1.);
        vec3 du=referenceSurface(aReference+vec2(uSurfaceTexel.x,0.)).xyz-surface.xyz;
        vec3 dv=referenceSurface(aReference+vec2(0.,uSurfaceTexel.y)).xyz-surface.xyz;
        // A grazing reference ray cannot constrain depth tightly. Give that
        // boundary genuine 3D vapor thickness instead of exposing the edge of
        // a single-view reconstruction when viewed from another direction.
        vec3 sourceNormal=cross(du,dv);
        sourceNormal/=max(length(sourceNormal),.000001);
        float sourceFacing=abs(dot(sourceNormal,sourceDirection));
        depthSigma=max(depthSigma,.12*(1.-smoothstep(.08,.6,sourceFacing)));
        // The reference image samples a curved surface. Transport its pixel
        // footprint along both surface tangents before projecting the depth
        // covariance; a fixed-size disc leaves gaps and bright bands on turns.
        vec3 tangentU=mat3(modelViewMatrix)*du*(uSmokeSigma*uReferenceTexel.x/uSurfaceTexel.x);
        vec3 tangentV=mat3(modelViewMatrix)*dv*(uSmokeSigma*uReferenceTexel.y/uSurfaceTexel.y);
        vec2 dx=tangentU.xy-center.xy*(tangentU.z/center.z);
        vec2 dy=tangentV.xy-center.xy*(tangentV.z/center.z);
        float minimumVariance=pow(radius*scale/3.*.2,2.);
        float xx=dot(vec2(dx.x,dy.x),vec2(dx.x,dy.x))+minimumVariance;
        float yy=dot(vec2(dx.y,dy.y),vec2(dx.y,dy.y))+minimumVariance;
        float xy=dx.x*dx.y+dy.x*dy.y;
        float surfaceArea=sqrt(max((xx-minimumVariance)*(yy-minimumVariance)-xy*xy,.000000000001));
        vec3 depthDirection=mat3(modelViewMatrix)*sourceDirection;
        vec2 depth=(depthDirection.xy-center.xy*(depthDirection.z/center.z))*depthSigma;
        xx+=depth.x*depth.x;
        yy+=depth.y*depth.y;
        xy+=depth.x*depth.y;
        float totalArea=sqrt(max(xx*yy-xy*xy,.000000000001));
        vDensity*=surfaceArea/totalArea;
        float mean=(xx+yy)*.5;
        float spread=sqrt(max(0.,pow((xx-yy)*.5,2.)+xy*xy));
        float majorRadius=3.*sqrt(max(.00000001,mean+spread));
        float minorRadius=3.*sqrt(max(.00000001,mean-spread));
        vec2 axis=abs(xy)>.00000001 ? normalize(vec2(xy,mean+spread-xx)) : (xx>yy ? vec2(1.,0.) : vec2(0.,1.));
        center.xy+=axis*position.x*majorRadius+vec2(-axis.y,axis.x)*position.y*minorRadius;
        gl_Position=projectionMatrix*center;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uSampleArea;
      uniform float uSmokeSigma;
      varying vec2 vSplat;
      varying float vDensity;
      void main(){
        float gaussian=exp(-dot(vSplat,vSplat)*4.5);
        float opticalDepth=vDensity*gaussian*uSampleArea/(6.283185*uSmokeSigma*uSmokeSigma);
        if(opticalDepth<.00001)discard;
        gl_FragColor=vec4(vec3(opticalDepth),0.);
      }
    `,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.visible = false;
  // Accumulate optical depth in floating point. Repeated low-alpha blending
  // directly into an 8-bit canvas quantizes fine splats into a visible lattice.
  const accumulation = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    depthBuffer: false,
  });
  const particles = new THREE.Mesh(geometry, material);
  particles.matrixAutoUpdate = false;
  particles.frustumCulled = false;
  const particleScene = new THREE.Scene();
  particleScene.add(particles);
  const compositeGeometry = new THREE.PlaneGeometry(2, 2);
  const compositeMaterial = new THREE.ShaderMaterial({
    uniforms: { uDensity: { value: accumulation.texture } },
    transparent: true,
    depthTest: false,
    depthWrite: false,
    vertexShader: `varying vec2 vUv; void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader: `uniform sampler2D uDensity; varying vec2 vUv; void main(){float alpha=1.-exp(-texture2D(uDensity,vUv).r);gl_FragColor=vec4(vec3(1.),alpha);}`,
  });
  const compositeScene = new THREE.Scene();
  compositeScene.add(new THREE.Mesh(compositeGeometry, compositeMaterial));
  const compositeCamera = new THREE.Camera();
  const bufferSize = new THREE.Vector2();
  const clearColor = new THREE.Color();
  return {
    mesh,
    render: (camera: THREE.Camera) => {
      renderer.getDrawingBufferSize(bufferSize);
      if (
        accumulation.width !== bufferSize.x ||
        accumulation.height !== bufferSize.y
      )
        accumulation.setSize(bufferSize.x, bufferSize.y);
      particles.matrix.copy(mesh.matrixWorld);
      const previousTarget = renderer.getRenderTarget();
      const previousAutoClear = renderer.autoClear;
      const previousAlpha = renderer.getClearAlpha();
      renderer.getClearColor(clearColor);
      try {
        renderer.setRenderTarget(accumulation);
        renderer.setClearColor(0x000000, 0);
        renderer.autoClear = true;
        renderer.render(particleScene, camera);
        renderer.setRenderTarget(previousTarget);
        renderer.autoClear = false;
        renderer.render(compositeScene, compositeCamera);
      } finally {
        renderer.setRenderTarget(previousTarget);
        renderer.setClearColor(clearColor, previousAlpha);
        renderer.autoClear = previousAutoClear;
      }
    },
    dispose: () => {
      material.dispose();
      geometry.dispose();
      referenceSurface.dispose();
      calibrationField.dispose();
      accumulation.dispose();
      compositeMaterial.dispose();
      compositeGeometry.dispose();
    },
  };
};
