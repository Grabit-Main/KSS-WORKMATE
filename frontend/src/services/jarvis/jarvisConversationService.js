/**
 * JARVIS 2.0 Conversation Service
 * Communicates securely with the isolated JARVIS AI service using the user's Workmate JWT.
 */
import axios from 'axios';
import { getJarvisApiBaseUrl, JARVIS_REQUEST_TIMEOUT_MS } from './jarvisConfig';
import { buildContextWindow, sanitizeText } from './jarvisContextService';

const resolveAuthAndBase = () => {
  const token = localStorage.getItem('access_token');
  if (!token) {
    throw new Error('Your Workmate session has expired. Please sign in again.');
  }
  const baseUrl = getJarvisApiBaseUrl();
  if (!baseUrl) {
    throw new Error('JARVIS AI service URL (VITE_JARVIS_API_URL) is not configured for this environment.');
  }
  return { token, baseUrl };
};

export const sendJarvisChatMessage = async ({
  message,
  conversationId,
  messages = [],
  topic = null,
  languageHint = 'en',
}) => {
  const cleanMessage = sanitizeText(message);
  if (!cleanMessage) {
    throw new Error('Please enter a message for JARVIS.');
  }

  const { token, baseUrl } = resolveAuthAndBase();
  const history = buildContextWindow(messages);

  try {
    const res = await axios.post(
      `${baseUrl}/chat`,
      {
        message: cleanMessage,
        conversation_id: conversationId,
        history,
        topic,
        language_hint: languageHint,
      },
      {
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        timeout: JARVIS_REQUEST_TIMEOUT_MS,
      }
    );
    return res.data;
  } catch (err) {
    if (err.code === 'ECONNABORTED') {
      throw new Error('JARVIS took too long to respond. Please retry.');
    }
    const status = err.response?.status;
    const detail = err.response?.data?.detail;
    if (status === 401) {
      throw new Error(detail || 'Authentication failed. Please sign in again.');
    }
    if (status === 429) {
      throw new Error(detail || 'Too many requests. Please wait a few seconds and retry.');
    }
    if (status === 503) {
      throw new Error(
        detail || 'JARVIS AI service is not configured yet (missing AI provider key).'
      );
    }
    if (!err.response) {
      throw new Error(
        'Cannot reach the isolated JARVIS AI service. Please ensure jarvis-service is running.'
      );
    }
    throw new Error(detail || 'JARVIS encountered an error processing your request.');
  }
};

export const confirmJarvisAction = async (actionId) => {
  const token = localStorage.getItem('access_token');
  if (!token) {
    throw new Error('Your Workmate session has expired. Please sign in again.');
  }
  const baseUrl = getJarvisApiBaseUrl();
  try {
    const res = await axios.post(
      `${baseUrl}/action/confirm`,
      { action_id: actionId },
      {
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        timeout: JARVIS_REQUEST_TIMEOUT_MS,
      }
    );
    return res.data;
  } catch (err) {
    const detail = err.response?.data?.detail || err.response?.data?.message;
    throw new Error(detail || 'Failed to execute confirmed action.');
  }
};

export const cancelJarvisAction = async (actionId) => {
  const token = localStorage.getItem('access_token');
  if (!token) {
    throw new Error('Your Workmate session has expired. Please sign in again.');
  }
  const baseUrl = getJarvisApiBaseUrl();
  try {
    const res = await axios.post(
      `${baseUrl}/action/cancel`,
      { action_id: actionId },
      {
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        timeout: JARVIS_REQUEST_TIMEOUT_MS,
      }
    );
    return res.data;
  } catch (err) {
    const detail = err.response?.data?.detail || err.response?.data?.message;
    throw new Error(detail || 'Failed to cancel pending action.');
  }
};

export const fetchProactiveInsights = async ({ tzOffsetMinutes = 0, prefs = null } = {}) => {
  const token = localStorage.getItem('access_token');
  if (!token) {
    throw new Error('Your Workmate session has expired. Please sign in again.');
  }
  const baseUrl = getJarvisApiBaseUrl();
  const res = await axios.post(
    `${baseUrl}/proactive/insights`,
    { tz_offset_minutes: tzOffsetMinutes, prefs },
    {
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      timeout: JARVIS_REQUEST_TIMEOUT_MS,
    }
  );
  return res.data;
};

export const updateProactiveAlertState = async ({ alertId, action, snoozeMinutes = 60 }) => {
  const token = localStorage.getItem('access_token');
  if (!token) {
    throw new Error('Your Workmate session has expired. Please sign in again.');
  }
  const baseUrl = getJarvisApiBaseUrl();
  const res = await axios.post(
    `${baseUrl}/proactive/alert/state`,
    { alert_id: alertId, action, snooze_minutes: snoozeMinutes },
    {
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      timeout: JARVIS_REQUEST_TIMEOUT_MS,
    }
  );
  return res.data;
};

export const fetchJarvisRoleProfile = async () => {
  const token = localStorage.getItem('access_token');
  if (!token) {
    throw new Error('Your Workmate session has expired. Please sign in again.');
  }
  const baseUrl = getJarvisApiBaseUrl();
  const res = await axios.get(`${baseUrl}/role/profile`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
    timeout: JARVIS_REQUEST_TIMEOUT_MS,
  });
  return res.data;
};
