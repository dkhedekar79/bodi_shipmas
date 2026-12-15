// A page left open through an extension upgrade can throw synchronously,
// before sendMessage has returned a promise. Do not retry a mutating request.
export async function sendToBodi(message) {
  try {
    if (chrome.runtime?.id) return await chrome.runtime.sendMessage(message);
  } catch { /* The worker restarted or this page belongs to an old install. */ }
  return { ok: false, error: "disconnected", message: "Reload this page to reconnect to Bodi." };
}
