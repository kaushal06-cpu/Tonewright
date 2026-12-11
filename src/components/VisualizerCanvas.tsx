import { useEffect, useRef } from 'react';
import { Engine } from '../audio/engine';

interface VisualizerCanvasProps {
  mode: 'spectrum' | 'wave';
  playing: boolean;
}

export function VisualizerCanvas({ mode, playing }: VisualizerCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const modeRef = useRef(mode);
  const playingRef = useRef(playing);
  const peaksRef = useRef(new Float32Array(72));
  const freqBinsRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const timeBinsRef = useRef<Uint8Array<ArrayBuffer> | null>(null);

  modeRef.current = mode;
  playingRef.current = playing;

  useEffect(() => {
    let raf = 0;
    const t0 = performance.now();

    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      const cv = canvasRef.current;
      if (!cv) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = cv.clientWidth;
      const h = cv.clientHeight;
      if (!w || !h) return;

      if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
        cv.width = Math.round(w * dpr);
        cv.height = Math.round(h * dpr);
      }

      const ctx = cv.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const an = Engine.graph?.analyser || null;
      const isLive = Boolean(an && playingRef.current);
      const t = (now - t0) / 1000;

      const grad = ctx.createLinearGradient(0, 0, w, 0);
      grad.addColorStop(0, '#ff7a59');
      grad.addColorStop(0.28, '#f2c14e');
      grad.addColorStop(0.55, '#35c9a5');
      grad.addColorStop(0.8, '#8aa4ff');
      grad.addColorStop(1, '#ff6fa5');

      if (modeRef.current === 'wave') {
        ctx.lineWidth = 2;
        ctx.strokeStyle = grad;
        ctx.beginPath();

        if (isLive && an) {
          if (!timeBinsRef.current || timeBinsRef.current.length !== an.fftSize) {
            timeBinsRef.current = new Uint8Array(new ArrayBuffer(an.fftSize));
          }
          an.getByteTimeDomainData(timeBinsRef.current);
          const data = timeBinsRef.current;
          const step = Math.max(1, Math.floor(data.length / 180));
          let x = 0;
          const dx = w / (data.length / step);
          for (let i = 0; i < data.length; i += step) {
            const v = (data[i] - 128) / 128;
            const y = h / 2 + v * (h * 0.42);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
            x += dx;
          }
        } else {
          for (let x = 0; x <= w; x += 4) {
            const p = x / w;
            const y =
              h / 2 +
              Math.sin(p * Math.PI * 4 + t * 1.4) * (h * 0.08) * Math.sin(p * Math.PI) +
              Math.sin(p * Math.PI * 9 - t * 0.9) * (h * 0.04);
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
        }
        ctx.stroke();
        return;
      }

      // Spectrum Bars
      const n = 72;
      const gap = 3;
      const bw = Math.max(2, (w - gap * (n - 1)) / n);
      const mid = h / 2;
      const sr = Engine.ctx ? Engine.ctx.sampleRate : 44100;
      let spec: Uint8Array | null = null;

      if (isLive && an) {
        if (!freqBinsRef.current || freqBinsRef.current.length !== an.frequencyBinCount) {
          freqBinsRef.current = new Uint8Array(new ArrayBuffer(an.frequencyBinCount));
        }
        an.getByteFrequencyData(freqBinsRef.current);
        spec = freqBinsRef.current;
      }

      ctx.fillStyle = grad;
      for (let i = 0; i < n; i++) {
        let v: number;
        if (spec) {
          const f0 = 45 * Math.pow(14000 / 45, i / n);
          const f1 = 45 * Math.pow(14000 / 45, (i + 1) / n);
          const b0 = Math.floor((f0 / (sr / 2)) * spec.length);
          const b1 = Math.max(b0 + 1, Math.ceil((f1 / (sr / 2)) * spec.length));
          let mx = 0;
          for (let b = b0; b < b1 && b < spec.length; b++) {
            if (spec[b] > mx) mx = spec[b];
          }
          v = Math.pow(mx / 255, 1.45) * (0.78 + 0.3 * (i / n));
        } else {
          v = 0.08 + 0.05 * (Math.sin(t * 1.25 + i * 0.32) * 0.5 + 0.5);
        }

        peaksRef.current[i] = Math.max(v, peaksRef.current[i] - 0.015);
        const bh = Math.max(3, v * (h - 14));
        const x = i * (bw + gap);
        ctx.globalAlpha = spec ? 0.92 : 0.45;
        ctx.beginPath();
        if (ctx.roundRect) {
          ctx.roundRect(x, mid - bh / 2, bw, bh, Math.min(bw / 2, 3));
        } else {
          ctx.rect(x, mid - bh / 2, bw, bh);
        }
        ctx.fill();

        if (spec) {
          ctx.globalAlpha = 0.75;
          const ph = Math.max(3, peaksRef.current[i] * (h - 14));
          ctx.fillRect(x, mid - ph / 2 - 2.5, bw, 1.5);
          ctx.fillRect(x, mid + ph / 2 + 1, bw, 1.5);
        }
      }
      ctx.globalAlpha = 1;
    };

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <canvas
      ref={canvasRef}
      data-testid="studio-visualizer"
      aria-label="Live audio spectrum visualizer"
      className="block w-full h-28 rounded-lg"
    />
  );
}
