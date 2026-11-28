import React, { useEffect, useRef, useState } from 'react';
import { FireAudioEngine } from './engine/FireAudioEngine';
import { RealisticFireEngine } from './engine/FireEngine';

export const App: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<RealisticFireEngine | null>(null);
  const audioRef = useRef<FireAudioEngine | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [audioActive, setAudioActive] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let engine: RealisticFireEngine;
    try {
      engine = new RealisticFireEngine(canvas);
      engineRef.current = engine;
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'WebGL2の初期化に失敗しました');
      return;
    }

    const audio = new FireAudioEngine();
    audioRef.current = audio;

    // Attempt autoplay (succeeds directly in Electron; falls back cleanly to first click in browsers)
    void audio.unlock().then((ok) => {
      if (ok) setAudioActive(true);
    });

    const handleResize = () => {
      engine.resize(window.innerWidth, window.innerHeight);
    };
    window.addEventListener('resize', handleResize);

    let rafId = 0;
    let lastTs = performance.now();
    const frame = (now: number) => {
      const dt = (now - lastTs) / 1000;
      lastTs = now;
      engine.step(dt);
      audio.update(engine.getParams(), dt);
      rafId = requestAnimationFrame(frame);
    };
    rafId = requestAnimationFrame(frame);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault();
        const paused = engine.togglePause();
        audio.setPaused(paused);
      } else if (e.key === 'm' || e.key === 'M') {
        audio.toggleMute();
      } else if (e.key === 's' || e.key === 'S') {
        const c = canvasRef.current;
        if (!c) return;
        const filename = `kroma-fire-${Date.now()}.png`;
        if (window.kromaDesktop?.saveBinaryFile) {
          const base64Data = c.toDataURL('image/png').split(',')[1] || '';
          void window.kromaDesktop.saveBinaryFile({
            defaultName: filename,
            filters: [{ name: 'PNG Image', extensions: ['png'] }],
            base64Data,
          });
        } else {
          c.toBlob((blob) => {
            if (!blob) return;
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
          }, 'image/png');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('keydown', onKeyDown);
      audio.dispose();
      audioRef.current = null;
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleClick = async (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / Math.max(1, rect.width);
    const ny = 1.0 - (e.clientY - rect.top) / Math.max(1, rect.height);

    engineRef.current?.triggerClickShift(nx, ny);

    const audio = audioRef.current;
    if (audio) {
      const ok = await audio.unlock();
      if (ok) {
        setAudioActive(true);
        audio.triggerClickFlare(nx);
      }
    }
  };

  return (
    <main className="fire-viewport">
      <canvas
        ref={canvasRef}
        className="fire-canvas"
        onClick={handleClick}
        aria-label="全画面のリアルな炎アニメーション（クリックで音開始＆パラメーター変化）"
      />
      {!audioActive && !error && (
        <div className="audio-whisper" aria-hidden="true">
          click to awaken sound
        </div>
      )}
      {error && <div className="fire-error">{error}</div>}
    </main>
  );
};

export default App;
