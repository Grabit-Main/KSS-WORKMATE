import React, { useState, useEffect } from 'react';
import {
  Volume2, VolumeX, Pause, Play, Square, Sparkles, X,
  Settings, Clock, AlertTriangle, Target, BarChart2, MessageSquare,
  Send, PlusCircle, Trash2, Minimize2, Maximize2, Users,
  Mic, MicOff, Activity, Bell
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
  const roleUpper = (user?.role || 'TM').toUpperCase();
  const canViewTeam = ['CEO', 'CTO', 'PM', 'TL'].includes(roleUpper);
  const displayName = user?.first_name ? user.first_name.trim() : 'You';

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

  const showSideRail = !isCompact && !isMobile;

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="JARVIS 2.0 AI Workspace"
      style={{
        position: 'fixed',
        bottom: isMobile ? 0 : isCompact ? '96px' : '24px',
        right: isMobile ? 0 : '24px',
        left: isMobile ? 0 : 'auto',
        top: isMobile ? 0 : 'auto',
        width: isMobile
          ? '100vw'
          : isCompact
            ? '395px'
            : 'min(920px, calc(100vw - 32px))',
        height: isMobile
          ? '100dvh'
          : isCompact
            ? 'min(600px, calc(100vh - 116px))'
            : 'min(700px, calc(100vh - 48px))',
        display: 'flex',
        flexDirection: 'column',
        background: 'linear-gradient(165deg, #060B18 0%, #0B1328 52%, #111D38 100%)',
        border: isMobile ? 'none' : '1px solid rgba(56, 189, 248, 0.38)',
        borderRadius: isMobile ? 0 : '24px',
        boxShadow: '0 24px 64px rgba(0, 0, 0, 0.72), 0 0 42px rgba(56, 189, 248, 0.2)',
        backdropFilter: 'blur(20px)',
        zIndex: 9998,
        overflow: 'hidden',
        fontFamily: '"Plus Jakarta Sans", system-ui, sans-serif',
        color: '#F8FAFC',
        animation: 'jarvisPopup 0.25s cubic-bezier(0.16, 1, 0.3, 1)',
      }}
    >
      {/* A. Header */}
      <div
        style={{
          padding: isMobile ? '12px 14px' : '14px 18px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
          borderBottom: '1px solid rgba(56, 189, 248, 0.16)',
          background: 'rgba(6, 11, 24, 0.88)',
          backdropFilter: 'blur(12px)',
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
          {!showSideRail && <JarvisOrb state={assistantState} size={isMobile ? 42 : 44} />}
          {showSideRail && (
            <div
              style={{
                width: '32px',
                height: '32px',
                borderRadius: '10px',
                background: 'rgba(56, 189, 248, 0.14)',
                border: '1px solid rgba(56, 189, 248, 0.35)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#38BDF8',
                flexShrink: 0,
              }}
            >
              <Sparkles size={16} />
            </div>
          )}
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '14.5px', fontWeight: 800, color: '#F8FAFC', letterSpacing: '0.02em', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              JARVIS <span style={{ color: '#38BDF8', fontWeight: 700, fontSize: '11.5px' }}>2.0</span>
              {roleProfile?.role && (
                <span style={{ marginLeft: '6px', padding: '1px 6px', borderRadius: '6px', background: 'rgba(56, 189, 248, 0.14)', border: '1px solid rgba(56, 189, 248, 0.28)', color: '#7DD3FC', fontSize: '10px', fontWeight: 700 }}>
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
                gap: '6px',
                fontWeight: 600,
              }}
            >
              <span
                style={{
                  width: '6px',
                  height: '6px',
                  borderRadius: '50%',
                  background: statusMeta.color,
                  display: 'inline-block',
                  flexShrink: 0,
                }}
              />
              <span>{statusMeta.label}</span>
            </div>
          </div>
        </div>

        {/* Header Actions */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
          <button
            type="button"
            onClick={() => setActiveTab((prev) => (prev === 'insights' ? 'chat' : 'insights'))}
            title="Proactive Briefing & Insights"
            aria-label="Toggle Proactive Insights"
            style={{
              height: '32px',
              padding: '0 10px',
              borderRadius: '9px',
              background: activeTab === 'insights' ? 'rgba(56, 189, 248, 0.22)' : 'rgba(15, 23, 42, 0.7)',
              border: `1px solid ${activeTab === 'insights' ? 'rgba(56, 189, 248, 0.5)' : 'rgba(56, 189, 248, 0.25)'}`,
              color: '#E0F2FE',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              fontSize: '11.5px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <Bell size={13} style={{ color: '#38BDF8' }} />
            {!isMobile && <span>{activeTab === 'insights' ? 'Chat' : 'Insights'}</span>}
            {unreadAlertsCount > 0 && (
              <span style={{
                minWidth: '16px',
                height: '16px',
                padding: '0 4px',
                borderRadius: '999px',
                background: '#EF4444',
                color: '#FFFFFF',
                fontSize: '10px',
                fontWeight: 800,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}>
                {unreadAlertsCount}
              </span>
            )}
          </button>
          {(isSpeaking || isPaused) && (
            <>
              <button
                type="button"
                onClick={isSpeaking ? onPause : onResume}
                title={isSpeaking ? 'Pause speech' : 'Resume speech'}
                aria-label={isSpeaking ? 'Pause speech' : 'Resume speech'}
                style={{
                  height: '32px',
                  padding: '0 8px',
                  borderRadius: '9px',
                  background: 'rgba(251, 191, 36, 0.14)',
                  border: '1px solid rgba(251, 191, 36, 0.35)',
                  color: '#FDE68A',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  fontSize: '11px',
                  fontWeight: 700,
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
                  width: '32px',
                  height: '32px',
                  borderRadius: '9px',
                  background: 'rgba(248, 113, 113, 0.14)',
                  border: '1px solid rgba(248, 113, 113, 0.35)',
                  color: '#FCA5A5',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                <Square size={12} />
              </button>
            </>
          )}

          <button
            type="button"
            onClick={onNewConversation}
            title="New Conversation"
            aria-label="New Conversation"
            style={{
              height: '32px',
              padding: isMobile ? '0 8px' : '0 10px',
              borderRadius: '9px',
              background: 'rgba(56, 189, 248, 0.1)',
              border: '1px solid rgba(56, 189, 248, 0.25)',
              color: '#BAE6FD',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              fontSize: '11.5px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <PlusCircle size={13} />
            {!isMobile && <span>New</span>}
          </button>

          {messages.length > 0 && (
            <button
              type="button"
              onClick={onClearConversation}
              title="Clear Chat"
              aria-label="Clear Chat"
              style={{
                width: '32px',
                height: '32px',
                borderRadius: '9px',
                background: 'rgba(148, 163, 184, 0.1)',
                border: '1px solid rgba(148, 163, 184, 0.2)',
                color: '#CBD5E1',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <Trash2 size={14} />
            </button>
          )}

          <button
            type="button"
            onClick={onToggleVoiceOutput || onToggleMute}
            title={voiceOutputEnabled && !isMuted ? 'Voice output ON (click to mute)' : 'Voice output OFF (click to enable)'}
            aria-label={voiceOutputEnabled && !isMuted ? 'Mute JARVIS voice' : 'Enable JARVIS voice'}
            style={{
              width: '32px',
              height: '32px',
              borderRadius: '9px',
              background: voiceOutputEnabled && !isMuted ? 'rgba(56, 189, 248, 0.12)' : 'rgba(239, 68, 68, 0.14)',
              border: `1px solid ${voiceOutputEnabled && !isMuted ? 'rgba(56, 189, 248, 0.28)' : 'rgba(239, 68, 68, 0.35)'}`,
              color: voiceOutputEnabled && !isMuted ? '#38BDF8' : '#FCA5A5',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            {voiceOutputEnabled && !isMuted ? <Volume2 size={15} /> : <VolumeX size={15} />}
          </button>

          {!isMobile && (
            <button
              type="button"
              onClick={() => setIsCompact((prev) => !prev)}
              title={isCompact ? 'Expand workspace' : 'Compact view'}
              aria-label={isCompact ? 'Expand workspace' : 'Compact view'}
              style={{
                width: '32px',
                height: '32px',
                borderRadius: '9px',
                background: 'rgba(148, 163, 184, 0.1)',
                border: '1px solid rgba(148, 163, 184, 0.2)',
                color: '#CBD5E1',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              {isCompact ? <Maximize2 size={14} /> : <Minimize2 size={14} />}
            </button>
          )}

          <button
            type="button"
            onClick={onOpenSettings}
            title="JARVIS Voice & AI Settings"
            aria-label="JARVIS Settings"
            style={{
              width: '32px',
              height: '32px',
              borderRadius: '9px',
              background: 'rgba(148, 163, 184, 0.1)',
              border: '1px solid rgba(148, 163, 184, 0.2)',
              color: '#CBD5E1',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <Settings size={14} />
          </button>

          <button
            type="button"
            onClick={onClose}
            title="Close JARVIS"
            aria-label="Close JARVIS"
            style={{
              width: '32px',
              height: '32px',
              borderRadius: '9px',
              background: 'rgba(148, 163, 184, 0.1)',
              border: '1px solid rgba(148, 163, 184, 0.2)',
              color: '#CBD5E1',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <X size={15} />
          </button>
        </div>
      </div>

      {/* Mobile/Compact Quick Actions Strip */}
      {!showSideRail && (
        <div
          className="jarvis-scroll"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            padding: '8px 14px',
            overflowX: 'auto',
            borderBottom: '1px solid rgba(56, 189, 248, 0.12)',
            background: 'rgba(8, 15, 32, 0.65)',
            flexShrink: 0,
          }}
        >
          {quickActions.map((act) => {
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
                  gap: '5px',
                  padding: '6px 10px',
                  borderRadius: '999px',
                  background: 'rgba(15, 23, 42, 0.78)',
                  border: '1px solid rgba(56, 189, 248, 0.22)',
                  color: '#E2E8F0',
                  fontSize: '11.5px',
                  fontWeight: 600,
                  whiteSpace: 'nowrap',
                  cursor: isThinking ? 'not-allowed' : 'pointer',
                  opacity: isThinking ? 0.55 : 1,
                  flexShrink: 0,
                }}
              >
                <Icon size={12} style={{ color: '#38BDF8' }} />
                {act.label}
              </button>
            );
          })}
        </div>
      )}

      {/* B. Main Workspace Body */}
      <div style={{ flex: 1, minHeight: 0, display: 'flex', overflow: 'hidden' }}>
        {/* Left AI Presence & Quick Prompts Rail */}
        {showSideRail && (
          <div
            className="jarvis-scroll"
            style={{
              width: '264px',
              flexShrink: 0,
              borderRight: '1px solid rgba(56, 189, 248, 0.15)',
              background: 'rgba(6, 11, 24, 0.52)',
              padding: '16px 14px',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
              overflowY: 'auto',
            }}
          >
            {/* Central Orb + Status */}
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: '10px', padding: '4px 0' }}>
              <JarvisOrb state={assistantState} size={82} />
              <div
                aria-live="polite"
                style={{
                  padding: '4px 10px',
                  borderRadius: '999px',
                  background: statusMeta.badgeBg,
                  border: `1px solid ${statusMeta.badgeBorder}`,
                  fontSize: '11.5px',
                  fontWeight: 700,
                  color: statusMeta.color,
                }}
              >
                {statusMeta.label}
              </div>
            </div>

            {/* Voice Captions & Playback Controls */}
            {(isSpeaking || isPaused || subtitle) && (
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: '12px',
                  background: 'rgba(15, 23, 42, 0.75)',
                  border: '1px solid rgba(56, 189, 248, 0.2)',
                  fontSize: '11.5px',
                  color: '#CBD5E1',
                  lineHeight: 1.45,
                }}
              >
                {subtitle && (
                  <div
                    style={{
                      marginBottom: isSpeaking || isPaused ? '8px' : 0,
                      display: '-webkit-box',
                      WebkitLineClamp: 3,
                      WebkitBoxOrient: 'vertical',
                      overflow: 'hidden',
                    }}
                  >
                    “{subtitle}”
                  </div>
                )}
                {(isSpeaking || isPaused) && (
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <button
                      type="button"
                      onClick={isSpeaking ? onPause : onResume}
                      style={{
                        flex: 1,
                        padding: '5px 8px',
                        borderRadius: '8px',
                        background: 'rgba(56, 189, 248, 0.16)',
                        border: '1px solid rgba(56, 189, 248, 0.35)',
                        color: '#E0F2FE',
                        fontSize: '11px',
                        fontWeight: 600,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '4px',
                      }}
                    >
                      {isSpeaking ? <><Pause size={11} /> Pause</> : <><Play size={11} /> Resume</>}
                    </button>
                    <button
                      type="button"
                      onClick={onStop}
                      style={{
                        padding: '5px 9px',
                        borderRadius: '8px',
                        background: 'rgba(248, 113, 113, 0.15)',
                        border: '1px solid rgba(248, 113, 113, 0.35)',
                        color: '#FCA5A5',
                        fontSize: '11px',
                        fontWeight: 600,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '4px',
                      }}
                    >
                      <Square size={10} /> Stop
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Quick AI Queries */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <div style={{ fontSize: '10.5px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: '#64748B', paddingLeft: '2px' }}>
                Quick Commands
              </div>
              {quickActions.map((act) => {
                const Icon = act.icon;
                return (
                  <button
                    key={act.label}
                    type="button"
                    disabled={isThinking}
                    onClick={() => onSendMessage(act.prompt)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '10px',
                      background: 'rgba(15, 23, 42, 0.65)',
                      border: '1px solid rgba(56, 189, 248, 0.16)',
                      color: '#E2E8F0',
                      fontSize: '12px',
                      fontWeight: 600,
                      textAlign: 'left',
                      cursor: isThinking ? 'not-allowed' : 'pointer',
                      opacity: isThinking ? 0.55 : 1,
                    }}
                  >
                    <Icon size={13} style={{ color: '#38BDF8', flexShrink: 0 }} />
                    <span>{act.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Right Conversation Thread & Input OR Proactive Insights */}
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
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
            />
          )}

          {/* C. Voice & Text Input Bar */}
          <form
            onSubmit={handleSubmit}
            style={{
              padding: isMobile ? '10px 12px' : '12px 16px',
              borderTop: '1px solid rgba(56, 189, 248, 0.15)',
              background: 'rgba(6, 11, 24, 0.9)',
              display: 'flex',
              alignItems: 'flex-end',
              gap: '8px',
              flexShrink: 0,
            }}
          >
            {/* Microphone Button */}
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
                width: '40px',
                height: '40px',
                borderRadius: '12px',
                border: isListening
                  ? '1px solid rgba(52, 211, 153, 0.7)'
                  : '1px solid rgba(56, 189, 248, 0.35)',
                background: isListening
                  ? 'linear-gradient(135deg, #059669 0%, #10B981 100%)'
                  : 'rgba(15, 23, 42, 0.9)',
                color: isListening ? '#FFFFFF' : isSpeechRecognitionSupported ? '#38BDF8' : '#64748B',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: isThinking ? 'not-allowed' : 'pointer',
                flexShrink: 0,
                boxShadow: isListening ? '0 0 18px rgba(16, 185, 129, 0.45)' : 'none',
              }}
            >
              {isListening ? <MicOff size={16} /> : <Mic size={16} />}
            </button>

            <textarea
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={
                isListening
                  ? 'Listening... speak now or type instead'
                  : 'Ask JARVIS about tasks, deadlines, projects, or team status...'
              }
              rows={1}
              maxLength={2000}
              disabled={isThinking}
              style={{
                flex: 1,
                minWidth: 0,
                resize: 'none',
                background: 'rgba(15, 23, 42, 0.9)',
                border: '1px solid rgba(56, 189, 248, 0.28)',
                borderRadius: '12px',
                padding: '10px 14px',
                color: '#F8FAFC',
                fontSize: '13px',
                lineHeight: 1.4,
                outline: 'none',
                fontFamily: 'inherit',
                maxHeight: '110px',
              }}
            />

            <button
              type="submit"
              disabled={!inputValue.trim() || isThinking}
              aria-label="Send message"
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '12px',
                border: 'none',
                background: !inputValue.trim() || isThinking
                  ? 'rgba(51, 65, 85, 0.6)'
                  : 'linear-gradient(135deg, #0284C7 0%, #4F46E5 100%)',
                color: !inputValue.trim() || isThinking ? '#64748B' : '#FFFFFF',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: !inputValue.trim() || isThinking ? 'not-allowed' : 'pointer',
                flexShrink: 0,
                boxShadow: !inputValue.trim() || isThinking ? 'none' : '0 4px 16px rgba(56, 189, 248, 0.35)',
              }}
            >
              <Send size={16} />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
