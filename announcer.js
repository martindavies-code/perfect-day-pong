/** Optional browser speech (on-device voice preferred). The game downloads no audio and runs no voice service. */
export function createScoreAnnouncer(getSettings, isMuted, env = globalThis) {
  const synth = env.speechSynthesis;
  let enabledByGesture = false;
  let failed = false;
  let voice = null;
  function refreshVoices() {
    try {
      const voices = synth?.getVoices?.() || [];
      // Prefer an installed (on-device) English voice. If the browser offers only its own online
      // voices (common on Android and Chrome), use one of those rather than staying silent: the
      // browser, not this game, talks to its voice service. voiceKind() reports which was used.
      voice = voices.find(v => v.localService && /^en-GB/i.test(v.lang))
        || voices.find(v => v.localService && /^en/i.test(v.lang))
        || voices.find(v => /^en-GB/i.test(v.lang))
        || voices.find(v => /^en/i.test(v.lang)) || null;
    } catch { voice = null; }
  }
  synth?.addEventListener?.('voiceschanged', refreshVoices);
  refreshVoices();
  function cancel() { try { synth?.cancel(); } catch {} }
  function onVisibility() { if (env.document?.hidden) cancel(); }
  env.document?.addEventListener?.('visibilitychange', onVisibility);
  function unlock() { enabledByGesture = true; refreshVoices(); }
  // queue: true adds the line after whatever is speaking (used for commentary after a score call).
  function say(text, { queue = false } = {}) {
    if (!queue) cancel();
    refreshVoices();
    const st = getSettings();
    if (!enabledByGesture || failed || !voice || !env.SpeechSynthesisUtterance || st.announcerEnabled === false || isMuted() || st.masterVolume <= 0 || st.sfxVolume <= 0) return false;
    try {
      const line = new env.SpeechSynthesisUtterance(text);
      line.voice = voice;
      line.lang = voice.lang;
      line.pitch = 0.55;
      line.rate = 1.1;
      line.volume = Math.max(0, Math.min(1, st.masterVolume * st.sfxVolume));
      line.onerror = event => { if (!['canceled', 'interrupted'].includes(event.error)) failed = true; };
      synth.speak(line);
      return true;
    } catch { failed = true; return false; }
  }
  function status() {
    if (getSettings().announcerEnabled === false) return 'Voice off. Score calls remain on screen.';
    if (!synth || !env.SpeechSynthesisUtterance || failed || !voice) return 'No English voice found on this browser. Score calls are shown on screen.';
    return (voice.localService ? 'Low-pitched synthetic score calls, using an installed English voice. ' : 'Low-pitched synthetic score calls, using your browser\'s online English voice. ') + 'Sound varies by device. Play never waits for speech.';
  }
  function voiceInfo() { refreshVoices(); return voice ? { name: voice.name || '', lang: voice.lang, local: !!voice.localService } : null; }
  return { say, cancel, unlock, status, voiceInfo, destroy() { cancel(); env.document?.removeEventListener?.('visibilitychange', onVisibility); synth?.removeEventListener?.('voiceschanged', refreshVoices); } };
}
