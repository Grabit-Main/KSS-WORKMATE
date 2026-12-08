import React from 'react';

export const JARVIS_ORB_STATE_META = {
  idle: {
    label: 'JARVIS is ready',
    color: '#38BDF8',
    badgeBg: 'rgba(56, 189, 248, 0.12)',
    badgeBorder: 'rgba(56, 189, 248, 0.3)',
  },
  listening: {
    label: 'Listening...',
    color: '#34D399',
    badgeBg: 'rgba(16, 185, 129, 0.14)',
    badgeBorder: 'rgba(52, 211, 153, 0.45)',
  },
  thinking: {
    label: 'Analyzing your request...',
    color: '#818CF8',
    badgeBg: 'rgba(129, 140, 248, 0.14)',
    badgeBorder: 'rgba(129, 140, 248, 0.45)',
  },
  speaking: {
    label: 'JARVIS is speaking...',
    color: '#38BDF8',
    badgeBg: 'rgba(56, 189, 248, 0.18)',
    badgeBorder: 'rgba(56, 189, 248, 0.5)',
  },
  paused: {
    label: 'Speech paused',
    color: '#FBBF24',
    badgeBg: 'rgba(251, 191, 36, 0.14)',
    badgeBorder: 'rgba(251, 191, 36, 0.4)',
  },
  error: {
    label: 'Attention needed',
    color: '#F87171',
    badgeBg: 'rgba(248, 113, 113, 0.14)',
    badgeBorder: 'rgba(248, 113, 113, 0.4)',
  },
};

export const getOrbStatusMeta = (state) => JARVIS_ORB_STATE_META[state] || JARVIS_ORB_STATE_META.idle;

/**
 * Glowing Animated JARVIS 2.0 AI Orb
 * Supports centralized states: 'idle' | 'listening' | 'thinking' | 'speaking' | 'paused' | 'error'
 */
export const JarvisOrb = ({ state = 'idle', size = 76 }) => {
  const isListening = state === 'listening';
  const isSpeaking = state === 'speaking';
  const isThinking = state === 'thinking';
  const isError = state === 'error';
  const isPaused = state === 'paused';

  const meta = getOrbStatusMeta(state);
  const ringColor = meta.color;

  return (
    <div
      style={{
        position: 'relative',
        width: `${size}px`,
        height: `${size}px`,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
      }}
      aria-label={`JARVIS status: ${meta.label}`}
    >
      {/* Sonar Ring for Listening State */}
      {isListening && (
        <div
          className="jarvis-anim"
          style={{
            position: 'absolute',
            inset: '-10px',
            borderRadius: '50%',
            border: `2px solid ${ringColor}`,
            animation: 'jarvisSonar 1.4s ease-out infinite',
            pointerEvents: 'none',
          }}
        />
      )}

      {/* Outer Pulse Halo */}
      <div
        className="jarvis-anim"
        style={{
          position: 'absolute',
          inset: '-6px',
          borderRadius: '50%',
          border: `1.5px solid ${ringColor}`,
          opacity: isSpeaking || isThinking || isListening ? 0.9 : isError ? 0.8 : 0.35,
          boxShadow: `0 0 ${isSpeaking || isListening ? '28px' : '16px'} ${ringColor}55`,
          animation: isThinking
            ? 'jarvisOrbSpin 1.6s linear infinite'
            : isSpeaking
              ? 'jarvisOrbPulse 1.0s ease-in-out infinite'
              : isListening
                ? 'jarvisOrbPulse 1.2s ease-in-out infinite'
                : isPaused || isError
                  ? 'none'
                  : 'jarvisOrbPulse 3.4s ease-in-out infinite',
        }}
      />

      {/* Inner Rotating Arc */}
      <div
        className="jarvis-anim"
        style={{
          position: 'absolute',
          inset: '2px',
          borderRadius: '50%',
          borderTop: `2px solid ${ringColor}`,
          borderRight: '2px solid transparent',
          borderBottom: `2px solid ${ringColor}44`,
          borderLeft: '2px solid transparent',
          animation: isThinking
            ? 'jarvisOrbSpin 0.95s linear infinite'
            : isListening
              ? 'jarvisOrbSpin 2.2s linear infinite reverse'
              : isPaused || isError
                ? 'none'
                : 'jarvisOrbSpin 6s linear infinite',
        }}
      />

      {/* Core Avatar Sphere */}
      <div
        style={{
          width: `${size - 14}px`,
          height: `${size - 14}px`,
          borderRadius: '50%',
          overflow: 'hidden',
          background: '#0F172A',
          border: `1.5px solid ${ringColor}AA`,
          boxShadow: `inset 0 0 18px ${ringColor}44`,
          position: 'relative',
        }}
      >
        <img
          src="/jarvis-avatar.jpg"
          alt="JARVIS"
          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
        />

        {(isSpeaking || isListening) && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: 'rgba(15, 23, 42, 0.45)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '3px',
            }}
          >
            <span className="jarvis-anim" style={{ width: '3px', height: '14px', background: ringColor, borderRadius: '2px', animation: 'jarvisWave 0.7s ease-in-out infinite' }} />
            <span className="jarvis-anim" style={{ width: '3px', height: '22px', background: isListening ? '#6EE7B7' : '#60A5FA', borderRadius: '2px', animation: 'jarvisWave 0.7s ease-in-out infinite 0.14s' }} />
            <span className="jarvis-anim" style={{ width: '3px', height: '16px', background: ringColor, borderRadius: '2px', animation: 'jarvisWave 0.7s ease-in-out infinite 0.28s' }} />
            <span className="jarvis-anim" style={{ width: '3px', height: '11px', background: isListening ? '#A7F3D0' : '#93C5FD', borderRadius: '2px', animation: 'jarvisWave 0.7s ease-in-out infinite 0.1s' }} />
          </div>
        )}

        {isThinking && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: 'rgba(30, 27, 75, 0.42)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '4px',
            }}
          >
            <span className="jarvis-anim" style={{ width: '5px', height: '5px', borderRadius: '50%', background: '#A5B4FC', animation: 'jarvisDot 1s ease-in-out infinite' }} />
            <span className="jarvis-anim" style={{ width: '5px', height: '5px', borderRadius: '50%', background: '#818CF8', animation: 'jarvisDot 1s ease-in-out infinite 0.2s' }} />
            <span className="jarvis-anim" style={{ width: '5px', height: '5px', borderRadius: '50%', background: '#A5B4FC', animation: 'jarvisDot 1s ease-in-out infinite 0.4s' }} />
          </div>
        )}
      </div>
    </div>
  );
};
