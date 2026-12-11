import React, { useState, useEffect } from 'react';
import {
  Volume2, VolumeX, Pause, Play, Square, Sparkles, X,
  Settings, Clock, AlertTriangle, Target, BarChart2, MessageSquare,
  Send, PlusCircle, Trash2, Minimize2, Maximize2, Users,
  Mic, MicOff, Activity, Bell, MoreHorizontal
} from 'lucide-react';
import { JarvisOrb, getOrbStatusMeta } from './JarvisOrb';
import { JarvisMessageList } from './JarvisMessageList';
import { JarvisProactivePanel } from './JarvisProactivePanel';

export const JarvisWorkspace = ({
  panelRef,
  user,
  assistantState = 'idle',
  voiceState,
  subtitle,
  isMuted,
  voiceOutputEnabled = true,
  isSpeechRecognitionSupported = false,
  isListening = false,
  interimTranscript = '',
  micError = null,
  messages,
  isThinking,
  chatError,
  pendingAction = null,
  isExecutingAction = false,
  onConfirmAction,
  onCancelAction,
  proactiveData = null,
  isLoadingInsights = false,
  roleProfile = null,
  onRefreshInsights,
  onMarkAlertRead,
  onDismissAlert,
  onSnoozeAlert,
  onAskAboutAlert,
  onSendMessage,
  onRetry,
  onClearConversation,
  onNewConversation,
  onStartListening,
  onStopListening,
  onClearMicError,
  onSpeakText,
  onPause,
  onResume,
  onStop,
  onToggleMute,
  onToggleVoiceOutput,
  onOpenSettings,
  onClose,
}) => {
  const [inputValue, setInputValue] = useState('');
  const [isCompact, setIsCompact] = useState(false);
  const [activeTab, setActiveTab] = useState('chat'); // 'chat' | 'insights'
  const unreadAlertsCount = (proactiveData?.alerts || []).filter((a) => !a.read).length;
  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const isMobile = viewportWidth <= 768;
  const isSpeaking = assistantState === 'speaking' || voiceState === 'speaking';
  const isPaused = assistantState === 'paused' || voiceState === 'paused';
  const statusMeta = getOrbStatusMeta(assistantState);
  const displayName = user?.first_name ? user.first_name.trim() : 'there';

  const iconMap = {
    message: MessageSquare,
    clock: Clock,
    alert: AlertTriangle,
    target: Target,
    bar_chart: BarChart2,
    activity: Activity,
    users: Users,
  };

  const fallbackQuickActions = [
    {
      label: 'My Tasks',
      icon: MessageSquare,
      prompt: 'Give me a concise summary of my assigned tasks.',
    },
    {
      label: 'Due Today',
      icon: Clock,
      prompt: 'What tasks are due today?',
    },
    {
      label: 'Overdue Tasks',
      icon: AlertTriangle,
      prompt: 'Which of my tasks are overdue right now?',
    },
    {
      label: "Today's Priorities",
      icon: Target,
      prompt: 'What should I focus on first today and why?',
    },
    {
      label: 'My Work Progress',
      icon: BarChart2,
      prompt: 'How is my overall work progress looking?',
    },
    {
      label: 'Recent Activities',
      icon: Activity,
      prompt: 'Show my recent activities and updates across tasks and projects.',
    },
  ];

  const quickActions = roleProfile?.quick_actions?.length
    ? roleProfile.quick_actions.map((qa) => ({
        label: qa.label,
        icon: iconMap[qa.icon] || Sparkles,
        prompt: qa.prompt,
      }))
    : fallbackQuickActions;

  const handleSubmit = (e) => {
    e.preventDefault();
    const trimmed = inputValue.trim();
    if (!trimmed || isThinking) return;
    setInputValue('');
    onSendMessage(trimmed);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit(e);
    }
  };

  const handleMicToggle = () => {
    if (isListening) {
      onStopListening?.();
    } else {
      onStartListening?.();
    }
  };

  const showHeaderOrb = messages.length > 0 || isThinking || isListening || activeTab === 'insights';
  const bottomChips = quickActions.slice(0, 3);

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="JARVIS AI Workspace"
      style={{
        position: 'fixed',
        bottom: isMobile ? 0 : isCompact ? '96px' : '24px',
        right: isMobile ? 0 : '24px',
        left: isMobile ? 0 : 'auto',
        top: isMobile ? 0 : 'auto',
        width: isMobile
          ? '100vw'
          : isCompact
            ? '400px'
            : 'min(820px, calc(100vw - 32px))',
        height: isMobile
          ? '100dvh'
          : isCompact
            ? 'min(620px, calc(100vh - 116px))'
            : 'min(690px, calc(100vh - 48px))',
        display: 'flex',
        flexDirection: 'column',
        background: 'radial-gradient(circle at 50% 42%, rgba(30, 64, 175, 0.24) 0%, rgba(7, 13, 30, 0.96) 62%, #040814 100%)',
        border: isMobile ? 'none' : '1px solid rgba(56, 189, 248, 0.28)',
        borderRadius: isMobile ? 0 : '24px',
        boxShadow: '0 24px 64px rgba(0, 0, 0, 0.78), 0 0 42px rgba(37, 99, 235, 0.22)',
        backdropFilter: 'blur(20px)',
        zIndex: 9998,
        overflow: 'hidden',
        fontFamily: '"Plus Jakarta Sans", system-ui, sans-serif',
        color: '#F8FAFC',
        animation: 'jarvisPopup 0.25s cubic-bezier(0.16, 1, 0.3, 1)',
      }}
    >
      {/* A. Minimal Header */}
      <div
        style={{
          padding: isMobile ? '12px 14px' : '12px 18px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
          borderBottom: '1px solid rgba(148, 163, 184, 0.12)',
          background: 'rgba(4, 8, 20, 0.72)',
          backdropFilter: 'blur(12px)',
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
          {showHeaderOrb ? (
            <JarvisOrb state={assistantState} size={38} />
          ) : (
            <div
              style={{
                width: '32px',
                height: '32px',
                borderRadius: '9px',
                background: 'rgba(255, 255, 255, 0.94)',
                border: '1px solid rgba(56, 189, 248, 0.4)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '3px',
                flexShrink: 0,
              }}
            >
              <img
                src="/jarvis-header-logo.png"
                alt="JARVIS"
                style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
              />
            </div>
          )}

          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '14px', fontWeight: 800, color: '#F8FAFC', letterSpacing: '0.02em', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span>JARVIS</span>
              {roleProfile?.role && (
                <span style={{ padding: '1px 6px', borderRadius: '6px', background: 'rgba(56, 189, 248, 0.14)', border: '1px solid rgba(56, 189, 248, 0.28)', color: '#7DD3FC', fontSize: '10px', fontWeight: 700 }}>
                  {roleProfile.role}
                </span>
              )}
            </div>
            <div
              aria-live="polite"
              style={{
                fontSize: '11px',
                color: statusMeta.color,
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                fontWeight: 600,
              }}
            >
              <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: statusMeta.color, display: 'inline-block', flexShrink: 0 }} />
              <span>{statusMeta.label}</span>
            </div>
          </div>
        </div>

        {/* Header Actions */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
          {(isSpeaking || isPaused) && (
            <>
              <button
                type="button"
                onClick={isSpeaking ? onPause : onResume}
                title={isSpeaking ? 'Pause speech' : 'Resume speech'}
                aria-label={isSpeaking ? 'Pause speech' : 'Resume speech'}
                style={{
                  height: '30px',
                  padding: '0 8px',
                  borderRadius: '8px',
                  background: 'rgba(251, 191, 36, 0.14)',
                  border: '1px solid rgba(251, 191, 36, 0.35)',
                  color: '#FDE68A',
                  display: 'inline-flex',
                  alignItems: 'center',
                  cursor: 'pointer',
                }}
              >
                {isSpeaking ? <Pause size={13} /> : <Play size={13} />}
              </button>
              <button
                type="button"
                onClick={onStop}
                title="Stop speech"
                aria-label="Stop speech"
                style={{
                  width: '30px',
                  height: '30px',
                  borderRadius: '8px',
                  background: 'rgba(248, 113, 113, 0.14)',
                  border: '1px solid rgba(248, 113, 113, 0.35)',
                  color: '#FCA5A5',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                <Square size={11} />
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setActiveTab((prev) => (prev === 'insights' ? 'chat' : 'insights'))}
            title="Proactive Briefing & Insights"
            aria-label="Toggle Proactive Insights"
            style={{
              height: '30px',
              padding: '0 9px',
              borderRadius: '8px',
              background: activeTab === 'insights' ? 'rgba(56, 189, 248, 0.22)' : 'rgba(255, 255, 255, 0.05)',
              border: `1px solid ${activeTab === 'insights' ? 'rgba(56, 189, 248, 0.5)' : 'rgba(148, 163, 184, 0.18)'}`,
              color: '#E0F2FE',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              fontSize: '11.5px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <Bell size={12} style={{ color: '#38BDF8' }} />
            {!isMobile && <span>{activeTab === 'insights' ? 'Chat' : 'Insights'}</span>}
            {unreadAlertsCount > 0 && (
              <span style={{
                minWidth: '15px',
                height: '15px',
                padding: '0 4px',
                borderRadius: '999px',
                background: '#EF4444',
                color: '#FFFFFF',
                fontSize: '9.5px',
                fontWeight: 800,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}>
                {unreadAlertsCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('chat');
              onNewConversation?.();
            }}
            title="New Conversation"
            aria-label="New Conversation"
            style={{
              height: '30px',
              padding: isMobile ? '0 8px' : '0 9px',
              borderRadius: '8px',
              background: 'rgba(255, 255, 255, 0.05)',
              border: '1px solid rgba(148, 163, 184, 0.18)',
              color: '#E2E8F0',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              fontSize: '11.5px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <PlusCircle size={12} />
            {!isMobile && <span>New</span>}
          </button>

          {messages.length > 0 && (
            <button
              type="button"
              onClick={onClearConversation}
              title="Clear Chat"
              aria-label="Clear Chat"
              style={{
                width: '30px',
                height: '30px',
                borderRadius: '8px',
                background: 'rgba(255, 255, 255, 0.05)',
                border: '1px solid rgba(148, 163, 184, 0.18)',
                color: '#CBD5E1',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <Trash2 size={13} />
            </button>
          )}

          <button
            type="button"
            onClick={onToggleVoiceOutput || onToggleMute}
            title={voiceOutputEnabled && !isMuted ? 'Voice output ON' : 'Voice output OFF'}
            aria-label={voiceOutputEnabled && !isMuted ? 'Mute JARVIS voice' : 'Enable JARVIS voice'}
            style={{
              width: '30px',
              height: '30px',
              borderRadius: '8px',
              background: voiceOutputEnabled && !isMuted ? 'rgba(56, 189, 248, 0.12)' : 'rgba(239, 68, 68, 0.14)',
              border: `1px solid ${voiceOutputEnabled && !isMuted ? 'rgba(56, 189, 248, 0.28)' : 'rgba(239, 68, 68, 0.35)'}`,
              color: voiceOutputEnabled && !isMuted ? '#38BDF8' : '#FCA5A5',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            {voiceOutputEnabled && !isMuted ? <Volume2 size={14} /> : <VolumeX size={14} />}
          </button>

          {!isMobile && (
            <button
              type="button"
              onClick={() => setIsCompact((prev) => !prev)}
              title={isCompact ? 'Expand workspace' : 'Compact view'}
              aria-label={isCompact ? 'Expand workspace' : 'Compact view'}
              style={{
                width: '30px',
                height: '30px',
                borderRadius: '8px',
                background: 'rgba(255, 255, 255, 0.05)',
                border: '1px solid rgba(148, 163, 184, 0.18)',
                color: '#CBD5E1',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              {isCompact ? <Maximize2 size={13} /> : <Minimize2 size={13} />}
            </button>
          )}

          <button
            type="button"
            onClick={onOpenSettings}
            title="JARVIS Voice & AI Settings"
            aria-label="JARVIS Settings"
            style={{
              width: '30px',
              height: '30px',
              borderRadius: '8px',
              background: 'rgba(255, 255, 255, 0.05)',
              border: '1px solid rgba(148, 163, 184, 0.18)',
              color: '#CBD5E1',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <Settings size={13} />
          </button>

          <button
            type="button"
            onClick={onClose}
            title="Close JARVIS"
            aria-label="Close JARVIS"
            style={{
              width: '30px',
              height: '30px',
              borderRadius: '8px',
              background: 'rgba(255, 255, 255, 0.05)',
              border: '1px solid rgba(148, 163, 184, 0.18)',
              color: '#CBD5E1',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {/* B. Main Content Area */}
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        {activeTab === 'insights' ? (
          <JarvisProactivePanel
            proactiveData={proactiveData}
            isLoading={isLoadingInsights}
            onRefresh={onRefreshInsights}
            onAskAboutAlert={(al) => {
              setActiveTab('chat');
              onAskAboutAlert?.(al);
            }}
            onMarkRead={onMarkAlertRead}
            onDismissAlert={onDismissAlert}
            onSnoozeAlert={onSnoozeAlert}
            onSpeakText={onSpeakText}
          />
        ) : (
          <JarvisMessageList
            messages={messages}
            isThinking={isThinking}
            isListening={isListening}
            interimTranscript={interimTranscript}
            chatError={chatError}
            micError={micError}
            pendingAction={pendingAction}
            isExecutingAction={isExecutingAction}
            onConfirmAction={onConfirmAction}
            onCancelAction={onCancelAction}
            onRetry={onRetry}
            onRetryMic={onStartListening}
            onDismissMicError={onClearMicError}
            onSpeakReply={onSpeakText}
            userName={displayName}
            assistantState={assistantState}
            quickActions={quickActions}
            onSelectPrompt={(prompt) => onSendMessage(prompt)}
            isMobile={isMobile}
          />
        )}

        {/* C. Reference-Matched Pill Input & Bottom Feature Chips */}
        {activeTab === 'chat' && (
          <div
            style={{
              padding: isMobile ? '10px 12px 14px' : '10px 20px 18px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
              flexShrink: 0,
              background: 'linear-gradient(180deg, rgba(4, 8, 20, 0) 0%, rgba(4, 8, 20, 0.92) 30%)',
            }}
          >
            <form
              onSubmit={handleSubmit}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
              }}
            >
              {/* Circular Microphone Button */}
              <button
                type="button"
                onClick={handleMicToggle}
                disabled={isThinking}
                title={
                  !isSpeechRecognitionSupported
                    ? 'Voice input unavailable in this browser'
                    : isListening
                      ? 'Stop voice input'
                      : 'Speak to JARVIS'
                }
                aria-label={isListening ? 'Stop voice input' : 'Start voice input'}
                aria-pressed={isListening}
                style={{
                  width: '44px',
                  height: '44px',
                  borderRadius: '50%',
                  border: isListening
                    ? '1px solid rgba(52, 211, 153, 0.7)'
                    : '1px solid rgba(148, 163, 184, 0.22)',
                  background: isListening
                    ? 'linear-gradient(135deg, #059669 0%, #10B981 100%)'
                    : 'rgba(255, 255, 255, 0.05)',
                  color: isListening ? '#FFFFFF' : isSpeechRecognitionSupported ? '#E2E8F0' : '#64748B',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: isThinking ? 'not-allowed' : 'pointer',
                  flexShrink: 0,
                  boxShadow: isListening ? '0 0 18px rgba(16, 185, 129, 0.45)' : 'none',
                }}
              >
                {isListening ? <MicOff size={17} /> : <Mic size={17} />}
              </button>

              {/* Unified Pill Input + Nested Blue Send Circle */}
              <div
                style={{
                  flex: 1,
                  minWidth: 0,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  background: 'rgba(255, 255, 255, 0.05)',
                  border: '1px solid rgba(148, 163, 184, 0.22)',
                  borderRadius: '999px',
                  padding: '4px 5px 4px 18px',
                }}
              >
                <textarea
                  value={inputValue}
                  onChange={(e) => setInputValue(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder={isListening ? 'Listening... speak now' : 'Type your message here...'}
                  rows={1}
                  maxLength={2000}
                  disabled={isThinking}
                  style={{
                    flex: 1,
                    minWidth: 0,
                    resize: 'none',
                    background: 'transparent',
                    border: 'none',
                    color: '#F8FAFC',
                    fontSize: '13.5px',
                    lineHeight: 1.4,
                    outline: 'none',
                    fontFamily: 'inherit',
                    maxHeight: '88px',
                    padding: '6px 0',
                  }}
                />

                <button
                  type="submit"
                  disabled={!inputValue.trim() || isThinking}
                  aria-label="Send message"
                  style={{
                    width: '36px',
                    height: '36px',
                    borderRadius: '50%',
                    border: 'none',
                    background: !inputValue.trim() || isThinking
                      ? 'rgba(37, 99, 235, 0.45)'
                      : 'linear-gradient(135deg, #2563EB 0%, #38BDF8 100%)',
                    color: '#FFFFFF',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: !inputValue.trim() || isThinking ? 'not-allowed' : 'pointer',
                    flexShrink: 0,
                    boxShadow: !inputValue.trim() || isThinking ? 'none' : '0 4px 14px rgba(37, 99, 235, 0.45)',
                  }}
                >
                  <Send size={15} />
                </button>
              </div>
            </form>

            {/* Bottom 4 Action Pill Chips matching Reference */}
            <div
              className="jarvis-scroll"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: isMobile ? 'flex-start' : 'center',
                gap: '10px',
                overflowX: 'auto',
                paddingBottom: '2px',
              }}
            >
              {bottomChips.map((act) => {
                const Icon = act.icon;
                return (
                  <button
                    key={act.label}
                    type="button"
                    disabled={isThinking}
                    onClick={() => onSendMessage(act.prompt)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '7px 14px',
                      borderRadius: '999px',
                      background: 'rgba(255, 255, 255, 0.05)',
                      border: '1px solid rgba(148, 163, 184, 0.16)',
                      color: '#CBD5E1',
                      fontSize: '12px',
                      fontWeight: 500,
                      whiteSpace: 'nowrap',
                      cursor: isThinking ? 'not-allowed' : 'pointer',
                      flexShrink: 0,
                    }}
                  >
                    <Icon size={13} style={{ color: '#94A3B8' }} />
                    <span>{act.label}</span>
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setActiveTab('insights')}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '7px 14px',
                  borderRadius: '999px',
                  background: 'rgba(255, 255, 255, 0.05)',
                  border: '1px solid rgba(148, 163, 184, 0.16)',
                  color: '#CBD5E1',
                  fontSize: '12px',
                  fontWeight: 500,
                  whiteSpace: 'nowrap',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                <MoreHorizontal size={13} style={{ color: '#94A3B8' }} />
                <span>More</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
