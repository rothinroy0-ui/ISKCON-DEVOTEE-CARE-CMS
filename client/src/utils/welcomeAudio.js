const VOICE_STORAGE_KEY = 'cms_portal_welcome_voice';

// Female / natural English voices get a higher score so the greeting sounds
// warm by default, with Indian English preferred first.
const FEMALE_HINTS = [
  'female',
  'heera',
  'neerja',
  'veena',
  'kalpana',
  'swara',
  'zira',
  'aria',
  'jenny',
  'samantha',
  'karen',
  'moira',
  'tessa',
  'fiona',
  'victoria',
  'susan',
  'hazel',
  'serena',
  'allison',
  'ava',
  'catherine',
];
const MALE_HINTS = [
  'male',
  'ravi',
  'prabhat',
  'david',
  'mark',
  'george',
  'daniel',
  'alex',
  'fred',
  'james',
  'ryan',
  'guy',
  'oliver',
];

function scoreVoice(voice, index) {
  const name = String(voice.name || '').toLowerCase();
  const lang = String(voice.lang || '').toLowerCase().replace('_', '-');
  let score = 0;

  if (lang === 'en-in') score += 60;
  else if (lang.startsWith('en-gb')) score += 36;
  else if (lang.startsWith('en-us')) score += 28;
  else if (lang.startsWith('en-au')) score += 22;
  else if (lang.startsWith('en')) score += 18;
  else score -= 40;

  if (FEMALE_HINTS.some((hint) => name.includes(hint))) score += 32;
  if (MALE_HINTS.some((hint) => name.includes(hint))) score -= 26;
  if (name.includes('google')) score += 12;
  if (name.includes('natural') || name.includes('neural')) score += 10;
  if (name.includes('premium') || name.includes('enhanced')) score += 6;
  if (voice.localService === false) score += 4;
  if (voice.default) score += 2;

  // Stable tie-breaker, keeps the original getVoices() order.
  return score * 1000 - index;
}

export function voiceId(voice) {
  return `${voice.name}::${voice.lang}`;
}

export function getEnglishVoices() {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  let voices = [];
  try {
    voices = window.speechSynthesis.getVoices() || [];
  } catch {
    voices = [];
  }
  return voices
    .filter((voice) => String(voice.lang || '').toLowerCase().startsWith('en'))
    .map((voice) => ({
      id: voiceId(voice),
      name: voice.name,
      lang: voice.lang,
      label: `${String(voice.name).replace(/^(Microsoft|Google)\s+/i, '')} · ${voice.lang}`,
      raw: voice,
    }));
}

export function getStoredVoiceId() {
  try {
    return localStorage.getItem(VOICE_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function setStoredVoiceId(id) {
  try {
    if (id) localStorage.setItem(VOICE_STORAGE_KEY, id);
    else localStorage.removeItem(VOICE_STORAGE_KEY);
  } catch {
    // ignore storage failures (private mode)
  }
}

/**
 * Picks the best available voice: the user's saved choice when this device has
 * it, otherwise the warmest Indian-English female voice available.
 */
export function pickVoice() {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  let voices = [];
  try {
    voices = window.speechSynthesis.getVoices() || [];
  } catch {
    voices = [];
  }
  if (!voices.length) return null;

  const stored = getStoredVoiceId();
  if (stored) {
    const match = voices.find((voice) => voiceId(voice) === stored);
    if (match) return match;
  }

  const ranked = voices
    .map((voice, index) => ({ voice, index, score: scoreVoice(voice, index) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);

  if (ranked.length) return ranked[0].voice;

  return voices.find((voice) => voice.default) || voices[0] || null;
}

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
    const voice = pickVoice();
    if (voice) {
      utter.voice = voice;
      utter.lang = voice.lang;
    }
    utter.rate = 0.94;
    utter.pitch = 1;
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
