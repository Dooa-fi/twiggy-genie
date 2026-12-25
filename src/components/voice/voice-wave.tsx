"use client";

import { useEffect, useRef, type RefObject } from "react";
import type { VoiceState } from "./use-voice";

/** One bar per 55 ms. Quiet moments stay visible as dots between words. */
export function VoiceWave({ state, volume }: { state: VoiceState; volume: RefObject<number> }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext("2d")!;
    const samples: number[] = [];
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let width = 0, height = 0, count = 0;

    function draw() {
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = "#909090";
      const spacing = width / count;
      const thickness = Math.min(3, spacing * 0.45);
      for (let i = 0; i < count; i++) {
        const level = samples[samples.length - count + i] ?? 0;
        const h = Math.max(thickness, level * (height - 2));
        ctx.beginPath();
        ctx.roundRect((i + 0.5) * spacing - thickness / 2, (height - h) / 2, thickness, h, thickness / 2);
        ctx.fill();
      }
    }
    const observer = new ResizeObserver(() => {
      const ratio = Math.min(devicePixelRatio, 2);
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      count = Math.max(1, Math.floor(width / (width < 260 ? 4 : 6)));
      canvas.width = width * ratio;
      canvas.height = height * ratio;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      draw();
    });
    observer.observe(canvas);
    const timer = setInterval(() => {
      if (reduced.matches || !count) return;
      const peak = Math.max(0, volume.current - 0.018);
      samples.push(Math.min(1, Math.sqrt(peak * 3.2)));
      if (samples.length > count) samples.splice(0, samples.length - count);
      draw();
    }, 55);
    return () => { clearInterval(timer); observer.disconnect(); };
  }, [state, volume]);
  return <canvas ref={canvasRef} aria-hidden className="h-8 min-w-0 flex-1 sm:h-9" />;
}
