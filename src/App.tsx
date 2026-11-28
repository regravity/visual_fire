import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';
import { FireAudioEngine } from './engine/FireAudioEngine';
import { ArrowDirection, RealisticFireEngine } from './engine/FireEngine';

interface WebkitDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitFullscreenEnabled?: boolean;
  webkitExitFullscreen?: () => Promise<void> | void;
}

interface WebkitHTMLElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

function getFullscreenElement(): Element | null {
  const doc = document as WebkitDocument;
  return document.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
}

function isFullscreenSupported(): boolean {
  const doc = document as WebkitDocument;
  const el = document.documentElement as WebkitHTMLElement;
  return Boolean(
    document.fullscreenEnabled ||
      doc.webkitFullscreenEnabled ||
      el.requestFullscreen ||
      el.webkitRequestFullscreen
  );
}

export const App: React.FC = () => {
  const viewportRef = useRef<HTMLElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<RealisticFireEngine | null>(null);
  const audioRef = useRef<FireAudioEngine | null>(null);
  const hideTimerRef = useRef<number | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [audioActive, setAudioActive] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [canFullscreen] = useState(() => isFullscreenSupported());

  const toggleFullscreen = useCallback(async () => {
    const doc = document as WebkitDocument;
    const target = (viewportRef.current ?? document.documentElement) as WebkitHTMLElement;
    try {
      if (getFullscreenElement()) {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        } else if (doc.webkitExitFullscreen) {
          await doc.webkitExitFullscreen();
        }
      } else if (target.requestFullscreen) {
        await target.requestFullscreen();
      } else if (target.webkitRequestFullscreen) {
        await target.webkitRequestFullscreen();
      }
    } catch {
      // Ignore user gesture / browser fullscreen rejection
    }
  }, []);

  const revealControls = useCallback(() => {
    setControlsVisible(true);
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
    }
    hideTimerRef.current = window.setTimeout(() => {
      setControlsVisible(false);
    }, 2600);
  }, []);

  useEffect(() => {
    revealControls();
    return () => {
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
      }
    };
  }, [revealControls]);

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

    const handleFullscreenChange = () => {
      setIsFullscreen(Boolean(getFullscreenElement()));
      engine.resize(window.innerWidth, window.innerHeight);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);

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
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const arrowMap: Record<string, ArrowDirection> = {
        ArrowUp: 'up',
        ArrowDown: 'down',
        ArrowLeft: 'left',
        ArrowRight: 'right',
      };
      const arrowDir = arrowMap[e.key];
      if (arrowDir) {
        e.preventDefault();
        engine.nudgeByArrow(arrowDir, e.shiftKey);
        if (!audio.isRunning()) {
          void audio.unlock().then((ok) => {
            if (ok) {
              setAudioActive(true);
              audio.triggerArrowCue(arrowDir);
            }
          });
        } else {
          audio.triggerArrowCue(arrowDir);
        }
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        const paused = engine.togglePause();
        audio.setPaused(paused);
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        void toggleFullscreen();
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
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
      window.removeEventListener('keydown', onKeyDown);
      audio.dispose();
      audioRef.current = null;
      engine.dispose();
      engineRef.current = null;
    };
  }, [toggleFullscreen]);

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
    <main
      ref={viewportRef}
      className="fire-viewport"
      onPointerMove={revealControls}
      onTouchStart={revealControls}
    >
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
      {canFullscreen && !error && (
        <button
          type="button"
          className={`fullscreen-btn${controlsVisible ? ' is-visible' : ''}`}
          onClick={(e) => {
            e.stopPropagation();
            void toggleFullscreen();
          }}
          aria-label={isFullscreen ? '全画面表示を解除' : '全画面表示'}
          title={isFullscreen ? '全画面表示を解除 (F)' : '全画面表示 (F)'}
        >
          {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
        </button>
      )}
      {error && <div className="fire-error">{error}</div>}
    </main>
  );
};

export default App;
