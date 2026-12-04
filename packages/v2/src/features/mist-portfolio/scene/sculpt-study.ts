import * as THREE from "three";

import { createCrestVeils } from "./crest-veils";
import { createHeadVeils } from "./head-veils";
import { createProjectedHead, loadProjectedHead } from "./projected-head";
import { createSculptTrails } from "./sculpt-trails";
import { loadVolume } from "./sculpt-volume";
import { fogFragment, fogVertex, trailFragment, trailVertex } from "./shaders";
import { createSmokeCharacter } from "./smoke-character";

export const createSculptStudy = async (
  canvas: HTMLCanvasElement,
  signal?: AbortSignal
) => {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
  });
  renderer.setPixelRatio(Math.min(Math.max(window.devicePixelRatio, 1.5), 2));
  renderer.setClearColor(0x101113);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 60);
  camera.position.set(0, 0.4, 12);
  camera.lookAt(0, 0, 0);
  const query = new URLSearchParams(window.location.search);
  const referenceMode = query.get("material") === "reference";
  const requestedYaw = Number(query.get("yaw") ?? 0);
  const yaw = Number.isFinite(requestedYaw)
    ? THREE.MathUtils.clamp(requestedYaw, -180, 180)
    : 0;
  let volume;
  let projectedSource:
    Awaited<ReturnType<typeof loadProjectedHead>> | undefined;
  try {
    if (referenceMode) projectedSource = await loadProjectedHead(signal);
    volume = await loadVolume(signal);
  } catch (error) {
    projectedSource?.dispose();
    renderer.dispose();
    throw error;
  }
  const shared = { uTime: { value: 0 }, uDissolve: { value: 0.1 } };
  const fogGeometry = new THREE.PlaneGeometry(2, 2);
  const fogMaterial = new THREE.ShaderMaterial({
    uniforms: {
      ...shared,
      uAspect: { value: 1 },
      uFluid: { value: null },
      uFluidTexel: { value: new THREE.Vector2(1 / 384, 1 / 256) },
    },
    vertexShader: fogVertex,
    fragmentShader: fogFragment.replace(
      "vec3(.025+cloud*.035",
      "vec3(.045+cloud*.035"
    ),
    depthWrite: false,
    depthTest: false,
  });
  const fog = new THREE.Mesh(fogGeometry, fogMaterial);
  fog.renderOrder = -5;
  fog.frustumCulled = false;
  scene.add(fog);
  const trailsGeometry = createSculptTrails(volume.field, false);
  const crestGeometry = createCrestVeils(volume.field);
  const trailsMaterial = new THREE.ShaderMaterial({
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
  });
  const subjects = Array.from({ length: referenceMode ? 1 : 3 }, () => {
    const group = new THREE.Group();
    const smoke = createSmokeCharacter(
      volume.field,
      volume.noise,
      volume.headSmoke,
      shared,
      referenceMode
    );
    group.add(smoke.mesh);
    const trails = new THREE.Mesh(trailsGeometry, trailsMaterial);
    trails.frustumCulled = false;
    trails.renderOrder = 2;
    group.add(trails);
    const headVeils = createHeadVeils(
      crestGeometry,
      volume.noise,
      volume.smokeTexture,
      shared
    );
    headVeils.mesh.visible = !referenceMode;
    group.add(headVeils.mesh);
    const projectedHead = projectedSource
      ? createProjectedHead(projectedSource, volume.field, shared, renderer)
      : undefined;
    if (projectedHead) group.add(projectedHead.mesh);
    scene.add(group);
    return { group, smoke, headVeils, projectedHead };
  });
  let frame = 0,
    previous = 0,
    elapsed = 0;
  let paused = true;
  const resize = () => {
    const width = canvas.clientWidth,
      height = canvas.clientHeight;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    fogMaterial.uniforms.uAspect.value = camera.aspect;
    const portrait = width < 761;
    const configurations = portrait
      ? [
          [0, 1.3, 0.58, -0.25, 0.9, 0.65],
          [-0.65, -1.05, 0.32, 0.0, 2.7, -0.25],
          [0.65, -2.25, 0.31, 1.15, 1.5, -0.15],
        ]
      : [
          [-0.65, 0, 1.43, -0.1, 0.95, 0.45],
          [3.3, 1.85, 0.51, 0.2, 2.7, -0.3],
          [3.3, -1.75, 0.52, 1.15, 1.5, -0.15],
        ];
    const framing = portrait ? 1 : Math.min(1, camera.aspect / 1.78);
    subjects.forEach(({ group }, i) => {
      const [x, y, scale, rx, ry, rz] = configurations[i];
      group.position.set(x * framing, y, 0);
      group.scale.setScalar(scale * framing);
      group.rotation.set(rx, ry, 0);
      group.quaternion.premultiply(
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), rz)
      );
      if (referenceMode && i === 0)
        group.quaternion.multiply(
          new THREE.Quaternion().setFromAxisAngle(
            new THREE.Vector3(0, 1, 0),
            THREE.MathUtils.degToRad(yaw)
          )
        );
    });
    render(performance.now());
  };
  const render = (now: number) => {
    cancelAnimationFrame(frame);
    if (!paused && previous) elapsed += Math.min((now - previous) / 1000, 0.1);
    previous = now;
    shared.uTime.value = elapsed;
    renderer.render(scene, camera);
    subjects.forEach(({ projectedHead }) => projectedHead?.render(camera));
    if (!paused && !document.hidden) frame = requestAnimationFrame(render);
  };
  const visibility = () => {
    previous = 0;
    if (document.hidden) cancelAnimationFrame(frame);
    else render(performance.now());
  };
  window.addEventListener("resize", resize);
  document.addEventListener("visibilitychange", visibility);
  resize();
  return {
    setPaused: (value: boolean) => {
      if (paused === value) return;
      paused = value;
      previous = 0;
      render(performance.now());
    },
    dispose: () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", visibility);
      subjects.forEach((s) => {
        s.smoke.dispose();
        s.headVeils.dispose();
        s.projectedHead?.dispose();
      });
      volume.field.dispose();
      volume.noise.dispose();
      volume.headSmoke.dispose();
      volume.smokeTexture.dispose();
      volume.smokeImage.close();
      projectedSource?.dispose();
      trailsGeometry.dispose();
      crestGeometry.dispose();
      trailsMaterial.dispose();
      fogGeometry.dispose();
      fogMaterial.dispose();
      renderer.dispose();
    },
  };
};
