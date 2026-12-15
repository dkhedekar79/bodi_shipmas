// Styles for the floating Bodi's closed shadow root, isolated from the site's own styles.
globalThis.__bodiPetStyles = `
  :host {
    all: initial !important;
    position: fixed !important;
    inset: 0 !important;
    pointer-events: none !important;
    z-index: 2147483645 !important;
  }
  *, *::before, *::after { box-sizing: border-box; }
  [hidden] { display: none !important; }
  .pet {
    position: absolute; right: 20px; bottom: 16px;
    color: #eff3ff; font: 13px/1.45 system-ui, sans-serif; color-scheme: dark;
    --muted: #aab9d2; --gold: #ffda9e;
    display: grid; justify-items: end; gap: 7px;
  }
  button, input { font: inherit; }
  button { cursor: pointer; }
  button:disabled { cursor: default; opacity: .48; }
  :is(button, input, a):focus-visible { outline: 2px solid #80baff; outline-offset: 3px; }
  .pet > :is(.widget, .panel) { pointer-events: auto; }
  .pet.passive > :is(.widget, .panel) { pointer-events: none; }
  .pet.left { justify-items: start; }
  .pet.top > .widget { order: -1; }
  .pet.dragging .mascot { animation: none; transform: scale(1.06); cursor: grabbing; }
  .widget {
    touch-action: none;
    display: block; padding: 0; margin: 0; border: 0; color: inherit; background: none; box-shadow: none;
    border-radius: 0; appearance: none; -webkit-tap-highlight-color: transparent;
  }
  .mascot { width: 84px; height: 84px; object-fit: contain; display: block; user-select: none;
    transform-origin: 50% 90%; animation: float 3s ease-in-out infinite;
    filter: drop-shadow(0 3px 6px #08152c80); }
  .widget:hover .mascot, .widget:focus-visible .mascot { animation: bounce .45s ease both; }
  .widget[data-busy="true"] .mascot { animation: think 1.15s ease-in-out infinite; }
  .widget[data-running="true"] .mascot { filter: drop-shadow(0 3px 6px #08152c80) drop-shadow(0 0 10px #94f1d566); }
  .card {
    pointer-events: none; width: 286px; padding: 13px 15px; border-radius: 17px;
    background: linear-gradient(145deg, #1c2943f5, #101a2df5); border: 1px solid #566986;
    box-shadow: 0 14px 40px #050a19aa; animation: emerge .16s ease-out both;
  }
  .card dl { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; margin: 0; }
  .card dt { color: var(--muted); font-size: 10px; letter-spacing: .1em; text-transform: uppercase; }
  .card dd { margin: 2px 0 0; color: #fff; font-size: 15px; font-weight: 650; }
  .card small { display: block; color: var(--muted); font-size: 11px; margin-top: 8px; }
  .live { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; padding-bottom: 8px; margin-bottom: 8px; border-bottom: 1px solid #8ba2c92b; }
  .live-task { color: #dce7fa; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .live-time { color: var(--gold); font-size: 15px; font-variant-numeric: tabular-nums; }
  .panel {
    display: grid; grid-template-rows: auto minmax(0, 1fr) auto; width: min(328px, calc(100vw - 35px));
    height: min(322px, calc(100dvh - 126px)); min-height: 0;
    overflow: hidden; background: linear-gradient(145deg, #202d47, #121e33 67%, #10192b);
    border: 1px solid #566986; border-radius: 19px;
    box-shadow: 0 16px 48px #050a19aa, inset 0 1px #a8c1f020;
    animation: emerge .19s ease-out both;
  }
  header { min-width: 0; display: grid; grid-template-columns: 33px minmax(0, 1fr) auto auto; align-items: center;
    gap: 7px; padding: 10px 10px 9px; border-bottom: 1px solid #8ba2c92b; }
  .avatar { width: 33px; height: 33px; border-radius: 9px; background: #ffffff0c; }
  .name { display: block; color: #fff; font-size: 14px; font-weight: 700; }
  .status { display: block; color: var(--muted); font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .header-btn { display: grid; place-items: center; background: #ffffff0e; color: #dce7fa; border: 0; border-radius: 8px; padding: 3px 7px; min-height: 27px; }
  .header-btn:hover { background: #ffffff22; }
  .chat { min-height: 0; display: flex; flex-direction: column; gap: 8px; overflow: auto; overscroll-behavior: contain; padding: 10px; scrollbar-width: thin; }
  .message { padding: 7px 10px; max-width: 93%; align-self: flex-start; border-radius: 11px; background: #ffffff14; color: #eef3ff; white-space: pre-wrap; overflow-wrap: anywhere; }
  .message.me { align-self: flex-end; background: var(--gold); color: #172238; }
  .message a { color: #a6d1ff; text-underline-offset: .15em; }
  .message.me a { color: inherit; }
  .notice { color: var(--muted); font-size: 12px; padding: 2px 1px; }
  .compose { display: flex; align-items: center; gap: 6px; margin: 0 9px 9px; padding: 3px 4px 3px 9px;
    border: 1px solid #61728c75; border-radius: 12px; background: #0c1425; }
  input { width: 100%; min-width: 0; padding: 4px 1px; color: #f3f7ff; border: 0; background: none; }
  input::placeholder { color: var(--muted); }
  .send, .connect { background: var(--gold); color: #172238; border: 0; border-radius: 9px; font-weight: 700; }
  .send { width: 28px; height: 28px; flex: 0 0 28px; }
  .connect { margin: 0 10px 10px; padding: 7px; }
  @keyframes float { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-4px); } }
  @keyframes think { 0%,100% { transform: rotate(-3deg); } 50% { transform: rotate(3deg); } }
  @keyframes bounce { 30% { transform: translateY(-8px) rotate(-6deg); } 72% { transform: translateY(1px) scale(1.04,.96); } }
  @keyframes emerge { from { opacity: 0; translate: 0 6px; } to { opacity: 1; translate: 0 0; } }
  @media (max-width: 400px) { .pet { right: 10px; bottom: 9px; } .mascot { width: 60px; height: 60px; } }
  @media (prefers-reduced-motion: reduce) { .pet *, .pet *::before { animation: none !important; } }
`;
