// Frame clock for Bodi Vision. Timers in a dedicated worker keep firing when the
// Vision tab is in the background, where page timers and rAF are heavily throttled.
let id = null;
self.onmessage = (e) => {
  if (id !== null) clearInterval(id);
  id = null;
  const interval = Number(e.data?.interval);
  if (interval > 0) id = setInterval(() => self.postMessage(performance.now()), interval);
};
