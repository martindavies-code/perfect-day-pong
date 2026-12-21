function isEnGB(v) {
  return /^en[-_]GB(?:\b|[-_]|$)/i.test(v?.lang || '')
    || /\b(united kingdom|uk english|british|great britain)\b/i.test(v?.name || '');
}
function isEn(v) {
  return /^en(?:\b|[-_]|$)/i.test(v?.lang || '');
}
function isMaleHint(v) {
  return /\b(male|daniel|arthur|oliver|malcolm|george|ryan|alfie|thomas|jamie|brian|alan|peter|graham|harry|charles|edward|nigel|hugh)\b|(?:^|[-_])(gbb|gbd|rjs)(?:$|[-_])/i.test(`${v?.name || ''} ${v?.voiceURI || ''}`);
}
function isFemaleHint(v) {
  return /\b(female|serena|martha|kate|stephanie|hazel|susan|libby|sonia|maisie|amy|emma|fiona|claire|victoria|alice)\b|(?:^|[-_])(gba|gbc|gbg)(?:$|[-_])/i.test(`${v?.name || ''} ${v?.voiceURI || ''}`);
}
function isPoshUkMale(v) {
  return /\b(daniel|arthur|george|oliver|malcolm|ryan|google uk english male)\b|(?:^|[-_])(rjs|gbd|gbb)(?:$|[-_])/i.test(`${v?.name || ''} ${v?.voiceURI || ''}`);
}

export function selectAnnouncerVoice(voices = []) {
  let best = null;
  let bestScore = -1;
  for (const v of voices) {
    if (!v) continue;
    const gb = isEnGB(v);
    if (!gb && !isEn(v)) continue;
    const male = isMaleHint(v);
    const female = isFemaleHint(v);
    let score = gb ? 100 : 0;
    if (gb) {
      if (male) score += 40 + (isPoshUkMale(v) ? 5 : 0);
      else if (female) score -= 15;
    } else {
      if (male) score += 20;
      else if (female) score -= 10;
    }
    if (v.localService) score += 10;
    if (score > bestScore) {
      bestScore = score;
      best = v;
    }
  }
  return best;
}

/** Optional browser speech (on-device voice preferred). The game downloads no audio and runs no voice service. */
export function createScoreAnnouncer(getSettings, isMuted, env = globalThis) {
  const synth = env.speechSynthesis;
  let enabledByGesture = false;
  let failed = false;
  let voice = null;
  function refreshVoices() {
    try {
      const voices = synth?.getVoices?.() || [];
      // Always prefer British English (en-GB / en_GB) over non-UK English, and posh male
      // UK voices above female/generic ones regardless of device locale.
      voice = selectAnnouncerVoice(voices);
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
      line.lang = (voice.lang || 'en-GB').replace(/_/g, '-');
      line.pitch = isMaleHint(voice) ? 0.90 : 0.72;
      line.rate = 1.0;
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
    return (voice.localService ? 'British English score calls, using an installed English voice. ' : 'British English score calls, using your browser\'s online English voice. ') + 'Sound varies by device. Play never waits for speech. Voice: ' + (voice.name || voice.lang) + ' (' + voice.lang + '). Last line: ' + lastStatus + '.';
  }
  function voiceInfo() { refreshVoices(); return voice ? { name: voice.name || '', lang: voice.lang, local: !!voice.localService } : null; }
  return { say, cancel, unlock, status, voiceInfo, busy, destroy() { cancel(); env.document?.removeEventListener?.('visibilitychange', onVisibility); synth?.removeEventListener?.('voiceschanged', refreshVoices); } };
}
