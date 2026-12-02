import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import api from '../api/axios';
import { apiCache } from '../api/cache';
import {
  recordUserActivity,
  getLastActivity,
  evaluateInactivity,
  clearSessionActivity,
  broadcastSessionEvent,
  setLogoutReason,
  consumeLogoutReason
} from '../services/sessionInactivityService';

const AuthContext = createContext(null);

const clearAuthStorage = () => {
  localStorage.removeItem('access_token');
  localStorage.removeItem('refresh_token');
  localStorage.removeItem('user');
};

const getValidatedInitialUser = () => {
  try {
    const token = localStorage.getItem('access_token');
    const savedUserRaw = localStorage.getItem('user');
    if (!token || !savedUserRaw) {
      if (savedUserRaw && !token) {
        clearAuthStorage();
      }
      return null;
    }

    const parsed = JSON.parse(savedUserRaw);
    if (!parsed || !parsed.id) {
      clearAuthStorage();
      return null;
    }

    const last = getLastActivity(parsed.id);
    if (last) {
      const evaluation = evaluateInactivity(parsed.id);
      if (evaluation.isExpired) {
        clearSessionActivity(parsed.id);
        clearAuthStorage();
        apiCache.clear();
        setLogoutReason('inactivity');
        return null;
      }
    } else {
      recordUserActivity(parsed.id, { force: true });
    }

    return parsed;
  } catch {
    clearAuthStorage();
    return null;
  }
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(() => getValidatedInitialUser());
  const [loading, setLoading] = useState(() => {
    const token = localStorage.getItem('access_token');
    const savedUser = localStorage.getItem('user');
    if (savedUser || !token) return false;
    return true;
  });

  const performLogout = useCallback((targetUserId, reason = 'manual_logout', options = {}) => {
    const { broadcast = true } = options;

    if (reason === 'inactivity') {
      setLogoutReason('inactivity');
    }

    if (targetUserId) {
      clearSessionActivity(targetUserId);
      if (broadcast) {
        broadcastSessionEvent({
          type: 'SESSION_LOGOUT',
          userId: String(targetUserId),
          reason
        });
      }
    } else {
      clearSessionActivity(null);
    }

    clearAuthStorage();

    // Strict account isolation: wipe all in-memory cache records immediately
    apiCache.clear();
    setUser(null);
  }, []);

  const logout = useCallback((reason = 'manual_logout', options = {}) => {
    performLogout(user?.id, reason, options);
  }, [performLogout, user?.id]);

  useEffect(() => {
    const checkAuth = async () => {
      const token = localStorage.getItem('access_token');
      if (token) {
        try {
          const res = await api.get('/auth/me');
          const fetchedUser = res.data;
          if (fetchedUser?.id) {
            const last = getLastActivity(fetchedUser.id);
            if (last && evaluateInactivity(fetchedUser.id).isExpired) {
              performLogout(fetchedUser.id, 'inactivity');
              setLoading(false);
              return;
            }
            if (!last) {
              recordUserActivity(fetchedUser.id, { force: true });
            }
          }
          setUser(fetchedUser);
          localStorage.setItem('user', JSON.stringify(fetchedUser));
        } catch (err) {
          apiCache.clear();
          const status = err?.response?.status;
          if (status === 401 || status === 403) {
            performLogout(null, 'session_invalid', { broadcast: false });
          }
        }
      }
      setLoading(false);
    };
    checkAuth();
  }, [performLogout]);

  const login = async (email, password) => {
    // Purge any residual cache and previous logout banners before authenticating
    apiCache.clear();
    consumeLogoutReason();

    const res = await api.post('/auth/login', { email, password });
    localStorage.setItem('access_token', res.data.access_token);
    localStorage.setItem('refresh_token', res.data.refresh_token);
    localStorage.setItem('user', JSON.stringify(res.data.user));
    if (res.data.user?.id) {
      recordUserActivity(res.data.user.id, { force: true });
    }
    setUser(res.data.user);
  };

  const updateCurrentUser = (updatedUser) => {
    if (user && updatedUser && String(user.id) !== String(updatedUser.id)) {
      apiCache.clear();
    }
    setUser(updatedUser);
    try {
      localStorage.setItem('user', JSON.stringify(updatedUser));
    } catch (e) {
      console.warn('Failed to save user to localStorage:', e);
    }
  };

  return (
    <AuthContext.Provider value={{ user, setUser, updateCurrentUser, login, logout, loading }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
