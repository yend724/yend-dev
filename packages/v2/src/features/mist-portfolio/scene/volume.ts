import * as THREE from "three";

export const loadVolume = async () => {
  const response = await fetch("/assets/mist/sunameri-volume.bin");
  if (!response.ok) throw new Error("Mist volume unavailable");
  const data = new Uint8Array(await response.arrayBuffer());
  if (data.byteLength !== 96 * 80 * 128 * 2)
    throw new Error("Invalid mist volume");
  const field = new THREE.Data3DTexture(data, 96, 80, 128);
  field.format = THREE.RGFormat;
  field.minFilter = field.magFilter = THREE.LinearFilter;
  field.unpackAlignment = 1;
  field.needsUpdate = true;

  let seed = 724;
  const noiseData = new Uint8Array(32 ** 3 * 4);
  for (let i = 0; i < noiseData.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    noiseData[i] = seed >>> 24;
  }
  const noise = new THREE.Data3DTexture(noiseData, 32, 32, 32);
  noise.minFilter = noise.magFilter = THREE.LinearFilter;
  noise.wrapS = noise.wrapT = noise.wrapR = THREE.RepeatWrapping;
  noise.needsUpdate = true;
  return { field, noise };
};
