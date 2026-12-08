import React, { Component, useState, useEffect, useRef } from 'react';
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

const JarvisAssistantInner = () => {
  const navigate = useNavigate();
  const [isOpen, setIsOpen] = useState(false);
  const panelRef = useRef(null);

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

  // Close panel on click outside
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (panelRef.current && !panelRef.current.contains(e.target)) {
        // Only close if click is not on the floating trigger itself
        const trigger = document.getElementById('jarvis-floating-trigger');
        if (trigger && !trigger.contains(e.target)) {
          stopListening();
          setIsOpen(false);
        }
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen, stopListening]);

  if (!isSupported || !prefs.enabled) return null;

  const isSpeaking = assistantState === 'speaking' || voiceState === 'speaking';
  const isPaused = assistantState === 'paused' || voiceState === 'paused';
  const isMuted = prefs.isMuted || voiceState === 'muted';

  const handleTriggerClick = () => {
    if (isOpen) {
      stopListening();
      stop();
      setIsOpen(false);
    } else {
      if (prefs.autoGreeting !== false) {
        speakGreeting(false);
      }
      setIsOpen(true);
    }
  };

  return (
    <>
      {/* Floating JARVIS AI Trigger Button */}
      <div style={{
        position: 'fixed',
        bottom: '26px',
        right: '26px',
        zIndex: 9999,
        fontFamily: '"Plus Jakarta Sans", system-ui, sans-serif'
      }}>
        <button
          id="jarvis-floating-trigger"
          type="button"
          onClick={handleTriggerClick}
          style={{
            width: '62px',
            height: '62px',
            borderRadius: '50%',
            padding: 0,
            overflow: 'hidden',
            background: '#0F172A',
            border: isSpeaking ? '2.5px solid #38BDF8' : '2px solid rgba(56, 189, 248, 0.45)',
            boxShadow: isSpeaking
              ? '0 0 25px rgba(56, 189, 248, 0.9), 0 0 45px rgba(99, 102, 241, 0.6), 0 8px 24px rgba(0, 0, 0, 0.4)'
              : '0 8px 24px rgba(15, 23, 42, 0.4), 0 0 16px rgba(56, 189, 248, 0.25)',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            position: 'relative',
            transition: 'all 0.3s cubic-bezier(0.16, 1, 0.3, 1)',
            transform: isOpen ? 'scale(1.08)' : 'scale(1)'
          }}
          title="JARVIS - Personal AI Assistant"
        >
          {/* Exact JARVIS Avatar Logo */}
          <img
            src="/jarvis-avatar.jpg"
            alt="JARVIS"
            style={{
              width: '100%',
              height: '100%',
              borderRadius: '50%',
              objectFit: 'cover',
              display: 'block'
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
            stopListening();
            setIsOpen(false);
            navigate('/profile');
          }}
          onClose={() => {
            stopListening();
            setIsOpen(false);
          }}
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

