import * as THREE from "three";

import { createAppendageVeils } from "./appendage-veils";
import { createCrestVeils } from "./crest-veils";
import { createFluid } from "./fluid";
import { createHeadVeils } from "./head-veils";
import { createSculptTrails } from "./sculpt-trails";
import { loadVolume } from "./sculpt-volume";
import {
  pageFogFragment,
  fogVertex,
  trailVertex,
  trailFragment,
} from "./shaders";
import { createSmokeCharacter } from "./smoke-character";
import { createSwimPath } from "./swim-path";
import { createTailRig } from "./swim-rig";

export type MistScene = {
  dispose: () => void;
  setPaused: (paused: boolean) => void;
};
export const createMistScene = async (
  canvas: HTMLCanvasElement,
  onContextLost: () => void
): Promise<MistScene> => {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: false,
    antialias: true,
    powerPreference: "low-power",
  });
  renderer.setClearColor(0x08090b);
  const scene = new THREE.Scene();
  const atmosphere = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 60);
  camera.position.set(0, 0.4, 12);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const group = new THREE.Group();
  scene.add(group);

  const rig = createTailRig();
  const shared = {
    ...rig.uniforms,
    uTime: { value: 0 },
    uDissolve: { value: 0.15 },
  };
  const fogUniforms = {
    uTime: shared.uTime,
    uAspect: { value: 1 },
    uFluid: { value: null as THREE.Texture | null },
    uFluidTexel: { value: new THREE.Vector2(1 / 384, 1 / 256) },
  };
  const plane = new THREE.PlaneGeometry(2, 2);
  const fogMaterial = new THREE.ShaderMaterial({
    uniforms: fogUniforms,
    vertexShader: fogVertex,
    fragmentShader: pageFogFragment,
    depthTest: false,
    depthWrite: false,
  });
  const fog = new THREE.Mesh(plane, fogMaterial);
  fog.frustumCulled = false;
  fog.renderOrder = -2;
  atmosphere.add(fog);
  let volume;
  try {
    volume = await loadVolume();
  } catch (error) {
    plane.dispose();
    fogMaterial.dispose();
    renderer.dispose();
    throw error;
  }
  const smoke = createSmokeCharacter(
    volume.field,
    volume.noise,
    volume.headSmoke,
    shared
  );
  smoke.mesh.matrixAutoUpdate = false;
  atmosphere.add(smoke.mesh);
  const crestGeometry = createCrestVeils(volume.field);
  const headVeils = createHeadVeils(
    crestGeometry,
    volume.noise,
    volume.smokeTexture,
    shared
  );
  group.add(headVeils.mesh);
  const appendageVeils = createAppendageVeils(volume.smokeTexture, shared);
  group.add(appendageVeils.mesh);
  const trails = new THREE.Mesh(
    createSculptTrails(volume.field, window.innerWidth < 761),
    new THREE.ShaderMaterial({
      uniforms: { ...shared, uNoise: { value: volume.noise } },
      vertexShader: trailVertex
        .replace("(1.-head*.6)", "(1.-head*.995)")
        .replace(
          "smoothstep(.7,1.65,position.z)",
          "smoothstep(-1.6,-.8,position.z)"
        ),
      fragmentShader: trailFragment,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    })
  );
  trails.frustumCulled = false;
  trails.renderOrder = 2;
  group.add(trails);
  // Volume integration adapts first; ribbons retain a higher resolution than the atmosphere.
  const atmosphereTarget = new THREE.WebGLRenderTarget(1, 1, {
    depthBuffer: false,
    stencilBuffer: false,
  });
  const composite = new THREE.ShaderMaterial({
    uniforms: { uAtmosphere: { value: atmosphereTarget.texture } },
    vertexShader: fogVertex,
    fragmentShader: /* glsl */ `uniform sampler2D uAtmosphere; varying vec2 vUv; void main(){gl_FragColor=texture2D(uAtmosphere,vUv);}`,
    depthTest: false,
    depthWrite: false,
  });
  const backdrop = new THREE.Mesh(plane, composite);
  backdrop.frustumCulled = false;
  backdrop.renderOrder = -3;
  scene.add(backdrop);
  const fluid = createFluid(renderer, window.innerWidth / window.innerHeight);
  if (fluid) {
    fogUniforms.uFluid.value = fluid.texture;
    fogUniforms.uFluidTexel.value.copy(fluid.texel);
  }
  const projected = new THREE.Vector3();
  const headUv = new THREE.Vector2(),
    bodyUv = new THREE.Vector2(),
    pointerUv = new THREE.Vector2();
  const disposeResources = () => {
    plane.dispose();
    trails.geometry.dispose();
    trails.material.dispose();
    fogMaterial.dispose();
    smoke.dispose();
    crestGeometry.dispose();
    headVeils.dispose();
    appendageVeils.dispose();
    volume.headSmoke.dispose();
    volume.smokeTexture.dispose();
    volume.smokeImage.close();
    volume.field.dispose();
    volume.noise.dispose();
    atmosphereTarget.dispose();
    composite.dispose();
    fluid?.dispose();
    renderer.dispose();
  };

  let width = 1,
    height = 1,
    mobile = false;
  let worksStart = 1;
  let paused = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let disposed = false,
    lost = false,
    frame = 0,
    previousTime = 0,
    elapsed = 0;
  let scroll = window.scrollY,
    smoothScroll = scroll;
  let pointerX = 0,
    pointerY = 0;
  let quality = 1,
    measuredTime = 0,
    measuredFrames = 0;
  const rotation = new THREE.Quaternion();
  const swimPosition = new THREE.Vector3();
  const swimMetric = new THREE.Vector3();
  const bodyCenter = new THREE.Vector3(0, 0.2, -0.9);
  const centerOffset = new THREE.Vector3();
  const swim = createSwimPath();
  const applyResolution = () => {
    const pixelRatio = Math.min(
      window.devicePixelRatio || 1,
      mobile ? 1.25 : 1.5
    );
    renderer.setPixelRatio(pixelRatio * (paused ? 1 : Math.sqrt(quality)));
    renderer.setSize(width, height, false);
    atmosphereTarget.setSize(
      Math.max(1, Math.round(width * pixelRatio * (paused ? 1 : quality))),
      Math.max(1, Math.round(height * pixelRatio * (paused ? 1 : quality)))
    );
  };
  const readLayout = () => {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    mobile = width < 761;
    applyResolution();
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    fogUniforms.uAspect.value = camera.aspect;
    fluid?.setAspect(camera.aspect);
    worksStart = Math.max(
      1,
      (document.getElementById("works")?.getBoundingClientRect().top ??
        height) +
        window.scrollY -
        height * 0.25
    );
  };
  const render = (now: number) => {
    frame = 0;
    if (disposed || lost || document.hidden) return;
    const frameTime = previousTime ? (now - previousTime) / 1000 : 0;
    const delta = Math.min(frameTime, 0.2);
    previousTime = now;
    // Keep the HTML sharp while adapting only the atmospheric canvas on slow GPUs.
    if (!paused && frameTime > 0) {
      measuredTime += frameTime;
      measuredFrames++;
      if (measuredFrames >= 4) {
        if (measuredTime / measuredFrames > 0.045 && quality > 0.4) {
          quality = Math.max(0.4, quality * 0.75);
          applyResolution();
        }
        measuredFrames = 0;
        measuredTime = 0;
      }
    }
    if (!paused) elapsed += delta;
    rig.update(elapsed);
    shared.uTime.value = elapsed;
    // A paused or reduced-motion scene has no scroll-linked transforms either.
    if (!paused)
      smoothScroll += (scroll - smoothScroll) * (1 - Math.exp(-delta * 7));
    const reading = THREE.MathUtils.smoothstep(smoothScroll, 0, worksStart);
    shared.uDissolve.value =
      0.15 +
      reading * 0.1 +
      Math.min(Math.abs(scroll - smoothScroll) / height, 1) * 0.15;
    const framing = mobile ? 1 : Math.min(1, camera.aspect / 1.4);
    swimMetric.set(
      mobile ? 0.16 : framing,
      mobile ? 0.4 : 1,
      mobile ? 0.13 : 1
    );
    swim(elapsed, swimPosition, rotation, swimMetric);
    group.quaternion.copy(rotation);
    group.scale.setScalar(
      mobile
        ? THREE.MathUtils.lerp(0.48, 0.4, reading)
        : THREE.MathUtils.lerp(1.15, 0.9, reading) * framing
    );
    // Follow the route with the torso's centre, so turning does not swing the
    // entire body around a stationary head. Heading uses the same mobile metric.
    centerOffset
      .copy(bodyCenter)
      .multiplyScalar(group.scale.x)
      .applyQuaternion(rotation);
    group.position.copy(swimPosition).sub(centerOffset);
    if (mobile) group.position.y += 1.25;
    group.updateMatrixWorld();
    smoke.mesh.matrix.copy(group.matrixWorld);
    if (!paused) {
      // The whole body displaces water carrying a faint tracer. No dye is
      // emitted from the tail and no persistent wake ribbons are drawn.
      projected.set(0, 0.25, 1).applyMatrix4(group.matrixWorld).project(camera);
      headUv.set(projected.x * 0.5 + 0.5, projected.y * 0.5 + 0.5);
      projected
        .set(0, 0.15, -2)
        .applyMatrix4(group.matrixWorld)
        .project(camera);
      bodyUv.set(projected.x * 0.5 + 0.5, projected.y * 0.5 + 0.5);
      pointerUv.set(pointerX + 0.5, pointerY + 0.5);
      if (fluid)
        fogUniforms.uFluid.value = fluid.step(
          delta,
          elapsed,
          headUv,
          bodyUv,
          pointerUv
        );
    }
    renderer.setRenderTarget(atmosphereTarget);
    renderer.render(atmosphere, camera);
    renderer.setRenderTarget(null);
    renderer.render(scene, camera);
    if (!paused) frame = requestAnimationFrame(render);
  };
  const requestRender = () => {
    if (!frame && !disposed && !lost && !document.hidden)
      frame = requestAnimationFrame(render);
  };
  const onScroll = () => {
    scroll = window.scrollY;
  };
  const onPointer = (event: PointerEvent) => {
    if (event.pointerType !== "mouse") return;
    pointerX = event.clientX / width - 0.5;
    pointerY = 0.5 - event.clientY / height;
  };
  const onResize = () => {
    readLayout();
    requestRender();
  };
  const onVisibility = () => {
    if (document.hidden) {
      cancelAnimationFrame(frame);
      frame = 0;
    } else {
      previousTime = 0;
      requestRender();
    }
  };
  const onLost = (event: Event) => {
    event.preventDefault();
    lost = true;
    cancelAnimationFrame(frame);
    frame = 0;
    onContextLost();
  };
  const observer = new ResizeObserver(onResize);
  observer.observe(document.body);
  window.addEventListener("resize", onResize);
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("pointermove", onPointer, { passive: true });
  document.addEventListener("visibilitychange", onVisibility);
  canvas.addEventListener("webglcontextlost", onLost);
  readLayout();
  requestRender();

  return {
    setPaused: (value) => {
      paused = value;
      applyResolution();
      previousTime = 0;
      cancelAnimationFrame(frame);
      frame = 0;
      requestRender();
    },
    dispose: () => {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("pointermove", onPointer);
      document.removeEventListener("visibilitychange", onVisibility);
      canvas.removeEventListener("webglcontextlost", onLost);
      disposeResources();
    },
  };
};
