"use client";

import { RotateCcw } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import styles from "./sculpt-study.module.css";

export const SculptStudy = () => {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<{
    dispose: () => void;
    resetView: () => void;
    orbitBy: (azimuth: number, elevation: number) => void;
    setPaused: (value: boolean) => void;
  } | null>(null);
  const [orbitEnabled, setOrbitEnabled] = useState(false);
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
        setOrbitEnabled(instance.canOrbit);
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
      <h1 className={styles.srOnly}>煙のスナメリ — 造形スタディ</h1>
      <canvas
        ref={canvas}
        aria-label="煙の濃淡と立体形状を比較する、3Dのスナメリ"
        role="img"
        tabIndex={orbitEnabled ? 0 : undefined}
        aria-describedby={orbitEnabled ? "study-orbit-hint" : undefined}
        onKeyDown={(event) => {
          const directions: Record<string, [number, number]> = {
            ArrowLeft: [-0.18, 0],
            ArrowRight: [0.18, 0],
            ArrowUp: [0, -0.18],
            ArrowDown: [0, 0.18],
          };
          if (directions[event.key]) {
            event.preventDefault();
            scene.current?.orbitBy(...directions[event.key]);
          } else if (event.key === "Home") {
            event.preventDefault();
            scene.current?.resetView();
          }
        }}
      />
      {failed && (
        <p className={styles.message}>3D表示を読み込めませんでした。</p>
      )}
      <noscript>
        <p className={styles.message}>3D表示には JavaScript が必要です。</p>
      </noscript>
      {ready && orbitEnabled && (
        <>
          <p id="study-orbit-hint" className={styles.hint}>
            ドラッグで360°回転 · ピンチで拡大
            <span className={styles.srOnly}>。矢印キーでも回転できます。</span>
          </p>
          <button
            type="button"
            className={styles.reset}
            aria-label="視点を戻す"
            onClick={() => scene.current?.resetView()}
          >
            <RotateCcw size={16} aria-hidden="true" />
          </button>
        </>
      )}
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
