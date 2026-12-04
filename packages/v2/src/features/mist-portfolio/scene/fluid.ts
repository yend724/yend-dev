import * as THREE from "three";

import { fogVertex, noise } from "./shaders";

// Incompressible water flow, made visible by a faint suspended tracer.
// The body displaces the water; it does not emit smoke or add buoyancy.
export const createFluid = (renderer: THREE.WebGLRenderer, aspect: number) => {
  if (!renderer.extensions.has("EXT_color_buffer_float")) return null;
  const width = aspect < 1 ? 96 : 144,
    height = Math.round(width / aspect);
  const dyeWidth = aspect < 1 ? 256 : 384,
    dyeHeight = Math.round(dyeWidth / aspect);
  const targets: THREE.WebGLRenderTarget[] = [];
  const target = (
    w = width,
    h = height,
    filter: THREE.MinificationTextureFilter = THREE.LinearFilter
  ) => {
    const t = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      minFilter: filter,
      magFilter:
        filter === THREE.NearestFilter
          ? THREE.NearestFilter
          : THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    });
    targets.push(t);
    return t;
  };
  const pair = (w = width, h = height) => ({
    read: target(w, h),
    write: target(w, h),
  });
  const velocity = pair(),
    pressure = pair(),
    dye = pair(dyeWidth, dyeHeight);
  const reservoir = target(dyeWidth, dyeHeight);
  const curl = target(),
    divergence = target();
  const swap = (p: ReturnType<typeof pair>) => {
    [p.read, p.write] = [p.write, p.read];
  };
  const uniforms = {
    uVelocity: { value: velocity.read.texture },
    uSource: { value: dye.read.texture },
    uReservoir: { value: reservoir.texture },
    uPressure: { value: pressure.read.texture },
    uCurl: { value: curl.texture },
    uDivergence: { value: divergence.texture },
    uTexel: { value: new THREE.Vector2(1 / width, 1 / height) },
    uDt: { value: 0.016 },
    uTime: { value: 0 },
    uAspect: { value: aspect },
    uHead: { value: new THREE.Vector2(0.7, 0.6) },
    uBody: { value: new THREE.Vector2(0.5, 0.5) },
    uHeadKick: { value: new THREE.Vector2() },
    uBodyKick: { value: new THREE.Vector2() },
    uPointer: { value: new THREE.Vector2(0.5, 0.5) },
    uPointerKick: { value: new THREE.Vector2() },
  };
  const header = /* glsl */ `
    uniform sampler2D uVelocity,uSource,uPressure,uCurl,uDivergence,uReservoir;
    uniform vec2 uTexel,uHead,uBody,uHeadKick,uBodyKick,uPointer,uPointerKick;
    uniform float uDt,uTime,uAspect;
    varying vec2 vUv;
    float spot(vec2 centre,float radius){vec2 d=(vUv-centre)*vec2(uAspect,1.);return exp(-dot(d,d)/radius);}
  `;
  const material = (fragment: string) =>
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader: fogVertex,
      fragmentShader: header + fragment,
      depthTest: false,
      depthWrite: false,
    });
  const advect = material(/* glsl */ `
    void main(){
      vec2 v=texture2D(uVelocity,vUv).xy;
      v=texture2D(uVelocity,vUv-uDt*v*uTexel).xy*exp(-uDt*.24);
      vec2 jet=vec2(.65+.45*cos(vUv.y*6.-uTime*.07),.25*sin(vUv.x*4.+uTime*.05));
      vec2 metric=vec2(uAspect,1.);
      vec2 axis=(uHead-uBody)*metric;
      float along=clamp(dot((vUv-uBody)*metric,axis)/max(dot(axis,axis),.0001),0.,1.);
      vec2 centre=mix(uBody,uHead,along);
      float body=spot(centre,.018);
      vec2 normal=vec2(-axis.y,axis.x)/max(length(axis),.001);
      vec2 displacement=mix(uBodyKick,uHeadKick,along);
      displacement+=normal*sin(uTime*1.05-along*2.)*1.6/metric;
      v+=uDt*(jet+displacement*body+uPointerKick*spot(uPointer,.024)*.35);
      gl_FragColor=vec4(clamp(v,vec2(-60.),vec2(60.)),0.,1.);
    }
  `);
  const curlPass = material(/* glsl */ `
    void main(){
      float l=texture2D(uVelocity,vUv-vec2(uTexel.x,0.)).y,r=texture2D(uVelocity,vUv+vec2(uTexel.x,0.)).y;
      float b=texture2D(uVelocity,vUv-vec2(0.,uTexel.y)).x,t=texture2D(uVelocity,vUv+vec2(0.,uTexel.y)).x;
      gl_FragColor=vec4(.5*(r-l-t+b),0.,0.,1.);
    }
  `);
  const vorticity = material(/* glsl */ `
    void main(){
      float l=abs(texture2D(uCurl,vUv-vec2(uTexel.x,0.)).r),r=abs(texture2D(uCurl,vUv+vec2(uTexel.x,0.)).r);
      float b=abs(texture2D(uCurl,vUv-vec2(0.,uTexel.y)).r),t=abs(texture2D(uCurl,vUv+vec2(0.,uTexel.y)).r);
      vec2 force=vec2(t-b,l-r);force/=length(force)+.0001;
      vec2 v=texture2D(uVelocity,vUv).xy+force*texture2D(uCurl,vUv).r*uDt*9.;
      gl_FragColor=vec4(clamp(v,vec2(-60.),vec2(60.)),0.,1.);
    }
  `);
  const divergencePass = material(/* glsl */ `
    void main(){
      float l=texture2D(uVelocity,vUv-vec2(uTexel.x,0.)).x,r=texture2D(uVelocity,vUv+vec2(uTexel.x,0.)).x;
      float b=texture2D(uVelocity,vUv-vec2(0.,uTexel.y)).y,t=texture2D(uVelocity,vUv+vec2(0.,uTexel.y)).y;
      vec2 c=texture2D(uVelocity,vUv).xy;
      if(vUv.x<uTexel.x)l=-c.x;if(vUv.x>1.-uTexel.x)r=-c.x;
      if(vUv.y<uTexel.y)b=-c.y;if(vUv.y>1.-uTexel.y)t=-c.y;
      gl_FragColor=vec4(.5*(r-l+t-b),0.,0.,1.);
    }
  `);
  const pressurePass = material(/* glsl */ `
    void main(){
      float l=texture2D(uPressure,vUv-vec2(uTexel.x,0.)).r,r=texture2D(uPressure,vUv+vec2(uTexel.x,0.)).r;
      float b=texture2D(uPressure,vUv-vec2(0.,uTexel.y)).r,t=texture2D(uPressure,vUv+vec2(0.,uTexel.y)).r;
      gl_FragColor=vec4((l+r+b+t-texture2D(uDivergence,vUv).r)*.25,0.,0.,1.);
    }
  `);
  const project = material(/* glsl */ `
    void main(){
      float l=texture2D(uPressure,vUv-vec2(uTexel.x,0.)).r,r=texture2D(uPressure,vUv+vec2(uTexel.x,0.)).r;
      float b=texture2D(uPressure,vUv-vec2(0.,uTexel.y)).r,t=texture2D(uPressure,vUv+vec2(0.,uTexel.y)).r;
      vec2 v=texture2D(uVelocity,vUv).xy-vec2(r-l,t-b)*.5;
      gl_FragColor=vec4(v,0.,1.);
    }
  `);
  const ambient =
    noise +
    /* glsl */ `
    float ambientDensity(vec2 uv){
      vec2 p=uv*vec2(uAspect,1.);
      vec2 q=vec2(fbm(vec3(p*1.6,1.)),fbm(vec3(p*1.6,7.)));
      float f=fbm(vec3(p*vec2(1.8,3.4)+q*1.8,4.));
      float folds=exp(-pow((f-.52)*16.,2.));
      return .012+folds*.065*(.4+.6*fbm(vec3(p*6.,2.)));
    }
  `;
  const dyePass = material(/* glsl */ `
    void main(){
      vec2 velocity=texture2D(uVelocity,vUv).xy;
      float d=texture2D(uSource,vUv-velocity*uTexel*uDt).r;
      // Restore a faint distributed reservoir, rather than injecting smoke
      // at the character. Its motion only transports what is already here.
      d=mix(d,texture2D(uReservoir,vUv).r,1.-exp(-uDt*.035));
      gl_FragColor=vec4(clamp(d,0.,.12),0.,0.,1.);
    }
  `);
  const seed = material(
    ambient +
      /* glsl */ `
    void main(){
      gl_FragColor=vec4(ambientDensity(vUv),0.,0.,1.);
    }
  `
  );
  const materials = [
    advect,
    curlPass,
    vorticity,
    divergencePass,
    pressurePass,
    project,
    dyePass,
    seed,
  ];
  const plane = new THREE.PlaneGeometry(2, 2);
  const mesh = new THREE.Mesh(plane, seed);
  mesh.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(mesh);
  const camera = new THREE.Camera();
  const render = (m: THREE.ShaderMaterial, t: THREE.WebGLRenderTarget) => {
    mesh.material = m;
    renderer.setRenderTarget(t);
    renderer.render(scene, camera);
  };
  const previousTarget = renderer.getRenderTarget(),
    clear = renderer.getClearColor(new THREE.Color()),
    alpha = renderer.getClearAlpha();
  renderer.setClearColor(0, 0);
  for (const t of targets) {
    renderer.setRenderTarget(t);
    renderer.clear();
  }
  render(seed, dye.read);
  render(seed, reservoir);
  renderer.setClearColor(clear, alpha);
  renderer.setRenderTarget(previousTarget);
  const lastHead = new THREE.Vector2(),
    lastBody = new THREE.Vector2(),
    lastPointer = new THREE.Vector2();
  let initialized = false;
  return {
    texture: dye.read.texture,
    texel: new THREE.Vector2(1 / dyeWidth, 1 / dyeHeight),
    setAspect: (value: number) => {
      if (Math.abs(uniforms.uAspect.value - value) < 0.001) return;
      uniforms.uAspect.value = value;
      initialized = false;
      const previousTarget = renderer.getRenderTarget();
      try {
        render(seed, reservoir);
      } finally {
        renderer.setRenderTarget(previousTarget);
      }
    },
    step: (
      dt: number,
      time: number,
      head: THREE.Vector2,
      body: THREE.Vector2,
      pointer: THREE.Vector2
    ) => {
      const delta = Math.min(0.033, Math.max(0.001, dt));
      uniforms.uDt.value = delta;
      uniforms.uTime.value = time;
      if (!initialized) {
        lastHead.copy(head);
        lastBody.copy(body);
        lastPointer.copy(pointer);
        initialized = true;
      }
      uniforms.uHeadKick.value
        .copy(head)
        .sub(lastHead)
        .multiplyScalar(60 / delta)
        .clampLength(0, 18);
      uniforms.uBodyKick.value
        .copy(body)
        .sub(lastBody)
        .multiplyScalar(60 / delta)
        .clampLength(0, 18);
      uniforms.uPointerKick.value
        .copy(pointer)
        .sub(lastPointer)
        .multiplyScalar(100 / delta)
        .clampLength(0, 40);
      uniforms.uHead.value.copy(head);
      uniforms.uBody.value.copy(body);
      uniforms.uPointer.value.copy(pointer);
      lastHead.copy(head);
      lastBody.copy(body);
      lastPointer.copy(pointer);
      uniforms.uVelocity.value = velocity.read.texture;
      render(advect, velocity.write);
      swap(velocity);
      uniforms.uVelocity.value = velocity.read.texture;
      render(curlPass, curl);
      render(vorticity, velocity.write);
      swap(velocity);
      uniforms.uVelocity.value = velocity.read.texture;
      render(divergencePass, divergence);
      for (let i = 0; i < 6; i++) {
        uniforms.uPressure.value = pressure.read.texture;
        render(pressurePass, pressure.write);
        swap(pressure);
      }
      uniforms.uPressure.value = pressure.read.texture;
      render(project, velocity.write);
      swap(velocity);
      uniforms.uVelocity.value = velocity.read.texture;
      uniforms.uSource.value = dye.read.texture;
      render(dyePass, dye.write);
      swap(dye);
      renderer.setRenderTarget(null);
      return dye.read.texture;
    },
    dispose: () => {
      targets.forEach((t) => t.dispose());
      materials.forEach((m) => m.dispose());
      plane.dispose();
    },
  };
};
