// Foreground delivery is independent of the server's Web Push delivery status.
const yumeAlarms = (() => {
  const dialog = document.getElementById('alarmDialog');
  const replay = document.getElementById('alarmReplay');
  const message = document.getElementById('alarmMessage');
  const pending = new Map();
  const grace = 10 * 60 * 1000;
  let timer;
  let audio;
  let playing;
  let current;

  function enableSound() {
    try {
      const Context = window.AudioContext || window.webkitAudioContext;
      audio ||= new Context();
      if (audio.state === 'suspended') audio.resume().catch(() => {});
    } catch { /* The dialog and voice controls also work without Web Audio. */ }
  }

  function chime() {
    if (audio?.state !== 'running') return;
    for (const [index, note] of [660, 880, 990, 880].entries()) {
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      const start = audio.currentTime + index * .2;
      oscillator.frequency.value = note;
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(.18, start + .02);
      gain.gain.exponentialRampToValueAtTime(.001, start + .4);
      oscillator.connect(gain).connect(audio.destination);
      oscillator.start(start);
      oscillator.stop(start + .42);
    }
  }

  function stopVoice() {
    playing?.abort();
    playing = null;
  }

  async function playVoice() {
    stopVoice();
    const { signal } = playing = new AbortController();
    const { say, persona } = current;
    if (!say) return;
    try {
      await speakText(say, persona, true, signal);
    } catch {
      if (signal.aborted) return;
      if ('speechSynthesis' in window) {
        const voice = new SpeechSynthesisUtterance(say);
        signal.addEventListener('abort', () => speechSynthesis.cancel(), { once: true });
        speechSynthesis.speak(voice);
        replay.textContent = 'Play device voice';
      } else {
        replay.textContent = 'Retry voice';
      }
    }
  }

  function alreadyShown(item) {
    // Device-local bookkeeping stays outside the cloud-synced account prefix.
    const key = 'yume-alerts:' + sessionForStorage.email.toLowerCase();
    try {
      const storage = Storage.prototype;
      const recent = JSON.parse(storage.getItem.call(localStorage, key) || '[]')
        .filter(entry => entry.at >= Date.now() - grace);
      if (recent.some(entry => entry.id === item.id && entry.at === item.at)) return true;
      recent.push({ id: item.id, at: item.at });
      storage.setItem.call(localStorage, key, JSON.stringify(recent));
    } catch { /* Storage restrictions should never silence an alarm. */ }
    return false;
  }

  function schedule() {
    clearTimeout(timer);
    if (current || !pending.size) return;
    const next = [...pending.values()].sort((a, b) => a.at - b.at)[0];
    const delay = next.at - Date.now();
    if (delay > 0) {
      timer = setTimeout(schedule, Math.min(delay, 2147483647));
      return;
    }
    pending.delete(next.id);
    // One foreground alert per occurrence, including after reload or tab changes.
    if (delay < -grace || alreadyShown(next)) {
      schedule();
      return;
    }
    current = next;
    document.getElementById('alarmTitle').textContent = next.title;
    document.getElementById('alarmTime').textContent = next.persona.name + ' · ' +
      new Date(next.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    message.textContent = next.say;
    replay.hidden = !next.say;
    replay.textContent = 'Play voice';
    dialog.showModal();
    chime();
    if (next.say) playVoice();
  }

  function update(items, replace = false) {
    if (replace) pending.clear();
    for (const item of items) {
      pending.delete(item.id);
      if (item.status !== 'cancelled' && item.at >= Date.now() - grace) pending.set(item.id, item);
    }
    schedule();
  }

  replay.onclick = playVoice;
  dialog.onclose = () => {
    stopVoice();
    current = null;
    schedule();
  };
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) schedule();
  });
  return { update, enableSound, chime };
})();
