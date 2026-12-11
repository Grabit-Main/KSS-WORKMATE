import { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { getTasks } from '../api/tasks';
import { getProjects } from '../api/projects';
import {
  isSpeechSupported,
  getJarvisPreferences,
  saveJarvisPreferences,
  jarvisSpeak,
  jarvisPause,
  jarvisResume,
  jarvisStop,
  jarvisToggleMute,
  hasCompletedIntro,
  markIntroCompleted,
  resetIntroState,
  hasReceivedSessionGreeting,
  markSessionGreetingDelivered,
  subscribeJarvisState,
  isQuietHours
} from '../services/jarvisVoiceService';
import {
  generateGreetingSpeech,
  generateTaskSummaryAction,
  generateDueTodayAction,
  generateOverdueAction,
  generateFocusRecommendationAction,
  generateWorkProgressAction,
  generateDeadlineReminder
} from '../services/jarvisBrainService';
import {
  loadConversationSession,
  saveConversationSession,
  clearConversationSession,
  detectLanguageHint,
  inferTopic,
  sanitizeText
} from '../services/jarvis/jarvisContextService';
import {
  sendJarvisChatMessage,
  confirmJarvisAction,
  cancelJarvisAction,
  fetchProactiveInsights,
  updateProactiveAlertState,
  fetchJarvisRoleProfile
} from '../services/jarvis/jarvisConversationService';
import {
  isSpeechRecognitionSupported,
  resolveRecognitionLang,
  JarvisSpeechRecognizer
} from '../services/jarvis/jarvisSpeechRecognitionService';

const REMINDED_TASKS_KEY_PREFIX = 'workmate_jarvis_reminded_tasks_';

export const useJarvis = () => {
  const { user } = useAuth();
  const userId = user?.id ? String(user.id) : null;

  const [prefs, setPrefs] = useState(() => getJarvisPreferences(userId));
  const [voiceState, setVoiceState] = useState('idle'); // 'idle' | 'speaking' | 'paused' | 'muted' | 'error'
  const [subtitle, setSubtitle] = useState('');
  const [tasks, setTasks] = useState([]);
  const [projects, setProjects] = useState([]);
  const [dataLoaded, setDataLoaded] = useState(false);
  const [hasInteracted, setHasInteracted] = useState(false);
  const [session, setSession] = useState(() => loadConversationSession(userId));
  const [isThinking, setIsThinking] = useState(false);
  const [chatError, setChatError] = useState(null);
  const [pendingAction, setPendingAction] = useState(null);
  const [isExecutingAction, setIsExecutingAction] = useState(false);
  const [proactiveData, setProactiveData] = useState(null);
  const [isLoadingInsights, setIsLoadingInsights] = useState(false);
  const [roleProfile, setRoleProfile] = useState(null);
  const announcedAlertsRef = useRef(new Set());
  const proactiveInFlightRef = useRef(false);
  const [isListening, setIsListening] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [micError, setMicError] = useState(null);
  const lastFailedMessageRef = useRef(null);
  const inFlightRef = useRef(false);
  const requestSeqRef = useRef(0);
  const recognizerRef = useRef(null);
  const sendMessageRef = useRef(null);

  const tasksRef = useRef(tasks);
  const projectsRef = useRef(projects);
  const prefsRef = useRef(prefs);

  useEffect(() => {
    tasksRef.current = tasks;
  }, [tasks]);

  useEffect(() => {
    projectsRef.current = projects;
  }, [projects]);

  useEffect(() => {
    prefsRef.current = prefs;
  }, [prefs]);

  // Sync preferences & isolated conversation session on user change
  useEffect(() => {
    requestSeqRef.current += 1;
    recognizerRef.current?.stop();
    jarvisStop();
    setIsListening(false);
    setInterimTranscript('');
    setMicError(null);
    if (userId) {
      setPrefs(getJarvisPreferences(userId));
      setSession(loadConversationSession(userId));
      setChatError(null);
      setPendingAction(null);
      setIsExecutingAction(false);
      setProactiveData(null);
      setRoleProfile(null);
      announcedAlertsRef.current = new Set();
      lastFailedMessageRef.current = null;
      fetchJarvisRoleProfile()
        .then((prof) => setRoleProfile(prof))
        .catch(() => {});
    } else {
      setSession(loadConversationSession(null));
      setPendingAction(null);
      setProactiveData(null);
      setRoleProfile(null);
    }
  }, [userId]);

  // Listen for preference changes
  useEffect(() => {
    const handlePrefsChange = (e) => {
      if (e.detail && e.detail.userId === userId) {
        setPrefs(e.detail.prefs);
      }
    };
    window.addEventListener('workmate_jarvis_prefs_changed', handlePrefsChange);
    return () => window.removeEventListener('workmate_jarvis_prefs_changed', handlePrefsChange);
  }, [userId]);

  // Subscribe to voice synthesis state changes
  useEffect(() => {
    const unsubscribe = subscribeJarvisState(({ state, subtitle }) => {
      setVoiceState(state);
      setSubtitle(subtitle);
    });
    return () => unsubscribe();
  }, []);

  // Track user interaction for speech synthesis unlocking
  useEffect(() => {
    if (hasInteracted) return;
    const unlock = () => {
      setHasInteracted(true);
      ['click', 'keydown', 'pointerdown', 'touchstart'].forEach(evt => {
        window.removeEventListener(evt, unlock, true);
      });
    };
    ['click', 'keydown', 'pointerdown', 'touchstart'].forEach(evt => {
      window.addEventListener(evt, unlock, { capture: true, once: true });
    });
    return () => {
      ['click', 'keydown', 'pointerdown', 'touchstart'].forEach(evt => {
        window.removeEventListener(evt, unlock, true);
      });
    };
  }, [hasInteracted]);

  // Fetch actual user tasks and projects
  const refreshData = useCallback(async () => {
    if (!userId) return;
    try {
      const [fetchedTasks, fetchedProjects] = await Promise.allSettled([
        getTasks(),
        getProjects()
      ]);
      if (fetchedTasks.status === 'fulfilled' && Array.isArray(fetchedTasks.value)) {
        setTasks(fetchedTasks.value);
      }
      if (fetchedProjects.status === 'fulfilled' && Array.isArray(fetchedProjects.value)) {
        setProjects(fetchedProjects.value);
      }
      setDataLoaded(true);
    } catch (err) {
      console.warn('[Jarvis] Failed to fetch data:', err);
      setDataLoaded(true);
    }
  }, [userId]);

  useEffect(() => {
    refreshData();
  }, [refreshData]);

  // Automatic greeting on initial login / session start
  useEffect(() => {
    if (!userId || !dataLoaded || !user) return;

    const currentPrefs = prefsRef.current;
    if (!currentPrefs.enabled || !currentPrefs.autoGreeting) return;
    if (isQuietHours(currentPrefs)) return;

    // Check if greeting was already spoken in this session
    if (hasReceivedSessionGreeting(userId)) {
      return;
    }

    // Delay slightly so layout & UI animate smoothly before voice begins
    const timer = setTimeout(async () => {
      const isFirst = !hasCompletedIntro(userId);
      const greetingText = generateGreetingSpeech({
        user,
        isFirstTime: isFirst,
        tasks: tasksRef.current,
        projects: projectsRef.current
      });

      try {
        await jarvisSpeak(greetingText, {}, userId);
        markIntroCompleted(userId);
        markSessionGreetingDelivered(userId);
      } catch (err) {
        console.log('[Jarvis] Auto-greeting deferred or rejected by browser autoplay policy.');
      }
    }, 1800);

    return () => clearTimeout(timer);
  }, [userId, dataLoaded, user]);

  // Periodic deadline reminder check (runs every 10 minutes)
  useEffect(() => {
    if (!userId || !prefs.enabled || !prefs.deadlineReminders) return;

    const checkDeadlines = () => {
      if (isQuietHours(prefsRef.current)) return;
      const currentTasks = tasksRef.current;
      const todayStr = new Date().toISOString().split('T')[0];
      const now = new Date();

      // Read already reminded task IDs for this session
      let reminded = new Set();
      try {
        const raw = sessionStorage.getItem(`${REMINDED_TASKS_KEY_PREFIX}${userId}`);
        if (raw) reminded = new Set(JSON.parse(raw));
      } catch {}

      for (const t of currentTasks) {
        if (['completed', 'confirmed'].includes((t.status || '').toLowerCase())) continue;
        if (reminded.has(t.id)) continue;

        let shouldRemind = false;
        if (t.deadline) {
          const d = new Date(t.deadline);
          const diffHours = (d - now) / (1000 * 60 * 60);
          // Due in less than 3 hours or due today
          if (diffHours > 0 && diffHours <= 3) {
            shouldRemind = true;
          }
        }
        if (t.scheduled_date && (t.scheduled_date.includes(todayStr) || todayStr.includes(t.scheduled_date))) {
          shouldRemind = true;
        }

        if (shouldRemind) {
          reminded.add(t.id);
          sessionStorage.setItem(`${REMINDED_TASKS_KEY_PREFIX}${userId}`, JSON.stringify([...reminded]));
          const reminderText = generateDeadlineReminder(t, user);
          jarvisSpeak(reminderText, {}, userId).catch(() => {});
          break; // Announce one deadline reminder at a time to avoid audio flood
        }
      }
    };

    const interval = setInterval(checkDeadlines, 10 * 60 * 1000);
    return () => clearInterval(interval);
  }, [userId, prefs.enabled, prefs.deadlineReminders, user]);

  // Clean up on unmount or logout
  useEffect(() => {
    return () => {
      recognizerRef.current?.stop();
      jarvisStop();
    };
  }, []);

  // Action: Speak greeting
  const speakGreeting = useCallback((forceFirstTime = false) => {
    if (!user) return;
    const isFirst = forceFirstTime ? true : !hasCompletedIntro(userId);
    const speech = generateGreetingSpeech({
      user,
      isFirstTime: isFirst,
      tasks: tasksRef.current,
      projects: projectsRef.current
    });
    jarvisSpeak(speech, {}, userId).then(() => {
      markIntroCompleted(userId);
    });
  }, [user, userId]);

  // Action: Read my task summary
  const speakTaskSummary = useCallback(() => {
    const text = generateTaskSummaryAction(tasksRef.current, user);
    jarvisSpeak(text, {}, userId);
  }, [user, userId]);

  // Action: What is due today?
  const speakDueToday = useCallback(() => {
    const text = generateDueTodayAction(tasksRef.current, user);
    jarvisSpeak(text, {}, userId);
  }, [user, userId]);

  // Action: What tasks are overdue?
  const speakOverdue = useCallback(() => {
    const text = generateOverdueAction(tasksRef.current, user);
    jarvisSpeak(text, {}, userId);
  }, [user, userId]);

  // Action: What should I focus on today?
  const speakFocus = useCallback(() => {
    const text = generateFocusRecommendationAction(tasksRef.current, user);
    jarvisSpeak(text, {}, userId);
  }, [user, userId]);

  // Action: Give me my work progress
  const speakProgress = useCallback(() => {
    const text = generateWorkProgressAction(tasksRef.current, projectsRef.current, user);
    jarvisSpeak(text, {}, userId);
  }, [user, userId]);

  // Update preferences
  const updatePreferences = useCallback((newPrefs) => {
    const updated = saveJarvisPreferences(userId, newPrefs);
    setPrefs(updated);
    return updated;
  }, [userId]);

  const speakText = useCallback((text) => {
    if (!text) return;
    jarvisSpeak(text, {}, userId).catch(() => {});
  }, [userId]);

  const appendAssistantMessage = useCallback((content) => {
    const assistantMsg = {
      id: `a-${Date.now()}`,
      role: 'assistant',
      content,
      timestamp: new Date().toISOString(),
    };
    setSession((prev) => {
      const next = { ...prev, messages: [...prev.messages, assistantMsg] };
      saveConversationSession(userId, next);
      return next;
    });
    const p = prefsRef.current;
    if (
      p.enabled !== false &&
      p.voiceOutputEnabled !== false &&
      !p.isMuted &&
      p.interactionMode !== 'text-only'
    ) {
      jarvisSpeak(content, {}, userId).catch(() => {});
    }
  }, [userId]);

  const confirmPendingAction = useCallback(async () => {
    if (!pendingAction || isExecutingAction) return;
    setIsExecutingAction(true);
    setChatError(null);
    try {
      const res = await confirmJarvisAction(pendingAction.action_id);
      setPendingAction(null);
      if (res.verified || res.status === 'executed' || res.status === 'duplicate_prevented') {
        const msg = res.message || `${pendingAction.action_label} completed and verified.`;
        appendAssistantMessage(msg);
        refreshData();
      } else {
        appendAssistantMessage(res.message || 'Action could not be completed.');
      }
    } catch (err) {
      setChatError(err?.message || 'Failed to execute action.');
    } finally {
      setIsExecutingAction(false);
    }
  }, [pendingAction, isExecutingAction, appendAssistantMessage, refreshData]);

  const cancelPendingAction = useCallback(async () => {
    if (!pendingAction || isExecutingAction) return;
    const actionId = pendingAction.action_id;
    const label = pendingAction.action_label;
    setPendingAction(null);
    try {
      const res = await cancelJarvisAction(actionId);
      appendAssistantMessage(res.message || `${label} cancelled.`);
    } catch {
      appendAssistantMessage(`${label} cancelled.`);
    }
  }, [pendingAction, isExecutingAction, appendAssistantMessage]);

  const sendMessage = useCallback(async (rawText, options = {}) => {
    const isRetry = Boolean(options?.isRetry);
    if (!userId || inFlightRef.current || isExecutingAction) return;
    const clean = sanitizeText(rawText);
    if (!clean) return;

    // Barge-in / cleanup: stop active mic or previous TTS playback
    recognizerRef.current?.stop();
    setIsListening(false);
    setInterimTranscript('');
    setMicError(null);
    jarvisStop();

    // Voice or typed confirmation/cancellation when an action preview is awaiting decision
    if (pendingAction) {
      const norm = clean.toLowerCase().replace(/[.!?]/g, '').trim();
      if (['confirm', 'yes', 'yes confirm', 'yes proceed', 'proceed', 'haan', 'haan confirm', 'ok confirm'].includes(norm)) {
        await confirmPendingAction();
        return;
      }
      if (['cancel', 'no', 'abort', 'nahi', 'stop', 'cancel it'].includes(norm)) {
        await cancelPendingAction();
        return;
      }
    }

    const reqSeq = ++requestSeqRef.current;
    inFlightRef.current = true;
    setIsThinking(true);
    setChatError(null);
    lastFailedMessageRef.current = clean;

    const detectedLang = detectLanguageHint(clean);
    const nextTopic = inferTopic(clean, session.topic);
    const lastMsg = session.messages[session.messages.length - 1];
    const shouldSkipAppend = isRetry && lastMsg?.role === 'user' && lastMsg?.content === clean;

    const historyForApi = shouldSkipAppend ? session.messages.slice(0, -1) : session.messages;
    const updatedWithUser = shouldSkipAppend
      ? { ...session, topic: nextTopic, languageHint: detectedLang }
      : {
          ...session,
          topic: nextTopic,
          languageHint: detectedLang,
          messages: [
            ...session.messages,
            {
              id: `u-${Date.now()}`,
              role: 'user',
              content: clean,
              timestamp: new Date().toISOString(),
            },
          ],
        };

    if (!shouldSkipAppend) {
      setSession(updatedWithUser);
      saveConversationSession(userId, updatedWithUser);
    }

    try {
      const res = await sendJarvisChatMessage({
        message: clean,
        conversationId: updatedWithUser.conversationId,
        messages: historyForApi,
        topic: nextTopic,
        languageHint: detectedLang,
      });

      if (reqSeq !== requestSeqRef.current) return;

      const assistantMsg = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        content: res.reply,
        toolsUsed: res.tools_used || [],
        timestamp: new Date().toISOString(),
      };
      const finalSession = {
        ...updatedWithUser,
        messages: [...updatedWithUser.messages, assistantMsg],
      };
      setSession(finalSession);
      saveConversationSession(userId, finalSession);
      lastFailedMessageRef.current = null;
      if (res.pending_action) {
        setPendingAction(res.pending_action);
      }

      // Auto-speak reply when voice output is enabled and not muted/text-only
      const p = prefsRef.current;
      if (
        p.enabled !== false &&
        p.voiceOutputEnabled !== false &&
        !p.isMuted &&
        p.interactionMode !== 'text-only'
      ) {
        jarvisSpeak(res.reply, {}, userId).catch(() => {});
      }
    } catch (err) {
      if (reqSeq !== requestSeqRef.current) return;
      setChatError(err?.message || 'Unable to reach JARVIS AI service.');
    } finally {
      if (reqSeq === requestSeqRef.current) {
        inFlightRef.current = false;
        setIsThinking(false);
      }
    }
  }, [userId, session, pendingAction, isExecutingAction, confirmPendingAction, cancelPendingAction]);

  useEffect(() => {
    sendMessageRef.current = sendMessage;
  }, [sendMessage]);

  const stopListening = useCallback(() => {
    recognizerRef.current?.stop();
    setIsListening(false);
    setInterimTranscript('');
  }, []);

  const startListening = useCallback(() => {
    if (!isSpeechRecognitionSupported()) {
      setMicError('Voice input is not supported in this browser. Please type your message instead.');
      return;
    }

    // Barge-in: interrupt any active JARVIS speech immediately
    jarvisStop();
    setMicError(null);
    setChatError(null);
    setInterimTranscript('');

    if (!recognizerRef.current) {
      recognizerRef.current = new JarvisSpeechRecognizer();
    }

    const lang = resolveRecognitionLang(prefsRef.current?.speechLanguage || 'auto');
    recognizerRef.current.start({
      lang,
      onStart: () => {
        setIsListening(true);
        setMicError(null);
      },
      onInterim: (text) => {
        setInterimTranscript(text);
      },
      onFinal: (text) => {
        setInterimTranscript('');
        setIsListening(false);
        if (text && sendMessageRef.current) {
          sendMessageRef.current(text);
        }
      },
      onError: (err) => {
        setIsListening(false);
        setInterimTranscript('');
        setMicError(err?.message || 'Unable to capture voice input.');
      },
      onEnd: () => {
        setIsListening(false);
        setInterimTranscript('');
      },
    });
  }, []);

  const clearMicError = useCallback(() => {
    setMicError(null);
  }, []);

  const retryLastMessage = useCallback(() => {
    if (lastFailedMessageRef.current && !inFlightRef.current) {
      sendMessage(lastFailedMessageRef.current, { isRetry: true });
    }
  }, [sendMessage]);

  const clearConversation = useCallback(() => {
    requestSeqRef.current += 1;
    inFlightRef.current = false;
    setIsThinking(false);
    setPendingAction(null);
    setIsExecutingAction(false);
    recognizerRef.current?.stop();
    setIsListening(false);
    setInterimTranscript('');
    setMicError(null);
    jarvisStop();
    const fresh = clearConversationSession(userId);
    setSession(fresh);
    setChatError(null);
    lastFailedMessageRef.current = null;
  }, [userId]);

  const newConversation = useCallback(() => {
    requestSeqRef.current += 1;
    inFlightRef.current = false;
    setIsThinking(false);
    setPendingAction(null);
    setIsExecutingAction(false);
    recognizerRef.current?.stop();
    setIsListening(false);
    setInterimTranscript('');
    setMicError(null);
    jarvisStop();
    const fresh = clearConversationSession(userId);
    setSession(fresh);
    setChatError(null);
    lastFailedMessageRef.current = null;
  }, [userId]);

  const assistantState = (isThinking || isExecutingAction)
    ? 'thinking'
    : isListening
      ? 'listening'
      : voiceState === 'speaking'
        ? 'speaking'
        : voiceState === 'paused'
          ? 'paused'
          : (chatError || micError || voiceState === 'error')
            ? 'error'
            : 'idle';

  const refreshProactiveInsights = useCallback(async (announceIfNew = false) => {
    if (!userId || proactiveInFlightRef.current) return null;
    const p = prefsRef.current;
    if (p.enabled === false || p.proactiveEnabled === false) return null;

    proactiveInFlightRef.current = true;
    setIsLoadingInsights(true);
    try {
      const data = await fetchProactiveInsights({
        tzOffsetMinutes: new Date().getTimezoneOffset(),
        prefs: {
          deadlineAlerts: p.deadlineAlerts !== false,
          overdueAlerts: p.overdueAlerts !== false,
          teamInsightsEnabled: p.teamInsightsEnabled !== false,
        },
      });
      setProactiveData(data);

      // Voice announcement only when safe, non-interrupting, and enabled
      if (
        announceIfNew &&
        p.proactiveVoiceEnabled !== false &&
        p.voiceOutputEnabled !== false &&
        !p.isMuted &&
        p.interactionMode !== 'text-only' &&
        !isQuietHours(p) &&
        !inFlightRef.current &&
        !isListening
      ) {
        const highAlert = (data?.alerts || []).find(
          (a) => !a.read && (a.severity === 'high' || a.category === 'overdue_task') && !announcedAlertsRef.current.has(a.id)
        );
        if (highAlert) {
          announcedAlertsRef.current.add(highAlert.id);
          jarvisSpeak(`JARVIS Alert: ${highAlert.message}`, {}, userId).catch(() => {});
        }
      }
      return data;
    } catch {
      return null;
    } finally {
      proactiveInFlightRef.current = false;
      setIsLoadingInsights(false);
    }
  }, [userId, isListening]);

  // M5 Configurable Proactive Scheduler & Daily Briefing Check
  useEffect(() => {
    if (!userId || prefs.enabled === false || prefs.proactiveEnabled === false) return;

    // Initial fetch on session start
    refreshProactiveInsights(false);

    const freqMinutes = Math.min(Math.max(Number(prefs.reminderFrequencyMinutes) || 30, 15), 240);
    const interval = setInterval(() => {
      const now = new Date();
      const todayKey = now.toISOString().slice(0, 10);
      const briefingStorageKey = `workmate_jarvis_briefing_date_${userId}`;
      const [bh, bm] = String(prefsRef.current.dailyBriefingTime || '09:30').split(':').map(Number);
      const pastBriefingTime =
        !Number.isNaN(bh) && (now.getHours() > bh || (now.getHours() === bh && now.getMinutes() >= (bm || 0)));

      let shouldAnnounceBriefing = false;
      try {
        if (pastBriefingTime && localStorage.getItem(briefingStorageKey) !== todayKey) {
          shouldAnnounceBriefing = true;
          localStorage.setItem(briefingStorageKey, todayKey);
        }
      } catch {}

      refreshProactiveInsights(true).then((data) => {
        const p = prefsRef.current;
        if (
          shouldAnnounceBriefing &&
          data?.briefing &&
          p.proactiveVoiceEnabled !== false &&
          p.voiceOutputEnabled !== false &&
          !p.isMuted &&
          !isQuietHours(p) &&
          !inFlightRef.current
        ) {
          const c = data.briefing.counts;
          jarvisSpeak(
            `${data.briefing.greeting} You have ${c.pending} pending, ${c.in_progress} in progress, and ${c.overdue} overdue tasks.`,
            {},
            userId
          ).catch(() => {});
        }
      });
    }, freqMinutes * 60 * 1000);

    return () => clearInterval(interval);
  }, [userId, prefs.enabled, prefs.proactiveEnabled, prefs.reminderFrequencyMinutes, refreshProactiveInsights]);

  const markAlertRead = useCallback(async (alertId) => {
    setProactiveData((prev) =>
      prev ? { ...prev, alerts: (prev.alerts || []).map((a) => (a.id === alertId ? { ...a, read: true } : a)) } : prev
    );
    try {
      await updateProactiveAlertState({ alertId, action: 'read' });
    } catch {}
  }, []);

  const dismissAlert = useCallback(async (alertId) => {
    setProactiveData((prev) =>
      prev ? { ...prev, alerts: (prev.alerts || []).filter((a) => a.id !== alertId) } : prev
    );
    try {
      await updateProactiveAlertState({ alertId, action: 'dismiss' });
    } catch {}
  }, []);

  const snoozeAlert = useCallback(async (alertId, snoozeMinutes = 60) => {
    setProactiveData((prev) =>
      prev ? { ...prev, alerts: (prev.alerts || []).filter((a) => a.id !== alertId) } : prev
    );
    try {
      await updateProactiveAlertState({ alertId, action: 'snooze', snoozeMinutes });
    } catch {}
  }, []);

  const askAboutAlert = useCallback((alert) => {
    if (!alert) return;
    markAlertRead(alert.id);
    const prompt = `Tell me more about this alert and what I should do next: "${alert.title} - ${alert.message}"`;
    sendMessageRef.current?.(prompt);
  }, [markAlertRead]);

  return {
    isSupported: isSpeechSupported(),
    isSpeechRecognitionSupported: isSpeechRecognitionSupported(),
    assistantState,
    voiceState, // 'idle' | 'speaking' | 'paused' | 'muted' | 'error'
    subtitle,
    prefs,
    tasks,
    projects,
    user,
    messages: session.messages,
    conversationId: session.conversationId,
    isThinking,
    chatError,
    pendingAction,
    isExecutingAction,
    confirmPendingAction,
    cancelPendingAction,
    proactiveData,
    isLoadingInsights,
    roleProfile,
    refreshProactiveInsights,
    markAlertRead,
    dismissAlert,
    snoozeAlert,
    askAboutAlert,
    isListening,
    interimTranscript,
    micError,
    startListening,
    stopListening,
    clearMicError,
    sendMessage,
    retryLastMessage,
    clearConversation,
    newConversation,
    speakText,
    updatePreferences,
    speakGreeting,
    speakTaskSummary,
    speakDueToday,
    speakOverdue,
    speakFocus,
    speakProgress,
    pause: jarvisPause,
    resume: jarvisResume,
    stop: jarvisStop,
    toggleMute: () => jarvisToggleMute(userId),
    resetIntro: () => resetIntroState(userId),
    refreshData
  };
};

