/**
 * JARVIS 2.0 Context & Conversation Memory Service
 * Strictly isolated per authenticated userId in sessionStorage.
 * Redacts potential secrets/tokens before persisting any turn.
 */
import { JARVIS_MAX_CONTEXT_TURNS } from './jarvisConfig';

const CONV_STORAGE_PREFIX = 'workmate_jarvis_conv_';

const SECRET_REGEXES = [
  /Bearer\s+[A-Za-z0-9\-_\.]+/gi,
  /eyJ[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+/g,
  /(sk|AIza|ghp|sb_publishable|sb_secret)[A-Za-z0-9\-_]{10,}/g,
];

export const sanitizeText = (text = '') => {
  let clean = String(text || '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '').trim();
  for (const re of SECRET_REGEXES) {
    clean = clean.replace(re, '[REDACTED]');
  }
  return clean;
};

export const detectLanguageHint = (text = '') => {
  if (/[\u0900-\u097F]/.test(text)) return 'hi';
  if (/\b(aaj|mere|mera|meri|kitne|kitna|hain|hai|karo|kya|batao|kaun|abhi|kaam)\b/i.test(text)) {
    return 'hinglish';
  }
  return 'en';
};

export const inferTopic = (text = '', currentTopic = null) => {
  const lower = text.toLowerCase();
  if (/\b(task|tasks|overdue|pending|deadline|due|workload|kaam)\b/.test(lower)) return 'tasks';
  if (/\b(project|projects|initiative|deliverable)\b/.test(lower)) return 'projects';
  if (/\b(team|member|squad|rahul|developer|lead)\b/.test(lower)) return 'team';
  if (/\b(activity|history|recent|updated)\b/.test(lower)) return 'activity';
  return currentTopic;
};

const createEmptySession = (userId) => ({
  conversationId: `jarvis-${userId || 'anon'}-${Date.now()}`,
  userId: userId || null,
  topic: null,
  languageHint: 'en',
  messages: [],
});

export const loadConversationSession = (userId) => {
  if (!userId) return createEmptySession(null);
  try {
    const raw = sessionStorage.getItem(`${CONV_STORAGE_PREFIX}${userId}`);
    if (!raw) return createEmptySession(userId);
    const parsed = JSON.parse(raw);
    if (String(parsed.userId) !== String(userId)) {
      return createEmptySession(userId);
    }
    return {
      ...createEmptySession(userId),
      ...parsed,
      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
    };
  } catch {
    return createEmptySession(userId);
  }
};

export const saveConversationSession = (userId, session) => {
  if (!userId || !session) return;
  try {
    const safeSession = {
      conversationId: session.conversationId,
      userId: String(userId),
      topic: session.topic || null,
      languageHint: session.languageHint || 'en',
      messages: (session.messages || []).slice(-40),
    };
    sessionStorage.setItem(`${CONV_STORAGE_PREFIX}${userId}`, JSON.stringify(safeSession));
  } catch (err) {
    console.warn('[Jarvis] Could not persist conversation session:', err);
  }
};

export const clearConversationSession = (userId) => {
  const fresh = createEmptySession(userId);
  if (userId) {
    try {
      sessionStorage.removeItem(`${CONV_STORAGE_PREFIX}${userId}`);
    } catch {}
  }
  return fresh;
};

export const buildContextWindow = (messages = []) => {
  return messages
    .filter((m) => (m.role === 'user' || m.role === 'assistant') && !m.isError)
    .slice(-JARVIS_MAX_CONTEXT_TURNS)
    .map((m) => ({
      role: m.role,
      content: sanitizeText(m.content).slice(0, 1500),
    }));
};
