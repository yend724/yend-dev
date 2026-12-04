"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";

import { PROFILE_ICON } from "@/shared/config/profile";

import type { MistScene } from "../scene/create-scene";

import styles from "./stage.module.css";

export const MistStage = () => {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<MistScene | null>(null);
  const [ready, setReady] = useState(false);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (!canvas.current) return;
    let disposed = false;
    const element = canvas.current;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const syncPreference = () => {
      setPaused(preference.matches);
      scene.current?.setPaused(preference.matches);
    };
    syncPreference();
    preference.addEventListener("change", syncPreference);
    const start = async () => {
      try {
        const { createMistScene } = await import("../scene/create-scene");
        if (disposed) return;
        const instance = await createMistScene(element, () => setReady(false));
        if (disposed) {
          instance.dispose();
          return;
        }
        scene.current = instance;
        instance.setPaused(preference.matches);
        setReady(true);
      } catch {
        // The HTML portfolio and static illustration also work without WebGL.
        if (!disposed) setReady(false);
      }
    };
    void start();
    return () => {
      disposed = true;
      preference.removeEventListener("change", syncPreference);
      scene.current?.dispose();
      scene.current = null;
    };
  }, []);

  const toggle = () => {
    const next = !paused;
    setPaused(next);
    scene.current?.setPaused(next);
  };

  return (
    <>
      <div
        className={`${styles.stage} ${ready ? styles.ready : ""}`}
        aria-hidden="true"
        data-mist-ready={ready}
      >
        <div className={styles.fallback}>
          <Image src={PROFILE_ICON} alt="" priority sizes="100vw" />
        </div>
        <canvas ref={canvas} className={styles.canvas} />
      </div>
      {ready && (
        <button
          type="button"
          className={styles.toggle}
          onClick={toggle}
          aria-pressed={paused}
          aria-label={paused ? "背景の動きを再生" : "背景の動きを止める"}
          title={paused ? "背景の動きを再生" : "背景の動きを止める"}
        >
          <svg viewBox="0 0 12 12" aria-hidden="true">
            {paused ? (
              <path d="M3 1 11 6 3 11Z" />
            ) : (
              <path d="M2 1h3v10H2zM7 1h3v10H7z" />
            )}
          </svg>
        </button>
      )}
    </>
  );
};
