import { api } from "../lib/api.js";

export function phoneChannelLabel(channel) {
  return channel === "whatsapp" ? "WhatsApp" : "iMessage";
}

export function bindPhoneConnection(trigger, panel, send) {
  const choices = panel.querySelector("[data-phone-choices]");
  const options = [...choices.querySelectorAll("[data-channel]")];
  const disconnect = panel.querySelector("[data-phone-disconnect]");
  const note = panel.querySelector("[role=status]");
  let connected = false;
  let channels = {};
  let busy = false;

  function updateControls() {
    trigger.disabled = busy;
    choices.hidden = connected;
    disconnect.hidden = !connected;
    disconnect.disabled = busy;
    for (const option of options) option.disabled = busy || channels[option.dataset.channel] !== true;
  }

  function setOpen(open) {
    panel.hidden = !open;
    trigger.setAttribute("aria-expanded", String(open));
  }

  async function loadChannels() {
    channels = {};
    busy = true;
    note.textContent = "Checking available channels…";
    updateControls();
    try {
      const status = await api.status();
      channels = status.messagingChannels ?? {};
      const unavailable = options.filter(option => channels[option.dataset.channel] !== true);
      note.textContent = unavailable.length === options.length
        ? "Phone messaging isn’t available on this deployment."
        : unavailable.length ? `${phoneChannelLabel(unavailable[0].dataset.channel)} isn’t available on this deployment.` : "";
    } catch {
      note.textContent = "Couldn’t check available channels. Close and reopen phone setup to try again.";
    } finally {
      busy = false;
      updateControls();
    }
  }

  trigger.addEventListener("click", async () => {
    const open = panel.hidden;
    setOpen(open);
    if (open && !connected) await loadChannels();
  });

  for (const option of options) option.addEventListener("click", async () => {
    const channel = option.dataset.channel;
    busy = true;
    note.textContent = `Opening ${phoneChannelLabel(channel)} setup…`;
    updateControls();
    try {
      const result = await send({ type: "connect-phone", channel });
      if (result?.ok) setOpen(false);
      else note.textContent = result?.message || "Couldn’t open phone setup. Try again.";
    } catch {
      note.textContent = "Couldn’t open phone setup. Try again.";
    } finally {
      busy = false;
      updateControls();
    }
  });

  disconnect.addEventListener("click", async () => {
    busy = true;
    note.textContent = "Disconnecting your phone…";
    updateControls();
    try {
      const result = await send({ type: "disconnect-phone" });
      if (result?.ok) {
        connected = false;
        await loadChannels();
      } else {
        note.textContent = result?.message || "Couldn’t disconnect your phone. Try again.";
      }
    } catch {
      note.textContent = "Couldn’t disconnect your phone. Try again.";
    } finally {
      busy = false;
      updateControls();
    }
  });

  return (connections) => {
    const verified = connections?.phoneVerified === true;
    if (verified === connected) return;
    connected = verified;
    note.textContent = "";
    if (!busy) setOpen(false);
    updateControls();
  };
}
