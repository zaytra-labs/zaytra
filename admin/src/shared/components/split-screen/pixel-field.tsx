"use client";

import { useEffect, useRef } from "react";

// Match the zaytra.com hero. Each pixel changes brightness about once every ten seconds.
const STEP = 10;
const DOT = 4;
const MAX_ALPHA = 0.5;
const TICK_MS = 100;

export function PixelField() {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) {
      return;
    }

    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let timer: number | undefined;
    let cols = 0;
    let count = 0;

    const drawPixel = (index: number) => {
      const x = (index % cols) * STEP;
      const y = Math.floor(index / cols) * STEP;
      ctx.clearRect(x, y, DOT, DOT);
      ctx.globalAlpha = Math.random() * MAX_ALPHA;
      ctx.fillRect(x, y, DOT, DOT);
    };

    const animate = () => {
      window.clearInterval(timer);
      if (!count || motion.matches || document.hidden) {
        return;
      }
      timer = window.setInterval(() => {
        // Only repaint the pixels that flicker during this tick.
        const changes = (count * TICK_MS) / 10_000;
        for (let i = 0; i < changes; i++) {
          drawPixel(Math.floor(Math.random() * count));
        }
      }, TICK_MS);
    };

    const resize = new ResizeObserver(() => {
      const dpr = Math.min(window.devicePixelRatio, 2);
      const { clientWidth, clientHeight } = el;
      el.width = Math.round(clientWidth * dpr);
      el.height = Math.round(clientHeight * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = getComputedStyle(el).color;
      cols = Math.ceil(clientWidth / STEP);
      count = cols * Math.ceil(clientHeight / STEP);
      for (let i = 0; i < count; i++) {
        drawPixel(i);
      }
      animate();
    });
    resize.observe(el);
    motion.addEventListener("change", animate);
    document.addEventListener("visibilitychange", animate);
    return () => {
      resize.disconnect();
      window.clearInterval(timer);
      motion.removeEventListener("change", animate);
      document.removeEventListener("visibilitychange", animate);
    };
  }, []);

  return (
    <canvas
      ref={canvas}
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 w-full text-muted-foreground"
      style={{
        background: `
          linear-gradient(var(--border) 1px, transparent 1px) -1px -1px / 60px 60px,
          linear-gradient(90deg, var(--border) 1px, transparent 1px) -1px -1px / 60px 60px`,
        maskImage: "radial-gradient(ellipse 110% 100% at bottom left, black 10%, transparent 100%)",
      }}
    />
  );
}
