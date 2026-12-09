"use client";

/**
 * The Buzz effect: the window shakes (or flashes, for people who prefer reduced motion) and a
 * short buzz plays. The sound is synthesised, so there is no audio file to load. Browsers only
 * allow sound after the person has clicked or typed on the page, which they usually have.
 */

let audio: AudioContext | null = null;

function playBuzzSound() {
  try {
    audio ??= new AudioContext();
    if (audio.state === "suspended") void audio.resume();
    const ctx = audio;
    const now = ctx.currentTime;
    const gain = ctx.createGain();
    gain.connect(ctx.destination);
    // Three quick pulses of a low, rough tone, like a phone vibrating on a desk.
    for (let i = 0; i < 3; i++) {
      const start = now + i * 0.16;
      const osc = ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(140, start);
      osc.frequency.linearRampToValueAtTime(110, start + 0.12);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, start);
      g.gain.linearRampToValueAtTime(0.18, start + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, start + 0.13);
      osc.connect(g).connect(gain);
      osc.start(start);
      osc.stop(start + 0.14);
    }
  } catch {
    /* no audio available */
  }
}

let lastBuzz = 0;

export function triggerBuzz() {
  // Several buzzes arriving together feel like one.
  const now = Date.now();
  if (now - lastBuzz < 1500) return;
  lastBuzz = now;

  playBuzzSound();
  navigator.vibrate?.([120, 60, 120]);

  const root = document.body;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const cls = reduce ? "buzz-flash" : "buzz-shake";
  root.classList.remove("buzz-shake", "buzz-flash");
  void root.offsetWidth; // restart the animation if one is running
  root.classList.add(cls);
  root.dataset.buzzed = String(now);
  window.setTimeout(() => root.classList.remove(cls), 900);
}
