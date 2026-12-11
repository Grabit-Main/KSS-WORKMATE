/**
 * JARVIS 2.0 Isolated Configuration
 * Resolves and normalizes the isolated JARVIS AI service base URL without modifying Workmate's axios config.
 */
export const normalizeJarvisBaseUrl = (rawUrl) => {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  let clean = rawUrl.trim().replace(/\/+$/, '');
  if (!clean) return '';

  // Fix common Render copy-paste typo seen in Workmate environments
  if (clean.includes('onrender.vercel.com')) {
    clean = clean.replace('onrender.vercel.com', 'onrender.com');
  }

  // Ensure exact /api/jarvis suffix without duplication
  if (clean.endsWith('/api/jarvis')) {
    return clean;
  }
  if (clean.endsWith('/api')) {
    return `${clean}/jarvis`;
  }
  return `${clean}/api/jarvis`;
};

export const getJarvisApiBaseUrl = () => {
  const envUrl = import.meta.env.VITE_JARVIS_API_URL;
  if (envUrl) {
    return normalizeJarvisBaseUrl(envUrl);
  }
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host === 'localhost' || host === '127.0.0.1') {
      return 'http://localhost:8001/api/jarvis';
    }
    return '';
  }
  return 'http://localhost:8001/api/jarvis';
};

export const JARVIS_MAX_CONTEXT_TURNS = 10;
export const JARVIS_REQUEST_TIMEOUT_MS = 45000;
