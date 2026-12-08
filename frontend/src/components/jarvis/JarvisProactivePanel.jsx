import React from 'react';
import {
  Bell, RefreshCw, Sparkles, Clock, AlertTriangle, CheckCircle2,
  MessageSquare, EyeOff, Volume2, Users, FolderKanban, Check
} from 'lucide-react';

export const JarvisProactivePanel = ({
  proactiveData,
  isLoading = false,
  onRefresh,
  onAskAboutAlert,
  onMarkRead,
  onDismissAlert,
  onSnoozeAlert,
  onSpeakText,
}) => {
  const briefing = proactiveData?.briefing;
  const alerts = proactiveData?.alerts || [];
  const recommendations = proactiveData?.recommendations || [];
  const teamInsights = proactiveData?.team_insights;
  const projectInsights = proactiveData?.project_insights || [];

  const speakBriefing = () => {
    if (!briefing || !onSpeakText) return;
    const c = briefing.counts;
    const text = `${briefing.greeting} You have ${c.total} total tasks: ${c.completed} completed, ${c.in_progress} in progress, ${c.pending} pending, and ${c.overdue} overdue. ${briefing.team_briefing || ''}`;
    onSpeakText(text);
  };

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
        gap: '14px',
      }}
    >
      {/* Top Bar */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
        <div style={{ fontSize: '13px', fontWeight: 800, color: '#E2E8F0', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Sparkles size={15} style={{ color: '#38BDF8' }} />
          <span>Proactive Briefing &amp; Insights</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          {briefing && onSpeakText && (
            <button
              type="button"
              onClick={speakBriefing}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '5px 10px',
                borderRadius: '8px',
                background: 'rgba(56, 189, 248, 0.12)',
                border: '1px solid rgba(56, 189, 248, 0.3)',
                color: '#38BDF8',
                fontSize: '11px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <Volume2 size={12} /> Speak Briefing
            </button>
          )}
          <button
            type="button"
            onClick={() => onRefresh?.(false)}
            disabled={isLoading}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '5px 10px',
              borderRadius: '8px',
              background: 'rgba(148, 163, 184, 0.12)',
              border: '1px solid rgba(148, 163, 184, 0.25)',
              color: '#CBD5E1',
              fontSize: '11px',
              fontWeight: 600,
              cursor: isLoading ? 'not-allowed' : 'pointer',
            }}
          >
            <RefreshCw size={12} /> {isLoading ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>
      </div>

      {!proactiveData && !isLoading && (
        <div style={{ padding: '24px', textAlign: 'center', color: '#94A3B8', fontSize: '12.5px' }}>
          Click Refresh to run JARVIS proactive analysis on your authorized Workmate data.
        </div>
      )}

      {proactiveData?.status === 'degraded' && (
        <div style={{ padding: '10px 12px', borderRadius: '10px', background: 'rgba(248, 113, 113, 0.12)', border: '1px solid rgba(248, 113, 113, 0.35)', color: '#FCA5A5', fontSize: '12px' }}>
          Unable to load proactive insights: {proactiveData.error}
        </div>
      )}

      {/* Daily Briefing Card */}
      {briefing && (
        <div
          style={{
            padding: '14px',
            borderRadius: '14px',
            background: 'rgba(15, 23, 42, 0.78)',
            border: '1px solid rgba(56, 189, 248, 0.25)',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
            <div>
              <div style={{ fontSize: '13px', fontWeight: 700, color: '#F8FAFC' }}>{briefing.greeting}</div>
              {briefing.role_focus && (
                <div style={{ fontSize: '11px', color: '#38BDF8', fontWeight: 600, marginTop: '2px' }}>{briefing.role_focus}</div>
              )}
            </div>
            <span style={{ fontSize: '10.5px', color: '#64748B' }}>{briefing.date_range}</span>
          </div>

          {briefing.portfolio_summary && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: '8px', padding: '8px', borderRadius: '10px', background: 'rgba(56, 189, 248, 0.08)', border: '1px solid rgba(56, 189, 248, 0.2)' }}>
              <div>
                <div style={{ fontSize: '14px', fontWeight: 800, color: '#38BDF8' }}>{briefing.portfolio_summary.active_projects}</div>
                <div style={{ fontSize: '10px', color: '#94A3B8' }}>Active Projects</div>
              </div>
              <div>
                <div style={{ fontSize: '14px', fontWeight: 800, color: '#F87171' }}>{briefing.portfolio_summary.delayed_projects}</div>
                <div style={{ fontSize: '10px', color: '#94A3B8' }}>Delayed Projects</div>
              </div>
              <div>
                <div style={{ fontSize: '14px', fontWeight: 800, color: '#E2E8F0' }}>{briefing.portfolio_summary.organization_active_tasks}</div>
                <div style={{ fontSize: '10px', color: '#94A3B8' }}>Active Tasks (Scope)</div>
              </div>
              <div>
                <div style={{ fontSize: '14px', fontWeight: 800, color: '#FBBF24' }}>{briefing.portfolio_summary.organization_overdue_tasks}</div>
                <div style={{ fontSize: '10px', color: '#94A3B8' }}>Overdue (Scope)</div>
              </div>
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(92px, 1fr))', gap: '8px' }}>
            {[
              { label: 'Total', val: briefing.counts.total, color: '#E2E8F0' },
              { label: 'Completed', val: briefing.counts.completed, color: '#34D399' },
              { label: 'In Progress', val: briefing.counts.in_progress, color: '#38BDF8' },
              { label: 'Pending', val: briefing.counts.pending, color: '#FBBF24' },
              { label: 'Overdue', val: briefing.counts.overdue, color: '#F87171' },
              { label: 'Next 3 Days', val: briefing.counts.upcoming_3_days, color: '#A5B4FC' },
            ].map((s) => (
              <div
                key={s.label}
                style={{
                  padding: '8px 10px',
                  borderRadius: '10px',
                  background: 'rgba(6, 11, 24, 0.55)',
                  border: '1px solid rgba(148, 163, 184, 0.12)',
                }}
              >
                <div style={{ fontSize: '16px', fontWeight: 800, color: s.color }}>{s.val}</div>
                <div style={{ fontSize: '10.5px', color: '#94A3B8', fontWeight: 600 }}>{s.label}</div>
              </div>
            ))}
          </div>

          {briefing.top_priorities?.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <div style={{ fontSize: '11px', fontWeight: 700, color: '#94A3B8', textTransform: 'uppercase' }}>
                Today&apos;s Priorities
              </div>
              {briefing.top_priorities.map((t, i) => (
                <div key={t.id || i} style={{ fontSize: '12px', color: '#E2E8F0', display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                  <span>{i + 1}. {t.title}</span>
                  <span style={{ color: '#38BDF8', fontSize: '11px', fontWeight: 700 }}>{String(t.priority || 'normal').toUpperCase()}</span>
                </div>
              ))}
            </div>
          )}

          {briefing.team_briefing && (
            <div style={{ padding: '8px 10px', borderRadius: '10px', background: 'rgba(99, 102, 241, 0.12)', border: '1px solid rgba(129, 140, 248, 0.3)', fontSize: '12px', color: '#C7D2FE', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Users size={14} style={{ flexShrink: 0 }} />
              <span>{briefing.team_briefing}</span>
            </div>
          )}
        </div>
      )}

      {/* Alerts */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <div style={{ fontSize: '11px', fontWeight: 700, color: '#94A3B8', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '6px' }}>
          <Bell size={12} /> Active Alerts ({alerts.length})
        </div>

        {alerts.length === 0 && proactiveData && (
          <div style={{ padding: '12px', borderRadius: '12px', background: 'rgba(16, 185, 129, 0.08)', border: '1px solid rgba(52, 211, 153, 0.25)', color: '#A7F3D0', fontSize: '12px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <CheckCircle2 size={15} /> No active deadline or overdue alerts right now.
          </div>
        )}

        {alerts.map((al) => {
          const sevColor = al.severity === 'high' ? '#F87171' : al.severity === 'medium' ? '#FBBF24' : '#38BDF8';
          return (
            <div
              key={al.id}
              style={{
                padding: '12px',
                borderRadius: '12px',
                background: al.read ? 'rgba(15, 23, 42, 0.5)' : 'rgba(15, 23, 42, 0.85)',
                border: `1px solid ${sevColor}44`,
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#F8FAFC', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <AlertTriangle size={13} style={{ color: sevColor, flexShrink: 0 }} />
                  <span>{al.title}</span>
                </div>
                <span style={{ fontSize: '10px', fontWeight: 700, color: sevColor, textTransform: 'uppercase' }}>{al.severity}</span>
              </div>
              <div style={{ fontSize: '12px', color: '#CBD5E1', lineHeight: 1.45 }}>{al.message}</div>
              {al.reason && (
                <div style={{ fontSize: '11px', color: '#64748B' }}>Reason: {al.reason}</div>
              )}
              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px', marginTop: '4px' }}>
                <button
                  type="button"
                  onClick={() => onAskAboutAlert?.(al)}
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: '4px',
                    padding: '4px 9px', borderRadius: '8px',
                    background: 'rgba(56, 189, 248, 0.14)', border: '1px solid rgba(56, 189, 248, 0.3)',
                    color: '#38BDF8', fontSize: '11px', fontWeight: 700, cursor: 'pointer',
                  }}
                >
                  <MessageSquare size={11} /> Ask JARVIS
                </button>
                {!al.read && (
                  <button
                    type="button"
                    onClick={() => onMarkRead?.(al.id)}
                    style={{
                      display: 'inline-flex', alignItems: 'center', gap: '4px',
                      padding: '4px 9px', borderRadius: '8px',
                      background: 'rgba(148, 163, 184, 0.12)', border: '1px solid rgba(148, 163, 184, 0.25)',
                      color: '#CBD5E1', fontSize: '11px', fontWeight: 600, cursor: 'pointer',
                    }}
                  >
                    <Check size={11} /> Mark Read
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onSnoozeAlert?.(al.id, 60)}
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: '4px',
                    padding: '4px 9px', borderRadius: '8px',
                    background: 'rgba(251, 191, 36, 0.12)', border: '1px solid rgba(251, 191, 36, 0.28)',
                    color: '#FDE68A', fontSize: '11px', fontWeight: 600, cursor: 'pointer',
                  }}
                >
                  <Clock size={11} /> Snooze 1h
                </button>
                <button
                  type="button"
                  onClick={() => onDismissAlert?.(al.id)}
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: '4px',
                    padding: '4px 9px', borderRadius: '8px',
                    background: 'rgba(248, 113, 113, 0.12)', border: '1px solid rgba(248, 113, 113, 0.28)',
                    color: '#FCA5A5', fontSize: '11px', fontWeight: 600, cursor: 'pointer',
                  }}
                >
                  <EyeOff size={11} /> Dismiss
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Recommendations */}
      {recommendations.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <div style={{ fontSize: '11px', fontWeight: 700, color: '#94A3B8', textTransform: 'uppercase' }}>
            Smart Recommendations
          </div>
          {recommendations.map((rec, i) => (
            <div key={i} style={{ padding: '10px 12px', borderRadius: '12px', background: 'rgba(30, 41, 59, 0.6)', border: '1px solid rgba(129, 140, 248, 0.25)', fontSize: '12px' }}>
              <div style={{ fontWeight: 700, color: '#C7D2FE', marginBottom: '2px' }}>{rec.title}</div>
              <div style={{ color: '#E2E8F0' }}>{rec.message}</div>
              <div style={{ color: '#64748B', fontSize: '11px', marginTop: '3px' }}>Basis: {rec.reason}</div>
            </div>
          ))}
        </div>
      )}

      {/* Team Workload Breakdown (TL/PM/CTO/CEO) */}
      {teamInsights?.workload_alerts?.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <div style={{ fontSize: '11px', fontWeight: 700, color: '#94A3B8', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Users size={12} /> Team Workload Insights
          </div>
          {teamInsights.workload_alerts.map((w, i) => (
            <div key={i} style={{ padding: '9px 12px', borderRadius: '10px', background: 'rgba(99, 102, 241, 0.12)', border: '1px solid rgba(129, 140, 248, 0.28)', fontSize: '12px', color: '#E0E7FF' }}>
              {w}
            </div>
          ))}
        </div>
      )}

      {/* Project Insights */}
      {projectInsights.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <div style={{ fontSize: '11px', fontWeight: 700, color: '#94A3B8', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <FolderKanban size={12} /> Project Risks &amp; Progress
          </div>
          {projectInsights.map((p) => (
            <div key={p.project_id} style={{ padding: '10px 12px', borderRadius: '12px', background: 'rgba(15, 23, 42, 0.7)', border: '1px solid rgba(56, 189, 248, 0.2)', fontSize: '12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, color: '#F8FAFC' }}>
                <span>{p.name}</span>
                <span style={{ color: '#38BDF8' }}>{p.progress_percent}%</span>
              </div>
              <div style={{ color: '#FCA5A5', fontSize: '11.5px', marginTop: '2px' }}>Risk: {p.risk_summary}</div>
              <div style={{ color: '#64748B', fontSize: '10.5px', marginTop: '2px' }}>{p.calculation_method}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
