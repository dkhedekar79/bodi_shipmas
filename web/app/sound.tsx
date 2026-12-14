"use client";
import { useEffect, useRef, useState } from "react";

export default function Sound() {
  const audio = useRef<AudioContext | null>(null);
  const [on, setOn] = useState(false);
  useEffect(() => () => { void audio.current?.close(); }, []);
  function toggle() {
    if (audio.current) {
      void audio.current.close();
      audio.current = null;
      setOn(false);
      return;
    }
    const ctx = new AudioContext();
    audio.current = ctx;
    const gain = ctx.createGain();
    gain.connect(ctx.destination);
    gain.gain.setValueAtTime(0, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(.055, ctx.currentTime + 1.4);
    [110, 164.81, 220.35, 277.18, 329.63, 493.88, 659.25].forEach((hz, i) => {
      const osc = ctx.createOscillator(), voice = ctx.createGain(), swell = ctx.createOscillator(), depth = ctx.createGain();
      osc.frequency.value = hz;
      voice.gain.value = .46 / (1 + i * .43);
      swell.frequency.value = .038 + i * .011;
      depth.gain.value = voice.gain.value * .94;
      swell.connect(depth).connect(voice.gain);
      osc.connect(voice).connect(gain);
      swell.start();
      osc.start();
    });
    void ctx.resume();
    setOn(true);
  }
  return (
    <button type="button" className="sound" aria-pressed={on} onClick={toggle}>
      <span className="wave" aria-hidden="true">{[5, 12, 20, 10, 16, 8, 4].map(h => <i key={h} style={{height:h}} />)}</span>
      Sound {on ? "on" : "off"}
    </button>
  );
}
