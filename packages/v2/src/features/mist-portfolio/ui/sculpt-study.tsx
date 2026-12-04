"use client";

import { useEffect, useRef, useState } from "react";

import styles from "./sculpt-study.module.css";

export const SculptStudy = () => {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<{
    dispose: () => void;
    setPaused: (value: boolean) => void;
  } | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [paused, setPaused] = useState(true);
  useEffect(() => {
    let disposed = false;
    const controller = new AbortController();
    const element = canvas.current;
    const contextLost = (event: Event) => {
      event.preventDefault();
      controller.abort();
      scene.current?.dispose();
      scene.current = null;
      setReady(false);
      setFailed(true);
    };
    element?.addEventListener("webglcontextlost", contextLost);
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => {
      if (preference.matches) {
        setPaused(true);
        scene.current?.setPaused(true);
      }
    };
    sync();
    preference.addEventListener("change", sync);
    void import("../scene/sculpt-study")
      .then(async ({ createSculptStudy }) => {
        if (disposed || !canvas.current) return;
        const instance = await createSculptStudy(
          canvas.current,
          controller.signal
        );
        if (disposed) {
          instance.dispose();
          return;
        }
        scene.current = instance;
        instance.setPaused(true);
        setReady(true);
      })
      .catch(() => {
        if (!disposed) setFailed(true);
      });
    return () => {
      disposed = true;
      controller.abort();
      element?.removeEventListener("webglcontextlost", contextLost);
      preference.removeEventListener("change", sync);
      scene.current?.dispose();
      scene.current = null;
    };
  }, []);
  return (
    <main className={styles.study} data-study-ready={ready}>
      <h1 className={styles.srOnly}>煙のスナメリ — 3方向の造形</h1>
      <canvas
        ref={canvas}
        aria-label="正面寄り・後方・背中から見た、煙でできたスナメリ"
        role="img"
      />
      {failed && (
        <p className={styles.message}>3D表示を読み込めませんでした。</p>
      )}
      <noscript>
        <p className={styles.message}>3D表示には JavaScript が必要です。</p>
      </noscript>
      {ready && (
        <button
          type="button"
          className={styles.pause}
          aria-label={paused ? "動きを再生" : "動きを止める"}
          aria-pressed={paused}
          onClick={() => {
            scene.current?.setPaused(!paused);
            setPaused(!paused);
          }}
        >
          {paused ? "▷" : "Ⅱ"}
        </button>
      )}
    </main>
  );
};
