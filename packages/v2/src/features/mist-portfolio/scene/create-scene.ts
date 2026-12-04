import * as THREE from "three";

import { createFluid } from "./fluid";
import {
  pageFogFragment,
  fogVertex,
  volumeFragment,
  volumeVertex,
  trailVertex,
  trailFragment,
} from "./shaders";
import { createTrails } from "./trails";
import { loadVolume } from "./volume";

export type MistScene = {
  dispose: () => void;
  setPaused: (paused: boolean) => void;
};
type Pose = { y: number; x: number; scale: number; rotation: THREE.Quaternion };

const pose = (
  x: number,
  y: number,
  scale: number,
  rx: number,
  ry: number,
  rz: number
): Pose => ({
  x,
  y,
  scale,
  rotation: new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
});

// The camera stays level; a continuous 3D path reveals the face, back and tail.
const poses = [
  pose(2.05, 0.65, 1.35, -0.18, 0.9, 0.43),
  pose(-3.0, -0.5, 0.86, -0.32, 2.9, -0.2),
  pose(-3.0, -0.35, 0.86, 0.85, 3.6, 0.18),
  pose(2.8, -0.5, 1.3, 0.15, 4.3, 0.15),
  pose(-2.9, -0.5, 0.86, 1.12, 5.5, -0.1),
  pose(2.7, 1.3, 0.8, -0.32, 2.65, -0.3),
  pose(3, 1.7, 0.55, -0.4, 2.9, -0.3),
];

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

  const shared = {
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
  const uniforms = {
    ...shared,
    uField: { value: volume.field },
    uNoise: { value: volume.noise },
    uInverseModel: { value: new THREE.Matrix4() },
    uCameraMatrix: { value: camera.matrixWorld },
    uInverseProjection: { value: camera.projectionMatrixInverse },
    uLight: { value: new THREE.Vector3() },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: volumeVertex,
    fragmentShader: volumeFragment,
    transparent: true,
    depthWrite: false,
    depthTest: false,
  });
  const cloud = new THREE.Mesh(plane, material);
  cloud.frustumCulled = false;
  atmosphere.add(cloud);
  const trails = new THREE.Mesh(
    createTrails(volume.field, window.innerWidth < 761),
    new THREE.ShaderMaterial({
      uniforms: { ...shared, uNoise: uniforms.uNoise },
      vertexShader: trailVertex,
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
  const worldLight = new THREE.Vector3(-0.4, 1, 0.6).normalize();
  const inverseRotation = new THREE.Quaternion();
  const disposeResources = () => {
    plane.dispose();
    trails.geometry.dispose();
    trails.material.dispose();
    fogMaterial.dispose();
    material.dispose();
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
  let anchors = [0, 1, 2, 3, 4, 5, 6];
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
    const top = (id: string) =>
      (document.getElementById(id)?.getBoundingClientRect().top ?? 0) +
      window.scrollY -
      height * 0.25;
    const works = top("works"),
      libraries = top("libraries"),
      playground = top("playground"),
      about = top("about");
    anchors = [
      0,
      works,
      works + (libraries - works) * 0.5,
      libraries,
      playground,
      about,
      Math.max(about + 1, document.documentElement.scrollHeight - height),
    ];
    for (let i = 1; i < anchors.length; i++)
      anchors[i] = Math.max(anchors[i], anchors[i - 1] + 1);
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
    shared.uTime.value = elapsed;
    // A paused or reduced-motion scene has no scroll-linked transforms either.
    if (!paused)
      smoothScroll += (scroll - smoothScroll) * (1 - Math.exp(-delta * 7));
    const position = smoothScroll;
    let index = 0;
    while (index < anchors.length - 2 && position > anchors[index + 1]) index++;
    const progress = THREE.MathUtils.clamp(
      (position - anchors[index]) / (anchors[index + 1] - anchors[index]),
      0,
      1
    );
    const eased = progress * progress * (3 - 2 * progress);
    const from = poses[index],
      to = poses[index + 1];
    const transition = Math.sin(progress * Math.PI);
    shared.uDissolve.value = paused
      ? 0.2
      : 0.12 +
        transition * 0.62 +
        Math.min(Math.abs(scroll - smoothScroll) / height, 1) * 0.16;
    rotation.copy(from.rotation).slerp(to.rotation, eased);
    group.quaternion.copy(rotation);
    const scale = THREE.MathUtils.lerp(from.scale, to.scale, eased);
    if (mobile) {
      const hero = 1 - THREE.MathUtils.smoothstep(position, 0, anchors[1]);
      const readingY =
        index >= 5
          ? 2
          : index === 4
            ? THREE.MathUtils.lerp(-1.3, 2, eased)
            : -1.3;
      group.position.set(
        THREE.MathUtils.lerp(0.85, 0.3, hero),
        THREE.MathUtils.lerp(readingY, 1.35, hero),
        0
      );
      group.scale.setScalar(scale * THREE.MathUtils.lerp(0.4, 0.43, hero));
    } else {
      const framing = Math.min(1, camera.aspect / 1.4);
      group.position.set(
        THREE.MathUtils.lerp(from.x, to.x, eased) * framing,
        THREE.MathUtils.lerp(from.y, to.y, eased),
        0
      );
      group.scale.setScalar(scale * framing);
    }
    if (!paused) {
      group.position.y += Math.sin(elapsed * 0.35) * 0.07;
      group.position.x += pointerX * 0.08;
      group.position.y += pointerY * 0.04;
    }
    group.updateMatrixWorld();
    uniforms.uInverseModel.value.copy(group.matrixWorld).invert();
    inverseRotation.copy(group.quaternion).invert();
    uniforms.uLight.value.copy(worldLight).applyQuaternion(inverseRotation);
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
