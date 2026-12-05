import * as THREE from "three";

import space from "./sculpt-space.json";

// Decode both assets before allocating GPU resources so a failed fetch or
// decompression cannot leave a partial scene behind.
const readVolume = async (
  name: string,
  expectedBytes: number,
  signal?: AbortSignal
) => {
  const compressed = typeof DecompressionStream !== "undefined";
  const response = await fetch(
    `/assets/sunameri-study/${name}.bin${compressed ? ".gz" : ""}`,
    { signal }
  );
  if (!response.ok || !response.body)
    throw new Error(`Unavailable volume: ${name}`);
  const buffer = compressed
    ? await new Response(
        response.body.pipeThrough(new DecompressionStream("gzip"))
      ).arrayBuffer()
    : await response.arrayBuffer();
  if (buffer.byteLength !== expectedBytes)
    throw new Error(`Invalid volume: ${name}`);
  return buffer;
};

export const loadVolume = async (signal?: AbortSignal) => {
  const [width, height, depth] = space.dimensions;
  const [buffer, headBuffer] = await Promise.all([
    readVolume("sunameri-volume", width * height * depth * 4 * 2, signal),
    readVolume("head-smoke", 128 ** 3 * 2, signal),
  ]);
  signal?.throwIfAborted();
  const smokeResponse = await fetch(
    "/assets/sunameri-study/smoke-membrane.png",
    { signal }
  );
  if (!smokeResponse.ok) throw new Error("Smoke membrane unavailable");
  const smokeImage = await createImageBitmap(await smokeResponse.blob(), {
    imageOrientation: "flipY",
    premultiplyAlpha: "none",
    colorSpaceConversion: "none",
  });
  if (signal?.aborted) {
    smokeImage.close();
    signal.throwIfAborted();
  }
  const smokeTexture = new THREE.Texture(smokeImage);
  smokeTexture.flipY = false;
  smokeTexture.anisotropy = 4;
  smokeTexture.needsUpdate = true;
  const data = new Uint16Array(buffer);
  const field = new THREE.Data3DTexture(data, width, height, depth);
  field.format = THREE.RGBAFormat;
  field.type = THREE.HalfFloatType;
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
  const headSmoke = new THREE.Data3DTexture(
    new Uint8Array(headBuffer),
    128,
    128,
    128
  );
  headSmoke.format = THREE.RGFormat;
  headSmoke.minFilter = headSmoke.magFilter = THREE.LinearFilter;
  headSmoke.unpackAlignment = 1;
  headSmoke.needsUpdate = true;
  return { field, noise, headSmoke, smokeTexture, smokeImage };
};
