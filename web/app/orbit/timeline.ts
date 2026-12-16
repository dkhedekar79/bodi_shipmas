import { mark, sceneAt, startAt } from "./film";
import { route } from "./flight";
import type { orbitScene } from "./scene";

const clamp = (n: number) => Math.min(1, Math.max(0, n));
function ease(a: number, b: number, p: number) {
  const v = clamp((p - a) / (b - a));
  return v * v * (3 - 2 * v);
}

/** A single playhead drives camera, objects, copy and chapter controls in either direction. */
export function timeline(root: HTMLElement, change: (i: number) => void, onPlay: (running: boolean) => void) {
  const stage = root.querySelector<HTMLElement>(".orbit-stage")!;
  const canvas = stage.querySelector("canvas")!;
  const scenes = Array.from(root.querySelectorAll<HTMLElement>(".chapter"));
  const end = scenes.length - 1;
  const design = mark("design");
  const mobile = matchMedia("(max-aspect-ratio: 1/1)");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const layers = stage.querySelectorAll("canvas");
  let world: ReturnType<typeof orbitScene>;
  let current = -1, frame = 0, elapsed = 0, last = 0;
  let position = 0, total = 0, playing = false, destroyed = false;
  let x = 0, y = 0, mx = 0, my = 0;
  let seconds = 0, paused = false, lastScroll = window.scrollY, settle = 0;
  let destination: number | null = null;
  let suspended = false;
  let velocity = 0;
  function fallback(p: number) {
    const mark = route(p,mobile.matches);
    stage.style.setProperty("--flight-x", mark.x*100+"%");
    stage.style.setProperty("--flight-y", mark.y*100+"%");
    stage.style.setProperty("--flight-height", mark.height*100+"dvh");
  }

  function seek(p: number) {
    const active = Math.round(p);
    if (current !== active) {
      current = active;
      scenes.forEach((scene, i) => { scene.inert = i !== active; });
      change(active);
    }
    stage.style.setProperty("--travel", (Math.sin(p * Math.PI / end)).toFixed(4));
    stage.style.setProperty("--sky-x", (-4 * Math.sin(p * 1.06) * Math.sin(p * Math.PI / end)).toFixed(3) + "%");
    stage.style.setProperty("--sky-turn", (-4 * Math.sin(p * 1.25) * Math.sin(p * Math.PI / end)).toFixed(3) + "deg");
    for (let i = 0; i < scenes.length; i++) {
      const s = scenes[i];
      const local = p - i;
      const show = local > -.81 && local < (i === design ? .96 : .81);
      if (show !== s.hasAttribute("data-visible")) s.toggleAttribute("data-visible", show);
      // Start the spring when the caption becomes legible, even on a slow scroll.
      const cued = Math.abs(local) < .31 || (show && s.hasAttribute("data-cued"));
      if (cued !== s.hasAttribute("data-cued")) s.toggleAttribute("data-cued", cued);
      if (!show) continue;
      if (i === design) {
        const dock = ease(.11, .9, local);
        s.style.setProperty("--dock", dock.toFixed(4));
        s.style.setProperty("--arc", Math.sin(Math.PI * dock).toFixed(4));
        s.style.setProperty("--dissolve", ease(.73, .95, local).toFixed(4));
      }
      const incoming = ease(-.79, -.055, local);
      const outgoing = ease(.16, .81, local);
      s.style.setProperty("--in", incoming.toFixed(4));
      s.style.setProperty("--out", outgoing.toFixed(4));
      s.style.setProperty("--phase", local.toFixed(4));
      s.style.setProperty("--read", (ease(-.49, -.14, local) * (1 - ease(.18, .49, local))).toFixed(4));
    }
  }

  function play(run: boolean) {
    clearTimeout(settle);
    if (run && !paused) {
      const cursor = clamp(window.scrollY / total) * end;
      seconds = startAt(Math.abs(cursor - Math.round(cursor)) < .04 ? Math.round(cursor) : cursor);
    }
    paused = false;
    last = performance.now();
    playing = run;
    if (run) { destination = null; schedule(); }
    onPlay(run);
  }
  function jump(i: number) {
    play(false);
    destination = i;
    window.scrollTo({ top: total * i / end, behavior: reduced.matches ? "instant" : "smooth" });
  }
  function step(delta: number) {
    const from = destination ?? Math.max(0, current);
    jump(Math.min(end, Math.max(0, from + delta)));
  }
  function navigate(event: KeyboardEvent) {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    if (event.target instanceof HTMLElement &&
      (event.target.isContentEditable || event.target.closest("input, select, textarea, [role=slider], dialog"))) return;
    event.preventDefault();
    if (!event.repeat) step(event.key === "ArrowRight" ? 1 : -1);
  }
  // Never park between two captions when someone releases the wheel midway.
  function scroll() {
    if (paused && window.scrollY !== lastScroll) play(false);
    schedule();
    clearTimeout(settle);
    const forward = window.scrollY > lastScroll;
    lastScroll = window.scrollY;
    if (playing || reduced.matches || destination !== null) return;
    const phase = clamp(window.scrollY / total) * end;
    if (Math.abs(phase - Math.round(phase)) < .33) return;
    settle = window.setTimeout(() => jump(forward ? Math.ceil(phase) : Math.floor(phase)), 240);
  }

  function advance(now: number) {
    frame = 0;
    const dt = Math.min(.1, Math.max(0, (now - last) * .001));
    last = now;
    if (paused) return;
    elapsed = reduced.matches ? 0 : elapsed + dt;
    if (playing) {
      seconds += dt;
      const next = sceneAt(seconds);
      const top = total * next / end;
      if (Math.abs(window.scrollY - top) >= .5) window.scrollTo({ top, behavior: "instant" });
      if (next === end) play(false);
    }
    const raw = clamp(window.scrollY / total) * end;
    // A short hold at each mark gives each composition room to settle.
    const target = Math.floor(raw) + ease(.035, .965, raw % 1);
    const before = position;
    // Critically damped pursuit keeps trackpad steps and fast jumps from teleporting the model.
    if (reduced.matches || current < 0 || (Math.abs(target-position)<.0001 && Math.abs(velocity)<.002)) {
      position = reduced.matches ? Math.round(target) : target;
      velocity = 0;
    } else {
      const steps = Math.max(1,Math.ceil(dt*120));
      const tick = dt/steps;
      for(let i=0; i<steps; i++) {
        const limit = Math.min(3, 1.22 + Math.abs(target-position)*.7);
        velocity += ((target-position)*169 - velocity*26)*tick;
        velocity = Math.max(-limit,Math.min(limit,velocity));
        position = Math.min(end,Math.max(0,position+velocity*tick));
      }
    }
    if (destination !== null && Math.abs(position - destination) < .005) destination = null;
    if (!world || suspended) fallback(position);
    if (position !== before || current < 0) seek(position);
    if (Math.abs(x - mx) + Math.abs(y - my) > .001 || reduced.matches) {
      mx += (x - mx) * .12;
      my += (y - my) * .12;
      stage.style.setProperty("--mx", mx.toFixed(4));
      stage.style.setProperty("--my", my.toFixed(4));
    }
    if (!suspended) {
      world?.draw(position, elapsed, mx, my, mobile.matches);
    }
    if ((!reduced.matches && !suspended && world) || playing || (position !== target || Math.abs(x - mx) + Math.abs(y - my) > .001) && !reduced.matches) schedule();
  }
  function schedule() {
    if (!frame && !document.hidden && !destroyed) frame = requestAnimationFrame(advance);
  }
  function resize() {
    total = Math.max(1, root.offsetHeight - stage.offsetHeight);
    fallback(position);
    schedule();
  }
  function move(event: PointerEvent) {
    if (event.pointerType !== "mouse" || reduced.matches) return;
    x = event.clientX / innerWidth * 2 - 1;
    y = 1 - event.clientY / innerHeight * 2;
    schedule();
  }
  function stop(event?: Event) {
    if (event instanceof KeyboardEvent && !["ArrowDown", "ArrowUp", "PageUp", "PageDown", "Home", "End"].includes(event.key)) return;
    destination = null;
    if (playing || paused) play(false);
  }
  function contextLost() {
    suspended = true;
    fallback(position);
    canvas.removeAttribute("data-ready");
  }
  function restore() {
    suspended = false;
    schedule();
  }
  function mode() {
    stop();
    x = y = mx = my = 0;
    resize();
  }
  function visibility() {
    if (document.hidden) { cancelAnimationFrame(frame); frame = 0; }
    else { last = performance.now(); schedule(); }
  }
  resize();
  const interrupt = ["wheel", "touchmove", "keydown"];
  interrupt.forEach(name => window.addEventListener(name, stop, { passive: true }));
  window.addEventListener("keydown", navigate);
  window.addEventListener("pointermove", move, { passive: true });
  window.addEventListener("scroll", scroll, { passive: true });
  layers.forEach(layer => {
    layer.addEventListener("webglcontextlost", contextLost);
    layer.addEventListener("webglcontextrestored", restore);
  });
  window.addEventListener("resize", resize);
  document.addEventListener("visibilitychange", visibility);
  reduced.addEventListener("change", mode);
  import("./scene").then(({ orbitScene }) => {
    if (destroyed) return;
    world = orbitScene(canvas, schedule);
    schedule();
  }).catch(() => { /* The static renders and native scroll remain available. */ });
  return {
    jump,
    step,
    replay() {
      window.scrollTo({ top: 0, behavior: "instant" });
      position = velocity = 0;
      seek(0);
      play(true);
    },
    play(run: boolean) {
      play(run);
      paused = !run;
    },
    destroy() {
      destroyed = true;
      cancelAnimationFrame(frame);
      interrupt.forEach(name => window.removeEventListener(name, stop));
      window.removeEventListener("keydown", navigate);
      window.removeEventListener("pointermove", move);
      clearTimeout(settle);
      window.removeEventListener("scroll", scroll);
      layers.forEach(layer => {
        layer.removeEventListener("webglcontextlost", contextLost);
        layer.removeEventListener("webglcontextrestored", restore);
      });
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", visibility);
      reduced.removeEventListener("change", mode);
      world?.dispose();
    },
  };
}
