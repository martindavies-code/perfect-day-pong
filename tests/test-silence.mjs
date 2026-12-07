/**
 * Shared test silence utilities for all headless Chromium browser scripts.
 * Blocks both WebAudio real-time speaker output and OS speechSynthesis TTS
 * while keeping OfflineAudioContext rendering (audio-test.html, music-render.html) intact.
 */
export const HEADLESS_SILENT_FLAGS = Object.freeze([
  '--headless=new',
  '--mute-audio',
  '--disable-gpu',
  '--no-sandbox',
]);

export const SILENCE_INIT_SCRIPT = `(() => {
  if (window.__pdpSilenceInstalled) return;
  window.__pdpSilenceInstalled = true;

  // 1. Replace browser speechSynthesis so OS TTS voices never speak during tests.
  // Scripts that assert spoken lines (e.g. round5.mjs, voice-win.mjs) may still
  // override window.speechSynthesis afterwards because configurable is true.
  window.__spoken = window.__spoken || [];
  const defaultVoices = [{ name: 'Silent Test Voice', lang: 'en-GB', localService: true }];
  const synthStub = {
    speaking: false,
    pending: false,
    paused: false,
    getVoices: () => defaultVoices,
    addEventListener() {},
    removeEventListener() {},
    resume() {},
    pause() {},
    cancel() {},
    speak(u) {
      if (u && typeof u.text === 'string' && u.text.trim()) {
        window.__spoken.push({ t: Math.round(performance.now()), text: u.text });
      }
      if (u && typeof u.onend === 'function') {
        try { queueMicrotask(() => u.onend()); } catch {}
      }
    },
  };
  try {
    Object.defineProperty(window, 'speechSynthesis', {
      value: synthStub,
      configurable: true,
      writable: true,
    });
  } catch {}
  if (typeof window.SpeechSynthesisUtterance !== 'function' || !window.__pdpKeepUtterance) {
    window.SpeechSynthesisUtterance = class SilentSpeechSynthesisUtterance {
      constructor(t = '') { this.text = String(t); }
    };
  }

  // 2. Route real-time AudioContext destination connections through a 0-gain sink
  // while leaving OfflineAudioContext completely untouched.
  const OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (typeof window.AudioNode === 'function' && AudioNode.prototype.connect) {
    const origConnect = AudioNode.prototype.connect;
    const silentSinks = new WeakMap();
    function getSilentSink(ctx) {
      let sink = silentSinks.get(ctx);
      if (!sink) {
        const prevFlag = window.__pdpCreatingSilentSink;
        window.__pdpCreatingSilentSink = true;
        try {
          sink = ctx.createGain();
          sink.gain.value = 0;
          origConnect.call(sink, ctx.destination);
        } finally {
          window.__pdpCreatingSilentSink = prevFlag;
        }
        silentSinks.set(ctx, sink);
      }
      return sink;
    }
    AudioNode.prototype.connect = function patchedConnect(destination, ...rest) {
      if (
        !window.__pdpCreatingSilentSink &&
        this &&
        this.context &&
        destination === this.context.destination &&
        !(OfflineCtx && this.context instanceof OfflineCtx)
      ) {
        return origConnect.call(this, getSilentSink(this.context), ...rest);
      }
      return origConnect.call(this, destination, ...rest);
    };
  }
})();`;

export async function applySilence(send) {
  return send('Page.addScriptToEvaluateOnNewDocument', { source: SILENCE_INIT_SCRIPT });
}
