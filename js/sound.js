/* ==========================================================================
   SNGK. — Subtle Synthesized Brand Audio Feedback (Default: MUTED)
   Zero external audio files; ultra-soft Web Audio API micro-interactions
   ========================================================================== */

(function () {
  'use strict';

  const STORAGE_SOUND = 'sngk_flagship_sound_enabled';
  let ctx = null;
  let enabled = false;

  try {
    enabled = localStorage.getItem(STORAGE_SOUND) === '1';
  } catch {
    enabled = false;
  }

  function ensureCtx() {
    if (!enabled) return null;
    if (!ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      ctx = new AudioCtx();
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function playTone(freqStart, freqEnd, duration, gainPeak, type = 'sine') {
    const c = ensureCtx();
    if (!c) return;
    try {
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freqStart, c.currentTime);
      osc.frequency.exponentialRampToValueAtTime(freqEnd, c.currentTime + duration);

      gain.gain.setValueAtTime(0.0001, c.currentTime);
      gain.gain.linearRampToValueAtTime(gainPeak, c.currentTime + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + duration);

      osc.connect(gain);
      gain.connect(c.destination);
      osc.start();
      osc.stop(c.currentTime + duration + 0.02);
    } catch {
      // silently ignore autoplay blocks
    }
  }

  function playWhoosh() {
    const c = ensureCtx();
    if (!c) return;
    try {
      const len = Math.floor(c.sampleRate * 0.14);
      const buffer = c.createBuffer(1, len, c.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / len);
      }
      const noise = c.createBufferSource();
      noise.buffer = buffer;

      const filter = c.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(420, c.currentTime);
      filter.frequency.exponentialRampToValueAtTime(1400, c.currentTime + 0.13);
      filter.Q.value = 1.6;

      const gain = c.createGain();
      gain.gain.setValueAtTime(0.0001, c.currentTime);
      gain.gain.linearRampToValueAtTime(0.032, c.currentTime + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.14);

      noise.connect(filter);
      filter.connect(gain);
      gain.connect(c.destination);
      noise.start();
    } catch {
      // silently ignore
    }
  }

  window.SNGK_SOUND = {
    isEnabled: () => enabled,
    setEnabled(val) {
      enabled = Boolean(val);
      try { localStorage.setItem(STORAGE_SOUND, enabled ? '1' : '0'); } catch {}
      if (enabled) playTone(520, 740, 0.09, 0.03);
      return enabled;
    },
    toggle() {
      return this.setEnabled(!enabled);
    },
    click() {
      playTone(640, 420, 0.045, 0.022, 'triangle');
    },
    flip() {
      playWhoosh();
    },
    enter() {
      playTone(180, 440, 0.24, 0.028, 'sine');
    },
    add() {
      playTone(540, 880, 0.09, 0.025, 'sine');
    }
  };
})();
