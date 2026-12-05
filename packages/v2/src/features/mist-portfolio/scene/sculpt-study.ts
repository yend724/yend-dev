import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

import { createAppendageVeils } from "./appendage-veils";
import { createCrestVeils } from "./crest-veils";
import { createHeadVeils } from "./head-veils";
import { createSculptTrails } from "./sculpt-trails";
import { loadVolume } from "./sculpt-volume";
import { fogFragment, fogVertex, trailFragment, trailVertex } from "./shaders";
import { createSmokeCharacter } from "./smoke-character";
import { createTailRig } from "./swim-rig";

export const createSculptStudy = async (
  canvas: HTMLCanvasElement,
  signal?: AbortSignal
) => {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
  });
  renderer.setClearColor(0x101113);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 60);
  camera.position.set(0, 0.4, 12);
  camera.lookAt(0, 0, 0);
  const query = new URLSearchParams(window.location.search);
  const triptych = query.get("view") === "triptych";
  const reference = triptych || query.get("view") === "reference";
  const requestedTime = Number(query.get("time") ?? 0);
  const initialTime = Number.isFinite(requestedTime)
    ? THREE.MathUtils.clamp(requestedTime, 0, 120)
    : 0;
  const requestedYaw = Number(query.get("yaw") ?? 0);
  const yaw = Number.isFinite(requestedYaw)
    ? THREE.MathUtils.clamp(requestedYaw, -180, 180)
    : 0;
  let volume;
  try {
    volume = await loadVolume(signal);
  } catch (error) {
    renderer.dispose();
    throw error;
  }
  const rig = createTailRig();
  const shared = {
    ...rig.uniforms,
    uTime: { value: 0 },
    uDissolve: { value: 0.1 },
  };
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
  const subjects = Array.from({ length: triptych ? 3 : 1 }, () => {
    const group = new THREE.Group();
    const smoke = createSmokeCharacter(
      volume.field,
      volume.noise,
      volume.headSmoke,
      shared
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
    group.add(headVeils.mesh);
    const appendageVeils = createAppendageVeils(volume.smokeTexture, shared);
    group.add(appendageVeils.mesh);
    scene.add(group);
    return { group, smoke, headVeils, appendageVeils };
  });
  let frame = 0,
    previous = 0,
    elapsed = initialTime;
  let paused = true;
  const controls = new OrbitControls(camera, canvas);
  controls.enabled = !reference;
  controls.enablePan = false;
  controls.enableDamping = false;
  controls.rotateSpeed = 0.65;
  controls.zoomSpeed = 0.75;
  controls.minPolarAngle = 0.05;
  controls.maxPolarAngle = Math.PI - 0.05;
  let quality = 1,
    measuredFrames = 0,
    measuredTime = 0;
  const applyResolution = () => {
    const dpr = window.devicePixelRatio || 1;
    const base = reference
      ? Math.min(Math.max(dpr, 1.5), 2)
      : Math.min(dpr, canvas.clientWidth < 761 ? 1.25 : 1.5);
    renderer.setPixelRatio(base * quality);
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
  };
  let fittedDistance = 12,
    initialized = false;
  const resetView = () => {
    if (reference) return;
    controls.target.set(0, 0, 0);
    camera.position.set(0, 0.35, fittedDistance);
    camera.up.set(0, 1, 0);
    controls.update();
  };
  const orbitBy = (azimuth: number, elevation: number) => {
    if (reference) return;
    const spherical = new THREE.Spherical().setFromVector3(
      camera.position.clone().sub(controls.target)
    );
    spherical.theta += azimuth;
    spherical.phi = THREE.MathUtils.clamp(
      spherical.phi + elevation,
      0.05,
      Math.PI - 0.05
    );
    camera.position.setFromSpherical(spherical).add(controls.target);
    controls.update();
  };
  const resize = () => {
    const width = canvas.clientWidth,
      height = canvas.clientHeight;
    applyResolution();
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
      if (i === 0)
        group.quaternion.multiply(
          new THREE.Quaternion().setFromAxisAngle(
            new THREE.Vector3(0, 1, 0),
            THREE.MathUtils.degToRad(yaw)
          )
        );
    });
    if (!reference) {
      const group = subjects[0].group;
      group.scale.setScalar(1);
      group.position
        .copy(new THREE.Vector3(0, 0.4, -2.2).applyQuaternion(group.quaternion))
        .negate();
      const fit = 13 / Math.min(1, camera.aspect);
      camera.position.multiplyScalar(fit / fittedDistance);
      fittedDistance = fit;
      controls.minDistance = fit * 0.45;
      controls.maxDistance = fit * 2.2;
      if (!initialized) resetView();
      controls.update();
      initialized = true;
    }
    render(performance.now());
  };
  const render = (now: number) => {
    cancelAnimationFrame(frame);
    frame = 0;
    if (!paused && previous) {
      const delta = (now - previous) / 1000;
      elapsed += Math.min(delta, 0.1);
      if (!reference) {
        measuredTime += delta;
        measuredFrames++;
        if (measuredFrames >= 4) {
          if (measuredTime / measuredFrames > 0.05 && quality > 0.6) {
            quality = Math.max(0.6, quality * 0.8);
            applyResolution();
          }
          measuredTime = 0;
          measuredFrames = 0;
        }
      }
    }
    previous = now;
    rig.update(elapsed);
    shared.uTime.value = elapsed;
    renderer.render(scene, camera);
    if (!paused && !document.hidden) frame = requestAnimationFrame(render);
  };
  const visibility = () => {
    previous = 0;
    if (document.hidden) cancelAnimationFrame(frame);
    else render(performance.now());
  };
  const cameraChanged = () => {
    if (!frame && !document.hidden) frame = requestAnimationFrame(render);
  };
  controls.addEventListener("change", cameraChanged);
  window.addEventListener("resize", resize);
  document.addEventListener("visibilitychange", visibility);
  resize();
  return {
    canOrbit: !reference,
    resetView,
    orbitBy,
    setPaused: (value: boolean) => {
      if (paused === value) return;
      paused = value;
      if (paused && quality !== 1) {
        quality = 1;
        applyResolution();
      }
      measuredFrames = 0;
      measuredTime = 0;
      previous = 0;
      render(performance.now());
    },
    dispose: () => {
      cancelAnimationFrame(frame);
      controls.removeEventListener("change", cameraChanged);
      controls.dispose();
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", visibility);
      subjects.forEach((s) => {
        s.smoke.dispose();
        s.headVeils.dispose();
        s.appendageVeils.dispose();
      });
      volume.field.dispose();
      volume.noise.dispose();
      volume.headSmoke.dispose();
      volume.smokeTexture.dispose();
      volume.smokeImage.close();
      trailsGeometry.dispose();
      crestGeometry.dispose();
      trailsMaterial.dispose();
      fogGeometry.dispose();
      fogMaterial.dispose();
      renderer.dispose();
    },
  };
};
