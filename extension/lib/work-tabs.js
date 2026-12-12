export async function returnToWork({ tabs, windows }, source, workTabs) {
  const current = await tabs.get(source.id).catch(() => null);
  if (!current || current.url !== source.url || (current.pendingUrl && current.pendingUrl !== current.url)) return false;

  for (const work of workTabs) {
    if (work.id === current.id) continue;
    const tab = await tabs.get(work.id).catch(() => null);
    if (!tab || tab.url !== work.url || (tab.pendingUrl && tab.pendingUrl !== tab.url)) continue;
    try {
      await tabs.update(tab.id, { active: true });
      if (tab.windowId !== current.windowId) await windows.update(tab.windowId, { focused: true });
    } catch { continue; }
    await closeIfUnchanged(tabs, source);
    return true;
  }

  const previous = workTabs.find(work => work.id === current.id && work.url !== current.url);
  await tabs.create({ windowId: current.windowId, active: true, ...(previous ? { url: previous.url } : {}) });
  await closeIfUnchanged(tabs, source);
  return true;
}

async function closeIfUnchanged(tabs, source) {
  const tab = await tabs.get(source.id).catch(() => null);
  if (tab?.url === source.url && (!tab.pendingUrl || tab.pendingUrl === tab.url)) await tabs.remove(source.id);
}
