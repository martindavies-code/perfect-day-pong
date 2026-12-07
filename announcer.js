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
  // Diagnostics for the Settings line: what the last spoken line did.
  let lastStatus = 'none yet';
  let primed = false;
  let delayTimer = 0;
  const pendingQueue = [];
  const held = new Set(); // keep utterances referenced: Chrome can garbage-collect a speaking one and go silent
  function cancel() {
    pendingQueue.length = 0;
    try { if (delayTimer) { clearTimeout(delayTimer); delayTimer = 0; } synth?.cancel(); } catch {}
  }
  function onVisibility() { if (env.document?.hidden) cancel(); }
  env.document?.addEventListener?.('visibilitychange', onVisibility);
  // iOS Safari only lets speech start after a speak() made inside a tap, so prime with a silent one.
  function unlock() {
    enabledByGesture = true;
    refreshVoices();
    if (!primed && synth && env.SpeechSynthesisUtterance) {
      primed = true;
      try { const u = new env.SpeechSynthesisUtterance(' '); u.volume = 0; synth.speak(u); } catch {}
    }
  }
  function busy() { try { return !!(delayTimer || pendingQueue.length || synth?.speaking || synth?.pending); } catch { return false; } }
  function flushPending() {
    const items = pendingQueue.splice(0, pendingQueue.length);
    for (const item of items) speakNow(item);
  }
  function speakNow(text) {
    try {
      try { synth.resume?.(); } catch {}
      const line = new env.SpeechSynthesisUtterance(text);
      line.voice = voice;
      line.lang = voice.lang;
      line.pitch = 0.55;
      line.rate = 1.1;
      const st = getSettings();
      line.volume = Math.max(0, Math.min(1, st.masterVolume * st.sfxVolume));
      held.add(line);
      line.onstart = () => { lastStatus = 'started'; };
      line.onend = () => { held.delete(line); lastStatus = 'finished'; };
      line.onerror = event => {
        held.delete(line);
        if (['canceled', 'interrupted'].includes(event.error)) { lastStatus = 'cut off'; return; }
        lastStatus = `error: ${event.error || 'unknown'}`;
        if (event.error === 'not-allowed') enabledByGesture = false; // next tap unlocks again
        else failed = true;
      };
      synth.speak(line);
      lastStatus = 'queued';
      return true;
    } catch (e) { lastStatus = 'error: ' + (e?.message || 'speak failed'); return false; }
  }
  // queue: true adds the line after whatever is speaking (used for commentary after a score call).
  function say(text, { queue = false } = {}) {
    refreshVoices();
    const st = getSettings();
    if (!enabledByGesture || failed || !voice || !env.SpeechSynthesisUtterance || st.announcerEnabled === false || isMuted() || st.masterVolume <= 0 || st.sfxVolume <= 0) {
      if (!queue) cancel();
      if (st.announcerEnabled !== false) lastStatus = !enabledByGesture ? 'waiting for a tap' : !voice ? 'no voice' : (isMuted() || st.masterVolume <= 0 || st.sfxVolume <= 0) ? 'muted' : 'blocked';
      return false;
    }
    if (!queue) {
      const wasBusy = busy();
      cancel();
      if (wasBusy) {
        // Chrome drops a speak() made in the same tick as cancel(), so queue behind the 60ms settle timer in FIFO order.
        pendingQueue.push(text);
        delayTimer = setTimeout(() => { delayTimer = 0; flushPending(); }, 60);
        return true;
      }
      return speakNow(text);
    }
    if (delayTimer) {
      if (pendingQueue.length < 3) pendingQueue.push(text);
      return true;
    }
    return speakNow(text);
  }
  function status() {
    if (getSettings().announcerEnabled === false) return 'Voice off. Score calls remain on screen.';
    if (!synth || !env.SpeechSynthesisUtterance || failed || !voice) return 'No English voice found on this browser. Score calls are shown on screen.';
    return (voice.localService ? 'Low-pitched synthetic score calls, using an installed English voice. ' : 'Low-pitched synthetic score calls, using your browser\'s online English voice. ') + 'Sound varies by device. Play never waits for speech. Voice: ' + (voice.name || voice.lang) + ' (' + voice.lang + '). Last line: ' + lastStatus + '.';
  }
  function voiceInfo() { refreshVoices(); return voice ? { name: voice.name || '', lang: voice.lang, local: !!voice.localService } : null; }
  return { say, cancel, unlock, status, voiceInfo, busy, destroy() { cancel(); env.document?.removeEventListener?.('visibilitychange', onVisibility); synth?.removeEventListener?.('voiceschanged', refreshVoices); } };
}
