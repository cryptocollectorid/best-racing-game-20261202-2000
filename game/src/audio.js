// Sound, synthesized live with WebAudio: no audio files, nothing to download. An
// engine hum whose pitch follows the player's speed, a hiss when the tyres slide,
// short beeps for the countdown lights and a little fanfare at the finish. Every
// call is a no-op until the player has pressed a key or clicked (the browser only
// lets sound start after a gesture), and M mutes it all.

export function createAudio() {
  let context = null;
  let engineOsc = null;
  let engineGain = null;
  let skidGain = null;
  let muted = false;

  function ensure() {
    if (context) return true;
    try {
      const AudioContext = window.AudioContext ?? window.webkitAudioContext;
      if (!AudioContext) return false;
      context = new AudioContext();
      engineOsc = context.createOscillator();
      engineOsc.type = 'sawtooth';
      engineOsc.frequency.value = 55;
      engineGain = context.createGain();
      engineGain.gain.value = 0;
      const filter = context.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 700;
      engineOsc.connect(filter);
      filter.connect(engineGain);
      engineGain.connect(context.destination);
      engineOsc.start();
      // Tyre hiss: looped white noise through a bandpass, silent until a slide.
      const length = context.sampleRate;
      const buffer = context.createBuffer(1, length, context.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
      const noise = context.createBufferSource();
      noise.buffer = buffer;
      noise.loop = true;
      const band = context.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = 900;
      skidGain = context.createGain();
      skidGain.gain.value = 0;
      noise.connect(band);
      band.connect(skidGain);
      skidGain.connect(context.destination);
      noise.start();
      return true;
    } catch {
      return false;
    }
  }

  function beep(frequency, seconds, when = 0, volume = 0.16) {
    if (!ensure() || muted) return;
    try {
      if (context.state === 'suspended') void context.resume();
      const osc = context.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = frequency;
      const gain = context.createGain();
      gain.gain.setValueAtTime(volume, context.currentTime + when);
      gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + when + seconds);
      osc.connect(gain);
      gain.connect(context.destination);
      osc.start(context.currentTime + when);
      osc.stop(context.currentTime + when + seconds + 0.02);
    } catch {
      // Sound is garnish: a failure here must never break the race.
    }
  }

  return {
    /** Call on any key press or click so the browser unlocks sound. */
    unlock() {
      if (ensure() && context.state === 'suspended') void context.resume();
    },
    /** Engine pitch and tyre hiss follow the player's speed and slide, each frame. */
    update(speed, slip, racing) {
      if (!context || muted) return;
      try {
        const target = racing ? 0.028 + Math.min(0.05, speed * 0.00006) : 0;
        engineGain.gain.setTargetAtTime(target, context.currentTime, 0.08);
        engineOsc.frequency.setTargetAtTime(52 + speed * 0.32, context.currentTime, 0.06);
        const skidding = Math.abs(slip) > 130 && speed > 240;
        skidGain.gain.setTargetAtTime(skidding ? 0.05 : 0, context.currentTime, 0.05);
      } catch {
        // Ignore audio errors mid-race.
      }
    },
    /** One light's beep; the green light is higher and longer. */
    countdownBeep(green) {
      beep(green ? 880 : 440, green ? 0.35 : 0.12);
    },
    /** Three rising notes at the finish line. */
    fanfare() {
      beep(523, 0.16, 0);
      beep(659, 0.16, 0.16);
      beep(784, 0.4, 0.32);
    },
    toggleMute() {
      muted = !muted;
      if (context) {
        try {
          engineGain.gain.value = 0;
          skidGain.gain.value = 0;
        } catch {
          // Ignore.
        }
      }
      return muted;
    },
    get muted() {
      return muted;
    },
  };
}
