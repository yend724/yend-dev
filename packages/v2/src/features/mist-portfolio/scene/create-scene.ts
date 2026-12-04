import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshSurfaceSampler } from "three/addons/math/MeshSurfaceSampler.js";

import details from "./avatar-details.json";
import {
  fogFragment,
  fogVertex,
  mistFragment,
  mistVertex,
  surfaceFragment,
  surfaceVertex,
} from "./shaders";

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
  pose(2.25, 0.7, 1.35, -0.12, 1.0, 0.28),
  pose(-3.1, 0.4, 1.05, -0.32, 2.9, -0.2),
  pose(-3.1, -0.1, 1.05, 0.85, 3.6, 0.18),
  pose(2.8, -0.5, 1.3, 0.15, 4.3, 0.15),
  pose(-2.9, 0.3, 1.05, 1.12, 5.5, -0.1),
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
    antialias: false,
    powerPreference: "low-power",
  });
  renderer.setClearColor(0x08090b);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 60);
  camera.position.set(0, 0.4, 12);
  camera.lookAt(0, 0, 0);
  const group = new THREE.Group();
  scene.add(group);

  const shared = {
    uTime: { value: 0 },
    uDissolve: { value: 0.15 },
    uPixelRatio: { value: 1 },
  };
  const fogUniforms = { uTime: shared.uTime, uAspect: { value: 1 } };
  const fog = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      uniforms: fogUniforms,
      vertexShader: fogVertex,
      fragmentShader: fogFragment,
      depthTest: false,
      depthWrite: false,
    })
  );
  fog.frustumCulled = false;
  fog.renderOrder = -2;
  scene.add(fog);
  const surface = new THREE.ShaderMaterial({
    uniforms: shared,
    vertexShader: surfaceVertex,
    fragmentShader: surfaceFragment,
    transparent: true,
    depthWrite: false,
  });
  const mist = new THREE.ShaderMaterial({
    uniforms: shared,
    vertexShader: mistVertex,
    fragmentShader: mistFragment,
    transparent: true,
    depthWrite: false,
  });
  const faceMaterial = new THREE.ShaderMaterial({
    uniforms: shared,
    vertexShader: surfaceVertex,
    fragmentShader: /* glsl */ `uniform float uDissolve; varying vec3 vNormal; varying vec3 vView; varying vec3 vPosition; uniform mat3 normalMatrix; void main(){vec3 outward=normalize(vec3(vPosition.x,0.,max(.12,vPosition.z-1.35)));float facing=smoothstep(.05,.45,dot(normalize(normalMatrix*outward),vView));float edge=smoothstep(0.,.8,abs(dot(normalize(vNormal),vView)));gl_FragColor=vec4(vec3(.035),facing*edge*.42*(1.-uDissolve*.6));}`,
    transparent: true,
    depthWrite: false,
  });

  const disposeResources = () => {
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>([surface, mist, faceMaterial]);
    scene.traverse((object) => {
      if (object instanceof THREE.Mesh || object instanceof THREE.Points) {
        geometries.add(object.geometry);
        const list = Array.isArray(object.material)
          ? object.material
          : [object.material];
        list.forEach((material) => materials.add(material));
      }
    });
    geometries.forEach((geometry) => geometry.dispose());
    materials.forEach((material) => material.dispose());
    renderer.dispose();
  };

  try {
    const model = await new GLTFLoader().loadAsync("/models/sunameri.glb");
    model.scene.updateMatrixWorld(true);
    model.scene.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const geometry = object.geometry.clone().applyMatrix4(object.matrixWorld);
      const mesh = new THREE.Mesh(geometry, surface);
      group.add(mesh);
      const sampler = new MeshSurfaceSampler(mesh).build();
      // Seeded sampling keeps the mist stable across rerenders and screenshots.
      let seed = 724;
      const random = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      // The r187 runtime exposes this setter; its declaration omits it.
      (
        sampler as MeshSurfaceSampler & {
          setRandomGenerator: (random: () => number) => void;
        }
      ).setRandomGenerator(random);
      const count = window.innerWidth < 761 ? 6500 : 11500;
      const positions = new Float32Array(count * 3);
      const normals = new Float32Array(count * 3);
      const seeds = new Float32Array(count);
      const point = new THREE.Vector3(),
        normal = new THREE.Vector3();
      for (let i = 0; i < count; i++) {
        sampler.sample(point, normal);
        point.toArray(positions, i * 3);
        normal.toArray(normals, i * 3);
        seeds[i] = random();
      }
      const clouds = new THREE.BufferGeometry();
      clouds.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      clouds.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
      clouds.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 1));
      const particles = new THREE.Points(clouds, mist);
      particles.renderOrder = 2;
      particles.frustumCulled = false;
      group.add(particles);
      object.geometry.dispose();
      const originals = Array.isArray(object.material)
        ? object.material
        : [object.material];
      originals.forEach((material: THREE.Material) => material.dispose());
    });
    for (const eye of details.eyes) {
      const geometry = new THREE.SphereGeometry(0.065, 16, 12);
      const matrix = new THREE.Matrix4().compose(
        new THREE.Vector3(...eye.position),
        new THREE.Quaternion().setFromUnitVectors(
          new THREE.Vector3(0, 0, 1),
          new THREE.Vector3(...eye.normal)
        ),
        new THREE.Vector3(1, 1, 0.48)
      );
      geometry.applyMatrix4(matrix);
      const detail = new THREE.Mesh(geometry, faceMaterial);
      detail.renderOrder = 1;
      group.add(detail);
    }
    const mouth = new THREE.CatmullRomCurve3(
      details.mouth.map((point) => new THREE.Vector3(...point))
    );
    const detail = new THREE.Mesh(
      new THREE.TubeGeometry(mouth, 48, 0.009, 5, false),
      faceMaterial
    );
    detail.renderOrder = 1;
    group.add(detail);
  } catch (error) {
    disposeResources();
    throw error;
  }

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
  const rotation = new THREE.Quaternion();
  const readLayout = () => {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    mobile = width < 761;
    const pixelRatio = Math.min(
      window.devicePixelRatio || 1,
      mobile ? 1.25 : 1.5
    );
    shared.uPixelRatio.value = pixelRatio;
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    fogUniforms.uAspect.value = camera.aspect;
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
    const delta = previousTime
      ? Math.min((now - previousTime) / 1000, 0.06)
      : 0;
    previousTime = now;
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
        THREE.MathUtils.lerp(0.85, 0.2, hero),
        THREE.MathUtils.lerp(readingY, 1.9, hero),
        0
      );
      group.scale.setScalar(scale * 0.52);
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
