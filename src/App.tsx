import { useState, useRef, useCallback, useEffect } from 'react';
import IntroScreen    from './components/IntroScreen';
import EffectsCanvas  from './components/EffectsCanvas';
import OverlayCanvas  from './components/OverlayCanvas';
import FlowerCanvas   from './components/flowers/FlowerCanvas';
import { FLOWER_PRESETS, type FlowerId } from './components/flowers/FlowerConfig';
import BrandMark      from './components/BrandMark';
import { useHandTracker } from './hooks/useHandTracker';
import { EXPERIENCES, type ExperienceId } from './system/ExperienceRegistry';
import type { BoxCoords, HandData } from './types';

// ─── VESPERA — Root Application ───────────────────────────────────────────────

export default function App() {
  // ── UI state ───────────────────────────────────────────────────────────────
  const [introComplete, setIntroComplete] = useState(false);
  const [videoReady,    setVideoReady]    = useState(false);
  const [modelsReady,   setModelsReady]   = useState(false);
  const [errorMsg,      setErrorMsg]      = useState<string | null>(null);
  const [effectIndex,   setEffectIndex]   = useState(0);
  const [showHelp,      setShowHelp]      = useState(true);
  const [isTripleMode,  setIsTripleMode]  = useState(false);
  const [experienceMode, setExperienceMode] = useState<ExperienceId>('effects');
  const [selectedFlower, setSelectedFlower] = useState<FlowerId>('waterlily');
  const [hasVisitedFlowers, setHasVisitedFlowers] = useState(false);

  // ── Refs ───────────────────────────────────────────────────────────────────
  const boxRef          = useRef<BoxCoords>([0, 0, 0, 0]);
  const quadRef         = useRef<number[]>([0,0, 0,0, 0,0, 0,0]);
  const handsRef        = useRef<HandData[]>([]);
  const videoRef        = useRef<HTMLVideoElement>(null);
  const pinchCooldownRef = useRef<boolean>(false);
  const pinchDistancesRef = useRef<[number, number]>([1, 1]);

  // ── Hand tracker ───────────────────────────────────────────────────────────
  const { initTracker } = useHandTracker({
    videoRef,
    boxRef,
    quadRef,
    handsRef,
    pinchCooldownRef,
    setVideoReady,
    setModelsReady,
    setErrorMsg,
    setEffectIndex,
    pinchDistancesRef,
  });

  // ── Start tracker once intro completes ─────────────────────────────────────
  useEffect(() => {
    if (!introComplete) return;
    void initTracker();
  }, [introComplete, initTracker]);

  // ── Cleanup on unmount ─────────────────────────────────────────────────────
  useEffect(() => {
    return () => {
      const video = videoRef.current as
        (HTMLVideoElement & { __vesperaCleanup?: () => void }) | null;
      video?.__vesperaCleanup?.();
    };
  }, []);

  // ── Retry ──────────────────────────────────────────────────────────────────
  const handleRetry = useCallback(() => {
    setErrorMsg(null);
    setVideoReady(false);
    setModelsReady(false);
    void initTracker();
  }, [initTracker]);

  // ── Derived flags ──────────────────────────────────────────────────────────
  const isLoading = introComplete && (!videoReady || !modelsReady) && !errorMsg;
  const isActive  = introComplete &&  videoReady  &&  modelsReady  && !errorMsg;

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <div className="bg-black overflow-hidden w-screen h-screen relative">

      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        style={{
          position: 'fixed',
          top: 0, left: 0,
          width: '100vw', height: '100vh',
          opacity: experienceMode === 'flowers' ? 1 : 0,
          filter: experienceMode === 'flowers' ? 'saturate(1.2) contrast(1.1) brightness(0.6)' : 'none',
          transform: 'scaleX(-1)',
          pointerEvents: 'none',
          objectFit: 'cover',
          zIndex: 0,
          transition: 'opacity 1s ease, filter 1s ease'
        }}
        aria-hidden="true"
      />

      {/* ── Brand Mark (persistent brand anchor) ───────────────────────────── */}
      {isActive && <BrandMark />}

      {/* ── Intro (auto-dismisses after 2.6 s) ────────────────────────────── */}
      {!introComplete && (
        <IntroScreen onComplete={() => setIntroComplete(true)} />
      )}

      {/* ── Loading ───────────────────────────────────────────────────────── */}
      {isLoading && (
        <div
          className="absolute inset-0 flex flex-col items-center justify-center gap-4"
          style={{ background: '#000' }}
          aria-live="polite"
          aria-label="Loading VESPERA"
        >
          {/* Spinner */}
          <div
            className="w-10 h-10 rounded-full border-2 animate-spin"
            style={{
              borderColor:       'rgba(255,255,255,0.10)',
              borderTopColor:    'rgba(255,255,255,0.70)',
            }}
            role="status"
          />
          {/* Status text */}
          <p
            className="font-mono text-xs tracking-widest uppercase"
            style={{ color: 'rgba(255,255,255,0.40)' }}
          >
            {videoReady ? 'Loading AI models' : 'Initializing camera'}
          </p>
        </div>
      )}

      {/* ── Error ─────────────────────────────────────────────────────────── */}
      {errorMsg && (
        <div
          className="absolute inset-0 flex flex-col items-center justify-center gap-6 text-center px-8"
          style={{ background: '#000' }}
          role="alert"
        >
          <span className="text-4xl" style={{ color: 'rgb(248,113,113)' }}>⚠</span>
          <p
            className="font-mono text-sm max-w-sm"
            style={{ color: 'rgba(252,165,165,0.8)', lineHeight: 1.7 }}
          >
            {errorMsg}
          </p>
          <button
            onClick={handleRetry}
            className="mt-4 px-6 py-2 font-mono text-xs tracking-widest uppercase rounded transition-colors"
            style={{
              border:     '1px solid rgba(248,113,113,0.30)',
              color:      'rgba(248,113,113,0.70)',
              background: 'transparent',
              cursor:     'pointer',
            }}
            onMouseEnter={(e) => {
              (e.currentTarget as HTMLButtonElement).style.background =
                'rgba(248,113,113,0.10)';
            }}
            onMouseLeave={(e) => {
              (e.currentTarget as HTMLButtonElement).style.background =
                'transparent';
            }}
          >
            Retry
          </button>
        </div>
      )}

      {/* ── Active canvas layers ───────────────────────────────────────────── */}
      {isActive && (
        <>
          {/* Top Level Navigation */}
          <div style={{
            position: 'absolute',
            top: '24px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 40,
            display: 'flex',
            gap: '32px',
            fontFamily: 'monospace',
            letterSpacing: '0.2em',
            fontSize: '11px',
          }}>
            {EXPERIENCES.map((exp) => (
              <button
                key={exp.id}
                onClick={() => {
                  setExperienceMode(exp.id);
                  if (exp.id === 'flowers') setHasVisitedFlowers(true);
                }}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: experienceMode === exp.id ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.4)',
                  cursor: 'pointer',
                  padding: '8px 0',
                  borderBottom: experienceMode === exp.id ? '1px solid rgba(255,255,255,0.5)' : '1px solid transparent',
                  transition: 'all 0.3s ease',
                  textShadow: exp.id === 'flowers' && !hasVisitedFlowers ? '0 0 8px rgba(255,180,180,0.5)' : 'none',
                }}
              >
                {exp.label} {exp.id === 'flowers' && !hasVisitedFlowers && '✦'}
              </button>
            ))}
          </div>

          {experienceMode === 'effects' ? (
            <EffectsCanvas
              videoRef={videoRef}
              boxRef={boxRef}
              quadRef={quadRef}
              effectIndex={effectIndex}
              isTripleMode={isTripleMode}
            />
          ) : (
            <>
              <FlowerCanvas
                selectedFlower={selectedFlower}
                pinchDistancesRef={pinchDistancesRef}
              />
              <nav
                aria-label="Flower species selector"
                style={{
                  position: 'fixed',
                  top: '72px',
                  left: '50%',
                  transform: 'translateX(-50%)',
                  zIndex: 40,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '6px 10px',
                  maxWidth: 'calc(100vw - 32px)',
                  overflowX: 'auto',
                  scrollbarWidth: 'none',
                  background: 'rgba(10, 10, 14, 0.58)',
                  backdropFilter: 'blur(12px)',
                  WebkitBackdropFilter: 'blur(12px)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  borderRadius: '999px',
                }}
              >
                {FLOWER_PRESETS.map((flower) => {
                  const active = selectedFlower === flower.id;
                  return (
                    <button
                      key={flower.id}
                      type="button"
                      onClick={() => setSelectedFlower(flower.id)}
                      style={{
                        flex: '0 0 auto',
                        appearance: 'none',
                        border: active
                          ? '1px solid rgba(255, 255, 255, 0.28)'
                          : '1px solid transparent',
                        background: active
                          ? 'rgba(255, 255, 255, 0.14)'
                          : 'transparent',
                        color: active
                          ? 'rgba(255, 255, 255, 0.96)'
                          : 'rgba(255, 255, 255, 0.58)',
                        fontFamily: 'monospace',
                        fontSize: '10.5px',
                        letterSpacing: '0.1em',
                        textTransform: 'uppercase',
                        padding: '6px 11px',
                        borderRadius: '999px',
                        cursor: 'pointer',
                        whiteSpace: 'nowrap',
                        transition: 'all 0.2s ease',
                      }}
                    >
                      {flower.label}
                    </button>
                  );
                })}
              </nav>
            </>
          )}

          <OverlayCanvas
            handsRef={handsRef}
            videoRef={videoRef}
          />

          {/* ── Instructions HUD ────────────────────────────────────────────── */}
          <div
            style={{
              position: 'fixed',
              bottom: '32px',
              left: '50%',
              transform: 'translateX(-50%)',
              zIndex: 30,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '12px',
              fontFamily: 'monospace',
              pointerEvents: 'auto',
            }}
          >
            {showHelp && (
              <div 
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  background: 'rgba(0, 0, 0, 0.4)',
                  padding: '12px 24px',
                  borderRadius: '4px',
                  backdropFilter: 'blur(8px)',
                  border: '1px solid rgba(255, 255, 255, 0.04)',
                  fontSize: '11px',
                  letterSpacing: '0.15em',
                  color: 'rgba(255, 255, 255, 0.45)',
                  textTransform: 'uppercase',
                  whiteSpace: 'nowrap',
                }}
              >
                {experienceMode === 'effects' ? (
                  <>
                    <span>Raise your hands</span>
                    <span style={{ margin: '0 12px', opacity: 0.2 }}>|</span>
                    <span>Pinch to switch effects</span>
                  </>
                ) : (
                  <>
                    <span>Grow stem with left hand</span>
                    <span style={{ margin: '0 12px', opacity: 0.2 }}>|</span>
                    <span>Open petals with right hand</span>
                  </>
                )}
              </div>
            )}
            
            <div style={{ display: 'flex', gap: '16px', alignItems: 'center' }}>
              {experienceMode === 'effects' && (
                <button
                  onClick={() => setIsTripleMode(!isTripleMode)}
                  style={{
                    background: 'rgba(0, 0, 0, 0.2)',
                    border: '1px solid rgba(255, 255, 255, 0.1)',
                    color: isTripleMode ? 'rgba(255, 255, 255, 0.9)' : 'rgba(255, 255, 255, 0.5)',
                    padding: '8px 16px',
                    borderRadius: '20px',
                    fontSize: '10px',
                    cursor: 'pointer',
                    letterSpacing: '0.15em',
                    textTransform: 'uppercase',
                    backdropFilter: 'blur(4px)',
                    transition: 'all 0.3s ease',
                  }}
                  onMouseEnter={e => {
                    e.currentTarget.style.color = 'rgba(255, 255, 255, 1)';
                    e.currentTarget.style.background = 'rgba(0, 0, 0, 0.4)';
                  }}
                  onMouseLeave={e => {
                    e.currentTarget.style.color = isTripleMode ? 'rgba(255, 255, 255, 0.9)' : 'rgba(255, 255, 255, 0.5)';
                    e.currentTarget.style.background = 'rgba(0, 0, 0, 0.2)';
                  }}
                >
                  {isTripleMode ? 'Spotlight' : '3 Frames'}
                </button>
              )}

              <button
                onClick={() => setShowHelp(!showHelp)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'rgba(255, 255, 255, 0.25)',
                  fontSize: '10px',
                  cursor: 'pointer',
                  letterSpacing: '0.15em',
                  textTransform: 'uppercase',
                  transition: 'color 0.2s ease',
                }}
                onMouseEnter={e => e.currentTarget.style.color = 'rgba(255,255,255,0.7)'}
                onMouseLeave={e => e.currentTarget.style.color = 'rgba(255,255,255,0.25)'}
              >
                [{showHelp ? 'HIDE' : 'INFO'}]
              </button>
            </div>
          </div>
        </>
      )}

    </div>
  );
}
