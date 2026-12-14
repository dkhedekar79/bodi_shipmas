import * as T from "three";
import { makeBodi } from "./bodi";

/** A small, independently lit foreground layer over the cabin window. */
export function copilot(canvas: HTMLCanvasElement) {
  const context = canvas.getContext("webgl2", { alpha:true, antialias:true, powerPreference:"low-power" });
  if (!context) return;
  const renderer = new T.WebGLRenderer({ canvas, context, alpha:true, antialias:true });
  renderer.setSize(480,480,false);
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(35,1,.1,30);
  camera.position.z = 10;
  const { figure, pose } = makeBodi();
  scene.add(figure);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let x = 0, y = 0, look = 0, pitch = 0, time = 0, last = 0, frame = 0;
  function track(e: PointerEvent) {
    x = T.MathUtils.clamp((e.clientX / innerWidth - .75)*2,-1,1);
    y = e.clientY / innerHeight - .5;
  }
  function draw(now: number) {
    if (!reduced.matches) frame = requestAnimationFrame(draw);
    if (last && now - last < 32 && !reduced.matches) return;
    const dt = Math.min(.05,(now - last)/1000);
    last = now;
    time += dt;
    const blend = 1 - Math.exp(-dt*5);
    look += (x-look)*blend;
    pitch += (y-pitch)*blend;
    figure.rotation.set(pitch*.42, -.28 + look*.32, .1*Math.sin(time*.87));
    figure.position.set(.18*Math.sin(time*.77),.2*Math.sin(time*1.33),.24*Math.sin(time*.6));
    pose(time, look*.13,.1,0,time*2,1);
    renderer.render(scene,camera);
    canvas.dataset.ready = "";
  }
  function refresh() {
    cancelAnimationFrame(frame);
    if (!document.hidden) frame = requestAnimationFrame(draw);
  }
  refresh();
  reduced.addEventListener("change",refresh);
  document.addEventListener("visibilitychange",refresh);
  window.addEventListener("pointermove",track,{passive:true});
  return () => {
    cancelAnimationFrame(frame);
    window.removeEventListener("pointermove",track);
    document.removeEventListener("visibilitychange",refresh);
    reduced.removeEventListener("change",refresh);
    scene.traverse(o => {
      if (o instanceof T.Mesh) { o.geometry.dispose(); o.material.dispose(); }
    });
    renderer.dispose();
  };
}
