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

const formatJarvisHttpError = (err, fallbackMessage = 'JARVIS encountered an error processing your request.') => {
  if (err.code === 'ECONNABORTED') {
    return 'JARVIS took too long to respond. Please retry.';
  }
  if (!err.response) {
    return 'Cannot reach the isolated JARVIS AI service. Please verify it is running and CORS is enabled.';
  }

  const status = err.response.status;
  const detail = err.response.data?.detail || err.response.data?.message;

  if (status === 404) {
    return 'JARVIS API endpoint not found (404). Please verify VITE_JARVIS_API_URL points to your deployed JARVIS Render service.';
  }
  if (status === 401) {
    return detail || 'Authentication failed (401). Please sign in again.';
  }
  if (status === 403) {
    return detail || 'Access denied (403) by Workmate authorization rules.';
  }
  if (status === 429) {
    return detail || 'Too many requests (429). Please wait a few seconds and retry.';
  }
  if (status === 503) {
    return detail || 'JARVIS AI service is not configured yet (503 - missing AI provider key).';
  }
  if (status === 502 || status === 504) {
    return detail || `AI provider gateway error (${status}). Please retry shortly.`;
  }
  if (status >= 500) {
    return detail || `JARVIS server error (${status}). Please retry shortly.`;
  }
  return detail || fallbackMessage;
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
    throw new Error(formatJarvisHttpError(err));
  }
};

export const confirmJarvisAction = async (actionId) => {
  const { token, baseUrl } = resolveAuthAndBase();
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
    throw new Error(formatJarvisHttpError(err, 'Failed to execute confirmed action.'));
  }
};

export const cancelJarvisAction = async (actionId) => {
  const { token, baseUrl } = resolveAuthAndBase();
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
    throw new Error(formatJarvisHttpError(err, 'Failed to cancel pending action.'));
  }
};

export const fetchProactiveInsights = async ({ tzOffsetMinutes = 0, prefs = null } = {}) => {
  const { token, baseUrl } = resolveAuthAndBase();
  try {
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
  } catch (err) {
    throw new Error(formatJarvisHttpError(err, 'Unable to load proactive insights.'));
  }
};

export const updateProactiveAlertState = async ({ alertId, action, snoozeMinutes = 60 }) => {
  const { token, baseUrl } = resolveAuthAndBase();
  try {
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
  } catch (err) {
    throw new Error(formatJarvisHttpError(err, 'Unable to update alert state.'));
  }
};

export const fetchJarvisRoleProfile = async () => {
  const { token, baseUrl } = resolveAuthAndBase();
  try {
    const res = await axios.get(`${baseUrl}/role/profile`, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
      timeout: JARVIS_REQUEST_TIMEOUT_MS,
    });
    return res.data;
  } catch (err) {
    throw new Error(formatJarvisHttpError(err, 'Unable to load JARVIS role profile.'));
  }
};
