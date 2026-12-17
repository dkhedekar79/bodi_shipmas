import "server-only";
import { db } from "./db";
import { connectorAccess, connectorConfig } from "./connector-oauth";
import { connectorNames, type Connector, type ConnectorItem } from "./connector-types";
import { HttpError } from "./http";

type Lookup = { items: ConnectorItem[]; limited?: boolean };
const match = (value: string, term: string) => value.toLowerCase().includes(term.toLowerCase());
const day = 86_400_000;

async function get<T>(url: URL, token: string): Promise<T> {
  const result = await fetch(url, {
    headers: { authorization: `Bearer ${token}` }, cache: "no-store",
    signal: AbortSignal.timeout(5500), redirect: "error",
  });
  if (result.status === 401 || result.status === 403) {
    throw new HttpError(409, "connector_access", "The provider denied access. Reconnect in Settings or check your workspace permissions.");
  }
  if (result.status === 429) throw new HttpError(429, "connector_limit", "The provider has limited requests. Try again in a minute.");
  if (!result.ok) throw new HttpError(502, "connector_unavailable", "The provider couldn’t respond. Try again in a moment.");
  return result.json() as Promise<T>;
}

function urlFor(base: string, params: Record<string, string> = {}) {
  const url = new URL(base);
  url.search = new URLSearchParams(params).toString();
  return url;
}

function knownLink(value: string | undefined, origin: string) {
  try {
    const url = new URL(value ?? "");
    return url.origin === origin && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

type Course = { id: string; name: string };
type Assignment = {
  title: string; alternateLink?: string;
  dueDate?: { year: number; month: number; day: number };
  dueTime?: { hours?: number; minutes?: number };
};

function assignmentDate(work: Assignment) {
  if (!work.dueDate) return null;
  const { year, month, day } = work.dueDate;
  return new Date(Date.UTC(year, month - 1, day, work.dueTime ? (work.dueTime.hours ?? 0) : 23, work.dueTime ? (work.dueTime.minutes ?? 0) : 59));
}

async function assignments(token: string, query: string): Promise<Lookup> {
  const base = "https://classroom.googleapis.com/v1/courses";
  const courses: Course[] = [];
  let cursor = "";
  for (let page = 0; page < 3; page++) {
    const result = await get<{ courses?: Course[]; nextPageToken?: string }>(urlFor(base, {
      courseStates: "ACTIVE", studentId: "me", pageSize: "40", ...(cursor && { pageToken: cursor }),
      fields: "courses(id,name),nextPageToken",
    }), token);
    courses.push(...(result.courses ?? []));
    cursor = result.nextPageToken ?? "";
    if (!cursor) break;
  }
  // If the text names a course, prioritize that course rather than scanning unrelated classes.
  const named = query ? courses.filter(course => match(course.name, query)) : [];
  const relevant = named.length ? named : courses;
  let limited = !!cursor || relevant.length > 12;
  const rows: (ConnectorItem & { due: number })[] = [];
  const now = Date.now();
  for (let offset = 0; offset < Math.min(relevant.length, 12); offset += 4) {
    const group = await Promise.all(relevant.slice(offset, Math.min(offset + 4, 12)).map(async course => {
      const url = urlFor(`${base}/${encodeURIComponent(course.id)}/courseWork`, {
        courseWorkStates: "PUBLISHED", orderBy: "updateTime desc", pageSize: "60",
        fields: "courseWork(title,alternateLink,dueDate,dueTime),nextPageToken",
      });
      const result = await get<{ courseWork?: Assignment[]; nextPageToken?: string }>(url, token);
      if (result.nextPageToken) limited = true;
      return (result.courseWork ?? []).flatMap(work => {
        const link = knownLink(work.alternateLink, "https://classroom.google.com");
        if (!link || (query && !named.length && !match(work.title, query))) return [];
        const due = assignmentDate(work);
        if (!query && (!due || due.getTime() < now || due.getTime() > now + 14 * day)) return [];
        return [{ title: work.title, url: link, due: due?.getTime() ?? Infinity,
          note: due ? `${course.name} · Due ${due.toISOString().slice(0, 10)} (UTC)` : course.name }];
      });
    }));
    rows.push(...group.flat());
  }
  return { items: rows.sort((a, b) => a.due - b.due).slice(0, 30).map(({ title, url, note }) => ({ title, url, note })), limited: limited || rows.length > 30 };
}

async function meetings(token: string, query: string): Promise<Lookup> {
  type Meeting = { summary?: string; hangoutLink?: string; start?: { dateTime?: string };
    conferenceData?: { conferenceSolution?: { key?: { type?: string } }; entryPoints?: { entryPointType?: string; uri?: string }[] } };
  const now = Date.now();
  const url = urlFor("https://www.googleapis.com/calendar/v3/calendars/primary/events", {
    timeMin: new Date(now).toISOString(), timeMax: new Date(now + 7 * day).toISOString(), singleEvents: "true",
    orderBy: "startTime", maxResults: "100",
    fields: "items(summary,hangoutLink,start(dateTime),conferenceData(conferenceSolution(key(type)),entryPoints(entryPointType,uri))),nextPageToken",
  });
  const result = await get<{ items?: Meeting[]; nextPageToken?: string }>(url, token);
  const items = (result.items ?? []).flatMap(event => {
    const entry = event.conferenceData?.conferenceSolution?.key?.type === "hangoutsMeet"
      ? event.conferenceData.entryPoints?.find(point => point.entryPointType === "video")?.uri : undefined;
    const link = knownLink(event.hangoutLink ?? entry, "https://meet.google.com");
    const title = event.summary || "Google Meet";
    if (!link || (query && !match(title, query))) return [];
    const start = event.start?.dateTime ? new Date(event.start.dateTime) : null;
    return [{ title, url: link, note: start && Number.isFinite(start.getTime()) ? start.toISOString().slice(0, 16).replace("T", " ") + " UTC" : undefined }];
  });
  return { items: items.slice(0, 30), limited: !!result.nextPageToken || items.length > 30 };
}

async function slack(token: string, team: string, query: string): Promise<Lookup> {
  type SlackResponse = { ok: boolean; error?: string };
  async function request<T>(method: string, params: Record<string, string>) {
    const result = await get<T & SlackResponse>(urlFor(`https://slack.com/api/${method}`, params), token);
    if (!result.ok) {
      if (["invalid_auth", "token_revoked", "missing_scope"].includes(result.error ?? "")) {
        throw new HttpError(409, "connector_access", "Reconnect Slack in Bodi Settings or check workspace approval.");
      }
      throw new HttpError(502, "connector_failed", "Slack couldn’t return that result.");
    }
    return result;
  }
  const parsed = /^(#[a-z0-9_-]+)(?:\s+(.+))?$/i.exec(query);
  const channelName = parsed?.[1].slice(1) ?? query;
  const keyword = parsed?.[2];
  const channels: { id: string; name: string; is_private?: boolean }[] = [];
  let cursor = "";
  for (let page = 0; page < 5; page++) {
    const result = await request<{
      channels?: typeof channels; response_metadata?: { next_cursor?: string };
    }>("users.conversations", {
      types: "public_channel", exclude_archived: "true", limit: "100", ...(cursor && { cursor }),
    });
    channels.push(...(result.channels ?? []));
    cursor = result.response_metadata?.next_cursor ?? "";
    if (!cursor) break;
  }
  const eligible = channels.filter(channel => !channel.is_private && /^[A-Z0-9]+$/.test(channel.id)
    && (parsed ? channel.name === channelName.toLowerCase() : match(channel.name, channelName)));
  if (!keyword) return { items: eligible.slice(0, 30).map(channel => ({
    title: `#${channel.name}`, url: `https://app.slack.com/client/${team}/${channel.id}`,
  })), limited: !!cursor || eligible.length > 30 };
  const channel = eligible[0];
  if (!channel) return { items: [], limited: !!cursor };
  const history = await request<{ messages?: { type: string; text?: string; ts: string }[]; has_more?: boolean }>(
    "conversations.history", { channel: channel.id, limit: "15" });
  // Slack permits one recent history request per minute for new unlisted installs. Local matching uses just this response.
  const found = (history.messages ?? []).find(item => item.type === "message" && /^\d+\.\d+$/.test(item.ts) && match(item.text ?? "", keyword));
  if (!found) return { items: [], limited: !!history.has_more };
  const { permalink } = await request<{ permalink: string }>("chat.getPermalink", { channel: channel.id, message_ts: found.ts });
  const link = new URL(permalink);
  if (link.protocol !== "https:" || !link.hostname.endsWith(".slack.com") || link.username || link.password ||
      !link.pathname.startsWith(`/archives/${channel.id}/`)) throw new HttpError(502, "connector_link", "Slack didn’t return a usable message link.");
  return { items: [{ title: `Recent message in #${channel.name}`, url: link.href }] };
}

async function discord(token: string, query: string): Promise<Lookup> {
  const servers = await get<{ id: string; name: string }[]>(urlFor("https://discord.com/api/v10/users/@me/guilds", { limit: "200" }), token);
  const items = servers.filter(server => /^\d{16,22}$/.test(server.id) && match(server.name, query))
    .map(server => ({ title: server.name, url: `https://discord.com/channels/${server.id}` }));
  return { items: items.slice(0, 30), limited: items.length > 30 };
}

export async function lookupConnector(provider: Connector, userId: string, query: string) {
  const config = connectorConfig(provider);
  if (!config) throw new HttpError(503, "connector_disabled", `${connectorNames[provider]} isn’t enabled on this installation.`);
  const connection = (await db().connectorConnections(userId)).find(row => row.provider === provider);
  if (!connection) throw new HttpError(409, "connector_missing", `Connect ${connectorNames[provider]} in Bodi Settings first.`);
  const tokens = await connectorAccess(config, userId, connection);
  let results: Lookup;
  switch (provider) {
    case "classroom": results = await assignments(tokens.access, query); break;
    case "meet": results = await meetings(tokens.access, query); break;
    case "slack": results = await slack(tokens.access, tokens.team!, query); break;
    case "discord": results = await discord(tokens.access, query); break;
  }
  if (!(await db().connectorConnections(userId)).some(row => row.id === connection.id)) {
    throw new HttpError(409, "connector_disconnected", "The connection was removed.");
  }
  return { ...results, connectionId: connection.id };
}
