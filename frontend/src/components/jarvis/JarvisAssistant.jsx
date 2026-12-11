import React, { Component, useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  VolumeX, Pause
} from 'lucide-react';
import { useJarvis } from '../../hooks/useJarvis';
import { JarvisWorkspace } from './JarvisWorkspace';

class JarvisErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) {
      return null; // Fail independently without disrupting Workmate dashboard
    }
    return this.props.children;
  }
}

const FAB_SIZE = 62;
const FAB_MARGIN = 12;
const FAB_STORAGE_PREFIX = 'workmate_jarvis_fab_pos_';

const clampFabPosition = (x, y) => {
  if (typeof window === 'undefined') return { x: 24, y: 24 };
  const maxX = Math.max(FAB_MARGIN, window.innerWidth - FAB_SIZE - FAB_MARGIN);
  const maxY = Math.max(FAB_MARGIN, window.innerHeight - FAB_SIZE - FAB_MARGIN);
  return {
    x: Math.min(Math.max(Math.round(x), FAB_MARGIN), maxX),
    y: Math.min(Math.max(Math.round(y), FAB_MARGIN), maxY),
  };
};

const getDefaultFabPosition = () => {
  if (typeof window === 'undefined') return { x: 24, y: 24 };
  return clampFabPosition(window.innerWidth - FAB_SIZE - 26, window.innerHeight - FAB_SIZE - 26);
};

const loadFabPosition = (userId) => {
  try {
    const raw = localStorage.getItem(`${FAB_STORAGE_PREFIX}${userId || 'default'}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (typeof parsed?.x === 'number' && typeof parsed?.y === 'number') {
        return clampFabPosition(parsed.x, parsed.y);
      }
    }
  } catch {}
  return getDefaultFabPosition();
};

const JarvisAssistantInner = () => {
  const navigate = useNavigate();
  const [isOpen, setIsOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const panelRef = useRef(null);
  const dragRef = useRef({ active: false, pointerX: 0, pointerY: 0, startX: 0, startY: 0, moved: false });
  const suppressNextClickRef = useRef(false);

  const {
    isSupported,
    isSpeechRecognitionSupported,
    assistantState,
    voiceState, // 'idle' | 'speaking' | 'paused' | 'muted' | 'error'
    subtitle,
    prefs,
    user,
    messages,
    isThinking,
    chatError,
    pendingAction,
    isExecutingAction,
    confirmPendingAction,
    cancelPendingAction,
    proactiveData,
    isLoadingInsights,
    roleProfile,
    refreshProactiveInsights,
    markAlertRead,
    dismissAlert,
    snoozeAlert,
    askAboutAlert,
    isListening,
    interimTranscript,
    micError,
    startListening,
    stopListening,
    clearMicError,
    sendMessage,
    retryLastMessage,
    clearConversation,
    newConversation,
    speakText,
    speakGreeting,
    updatePreferences,
    pause,
    resume,
    stop,
    toggleMute
  } = useJarvis();

  const userPosKey = user?.id ? String(user.id) : 'default';
  const [fabPos, setFabPos] = useState(() => loadFabPosition(userPosKey));

  // Restore saved position when user changes
  useEffect(() => {
    setFabPos(loadFabPosition(userPosKey));
  }, [userPosKey]);

  // Keep icon inside visible viewport on window resize
  useEffect(() => {
    const handleResize = () => {
      setFabPos((prev) => clampFabPosition(prev.x, prev.y));
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const closeJarvis = useCallback(() => {
    stopListening();
    stop();
    setIsOpen(false);
  }, [stopListening, stop]);

  // Close panel on click outside
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (panelRef.current && !panelRef.current.contains(e.target)) {
        // Only close if click is not on the floating trigger itself
        const trigger = document.getElementById('jarvis-floating-trigger');
        if (trigger && !trigger.contains(e.target)) {
          closeJarvis();
        }
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen, closeJarvis]);

  // Clean up drag listeners on unmount
  useEffect(() => {
    const onPointerMove = (e) => {
      if (!dragRef.current.active) return;
      const dx = e.clientX - dragRef.current.pointerX;
      const dy = e.clientY - dragRef.current.pointerY;
      if (!dragRef.current.moved && Math.hypot(dx, dy) > 5) {
        dragRef.current.moved = true;
        setIsDragging(true);
      }
      if (dragRef.current.moved) {
        setFabPos(clampFabPosition(dragRef.current.startX + dx, dragRef.current.startY + dy));
      }
    };

    const onPointerUp = (e) => {
      if (!dragRef.current.active) return;
      const wasMoved = dragRef.current.moved;
      const finalPos = clampFabPosition(
        dragRef.current.startX + (e.clientX - dragRef.current.pointerX),
        dragRef.current.startY + (e.clientY - dragRef.current.pointerY)
      );
      dragRef.current.active = false;
      setIsDragging(false);

      if (wasMoved) {
        suppressNextClickRef.current = true;
        setFabPos(finalPos);
        try {
          localStorage.setItem(`${FAB_STORAGE_PREFIX}${userPosKey}`, JSON.stringify(finalPos));
        } catch {}
        setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 80);
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, [userPosKey]);

  if (!isSupported || !prefs.enabled) return null;

  const isSpeaking = assistantState === 'speaking' || voiceState === 'speaking';
  const isPaused = assistantState === 'paused' || voiceState === 'paused';
  const isMuted = prefs.isMuted || voiceState === 'muted';

  const handleFabPointerDown = (e) => {
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
    dragRef.current = {
      active: true,
      pointerX: e.clientX,
      pointerY: e.clientY,
      startX: fabPos.x,
      startY: fabPos.y,
      moved: false,
    };
  };

  const handleTriggerClick = () => {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }
    if (isOpen) {
      closeJarvis();
    } else {
      setIsOpen(true);
      if (
        prefs.autoGreeting !== false &&
        prefs.voiceOutputEnabled !== false &&
        !isMuted
      ) {
        speakGreeting(false);
      }
    }
  };

  return (
    <>
      {/* Draggable Floating JARVIS AI Trigger Button */}
      <div style={{
        position: 'fixed',
        left: `${fabPos.x}px`,
        top: `${fabPos.y}px`,
        zIndex: 9999,
        touchAction: 'none',
        userSelect: 'none',
        fontFamily: '"Plus Jakarta Sans", system-ui, sans-serif'
      }}>
        <button
          id="jarvis-floating-trigger"
          type="button"
          onPointerDown={handleFabPointerDown}
          onClick={handleTriggerClick}
          style={{
            width: `${FAB_SIZE}px`,
            height: `${FAB_SIZE}px`,
            borderRadius: '50%',
            padding: 0,
            overflow: 'hidden',
            background: '#0F172A',
            border: isSpeaking ? '2.5px solid #38BDF8' : '2px solid rgba(56, 189, 248, 0.45)',
            boxShadow: isSpeaking
              ? '0 0 25px rgba(56, 189, 248, 0.9), 0 0 45px rgba(99, 102, 241, 0.6), 0 8px 24px rgba(0, 0, 0, 0.4)'
              : '0 8px 24px rgba(15, 23, 42, 0.4), 0 0 16px rgba(56, 189, 248, 0.25)',
            cursor: isDragging ? 'grabbing' : 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            position: 'relative',
            touchAction: 'none',
            transition: isDragging ? 'none' : 'all 0.3s cubic-bezier(0.16, 1, 0.3, 1)',
            transform: isDragging ? 'scale(1.06)' : isOpen ? 'scale(1.08)' : 'scale(1)'
          }}
          title="JARVIS - Personal AI Assistant (Drag to move, click to open)"
          aria-label="Open JARVIS Personal AI Assistant"
        >
          {/* Exact JARVIS Avatar Logo */}
          <img
            src="/jarvis-avatar.jpg"
            alt="JARVIS"
            draggable={false}
            style={{
              width: '100%',
              height: '100%',
              borderRadius: '50%',
              objectFit: 'cover',
              display: 'block',
              pointerEvents: 'none'
            }}
          />

          {/* Animated sound wave bars when speaking */}
          {isSpeaking && (
            <div style={{
              position: 'absolute',
              inset: 0,
              background: 'rgba(15, 23, 42, 0.45)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '3px',
              borderRadius: '50%'
            }}>
              <span className="jarvis-bar-1" style={{ width: '3px', height: '14px', background: '#38BDF8', borderRadius: '2px', animation: 'jarvisWave 0.8s ease-in-out infinite' }} />
              <span className="jarvis-bar-2" style={{ width: '3px', height: '22px', background: '#60A5FA', borderRadius: '2px', animation: 'jarvisWave 0.8s ease-in-out infinite 0.2s' }} />
              <span className="jarvis-bar-3" style={{ width: '3px', height: '16px', background: '#38BDF8', borderRadius: '2px', animation: 'jarvisWave 0.8s ease-in-out infinite 0.4s' }} />
              <span className="jarvis-bar-4" style={{ width: '3px', height: '10px', background: '#93C5FD', borderRadius: '2px', animation: 'jarvisWave 0.8s ease-in-out infinite 0.1s' }} />
            </div>
          )}

          {/* Mute indicator badge */}
          {isMuted && (
            <div style={{
              position: 'absolute',
              top: '-2px',
              right: '-2px',
              width: '18px',
              height: '18px',
              borderRadius: '50%',
              background: '#EF4444',
              color: '#FFFFFF',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              border: '2px solid #FFFFFF',
              zIndex: 10
            }}>
              <VolumeX size={10} />
            </div>
          )}

          {/* Paused indicator badge */}
          {isPaused && (
            <div style={{
              position: 'absolute',
              top: '-2px',
              right: '-2px',
              width: '18px',
              height: '18px',
              borderRadius: '50%',
              background: '#F59E0B',
              color: '#FFFFFF',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              border: '2px solid #FFFFFF',
              zIndex: 10
            }}>
              <Pause size={10} />
            </div>
          )}
        </button>
      </div>

      {/* Expanded Futuristic JARVIS 2.0 AI Workspace */}
      {isOpen && (
        <JarvisWorkspace
          panelRef={panelRef}
          user={user}
          assistantState={assistantState}
          voiceState={voiceState}
          subtitle={subtitle}
          isMuted={isMuted}
          voiceOutputEnabled={prefs.voiceOutputEnabled !== false}
          isSpeechRecognitionSupported={isSpeechRecognitionSupported}
          isListening={isListening}
          interimTranscript={interimTranscript}
          micError={micError}
          messages={messages}
          isThinking={isThinking}
          chatError={chatError}
          pendingAction={pendingAction}
          isExecutingAction={isExecutingAction}
          onConfirmAction={confirmPendingAction}
          onCancelAction={cancelPendingAction}
          proactiveData={proactiveData}
          isLoadingInsights={isLoadingInsights}
          roleProfile={roleProfile}
          onRefreshInsights={refreshProactiveInsights}
          onMarkAlertRead={markAlertRead}
          onDismissAlert={dismissAlert}
          onSnoozeAlert={snoozeAlert}
          onAskAboutAlert={askAboutAlert}
          onSendMessage={sendMessage}
          onRetry={retryLastMessage}
          onClearConversation={clearConversation}
          onNewConversation={newConversation}
          onStartListening={startListening}
          onStopListening={stopListening}
          onClearMicError={clearMicError}
          onSpeakText={speakText}
          onPause={pause}
          onResume={resume}
          onStop={stop}
          onToggleMute={toggleMute}
          onToggleVoiceOutput={() =>
            updatePreferences({ voiceOutputEnabled: !(prefs.voiceOutputEnabled !== false) })
          }
          onOpenSettings={() => {
            closeJarvis();
            navigate('/profile');
          }}
          onClose={closeJarvis}
        />
      )}

      {/* Global CSS for Keyframe Animations & Custom Scrollbar */}
      <style>{`
        @keyframes jarvisWave {
          0%, 100% { height: 6px; }
          50% { height: 22px; }
        }
        @keyframes jarvisOrbSpin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        @keyframes jarvisOrbPulse {
          0%, 100% { transform: scale(1); opacity: 0.45; }
          50% { transform: scale(1.06); opacity: 0.9; }
        }
        @keyframes jarvisSonar {
          0% { transform: scale(0.95); opacity: 0.85; }
          100% { transform: scale(1.28); opacity: 0; }
        }
        @keyframes jarvisDot {
          0%, 80%, 100% { transform: scale(0.75); opacity: 0.4; }
          40% { transform: scale(1.15); opacity: 1; }
        }
        @keyframes jarvisPopup {
          0% { opacity: 0; transform: translateY(12px) scale(0.96); }
          100% { opacity: 1; transform: translateY(0) scale(1); }
        }
        @media (prefers-reduced-motion: reduce) {
          .jarvis-anim {
            animation: none !important;
            transition: none !important;
          }
        }
        .jarvis-dot-pulse {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background: #38BDF8;
          animation: jarvisOrbPulse 1s ease-in-out infinite;
        }
        .jarvis-scroll::-webkit-scrollbar {
          width: 5px;
        }
        .jarvis-scroll::-webkit-scrollbar-track {
          background: rgba(15, 23, 42, 0.4);
        }
        .jarvis-scroll::-webkit-scrollbar-thumb {
          background: rgba(56, 189, 248, 0.35);
          border-radius: 4px;
        }
        .jarvis-scroll::-webkit-scrollbar-thumb:hover {
          background: rgba(56, 189, 248, 0.6);
        }
      `}</style>
    </>
  );
};

export const JarvisAssistant = () => (
  <JarvisErrorBoundary>
    <JarvisAssistantInner />
  </JarvisErrorBoundary>
);

