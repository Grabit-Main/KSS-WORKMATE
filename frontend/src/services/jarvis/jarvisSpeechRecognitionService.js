/**
 * KSS Workmate - JARVIS 2.0 Speech Recognition Service (STT)
 * Wraps browser-native SpeechRecognition / webkitSpeechRecognition safely.
 * No continuous background listening; activates only on explicit user action.
 */

export const getSpeechRecognitionConstructor = () => {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
};

export const isSpeechRecognitionSupported = () => {
  return Boolean(getSpeechRecognitionConstructor());
};

export const resolveRecognitionLang = (speechLanguage = 'auto') => {
  if (speechLanguage === 'hi-IN' || speechLanguage === 'hi') return 'hi-IN';
  if (speechLanguage === 'en-IN' || speechLanguage === 'en-US' || speechLanguage === 'en') {
    return speechLanguage === 'en' ? 'en-IN' : speechLanguage;
  }
  if (typeof navigator !== 'undefined' && navigator.language) {
    return navigator.language.startsWith('hi') ? 'hi-IN' : 'en-IN';
  }
  return 'en-IN';
};

export const mapRecognitionError = (errorCode) => {
  switch (errorCode) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone permission was denied. Please allow microphone access in your browser settings and retry, or continue typing below.';
    case 'audio-capture':
      return 'No microphone was detected. Please connect a microphone or type your message below.';
    case 'no-speech':
      return 'No speech was detected. Please tap the microphone and speak clearly.';
    case 'network':
      return 'Speech recognition requires an active network connection in this browser.';
    case 'aborted':
      return null; // Normal manual stop/interruption
    default:
      return 'Voice input could not be started. You can retry or type your message below.';
  }
};

export class JarvisSpeechRecognizer {
  constructor() {
    this.recognition = null;
    this.isActive = false;
  }

  start({
    lang = 'en-IN',
    onStart,
    onInterim,
    onFinal,
    onError,
    onEnd,
  }) {
    const Recognition = getSpeechRecognitionConstructor();
    if (!Recognition) {
      onError?.('Voice input (Speech Recognition) is not supported in this browser. Please type your message.');
      return false;
    }

    // Prevent duplicate sessions
    this.stop();

    try {
      const rec = new Recognition();
      rec.lang = lang;
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;

      let finalTranscript = '';

      rec.onstart = () => {
        this.isActive = true;
        onStart?.();
      };

      rec.onresult = (event) => {
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          const text = result[0]?.transcript || '';
          if (result.isFinal) {
            finalTranscript += (finalTranscript ? ' ' : '') + text.trim();
          } else {
            interim += text;
          }
        }
        if (interim) {
          onInterim?.(interim.trim());
        }
        if (finalTranscript) {
          onFinal?.(finalTranscript.trim());
          finalTranscript = '';
        }
      };

      rec.onerror = (event) => {
        this.isActive = false;
        const friendly = mapRecognitionError(event?.error);
        if (friendly) {
          onError?.(friendly);
        }
      };

      rec.onend = () => {
        this.isActive = false;
        this.recognition = null;
        onEnd?.();
      };

      this.recognition = rec;
      rec.start();
      return true;
    } catch {
      this.isActive = false;
      this.recognition = null;
      onError?.('Could not activate microphone. Please check browser permissions and retry.');
      return false;
    }
  }

  stop() {
    if (this.recognition) {
      try {
        this.recognition.abort();
      } catch {
        try {
          this.recognition.stop();
        } catch {}
      }
      this.recognition = null;
    }
    this.isActive = false;
  }
}
