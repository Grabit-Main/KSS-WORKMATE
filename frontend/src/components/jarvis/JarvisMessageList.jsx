import React, { useEffect, useRef } from 'react';
import { Volume2, AlertCircle, RefreshCw, Mic, X, ShieldCheck, Check, Ban } from 'lucide-react';
import { JarvisOrb } from './JarvisOrb';

const formatTime = (iso) => {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
};

/**
 * Safely render inline **bold** segments without HTML injection.
 */
const renderInlineBold = (text) => {
  if (!text) return null;
  const parts = String(text).split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} style={{ fontWeight: 700, color: '#FFFFFF' }}>
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
};

/**
 * Lightweight structured formatter for JARVIS responses:
 * supports paragraphs, bullet lists (- / *), and numbered lists (1. ).
 */
const FormattedMessageBody = ({ text }) => {
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
  const blocks = [];
  let listType = null;
  let listItems = [];

  const flushList = () => {
    if (listItems.length === 0) return;
    blocks.push({ type: listType, items: listItems });
    listType = null;
    listItems = [];
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushList();
      continue;
    }

    const bulletMatch = trimmed.match(/^[-*•]\s+(.*)$/);
    if (bulletMatch) {
      if (listType !== 'ul') {
        flushList();
        listType = 'ul';
      }
      listItems.push(bulletMatch[1]);
      continue;
    }

    const numMatch = trimmed.match(/^\d+[.)]\s+(.*)$/);
    if (numMatch) {
      if (listType !== 'ol') {
        flushList();
        listType = 'ol';
      }
      listItems.push(numMatch[1]);
      continue;
    }

    flushList();
    blocks.push({ type: 'p', text: trimmed });
  }
  flushList();

  if (blocks.length === 0) {
    return <span>{text}</span>;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
      {blocks.map((block, idx) => {
        if (block.type === 'ul') {
          return (
            <ul
              key={idx}
              style={{
                margin: 0,
                paddingLeft: '18px',
                display: 'flex',
                flexDirection: 'column',
                gap: '4px',
              }}
            >
              {block.items.map((item, i) => (
                <li key={i} style={{ lineHeight: 1.5 }}>
                  {renderInlineBold(item)}
                </li>
              ))}
            </ul>
          );
        }
        if (block.type === 'ol') {
          return (
            <ol
              key={idx}
              style={{
                margin: 0,
                paddingLeft: '20px',
                display: 'flex',
                flexDirection: 'column',
                gap: '4px',
              }}
            >
              {block.items.map((item, i) => (
                <li key={i} style={{ lineHeight: 1.5 }}>
                  {renderInlineBold(item)}
                </li>
              ))}
            </ol>
          );
        }
        return (
          <p key={idx} style={{ margin: 0, lineHeight: 1.55 }}>
            {renderInlineBold(block.text)}
          </p>
        );
      })}
    </div>
  );
};

export const JarvisMessageList = ({
  messages = [],
  isThinking = false,
  isListening = false,
  interimTranscript = '',
  chatError = null,
  micError = null,
  pendingAction = null,
  isExecutingAction = false,
  onConfirmAction,
  onCancelAction,
  onRetry,
  onRetryMic,
  onDismissMicError,
  onSpeakReply,
  userName = 'You',
  assistantState = 'idle',
  quickActions = [],
  onSelectPrompt,
  isMobile = false,
}) => {
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isThinking, isListening, interimTranscript, chatError, micError, pendingAction, isExecutingAction]);

  return (
    <div
      className="jarvis-scroll"
      style={{
        flex: 1,
        minHeight: 0,
        overflowY: 'auto',
        padding: '16px 18px',
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
      }}
    >
      {messages.length === 0 && !isThinking && !isListening && (
        <div
          style={{
            margin: 'auto 0',
            width: '100%',
            display: 'flex',
            flexDirection: 'column',
            gap: isMobile ? '18px' : '24px',
            padding: isMobile ? '8px 4px' : '8px 14px',
          }}
        >
          {/* Top-left Personalized Greeting matching Reference */}
          <div style={{ textAlign: 'left', paddingLeft: isMobile ? '4px' : '8px' }}>
            <div style={{ fontSize: isMobile ? '22px' : '28px', fontWeight: 700, lineHeight: 1.22, color: '#F8FAFC', letterSpacing: '-0.02em' }}>
              Hello, <span style={{ color: '#60A5FA' }}>{userName}!</span> <span>👋</span>
            </div>
            <div style={{ fontSize: isMobile ? '18px' : '24px', fontWeight: 600, lineHeight: 1.28, color: '#E2E8F0', marginTop: '4px', letterSpacing: '-0.015em' }}>
              How can I help you today?
            </div>
          </div>

          {/* Central Glowing AI Orb + 4 Symmetrical Floating Prompt Cards */}
          {(() => {
            const heroPrompts = quickActions.slice(0, 4);
            const leftPrompts = heroPrompts.slice(0, 2);
            const rightPrompts = heroPrompts.slice(2, 4);

            const renderBubbleCard = (act, align = 'left') => (
              <button
                key={act.label}
                type="button"
                onClick={() => onSelectPrompt?.(act.prompt)}
                style={{
                  width: '100%',
                  maxWidth: isMobile ? 'none' : '210px',
                  padding: '12px 15px',
                  borderRadius: '14px',
                  background: 'rgba(255, 255, 255, 0.05)',
                  border: '1px solid rgba(148, 163, 184, 0.16)',
                  boxShadow: '0 8px 24px rgba(0, 0, 0, 0.28)',
                  backdropFilter: 'blur(12px)',
                  color: '#E2E8F0',
                  fontSize: '12.5px',
                  fontWeight: 500,
                  lineHeight: 1.4,
                  textAlign: align,
                  cursor: 'pointer',
                  transition: 'all 0.2s ease',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.borderColor = 'rgba(56, 189, 248, 0.5)';
                  e.currentTarget.style.background = 'rgba(56, 189, 248, 0.1)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.borderColor = 'rgba(148, 163, 184, 0.16)';
                  e.currentTarget.style.background = 'rgba(255, 255, 255, 0.05)';
                }}
              >
                {act.prompt}
              </button>
            );

            if (isMobile) {
              return (
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '18px' }}>
                  <div style={{ padding: '14px', borderRadius: '50%', boxShadow: '0 0 55px rgba(37, 99, 235, 0.35)' }}>
                    <JarvisOrb state={assistantState} size={104} />
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', width: '100%' }}>
                    {heroPrompts.map((act) => renderBubbleCard(act, 'left'))}
                  </div>
                </div>
              );
            }

            return (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr auto 1fr',
                  alignItems: 'center',
                  gap: '18px',
                  padding: '6px 0',
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '18px' }}>
                  {leftPrompts.map((act) => renderBubbleCard(act, 'left'))}
                </div>

                <div
                  style={{
                    position: 'relative',
                    padding: '16px',
                    borderRadius: '50%',
                    background: 'radial-gradient(circle, rgba(37, 99, 235, 0.26) 0%, rgba(56, 189, 248, 0.06) 60%, transparent 75%)',
                    boxShadow: '0 0 60px rgba(37, 99, 235, 0.32)',
                  }}
                >
                  <JarvisOrb state={assistantState} size={136} />
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '18px' }}>
                  {rightPrompts.map((act) => renderBubbleCard(act, 'left'))}
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {messages.map((msg) => {
        const isUser = msg.role === 'user';
        return (
          <div
            key={msg.id}
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: isUser ? 'flex-end' : 'flex-start',
              gap: '4px',
            }}
          >
            <div
              style={{
                fontSize: '10.5px',
                color: '#64748B',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '0 4px',
              }}
            >
              <span style={{ fontWeight: 700, color: isUser ? '#93C5FD' : '#38BDF8' }}>
                {isUser ? userName : 'JARVIS'}
              </span>
              {msg.timestamp && <span>{formatTime(msg.timestamp)}</span>}
            </div>

            <div
              style={{
                maxWidth: '88%',
                padding: '10px 14px',
                borderRadius: isUser ? '16px 16px 4px 16px' : '16px 16px 16px 4px',
                background: isUser
                  ? 'linear-gradient(135deg, #2563EB 0%, #4F46E5 100%)'
                  : 'rgba(15, 23, 42, 0.78)',
                border: isUser
                  ? '1px solid rgba(99, 102, 241, 0.5)'
                  : '1px solid rgba(56, 189, 248, 0.22)',
                color: '#F8FAFC',
                fontSize: '13px',
                lineHeight: 1.55,
                wordBreak: 'break-word',
                boxShadow: isUser
                  ? '0 4px 14px rgba(37, 99, 235, 0.22)'
                  : '0 4px 14px rgba(0, 0, 0, 0.2)',
              }}
            >
              {isUser ? (
                <div style={{ whiteSpace: 'pre-wrap' }}>{msg.content}</div>
              ) : (
                <FormattedMessageBody text={msg.content} />
              )}

              {!isUser && onSpeakReply && (
                <div
                  style={{
                    marginTop: '8px',
                    paddingTop: '6px',
                    borderTop: '1px solid rgba(148, 163, 184, 0.14)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '8px',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => onSpeakReply(msg.content)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      background: 'rgba(56, 189, 248, 0.1)',
                      border: '1px solid rgba(56, 189, 248, 0.25)',
                      borderRadius: '8px',
                      padding: '3px 8px',
                      color: '#38BDF8',
                      fontSize: '11px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    <Volume2 size={12} /> Read Aloud
                  </button>
                </div>
              )}
            </div>
          </div>
        );
      })}

      {/* Live Voice Transcription Preview */}
      {isListening && (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '4px' }}>
          <div
            style={{
              maxWidth: '86%',
              padding: '10px 14px',
              borderRadius: '16px 16px 4px 16px',
              background: 'rgba(16, 185, 129, 0.12)',
              border: '1px dashed rgba(52, 211, 153, 0.55)',
              color: '#D1FAE5',
              fontSize: '12.5px',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <Mic size={14} style={{ color: '#34D399', flexShrink: 0 }} />
            <span>
              {interimTranscript ? interimTranscript : 'Listening... speak naturally'}
            </span>
          </div>
        </div>
      )}

      {isThinking && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '4px 2px' }}>
          <div
            style={{
              padding: '10px 14px',
              borderRadius: '16px 16px 16px 4px',
              background: 'rgba(15, 23, 42, 0.78)',
              border: '1px solid rgba(129, 140, 248, 0.3)',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              fontSize: '12.5px',
              color: '#C7D2FE',
            }}
          >
            <span style={{ display: 'inline-flex', gap: '4px' }}>
              <span className="jarvis-anim" style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#818CF8', animation: 'jarvisDot 1.1s ease-in-out infinite' }} />
              <span className="jarvis-anim" style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#818CF8', animation: 'jarvisDot 1.1s ease-in-out infinite 0.2s' }} />
              <span className="jarvis-anim" style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#818CF8', animation: 'jarvisDot 1.1s ease-in-out infinite 0.4s' }} />
            </span>
            JARVIS is analyzing your Workmate context...
          </div>
        </div>
      )}

      {micError && (
        <div
          role="alert"
          style={{
            padding: '10px 12px',
            borderRadius: '12px',
            background: 'rgba(251, 191, 36, 0.12)',
            border: '1px solid rgba(251, 191, 36, 0.35)',
            color: '#FDE68A',
            fontSize: '12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
            <Mic size={14} style={{ flexShrink: 0, color: '#FBBF24' }} />
            <span>{micError}</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
            {onRetryMic && (
              <button
                type="button"
                onClick={onRetryMic}
                style={{
                  background: 'rgba(251, 191, 36, 0.18)',
                  border: '1px solid rgba(251, 191, 36, 0.4)',
                  borderRadius: '8px',
                  padding: '4px 8px',
                  color: '#FEF3C7',
                  fontSize: '11px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Try Mic
              </button>
            )}
            {onDismissMicError && (
              <button
                type="button"
                onClick={onDismissMicError}
                aria-label="Dismiss microphone error"
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: '#FDE68A',
                  cursor: 'pointer',
                  padding: '2px',
                  display: 'flex',
                }}
              >
                <X size={13} />
              </button>
            )}
          </div>
        </div>
      )}

      {chatError && (
        <div
          role="alert"
          style={{
            padding: '10px 12px',
            borderRadius: '12px',
            background: 'rgba(248, 113, 113, 0.12)',
            border: '1px solid rgba(248, 113, 113, 0.35)',
            color: '#FCA5A5',
            fontSize: '12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <AlertCircle size={15} style={{ flexShrink: 0 }} />
            <span>{chatError}</span>
          </div>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                background: 'rgba(248, 113, 113, 0.2)',
                border: '1px solid rgba(248, 113, 113, 0.4)',
                borderRadius: '8px',
                padding: '4px 10px',
                color: '#FECACA',
                fontSize: '11px',
                fontWeight: 700,
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              <RefreshCw size={11} /> Retry
            </button>
          )}
        </div>
      )}

      {pendingAction && (
        <div
          role="region"
          aria-label="Action confirmation preview"
          style={{
            padding: '14px',
            borderRadius: '14px',
            background: 'linear-gradient(145deg, rgba(15, 23, 42, 0.92), rgba(30, 41, 59, 0.85))',
            border: '1px solid rgba(56, 189, 248, 0.45)',
            boxShadow: '0 8px 24px rgba(2, 132, 199, 0.2)',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#38BDF8', fontSize: '12.5px', fontWeight: 800 }}>
              <ShieldCheck size={16} />
              <span>Action Preview: {pendingAction.action_label}</span>
            </div>
            <span style={{ fontSize: '10.5px', color: '#94A3B8' }}>Confirmation Required</span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', padding: '8px 10px', borderRadius: '10px', background: 'rgba(6, 11, 24, 0.55)', border: '1px solid rgba(148, 163, 184, 0.14)' }}>
            {(pendingAction.preview_fields || []).map((f, idx) => (
              <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', fontSize: '12px' }}>
                <span style={{ color: '#94A3B8', fontWeight: 600 }}>{f.label}</span>
                <span style={{ color: '#F8FAFC', fontWeight: 700, textAlign: 'right' }}>{f.value}</span>
              </div>
            ))}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button
              type="button"
              disabled={isExecutingAction}
              onClick={onConfirmAction}
              style={{
                flex: 1,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                padding: '8px 12px',
                borderRadius: '10px',
                border: 'none',
                background: isExecutingAction ? 'rgba(56, 189, 248, 0.35)' : 'linear-gradient(135deg, #0284C7 0%, #10B981 100%)',
                color: '#FFFFFF',
                fontSize: '12px',
                fontWeight: 700,
                cursor: isExecutingAction ? 'not-allowed' : 'pointer',
              }}
            >
              <Check size={14} /> {isExecutingAction ? 'Executing & Verifying...' : 'Confirm & Execute'}
            </button>
            <button
              type="button"
              disabled={isExecutingAction}
              onClick={onCancelAction}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '5px',
                padding: '8px 12px',
                borderRadius: '10px',
                background: 'rgba(248, 113, 113, 0.14)',
                border: '1px solid rgba(248, 113, 113, 0.35)',
                color: '#FCA5A5',
                fontSize: '12px',
                fontWeight: 700,
                cursor: isExecutingAction ? 'not-allowed' : 'pointer',
              }}
            >
              <Ban size={13} /> Cancel
            </button>
          </div>
        </div>
      )}

      <div ref={bottomRef} />
    </div>
  );
};
