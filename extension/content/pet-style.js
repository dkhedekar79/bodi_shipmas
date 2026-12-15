// Shared by the pet's closed shadow root, isolated from the site's own styles.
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
  .widget {
    min-width: 76px; display: grid; place-items: center; gap: 1px;
    padding: 0 4px; border: 0; color: inherit; background: none;
  }
  .mascot { width: 70px; height: 70px; object-fit: contain; display: block; user-select: none;
    transform-origin: 50% 90%; animation: float 3s ease-in-out infinite;
    filter: drop-shadow(0 3px 6px #08152c80); }
  .widget:hover .mascot, .widget:focus-visible .mascot { animation: bounce .45s ease both; }
  .widget[data-busy="true"] .mascot { animation: think 1.15s ease-in-out infinite; }
  .pill {
    display: inline-flex; align-items: center; justify-content: center; min-height: 26px;
    min-width: 62px; padding: 3px 9px; background: #10213b; border: 1px solid #839abe70;
    border-radius: 20px; box-shadow: 0 3px 9px #05102350;
    color: #f3f7ff; text-align: center; font-size: 11px; font-weight: 650;
    font-variant-numeric: tabular-nums;
  }
  .widget[data-running="true"] .pill { color: var(--gold); }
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
  @media (max-width: 400px) { .pet { right: 10px; bottom: 9px; } .mascot { width: 52px; height: 52px; } }
  @media (prefers-reduced-motion: reduce) { .pet *, .pet *::before { animation: none !important; } }
`;
