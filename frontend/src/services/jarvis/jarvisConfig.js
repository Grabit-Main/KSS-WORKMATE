/**
 * JARVIS 2.0 Isolated Configuration
 * Resolves the isolated JARVIS AI service base URL without modifying Workmate's axios config.
 */
export const getJarvisApiBaseUrl = () => {
  const envUrl = import.meta.env.VITE_JARVIS_API_URL;
  if (envUrl) {
    return envUrl.endsWith('/') ? envUrl.slice(0, -1) : envUrl;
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
export const JARVIS_REQUEST_TIMEOUT_MS = 28000;
