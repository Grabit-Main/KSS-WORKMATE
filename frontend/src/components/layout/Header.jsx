import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useRealtime } from '../../realtime/useRealtime';
import { formatRelativeTime } from '../../utils/dateUtils';
import { Bell, LogOut, Check, User, ChevronRight, X, Menu } from 'lucide-react';
import { getNotifications, markRead, markAllRead } from '../../api/notifications';

const getNotificationDestination = (n) => {
  if (!n) return { url: null, label: null };
  const eventType = String(n.event_type || '').toLowerCase();
  const title = String(n.title || '').toLowerCase();
  const refId = n.ref_id || n.task_id;

  // 1. Direct Messages -> Collaboration DM with sender
  if (eventType === 'chat.direct' || title.startsWith('message from ')) {
    return {
      url: refId ? `/collaboration?user=${encodeURIComponent(refId)}` : '/collaboration',
      label: 'Open message →',
    };
  }

  // 2. Task Chat Messages -> Tasks page opening that exact task
  if (eventType === 'chat.message' || title.startsWith('chat:')) {
    return {
      url: refId ? `/tasks?taskId=${encodeURIComponent(refId)}` : '/tasks',
      label: 'Open task chat →',
    };
  }

  // 3. KPI Performance Evaluations -> KPI / Performance dashboard
  if (eventType.startsWith('kpi.') || title.includes('kpi')) {
    return {
      url: '/kpi',
      label: 'View performance →',
    };
  }

  // 4. Performance Feedback / Reviews -> Feedback dashboard
  if (eventType.startsWith('review.') || eventType.startsWith('feedback.') || title.includes('feedback')) {
    return {
      url: '/feedback',
      label: 'View feedback →',
    };
  }

  // 5. Team Assignments -> Team dashboard
  if (eventType.startsWith('team.') || title.includes('team lead') || title.includes('added to team')) {
    return {
      url: '/teams',
      label: 'View team →',
    };
  }

  // 6. Deleted Task -> Tasks list
  if (eventType === 'task.deleted') {
    return {
      url: '/tasks',
      label: 'Open tasks →',
    };
  }

  // 7. Project Updates -> Projects dashboard
  if (eventType.startsWith('project.')) {
    return {
      url: '/projects',
      label: 'View projects →',
    };
  }

  // 8. Task Notifications -> Exact Task Details
  if (eventType.startsWith('task.') || refId) {
    return {
      url: refId ? `/tasks?taskId=${encodeURIComponent(refId)}` : '/tasks',
      label: 'Open task →',
    };
  }

  return { url: null, label: null };
};

export const Header = ({ title, onToggleSidebar }) => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [notifications, setNotifications] = useState([]);
  const [showMenu, setShowMenu] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [liveToast, setLiveToast] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  const menuRef = useRef(null);
  const profileRef = useRef(null);
  const profileTimeoutRef = useRef(null);

  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const currentIst = React.useMemo(() => {
    const d = new Date(now);
    const tz = 'Asia/Kolkata';
    const timeStr = d.toLocaleTimeString('en-IN', {
      timeZone: tz,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    });
    const bits = timeStr.split(' ');
    const dateText = d.toLocaleDateString('en-IN', {
      timeZone: tz,
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
    return {
      clock: bits[0] || timeStr,
      ampm: (bits[1] || '').toUpperCase(),
      dateText,
    };
  }, [now]);

  const loadNotifications = useCallback(async () => {
    if (!user?.id) {
      setNotifications([]);
      return;
    }
    try {
      const data = await getNotifications();
      const list = Array.isArray(data)
        ? data.filter(n => !n.user_id || String(n.user_id) === String(user.id))
        : [];
      setNotifications(list);
    } catch (err) {
      console.error(err);
    }
  }, [user?.id]);

  useEffect(() => {
    setLiveToast(null);
    loadNotifications();
  }, [loadNotifications]);

  const handleLiveNotification = useCallback((payload) => {
    if (!user?.id) return;
    // Strictly ignore notifications targeted to another user
    if (payload?.user_id && String(payload.user_id) !== String(user.id)) {
      return;
    }
    loadNotifications();
    if (payload && (payload.title || payload.message)) {
      const dest = getNotificationDestination(payload);
      setLiveToast({
        id: payload.id || Date.now(),
        title: payload.title || 'New Notification',
        message: payload.message || payload.content || 'You have a new update.',
        url: dest.url,
        actionLabel: dest.label || 'Open',
      });
    }
  }, [user?.id, loadNotifications]);

  const handleTaskCreated = useCallback((payload) => {
    if (!user?.id || !payload) return;
    // Only notify the exact assignee (not other team members on shared room broadcasts)
    if (String(payload.assigned_to) === String(user.id) && String(payload.assigned_by) !== String(user.id)) {
      loadNotifications();
      const taskId = payload.id || payload.task_id;
      setLiveToast({
        id: Date.now(),
        title: '🎯 Task Assigned to You',
        message: payload.title ? `"${payload.title}"` : 'A new task has been assigned to you.',
        url: taskId ? `/tasks?taskId=${encodeURIComponent(taskId)}` : '/tasks',
        actionLabel: 'Open task',
      });
    }
  }, [user?.id, loadNotifications]);

  useRealtime('notification.new', handleLiveNotification);
  useRealtime('task.created', handleTaskCreated);

  // Auto-dismiss live toast after 7 seconds
  useEffect(() => {
    if (!liveToast) return;
    const timer = setTimeout(() => {
      setLiveToast(null);
    }, 7000);
    return () => clearTimeout(timer);
  }, [liveToast]);

  const handleNotificationClick = async (n) => {
    if (!n.is_read) {
      try {
        await markRead(n.id);
        loadNotifications();
      } catch (err) {}
    }
    setShowMenu(false);
    const dest = getNotificationDestination(n);
    if (dest.url) {
      navigate(dest.url);
    }
  };

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setShowMenu(false);
      }
      if (profileRef.current && !profileRef.current.contains(event.target)) {
        setShowProfileMenu(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleMarkRead = async (id) => {
    setNotifications(prev => prev.map(n => n.id === id ? { ...n, is_read: true } : n));
    try {
      await markRead(id);
    } catch (err) {
      loadNotifications();
    }
  };

  const handleMarkAllRead = async () => {
    setNotifications(prev => prev.map(n => ({ ...n, is_read: true })));
    try {
      await markAllRead();
    } catch (err) {
      loadNotifications();
    }
  };

  const unreadCount = notifications.filter(n => !n.is_read).length;

  return (
    <header style={{
      height: '72px',
      flexShrink: 0,
      background: 'var(--surface-glass)',
      backdropFilter: 'blur(24px) saturate(180%)',
      WebkitBackdropFilter: 'blur(24px) saturate(180%)',
      borderBottom: '1px solid var(--border)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      padding: '0 32px',
      position: 'relative',
      zIndex: 50,
      userSelect: 'none'
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
        {onToggleSidebar && (
          <button
            type="button"
            className="mobile-nav-toggle"
            onClick={onToggleSidebar}
            aria-label="Toggle Navigation Menu"
          >
            <Menu size={22} />
          </button>
        )}
        <h1 className="font-bold text-xl" style={{ letterSpacing: '-0.02em', color: 'var(--text-primary)', margin: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {title || 'Dashboard'}
        </h1>
      </div>
      
      <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexShrink: 0 }}>
        {/* Live IST Clock & Date */}
        <div
          className="header-clock-pill"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '14px',
            padding: '6px 14px 6px 12px',
            borderRadius: '14px',
            background: 'var(--bg, #f8fafc)',
            border: '1px solid var(--border, #e2e8f0)',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '1px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span
                className="header-live-pulse"
                style={{
                  width: '7px',
                  height: '7px',
                  borderRadius: '50%',
                  background: '#16a34a',
                }}
              />
              <span style={{ fontSize: '10px', fontWeight: 600, letterSpacing: '0.08em', color: '#15803d', lineHeight: 1.1 }}>
                LIVE · IST
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: '5px' }}>
              <span
                style={{
                  fontSize: '18px',
                  fontWeight: 700,
                  color: 'var(--text-primary, #0f172a)',
                  fontVariantNumeric: 'tabular-nums',
                  letterSpacing: '-0.01em',
                  lineHeight: 1.2,
                }}
              >
                {currentIst.clock}
              </span>
              <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary, #475569)' }}>
                {currentIst.ampm}
              </span>
            </div>
          </div>

          <div
            className="header-date-col"
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '1px',
              paddingLeft: '14px',
              borderLeft: '1px solid var(--border, #e2e8f0)',
            }}
          >
            <span style={{ fontSize: '10px', fontWeight: 600, letterSpacing: '0.08em', color: 'var(--text-secondary, #64748b)', lineHeight: 1.1 }}>
              TODAY
            </span>
            <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary, #0f172a)', lineHeight: 1.25, whiteSpace: 'nowrap' }}>
              {currentIst.dateText}
            </span>
          </div>
        </div>

        {/* Projects Hub External Redirect Icon */}
        <a
          className="header-proj-btn"
          href="https://kss-projects.vercel.app/"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Open Projects Hub: completed projects, documents and live links"
        >
          <svg
            width="21"
            height="21"
            viewBox="0 0 24 24"
            fill="none"
            stroke="#ffffff"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />
            <path d="m9 13 2 2 4-4" />
          </svg>
          <span
            style={{
              position: 'absolute',
              top: '-5px',
              right: '-5px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '17px',
              height: '17px',
              borderRadius: '50%',
              background: '#ffffff',
              color: '#4f46e5',
              border: '1px solid #c7d2fe',
            }}
          >
            <svg
              width="10"
              height="10"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#4f46e5"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M7 7h10v10" />
              <path d="M7 17 17 7" />
            </svg>
          </span>
          <span className="header-proj-tip">
            <strong style={{ display: 'block', fontSize: '13px', marginBottom: '2px' }}>Projects Hub</strong>
            Completed projects with documents and live links
          </span>
        </a>

        <div ref={menuRef} style={{ position: 'relative' }}>
          <button
            type="button"
            className="header-bell-btn"
            onClick={() => setShowMenu(!showMenu)}
            style={{
              background: showMenu ? '#f1f5f9' : '#ffffff',
              borderColor: showMenu ? '#c7d2fe' : '#e2e8f0',
              color: showMenu ? '#4f46e5' : '#334155',
            }}
            aria-label="Notifications"
          >
            <Bell size={20} strokeWidth={2} />
            {unreadCount > 0 && (
              <span style={{
                position: 'absolute',
                top: '9px',
                right: '10px',
                width: '9px',
                height: '9px',
                background: '#4f46e5',
                borderRadius: '50%',
                border: '2px solid #ffffff'
              }} />
            )}
          </button>

          {showMenu && (
            <div className="card modal-animate" style={{
              position: 'absolute',
              top: 'calc(100% + 10px)',
              right: 0,
              width: 'min(340px, calc(100vw - 32px))',
              padding: 0,
              overflow: 'hidden',
              borderRadius: 'var(--radius-lg)',
              boxShadow: 'var(--shadow-float)',
              border: '1px solid var(--border)',
              zIndex: 100,
              background: 'var(--surface)'
            }}>
              <div style={{
                padding: '16px 20px',
                borderBottom: '1px solid var(--border)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                background: 'var(--subtle-glass)'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <h3 className="font-bold text-sm">Notifications</h3>
                  {unreadCount > 0 && (
                    <span style={{
                      fontSize: '11px',
                      background: 'var(--brand-100)',
                      color: 'var(--brand-700)',
                      padding: '1px 8px',
                      borderRadius: 'var(--radius-full)',
                      fontWeight: 600
                    }}>
                      {unreadCount} new
                    </span>
                  )}
                </div>
                {unreadCount > 0 && (
                  <button
                    onClick={handleMarkAllRead}
                    className="text-xs font-semibold text-brand-600"
                    style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--brand-600)' }}
                  >
                    Mark all read
                  </button>
                )}
              </div>
              <div style={{ maxHeight: '340px', overflowY: 'auto' }}>
                {notifications.length === 0 ? (
                  <div style={{ padding: '36px 20px', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '13px' }}>
                    <Bell size={24} strokeWidth={1.5} style={{ margin: '0 auto 8px', display: 'block', color: 'var(--text-tertiary)' }} />
                    No notifications yet
                  </div>
                ) : (
                  notifications.map(n => {
                    const dest = getNotificationDestination(n);
                    const hasDestination = Boolean(dest.url);
                    return (
                      <div
                        key={n.id}
                        onClick={() => handleNotificationClick(n)}
                        style={{ 
                          padding: '14px 18px',
                          borderBottom: '1px solid var(--border)',
                          background: n.is_read ? 'transparent' : 'var(--brand-50)',
                          display: 'flex',
                          gap: '12px',
                          alignItems: 'flex-start',
                          transition: 'background var(--transition-fast)',
                          cursor: hasDestination ? 'pointer' : 'default'
                        }}
                        onMouseEnter={(e) => {
                          if (hasDestination) e.currentTarget.style.background = n.is_read ? 'var(--subtle)' : 'var(--brand-100)';
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.background = n.is_read ? 'transparent' : 'var(--brand-50)';
                        }}
                      >
                        <div style={{ flex: 1 }}>
                          <div className="font-semibold text-sm mb-1" style={{ color: 'var(--text-primary)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                            <span>{n.title}</span>
                            {hasDestination && <ChevronRight size={14} color="var(--text-tertiary)" />}
                          </div>
                          <div className="text-xs text-secondary" style={{ lineHeight: 1.4 }}>{n.message || n.content}</div>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '4px' }}>
                            {hasDestination ? (
                              <span style={{ fontSize: '11px', color: 'var(--brand-600)', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                                {dest.label}
                              </span>
                            ) : <span />}
                            <span style={{ fontSize: '10px', color: 'var(--text-tertiary)' }}>
                              {n.created_at ? formatRelativeTime(n.created_at) : 'Just now'}
                            </span>
                          </div>
                        </div>
                        {!n.is_read && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleMarkRead(n.id);
                            }}
                            style={{
                              background: 'var(--surface)',
                              border: '1px solid var(--border)',
                              color: 'var(--brand-600)',
                              cursor: 'pointer',
                              padding: '4px',
                              borderRadius: 'var(--radius-xs)',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              boxShadow: 'var(--shadow-subtle)',
                              flexShrink: 0
                            }}
                            title="Mark as read"
                          >
                            <Check size={13} />
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>
        
        {/* Profile Circle Icon & Interactive Dropdown Menu */}
        {user && (
          <div
            ref={profileRef}
            style={{ position: 'relative' }}
            onMouseEnter={() => {
              if (profileTimeoutRef.current) clearTimeout(profileTimeoutRef.current);
              setShowProfileMenu(true);
            }}
            onMouseLeave={() => {
              profileTimeoutRef.current = setTimeout(() => {
                setShowProfileMenu(false);
              }, 250);
            }}
          >
            {/* Circle Trigger Button */}
            <button
              onClick={() => setShowProfileMenu(prev => !prev)}
              aria-label="User Profile"
              title={`${user.first_name} ${user.last_name} (${user.role})`}
              style={{
                width: '40px',
                height: '40px',
                borderRadius: 'var(--radius-full)',
                padding: 0,
                border: showProfileMenu ? '2px solid var(--brand-500)' : '2px solid transparent',
                background: 'transparent',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                position: 'relative',
                transition: 'all var(--transition-fast)',
                boxShadow: showProfileMenu ? '0 0 0 3px rgba(99, 102, 241, 0.2)' : 'none',
              }}
              onMouseEnter={(e) => {
                if (!showProfileMenu) e.currentTarget.style.transform = 'scale(1.04)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.transform = 'scale(1)';
              }}
            >
              {user.avatar_url ? (
                <img
                  src={user.avatar_url}
                  alt={`${user.first_name} ${user.last_name}`}
                  style={{
                    width: '100%',
                    height: '100%',
                    borderRadius: 'var(--radius-full)',
                    objectFit: 'cover',
                  }}
                />
              ) : (
                <div
                  style={{
                    width: '100%',
                    height: '100%',
                    borderRadius: 'var(--radius-full)',
                    background: 'var(--brand-gradient)',
                    color: 'white',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: 700,
                    fontSize: '13px',
                    letterSpacing: '0.02em',
                    boxShadow: '0 2px 8px rgba(99, 102, 241, 0.25)',
                  }}
                >
                  {user.first_name?.[0]}{user.last_name?.[0]}
                </div>
              )}

              {/* Online status indicator badge */}
              <span
                style={{
                  position: 'absolute',
                  bottom: '1px',
                  right: '1px',
                  width: '10px',
                  height: '10px',
                  borderRadius: 'var(--radius-full)',
                  background: 'var(--status-completed)',
                  border: '2px solid var(--surface)',
                }}
              />
            </button>

            {/* Dropdown Menu Box */}
            {showProfileMenu && (
              <div
                className="card modal-animate"
                style={{
                  position: 'absolute',
                  top: 'calc(100% + 10px)',
                  right: 0,
                  width: 'min(300px, calc(100vw - 32px))',
                  padding: '12px',
                  borderRadius: 'var(--radius-lg)',
                  boxShadow: 'var(--shadow-float)',
                  border: '1px solid var(--border)',
                  zIndex: 100,
                  background: 'var(--surface)',
                }}
                onMouseEnter={() => {
                  if (profileTimeoutRef.current) clearTimeout(profileTimeoutRef.current);
                }}
                onMouseLeave={() => {
                  profileTimeoutRef.current = setTimeout(() => {
                    setShowProfileMenu(false);
                  }, 250);
                }}
              >
                {/* Clickable Identity Section: (full name, role, designation) */}
                <div
                  onClick={() => {
                    setShowProfileMenu(false);
                    navigate('/profile');
                  }}
                  title="Click to edit profile, photo & change password"
                  style={{
                    padding: '12px',
                    borderRadius: 'var(--radius-md)',
                    background: 'var(--subtle-glass)',
                    border: '1px solid var(--border)',
                    cursor: 'pointer',
                    transition: 'all var(--transition-fast)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = 'var(--selected)';
                    e.currentTarget.style.borderColor = 'var(--brand-200)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = 'var(--subtle-glass)';
                    e.currentTarget.style.borderColor = 'var(--border)';
                  }}
                >
                  <div
                    style={{
                      width: '44px',
                      height: '44px',
                      borderRadius: 'var(--radius-full)',
                      background: 'var(--brand-gradient)',
                      color: 'white',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontWeight: 700,
                      fontSize: '15px',
                      flexShrink: 0,
                      overflow: 'hidden',
                      boxShadow: '0 2px 8px rgba(99, 102, 241, 0.25)',
                    }}
                  >
                    {user.avatar_url ? (
                      <img
                        src={user.avatar_url}
                        alt=""
                        style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                      />
                    ) : (
                      `${user.first_name?.[0] || ''}${user.last_name?.[0] || ''}`
                    )}
                  </div>

                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <span
                        className="font-bold text-sm text-truncate"
                        style={{ color: 'var(--text-primary)', letterSpacing: '-0.01em' }}
                      >
                        {user.first_name} {user.last_name}
                      </span>
                      <ChevronRight size={14} style={{ color: 'var(--text-tertiary)' }} />
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '3px' }}>
                      <span
                        style={{
                          fontSize: '10px',
                          fontWeight: 700,
                          padding: '1px 7px',
                          borderRadius: 'var(--radius-full)',
                          background: 'var(--brand-100)',
                          color: 'var(--brand-700)',
                          letterSpacing: '0.02em',
                        }}
                      >
                        {user.role}
                      </span>
                    </div>

                    <div
                      style={{
                        fontSize: '11px',
                        color: 'var(--text-secondary)',
                        marginTop: '3px',
                      }}
                      className="text-truncate"
                    >
                      {user.department || 'Workmate Member'}
                    </div>
                  </div>
                </div>

                {/* Subtext info */}
                <div style={{ padding: '6px 4px 4px 4px' }}>
                  <p style={{ fontSize: '11px', color: 'var(--text-tertiary)', textAlign: 'center' }}>
                    Click above to edit profile & change password
                  </p>
                </div>

                <hr style={{ border: 'none', borderTop: '1px solid var(--border)', margin: '6px 0' }} />

                {/* Dropdown Options */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                  <button
                    onClick={() => {
                      setShowProfileMenu(false);
                      logout();
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      width: '100%',
                      padding: '9px 12px',
                      borderRadius: 'var(--radius-sm)',
                      border: 'none',
                      background: 'transparent',
                      color: 'var(--status-blocked)',
                      fontSize: '13px',
                      fontWeight: 600,
                      cursor: 'pointer',
                      textAlign: 'left',
                      transition: 'all var(--transition-fast)',
                    }}
                    onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--status-blocked-bg)')}
                    onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                  >
                    <LogOut size={15} />
                    <span>Sign Out</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Real-time Floating Notification Toast */}
      {liveToast && (
        <div
          onClick={() => {
            if (liveToast.url) {
              navigate(liveToast.url);
            }
            setLiveToast(null);
          }}
          className="modal-animate"
          style={{
            position: 'fixed',
            top: '84px',
            right: '24px',
            zIndex: 99999,
            width: '360px',
            maxWidth: 'calc(100vw - 48px)',
            background: 'var(--surface)',
            border: '1.5px solid var(--brand-500)',
            borderRadius: 'var(--radius-lg)',
            boxShadow: '0 16px 40px rgba(0, 0, 0, 0.22)',
            padding: '16px 18px',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
            cursor: liveToast.url ? 'pointer' : 'default',
            animation: 'slideInRight 0.3s cubic-bezier(0.16, 1, 0.3, 1)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{
                width: '9px',
                height: '9px',
                borderRadius: 'var(--radius-full)',
                background: 'var(--brand-500)',
                boxShadow: '0 0 8px var(--brand-500)'
              }} />
              <strong style={{ fontSize: '13px', color: 'var(--text-primary)' }}>
                {liveToast.title}
              </strong>
            </div>
            <button
              onClick={(e) => {
                e.stopPropagation();
                setLiveToast(null);
              }}
              style={{
                background: 'transparent',
                border: 'none',
                cursor: 'pointer',
                color: 'var(--text-tertiary)',
                padding: '3px',
                borderRadius: 'var(--radius-full)',
                display: 'flex',
                alignItems: 'center'
              }}
            >
              <X size={15} />
            </button>
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
            {liveToast.message}
          </div>
          {liveToast.url && (
            <div style={{
              fontSize: '11px',
              fontWeight: 700,
              color: 'var(--brand-600)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              marginTop: '4px'
            }}>
              <span>Click to {(liveToast.actionLabel || 'open').replace(/\s*→$/, '').toLowerCase()}</span>
              <ChevronRight size={13} />
            </div>
          )}
        </div>
      )}
    </header>
  );
};
