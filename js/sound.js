/* ==========================================================================
   SNGK. — Ambient Background Music Player + Subtle Micro SFX
   Letakkan file MP3 kamu di: assets/bg-music.mp3
   (Bisa juga override lewat SNGK_STORE_CONFIG.musicUrl)
   ========================================================================== */

(function () {
  'use strict';

  const STORAGE_MUSIC = 'sngk_flagship_music_muted';
  const DEFAULT_URL = 'assets/bg-music.mp3';
  const TARGET_VOLUME = 0.28; // Volume nyaman (28%) — bisa diubah 0.0 s/d 1.0

  let audio = null;
  let fadeTimer = null;
  let isPlaying = false;
  let userMuted = false;

  try {
    userMuted = localStorage.getItem(STORAGE_MUSIC) === '1';
  } catch {
    userMuted = false;
  }

  function getMusicUrl() {
    const cfg = window.SNGK_STORE_CONFIG || {};
    return (cfg.musicUrl && String(cfg.musicUrl).trim()) || DEFAULT_URL;
  }

  function ensureAudio() {
    if (audio) return audio;
    audio = new Audio(getMusicUrl());
    audio.loop = true;
    audio.preload = 'metadata';
    audio.volume = 0;

    audio.addEventListener('play', () => {
      isPlaying = true;
      syncUI();
    });
    audio.addEventListener('pause', () => {
      isPlaying = false;
      syncUI();
    });
    audio.addEventListener('error', () => {
      // File belum ditaruh di assets/bg-music.mp3 — gagal dengan rapi tanpa error mengganggu
      isPlaying = false;
      syncUI();
    });
    return audio;
  }

  function fadeVolume(target, durationMs, onDone) {
    if (!audio) return;
    clearInterval(fadeTimer);
    const steps = 16;
    const stepMs = Math.max(15, Math.round(durationMs / steps));
    const startVol = audio.volume;
    const delta = target - startVol;
    let i = 0;
    fadeTimer = setInterval(() => {
      i++;
      const next = startVol + (delta * i) / steps;
      audio.volume = Math.max(0, Math.min(1, next));
      if (i >= steps) {
        clearInterval(fadeTimer);
        audio.volume = Math.max(0, Math.min(1, target));
        if (typeof onDone === 'function') onDone();
      }
    }, stepMs);
  }

  function syncUI() {
    const btn = document.getElementById('sound-toggle-btn');
    if (btn) {
      btn.classList.toggle('is-on', isPlaying && !userMuted);
      btn.setAttribute('aria-pressed', String(isPlaying && !userMuted));
    }
    document.getElementById('sound-icon-off')?.classList.toggle('hidden', isPlaying && !userMuted);
    document.getElementById('sound-icon-on')?.classList.toggle('hidden', !(isPlaying && !userMuted));
  }

  function startMusic() {
    if (userMuted) return false;
    const el = ensureAudio();
    const promise = el.play();
    if (promise && typeof promise.then === 'function') {
      promise
        .then(() => {
          isPlaying = true;
          fadeVolume(TARGET_VOLUME, 700);
          syncUI();
        })
        .catch(() => {
          // Diblok autoplay browser atau file belum ada
          isPlaying = false;
          syncUI();
        });
    }
    return true;
  }

  function pauseMusic() {
    if (!audio) {
      isPlaying = false;
      syncUI();
      return;
    }
    fadeVolume(0, 320, () => {
      audio.pause();
      isPlaying = false;
      syncUI();
    });
  }

  window.SNGK_SOUND = {
    isEnabled: () => isPlaying && !userMuted,
    isMuted: () => userMuted,
    startOnEnter() {
      if (!userMuted) startMusic();
    },
    toggle() {
      if (isPlaying && !userMuted) {
        userMuted = true;
        try { localStorage.setItem(STORAGE_MUSIC, '1'); } catch {}
        pauseMusic();
        return false;
      }
      userMuted = false;
      try { localStorage.setItem(STORAGE_MUSIC, '0'); } catch {}
      startMusic();
      return true;
    },
    setTrack(url) {
      if (!url) return;
      const wasPlaying = isPlaying;
      if (audio) {
        audio.pause();
        audio.src = url;
        audio.load();
      } else {
        window.SNGK_STORE_CONFIG = window.SNGK_STORE_CONFIG || {};
        window.SNGK_STORE_CONFIG.musicUrl = url;
      }
      if (wasPlaying && !userMuted) startMusic();
    },
    // Soft no-op hooks kept compatible with app.js
    click() {},
    flip() {},
    enter() {
      if (!userMuted) startMusic();
    },
    add() {}
  };
})();
