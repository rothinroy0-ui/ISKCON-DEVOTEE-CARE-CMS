export function playTempleChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;
    [528, 660, 792].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);
      gain.gain.setValueAtTime(0.08, now + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.7);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.72);
    });
  } catch {
    // ignore audio context errors
  }
}

export function stopWelcomeAudio() {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

export function playWelcomeAudio(userName, { onStart, onEnd } = {}) {
  playTempleChime();
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(
      `Hare Krishna ${userName || ''}! Welcome to ISKCON Durgapur, Radhapur Devotee Care.`
    );
    utter.rate = 0.92;
    utter.pitch = 1.05;
    if (onEnd) {
      utter.onend = onEnd;
      utter.onerror = onEnd;
    }
    if (onStart) onStart();
    window.speechSynthesis.speak(utter);
  } else {
    if (onStart) onStart();
    if (onEnd) setTimeout(onEnd, 1800);
  }
}
