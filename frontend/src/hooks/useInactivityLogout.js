import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { jarvisStop } from '../services/jarvisVoiceService';
import {
  INACTIVITY_TIMEOUT_MS,
  WARNING_BEFORE_TIMEOUT_MS,
  recordUserActivity,
  syncExternalActivity,
  getLastActivity,
  clearSessionActivity,
  evaluateInactivity,
  broadcastSessionEvent,
  subscribeSessionEvents,
  setLogoutReason
} from '../services/sessionInactivityService';

/**
 * Custom hook for 24-hour inactivity tracking, 15-minute warning,
 * multi-tab sync, and automatic session logout.
 * 
 * @param {object} options
 * @param {number} [options.timeoutMs] - Inactivity threshold (default 24h)
 * @param {number} [options.warningBeforeMs] - Warning time before logout (default 15m)
 * @param {boolean} [options.enabled] - Whether tracking is active
 */
export const useInactivityLogout = (options = {}) => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const userId = user?.id ? String(user.id) : null;
  const timeoutMs = options.timeoutMs ?? INACTIVITY_TIMEOUT_MS;
  const warningBeforeMs = options.warningBeforeMs ?? WARNING_BEFORE_TIMEOUT_MS;
  const isTrackingEnabled = options.enabled !== false && !!userId;

  const [showWarning, setShowWarning] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState(Math.floor(warningBeforeMs / 1000));

  const isLoggingOutRef = useRef(false);
  const checkIntervalRef = useRef(null);
  const lastMousePosRef = useRef({ x: null, y: null });

  // Reset logout guard whenever an authenticated user mounts/logs in
  useEffect(() => {
    if (userId) {
      isLoggingOutRef.current = false;
    }
  }, [userId]);

  /**
   * Perform safe session logout
   */
  const handlePerformLogout = useCallback((reason = 'inactivity') => {
    if (isLoggingOutRef.current) return;
    isLoggingOutRef.current = true;

    // 1. Halt any active or queued JARVIS speech
    try {
      jarvisStop();
    } catch (err) {
      console.warn('[Inactivity] Error stopping JARVIS:', err);
    }

    // 2. Persist logout reason before state redirects
    setLogoutReason(reason);

    // 3. Clear stored activity timestamp
    if (userId) {
      clearSessionActivity(userId);
    }

    // 4. Notify other tabs to log out immediately (single authoritative broadcast)
    broadcastSessionEvent({
      type: 'SESSION_LOGOUT',
      userId,
      reason
    });

    // 5. Trigger AuthContext logout without duplicating broadcast
    try {
      logout(reason, { broadcast: false });
    } catch (err) {
      console.warn('[Inactivity] Error during auth logout:', err);
    }

    // 6. Navigate to login with reason
    setShowWarning(false);
    navigate(`/login?reason=${encodeURIComponent(reason)}`, { replace: true });
  }, [userId, logout, navigate]);

  /**
   * Reset session timer on explicit user confirmation
   */
  const handleContinueSession = useCallback(() => {
    if (!userId) return;

    // Record immediate activity
    const now = recordUserActivity(userId, { force: true });
    setShowWarning(false);
    setRemainingSeconds(Math.floor(warningBeforeMs / 1000));

    // Inform other tabs to dismiss warning as well
    broadcastSessionEvent({
      type: 'SESSION_CONTINUE',
      userId,
      timestamp: now
    });
  }, [userId, warningBeforeMs]);

  /**
   * Manual user logout action from modal
   */
  const handleLogoutNow = useCallback(() => {
    handlePerformLogout('user_choice');
  }, [handlePerformLogout]);

  /**
   * Check inactivity status and update UI/timer
   */
  const checkStatus = useCallback(() => {
    if (!isTrackingEnabled || isLoggingOutRef.current) return;

    const evaluation = evaluateInactivity(userId, timeoutMs, warningBeforeMs);

    // Case 1: Inactivity exceeded 24 hours -> Immediate Logout
    if (evaluation.isExpired) {
      handlePerformLogout('inactivity');
      return;
    }

    // Case 2: Inactivity reached 23h 45m -> Show 15-Minute Warning
    if (evaluation.isWarning) {
      setShowWarning(true);
      setRemainingSeconds(Math.max(1, Math.ceil(evaluation.remainingMs / 1000)));
      return;
    }

    // Case 3: Inactivity within normal threshold (< 23h 45m)
    if (showWarning) {
      setShowWarning(false);
    }
  }, [isTrackingEnabled, userId, timeoutMs, warningBeforeMs, showWarning, handlePerformLogout]);

  // Initial recording on mount if not yet present, and immediate check
  useEffect(() => {
    if (isTrackingEnabled && userId) {
      const existing = getLastActivity(userId);
      if (!existing) {
        recordUserActivity(userId, { force: true });
      }
      const initialCheckTimer = setTimeout(() => {
        checkStatus();
      }, 0);
      return () => clearTimeout(initialCheckTimer);
    }
  }, [isTrackingEnabled, userId, checkStatus]);

  // Event listeners for genuine user interactions
  useEffect(() => {
    if (!isTrackingEnabled) return;

    const onUserInteraction = (event) => {
      if (isLoggingOutRef.current) return;

      // Ignore synthetic/non-movement mousemove events caused by layout shifts under stationary cursor
      if (event?.type === 'mousemove') {
        const x = event.screenX ?? event.clientX;
        const y = event.screenY ?? event.clientY;
        if (lastMousePosRef.current.x === x && lastMousePosRef.current.y === y) {
          return;
        }
        lastMousePosRef.current = { x, y };
      }

      // CRITICAL: Evaluate wall-clock inactivity BEFORE recording new activity so waking from sleep
      // or returning after 23h45m / 24h cannot silently reset an already-expired/warning session.
      const evaluation = evaluateInactivity(userId, timeoutMs, warningBeforeMs);
      if (evaluation.isExpired) {
        handlePerformLogout('inactivity');
        return;
      }

      if (evaluation.isWarning || showWarning) {
        setShowWarning(true);
        setRemainingSeconds(Math.max(1, Math.ceil(evaluation.remainingMs / 1000)));
        return;
      }

      recordUserActivity(userId);
    };

    // Use capture: true so scroll events inside scrollable containers (<main>, modals) are captured
    const eventOptions = { capture: true, passive: true };
    const interactionEvents = ['mousemove', 'mousedown', 'keydown', 'click', 'scroll', 'wheel', 'touchstart', 'pointerdown'];

    interactionEvents.forEach(evt => {
      window.addEventListener(evt, onUserInteraction, eventOptions);
    });

    return () => {
      interactionEvents.forEach(evt => {
        window.removeEventListener(evt, onUserInteraction, eventOptions);
      });
    };
  }, [isTrackingEnabled, userId, timeoutMs, warningBeforeMs, showWarning, handlePerformLogout]);

  // Periodic heartbeat checker & visibility check
  useEffect(() => {
    if (!isTrackingEnabled) return;

    // Check every 5 seconds
    checkIntervalRef.current = setInterval(() => {
      checkStatus();
    }, 5000);

    // Check immediately when tab becomes visible or receives focus (e.g. waking from sleep)
    const onVisibilityOrFocusChange = () => {
      if (document.visibilityState === 'visible') {
        checkStatus();
      }
    };

    document.addEventListener('visibilitychange', onVisibilityOrFocusChange);
    window.addEventListener('focus', onVisibilityOrFocusChange);

    return () => {
      if (checkIntervalRef.current) clearInterval(checkIntervalRef.current);
      document.removeEventListener('visibilitychange', onVisibilityOrFocusChange);
      window.removeEventListener('focus', onVisibilityOrFocusChange);
    };
  }, [isTrackingEnabled, checkStatus]);

  // Accurate wall-clock countdown timer while warning is open
  useEffect(() => {
    if (!showWarning || !isTrackingEnabled) return;

    const updateCountdown = () => {
      const evaluation = evaluateInactivity(userId, timeoutMs, warningBeforeMs);
      if (evaluation.isExpired) {
        setRemainingSeconds(0);
        handlePerformLogout('inactivity');
        return true;
      }
      if (!evaluation.isWarning) {
        setShowWarning(false);
        return true;
      }
      setRemainingSeconds(Math.max(1, Math.ceil(evaluation.remainingMs / 1000)));
      return false;
    };

    updateCountdown();
    const countdownInterval = setInterval(() => {
      if (updateCountdown()) {
        clearInterval(countdownInterval);
      }
    }, 1000);

    return () => clearInterval(countdownInterval);
  }, [showWarning, isTrackingEnabled, userId, timeoutMs, warningBeforeMs, handlePerformLogout]);

  // Cross-tab synchronization listener
  useEffect(() => {
    if (!isTrackingEnabled) return;

    const unsubscribe = subscribeSessionEvents((msg) => {
      if (!msg) return;

      // Ensure event is for the same user if userId is provided
      if (msg.userId && msg.userId !== userId) return;

      if (msg.type === 'SESSION_LOGOUT') {
        if (!isLoggingOutRef.current) {
          isLoggingOutRef.current = true;
          try {
            jarvisStop();
          } catch {}
          const reason = msg.reason || 'inactivity';
          setLogoutReason(reason);
          setShowWarning(false);
          logout(reason, { broadcast: false });
          navigate(`/login?reason=${encodeURIComponent(reason)}`, { replace: true });
        }
      } else if (msg.type === 'SESSION_CONTINUE') {
        syncExternalActivity(userId, msg.timestamp);
        setShowWarning(false);
        setRemainingSeconds(Math.floor(warningBeforeMs / 1000));
      } else if (msg.type === 'ACTIVITY_PING') {
        syncExternalActivity(userId, msg.timestamp);
        if (showWarning) {
          const evalAfterPing = evaluateInactivity(userId, timeoutMs, warningBeforeMs);
          if (!evalAfterPing.isWarning && !evalAfterPing.isExpired) {
            setShowWarning(false);
          }
        }
      }
    });

    return () => unsubscribe();
  }, [isTrackingEnabled, userId, showWarning, timeoutMs, warningBeforeMs, logout, navigate]);

  return {
    showWarning,
    remainingSeconds,
    handleContinueSession,
    handleLogoutNow
  };
};
