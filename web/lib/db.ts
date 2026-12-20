import "server-only";
import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "crypto";
import { Pool } from "pg";
import { PgStore, pgPoolConfig } from "./db-pg";
import type { Connector } from "./connector-types";
import type { Challenge } from "./challenges";

export type Status = "active" | "break" | "completed" | "stopped";
export type TimerVersion = Pick<SessionRow, "status" | "ends_at">;
export type MessagingChannel = "messages" | "whatsapp";
export type MessagingIdentity = {
  channel: MessagingChannel; address: string; phone: string | null; chatId: string;
};
export interface SessionRow {
  id: string; web_token_hash: string; task: string; duration: number; status: Status;
  started_at: string; ends_at: string; expires_at: string;
  pairing_hash: string | null; pairing_expires_at: string | null; pairing_used_at: string | null;
  last_reminder_at: string | null; reminder_count: number; created_at: string;
  user_id?: string | null;
}
export interface UserRow {
  id: string; name: string | null;
  terms_version: string; terms_accepted_at: string; onboarded_at: string | null;
  current_session_id: string | null; created_at: string;
  /** How the user wants Bodi to sound (free text, up to 300 characters). Absent until the column exists. */
  personality?: string | null;
}
export interface ConnectionRow {
  id: string; session_id: string; device: "extension" | "phone"; token_hash: string | null;
  phone_e164: string | null; verified_at: string | null; consent_at: string | null; revoked_at: string | null;
  last_seen_at: string | null; vision_enabled: boolean;
  verify_code_hash: string | null; verify_expires_at: string | null; verify_attempts: number; created_at: string;
  messaging_channel: MessagingChannel | null; messaging_address: string | null; messaging_chat_id: string | null;
}
export interface EventRow {
  id: string; session_id: string; event_id: string; type: string; data: Record<string, unknown>;
  occurred_at: string; created_at: string;
}
export interface CommandRow {
  id: string; session_id: string; type: string; payload: Record<string, unknown>;
  status: "draft" | "pending" | "executed" | "failed"; source: string; created_at: string; expires_at: string;
  acked_at: string | null; error: string | null; provider_message_id: string | null;
}
type NewCommand = Omit<CommandRow, "id" | "created_at" | "acked_at" | "error" | "status"> &
  { status?: "draft" | "pending" };

export interface GoogleDriveConnection {
  id: string;
  encrypted_token: string;
}

export type ConnectorConnection = GoogleDriveConnection & { provider: Connector };

export interface Store {
  kind: "postgres" | "supabase" | "memory";
  createSession(r: Omit<SessionRow, "id" | "created_at" | "last_reminder_at" | "reminder_count">): Promise<SessionRow>;
  sessionByWebHash(h: string): Promise<SessionRow | null>;
  sessionById(id: string): Promise<SessionRow | null>;
  connectionByTokenHash(h: string): Promise<ConnectionRow | null>;
  /** Atomically consume an unused, unexpired pairing code. */
  consumePairing(h: string, nowIso: string): Promise<SessionRow | null>;
  rotatePairing(sessionId: string, h: string, expiresIso: string): Promise<void>;
  /** Update session subject to any status and timer version guards. Returns the updated row or null. */
  updateSession(id: string, patch: Partial<SessionRow>, notStatus?: Status, timer?: TimerVersion): Promise<SessionRow | null>;
  /** Atomic reminder claim: cooldown + cap. */
  claimReminder(id: string, nowIso: string, cooldownBeforeIso: string, cap: number): Promise<boolean>;
  insertConnection(r: Partial<ConnectionRow> & { session_id: string; device: ConnectionRow["device"] }): Promise<ConnectionRow>;
  updateConnection(id: string, patch: Partial<ConnectionRow>): Promise<void>;
  listConnections(sessionId: string): Promise<ConnectionRow[]>;
  revokeExtensions(sessionId: string, nowIso: string): Promise<void>;
  revokePhoneElsewhere(e164: string, keepId: string, nowIso: string): Promise<void>;
  activePhoneByE164(e164: string): Promise<ConnectionRow | null>;
  activePhoneByAddress(channel: MessagingChannel, address: string): Promise<ConnectionRow | null>;
  issuePhoneInvite(sessionId: string, hash: string, expiresAt: string): Promise<void>;
  claimPhoneInvite(hash: string, identity: MessagingIdentity): Promise<ConnectionRow | null>;
  clearPhoneInvite(sessionId: string): Promise<void>;
  /** Diagnostics: last inbound webhook per channel. Returns null if the table is missing (old schema). */
  recordWebhook(channel: string, result: string): Promise<void>;
  lastWebhooks(): Promise<{ channel: string; result: string; received_at: string }[] | null>;
  /** One row per sender who has ever texted Bodi (phone_users). Who and when only, never content. */
  recordPhoneUser(sender: string, channel: MessagingChannel): Promise<void>;
  /** Insert event; returns false on duplicate (session_id,event_id). */
  insertEvent(r: Omit<EventRow, "id" | "created_at">): Promise<boolean>;
  hasEvent(sessionId: string, eventId: string): Promise<boolean>;
  /** The session's newest events, without the per-minute "activity" reports (read those with eventsForSessions). */
  listEvents(sessionId: string, limit: number): Promise<EventRow[]>;
  insertCommand(r: NewCommand): Promise<CommandRow>;
  smsCommand(sessionId: string, providerMessageId: string): Promise<CommandRow | null>;
  latestSmsPlan(sessionId: string, verifiedAt: string): Promise<CommandRow | null>;
  queueSmsDraft(sessionId: string, id: string, nowIso: string, expiresIso: string): Promise<boolean>;
  pendingCommands(sessionId: string, nowIso: string): Promise<CommandRow[]>;
  getCommand(sessionId: string, id: string): Promise<CommandRow | null>;
  /** Pending -> executed/failed once. Returns updated row or null if not pending. */
  ackCommand(sessionId: string, id: string, status: "executed" | "failed", error: string | null, nowIso: string): Promise<CommandRow | null>;
  // ---- accounts ----
  /** Returns null when the email is already registered. */
  createUser(r: Omit<UserRow, "id" | "created_at" | "onboarded_at" | "current_session_id">): Promise<UserRow>;
  userById(id: string): Promise<UserRow | null>;
  updateUser(id: string, patch: Partial<Pick<UserRow, "name" | "onboarded_at" | "current_session_id" | "personality">>): Promise<void>;
  /** The chosen personality of the user who owns a session, in one query; null if none (or not set up). */
  personalityForSession(sessionId: string): Promise<string | null>;
  deleteUser(id: string): Promise<void>;
  googleDriveConnection(userId: string): Promise<GoogleDriveConnection | null>;
  connectGoogleDrive(userId: string, connection: GoogleDriveConnection): Promise<boolean>;
  disconnectGoogleDrive(userId: string): Promise<GoogleDriveConnection | null>;
  connectorConnections(userId: string): Promise<ConnectorConnection[]>;
  connectService(userId: string, connection: ConnectorConnection): Promise<boolean>;
  updateServiceToken(userId: string, connection: ConnectorConnection, nextToken: string): Promise<boolean>;
  disconnectService(userId: string, provider: Connector): Promise<ConnectorConnection | null>;
  createLogin(tokenHash: string, userId: string, expiresIso: string): Promise<void>;
  userByLogin(tokenHash: string, nowIso: string): Promise<UserRow | null>;
  deleteLogin(tokenHash: string): Promise<void>;
  extendLogin(tokenHash: string, expiresIso: string): Promise<void>;
  sessionIdsForUser(userId: string): Promise<string[]>;
  /** The newest `limit` events of the given types across sessions since a time, returned oldest first. */
  eventsForSessions(sessionIds: string[], types: string[], sinceIso: string, limit: number): Promise<EventRow[]>;
  createChallenge(userId: string, name: string, code: string): Promise<string | null>;
  joinChallenge(userId: string, code: string): Promise<string | null>;
  listChallenges(userId: string): Promise<Challenge[]>;
}

// ---------------- Supabase ----------------
class SupaStore implements Store {
  kind = "supabase" as const;
  constructor(private sb: SupabaseClient) {}
  private one<T>(r: { data: unknown; error: { message: string } | null }): T | null {
    if (r.error) throw new Error("db: " + r.error.message);
    const d = r.data as T[] | T | null;
    return Array.isArray(d) ? (d[0] ?? null) : d;
  }
  async createSession(r: any) { return this.one<SessionRow>(await this.sb.from("sessions").insert(r).select().single())!; }
  async sessionByWebHash(h: string) { return this.one<SessionRow>(await this.sb.from("sessions").select().eq("web_token_hash", h).limit(1)); }
  async sessionById(id: string) { return this.one<SessionRow>(await this.sb.from("sessions").select().eq("id", id).limit(1)); }
  async connectionByTokenHash(h: string) { return this.one<ConnectionRow>(await this.sb.from("connections").select().eq("token_hash", h).limit(1)); }
  async consumePairing(h: string, now: string) {
    return this.one<SessionRow>(await this.sb.from("sessions").update({ pairing_used_at: now })
      .eq("pairing_hash", h).is("pairing_used_at", null).gt("pairing_expires_at", now).gt("expires_at", now).select());
  }
  async rotatePairing(id: string, h: string, exp: string) {
    const r = await this.sb.from("sessions").update({ pairing_hash: h, pairing_expires_at: exp, pairing_used_at: null }).eq("id", id);
    if (r.error) throw new Error(r.error.message);
  }
  async updateSession(id: string, patch: Partial<SessionRow>, notStatus?: Status, timer?: TimerVersion) {
    let q = this.sb.from("sessions").update(patch).eq("id", id);
    if (notStatus) q = q.neq("status", notStatus);
    if (timer) q = q.eq("status", timer.status).eq("ends_at", timer.ends_at);
    return this.one<SessionRow>(await q.select());
  }
  async claimReminder(id: string, now: string, before: string, cap: number) {
    const cur = await this.sessionById(id);
    if (!cur || cur.reminder_count >= cap) return false;
    const r = await this.sb.from("sessions").update({ last_reminder_at: now, reminder_count: cur.reminder_count + 1 })
      .eq("id", id).eq("reminder_count", cur.reminder_count)
      .or(`last_reminder_at.is.null,last_reminder_at.lt.${before}`).select();
    return !!this.one(r);
  }
  async insertConnection(r: any) { return this.one<ConnectionRow>(await this.sb.from("connections").insert(r).select().single())!; }
  async updateConnection(id: string, patch: any) { const r = await this.sb.from("connections").update(patch).eq("id", id); if (r.error) throw new Error(r.error.message); }
  async listConnections(sid: string) { const r = await this.sb.from("connections").select().eq("session_id", sid); if (r.error) throw new Error(r.error.message); return r.data as ConnectionRow[]; }
  async revokeExtensions(sid: string, now: string) {
    const r = await this.sb.from("connections").update({ revoked_at: now, token_hash: null }).eq("session_id", sid).eq("device", "extension").is("revoked_at", null);
    if (r.error) throw new Error(r.error.message);
  }
  async revokePhoneElsewhere(e164: string, keep: string, now: string) {
    const r = await this.sb.from("connections").update({ revoked_at: now }).eq("phone_e164", e164).eq("device", "phone").is("revoked_at", null).neq("id", keep);
    if (r.error) throw new Error(r.error.message);
  }
  async activePhoneByE164(e164: string) {
    return this.one<ConnectionRow>(await this.sb.from("connections").select().eq("phone_e164", e164).eq("device", "phone")
      .is("messaging_channel", null).is("revoked_at", null).not("verified_at", "is", null).not("consent_at", "is", null).limit(1));
  }
  async activePhoneByAddress(channel: MessagingChannel, address: string) {
    return this.one<ConnectionRow>(await this.sb.from("connections").select().eq("device", "phone")
      .eq("messaging_channel", channel).eq("messaging_address", address)
      .is("revoked_at", null).not("verified_at", "is", null).not("consent_at", "is", null).limit(1));
  }
  async issuePhoneInvite(sid: string, hash: string, expiresAt: string) {
    const r = await this.sb.from("phone_invites").upsert({
      session_id: sid, code_hash: hash, expires_at: expiresAt, connection_id: null,
    }, { onConflict: "session_id" });
    if (r.error) throw new Error(r.error.message);
  }
  async claimPhoneInvite(hash: string, identity: MessagingIdentity) {
    return this.one<ConnectionRow>(await this.sb.rpc("claim_phone_invite", {
      p_hash: hash, p_channel: identity.channel, p_address: identity.address,
      p_phone: identity.phone, p_chat: identity.chatId,
    }));
  }
  async recordWebhook(channel: string, result: string) {
    await this.sb.from("webhook_hits").upsert({ channel, result: result.slice(0, 80), received_at: new Date().toISOString() });
  }
  async recordPhoneUser(sender: string, channel: MessagingChannel) {
    // first_seen_at keeps its insert default: an upsert only overwrites the columns it sends.
    const r = await this.sb.from("phone_users").upsert({ sender, channel, last_message_at: new Date().toISOString() }, { onConflict: "sender" });
    if (r.error) throw new Error(r.error.message);
  }
  async lastWebhooks() {
    const r = await this.sb.from("webhook_hits").select("channel,result,received_at");
    return r.error ? null : (r.data as { channel: string; result: string; received_at: string }[]);
  }
  async clearPhoneInvite(sid: string) {
    const r = await this.sb.from("phone_invites").delete().eq("session_id", sid);
    if (r.error) throw new Error(r.error.message);
  }
  async insertEvent(r: any) {
    const res = await this.sb.from("events").insert(r);
    if (res.error) { if (res.error.code === "23505") return false; throw new Error(res.error.message); }
    return true;
  }
  async hasEvent(sid: string, eid: string) {
    return !!this.one(await this.sb.from("events").select("id").eq("session_id", sid).eq("event_id", eid).limit(1));
  }
  async listEvents(sid: string, limit: number) {
    const r = await this.sb.from("events").select().eq("session_id", sid).neq("type", "activity").order("created_at", { ascending: false }).limit(limit);
    if (r.error) throw new Error(r.error.message); return r.data as EventRow[];
  }
  async insertCommand(r: NewCommand) {
    if (!r.provider_message_id) return this.one<CommandRow>(await this.sb.from("commands").insert(r).select().single())!;
    const saved = this.one<CommandRow>(await this.sb.from("commands")
      .upsert(r, { onConflict: "provider_message_id", ignoreDuplicates: true }).select());
    const command = saved ?? await this.smsCommand(r.session_id, r.provider_message_id);
    if (!command) throw new Error("Cannot read SMS command for this session.");
    return command;
  }
  async smsCommand(sid: string, messageId: string) {
    return this.one<CommandRow>(await this.sb.from("commands").select().eq("session_id", sid)
      .eq("provider_message_id", messageId).limit(1));
  }
  async latestSmsPlan(sid: string, verifiedAt: string) {
    return this.one<CommandRow>(await this.sb.from("commands").select().eq("session_id", sid).eq("source", "sms")
      .in("type", ["setup_workspace", "start_focus"]).gte("created_at", verifiedAt)
      .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(1));
  }
  async queueSmsDraft(sid: string, id: string, now: string, expires: string) {
    return !!this.one(await this.sb.from("commands").update({ status: "pending", expires_at: expires })
      .eq("session_id", sid).eq("id", id).eq("status", "draft").gt("expires_at", now).select("id"));
  }
  async pendingCommands(sid: string, now: string) {
    const r = await this.sb.from("commands").select().eq("session_id", sid).eq("status", "pending").gt("expires_at", now).order("created_at", { ascending: true }).limit(20);
    if (r.error) throw new Error(r.error.message); return r.data as CommandRow[];
  }
  async getCommand(sid: string, id: string) { return this.one<CommandRow>(await this.sb.from("commands").select().eq("session_id", sid).eq("id", id).limit(1)); }
  async ackCommand(sid: string, id: string, status: string, error: string | null, now: string) {
    return this.one<CommandRow>(await this.sb.from("commands").update({ status, error, acked_at: now }).eq("session_id", sid).eq("id", id).eq("status", "pending").select());
  }
  // ---- accounts ----
  async createUser(r: any) {
    const res = await this.sb.from("users").insert(r).select().single();
    if (res.error) throw new Error("db: " + res.error.message);
    return res.data as UserRow;
  }
  async userById(id: string) { return this.one<UserRow>(await this.sb.from("users").select().eq("id", id).limit(1)); }
  async updateUser(id: string, patch: any) { const r = await this.sb.from("users").update(patch).eq("id", id); if (r.error) throw new Error(r.error.message); }
  async personalityForSession(sessionId: string) {
    // sessions and users reference each other twice (user_id, current_session_id): name the join column.
    const r = await this.sb.from("sessions").select("users!user_id(personality)").eq("id", sessionId).limit(1);
    if (r.error) return null; // e.g. the personality column hasn't been added yet: Bodi keeps its default voice
    const u = (r.data?.[0] as unknown as { users?: { personality?: string | null } | { personality?: string | null }[] | null } | undefined)?.users;
    return (Array.isArray(u) ? u[0] : u)?.personality ?? null;
  }
  async deleteUser(id: string) {
    const r1 = await this.sb.from("sessions").delete().eq("user_id", id); if (r1.error) throw new Error(r1.error.message);
    const r2 = await this.sb.from("users").delete().eq("id", id); if (r2.error) throw new Error(r2.error.message);
  }
  async googleDriveConnection(userId: string) {
    return this.one<GoogleDriveConnection>(await this.sb.from("google_drive_connections").select("id, encrypted_token").eq("user_id", userId).limit(1));
  }
  async connectGoogleDrive(userId: string, connection: GoogleDriveConnection) {
    return !!this.one<GoogleDriveConnection>(await this.sb.from("google_drive_connections")
      .upsert({ user_id: userId, ...connection }, { onConflict: "user_id", ignoreDuplicates: true }).select("id"));
  }
  async disconnectGoogleDrive(userId: string) {
    return this.one<GoogleDriveConnection>(await this.sb.from("google_drive_connections")
      .delete().eq("user_id", userId).select("id, encrypted_token"));
  }
  async connectorConnections(userId: string) {
    const r = await this.sb.from("service_connections").select("id, provider, encrypted_token").eq("user_id", userId);
    if (r.error) throw new Error("connector_store_unavailable");
    return r.data as ConnectorConnection[];
  }
  async connectService(userId: string, connection: ConnectorConnection) {
    return !!this.one<ConnectorConnection>(await this.sb.from("service_connections")
      .upsert({ user_id: userId, ...connection }, { onConflict: "user_id,provider", ignoreDuplicates: true }).select("id"));
  }
  async updateServiceToken(userId: string, connection: ConnectorConnection, nextToken: string) {
    return !!this.one<ConnectorConnection>(await this.sb.from("service_connections")
      .update({ encrypted_token: nextToken }).eq("user_id", userId).eq("provider", connection.provider)
      .eq("id", connection.id).eq("encrypted_token", connection.encrypted_token).select("id"));
  }
  async disconnectService(userId: string, provider: Connector) {
    return this.one<ConnectorConnection>(await this.sb.from("service_connections")
      .delete().eq("user_id", userId).eq("provider", provider).select("id, provider, encrypted_token"));
  }
  async createLogin(h: string, userId: string, exp: string) { const r = await this.sb.from("user_logins").insert({ token_hash: h, user_id: userId, expires_at: exp }); if (r.error) throw new Error(r.error.message); }
  async userByLogin(h: string, now: string) {
    // One round trip: the login with its user embedded (user_logins.user_id references users). Every
    // signed-in request starts here, so this saves a database round trip on each page load and poll.
    const r = await this.sb.from("user_logins").select("users(*)").eq("token_hash", h).gt("expires_at", now).limit(1);
    if (!r.error) {
      // PostgREST embeds a many-to-one row as an object; the untyped client calls it an array.
      const u = (r.data?.[0] as unknown as { users?: UserRow | UserRow[] | null } | undefined)?.users;
      return (Array.isArray(u) ? u[0] : u) ?? null;
    }
    const l = this.one<{ user_id: string }>(await this.sb.from("user_logins").select("user_id").eq("token_hash", h).gt("expires_at", now).limit(1));
    return l ? this.userById(l.user_id) : null;
  }
  async deleteLogin(h: string) { await this.sb.from("user_logins").delete().eq("token_hash", h); }
  async extendLogin(h: string, exp: string) { await this.sb.from("user_logins").update({ expires_at: exp }).eq("token_hash", h); }
  async sessionIdsForUser(userId: string) {
    const r = await this.sb.from("sessions").select("id").eq("user_id", userId).limit(200);
    if (r.error) throw new Error(r.error.message); return (r.data as { id: string }[]).map((x) => x.id);
  }
  async eventsForSessions(ids: string[], types: string[], since: string, limit: number) {
    if (!ids.length) return [];
    const r = await this.sb.from("events").select().in("session_id", ids).in("type", types).gte("occurred_at", since)
      .order("occurred_at", { ascending: false }).limit(limit);
    if (r.error) throw new Error(r.error.message); return (r.data as EventRow[]).reverse();
  }
  async createChallenge(userId: string, name: string, code: string) {
    return this.one<string>(await this.sb.rpc("create_group_challenge", { p_user: userId, p_name: name, p_code: code }));
  }
  async joinChallenge(userId: string, code: string) {
    return this.one<string>(await this.sb.rpc("join_group_challenge", { p_user: userId, p_code: code }));
  }
  async listChallenges(userId: string) {
    const { data, error } = await this.sb.rpc("list_group_challenges", { p_user: userId });
    if (error) throw new Error("db: " + error.message);
    return data as Challenge[];
  }
}

// ---------------- In-memory fallback (single instance only; degraded) ----------------
type PhoneInvite = { hash: string; expiresAt: string; connectionId: string | null };
type StoredChallenge = Omit<Challenge, "members"> & { ownerId: string; membership: Map<string, string> };
interface Mem {
  sessions: Map<string, SessionRow>; conns: Map<string, ConnectionRow>; events: EventRow[];
  cmds: Map<string, CommandRow>; phoneInvites?: Map<string, PhoneInvite>;
  users?: Map<string, UserRow>; logins?: Map<string, { user_id: string; expires_at: string }>;
  challenges?: Map<string, StoredChallenge>;
  googleDrive?: Map<string, GoogleDriveConnection>;
  services?: Map<string, Map<Connector, ConnectorConnection>>;
}
export class MemStore implements Store {
  kind = "memory" as const;
  m: Mem = ((globalThis as any).__mem ||= { sessions: new Map(), conns: new Map(), events: [], cmds: new Map() });
  private phoneInvites = (this.m.phoneInvites ??= new Map());
  private challenges = (this.m.challenges ??= new Map());
  private now() { return new Date().toISOString(); }
  async createSession(r: any) { const s = { ...r, id: randomUUID(), created_at: this.now(), last_reminder_at: null, reminder_count: 0 }; this.m.sessions.set(s.id, s); return { ...s }; }
  async sessionByWebHash(h: string) { for (const s of this.m.sessions.values()) if (s.web_token_hash === h) return { ...s }; return null; }
  async sessionById(id: string) { const s = this.m.sessions.get(id); return s ? { ...s } : null; }
  async connectionByTokenHash(h: string) { for (const c of this.m.conns.values()) if (c.token_hash === h) return { ...c }; return null; }
  async consumePairing(h: string, now: string) {
    for (const s of this.m.sessions.values())
      if (s.pairing_hash === h && !s.pairing_used_at && s.pairing_expires_at! > now && s.expires_at > now) { s.pairing_used_at = now; return { ...s }; }
    return null;
  }
  async rotatePairing(id: string, h: string, exp: string) { const s = this.m.sessions.get(id); if (s) Object.assign(s, { pairing_hash: h, pairing_expires_at: exp, pairing_used_at: null }); }
  async updateSession(id: string, patch: Partial<SessionRow>, notStatus?: Status, timer?: TimerVersion) {
    const s = this.m.sessions.get(id); if (!s || (notStatus && s.status === notStatus)) return null;
    if (timer && (s.status !== timer.status || s.ends_at !== timer.ends_at)) return null;
    Object.assign(s, patch); return { ...s };
  }
  async claimReminder(id: string, now: string, before: string, cap: number) {
    const s = this.m.sessions.get(id); if (!s || s.reminder_count >= cap) return false;
    if (s.last_reminder_at && s.last_reminder_at >= before) return false;
    s.last_reminder_at = now; s.reminder_count++; return true;
  }
  private createConnection(r: Partial<ConnectionRow> & { session_id: string; device: ConnectionRow["device"] }) {
    const c: ConnectionRow = { token_hash: null, phone_e164: null, verified_at: null, consent_at: null, revoked_at: null, last_seen_at: null, vision_enabled: false, verify_code_hash: null, verify_expires_at: null, verify_attempts: 0, messaging_channel: null, messaging_address: null, messaging_chat_id: null, ...r, id: randomUUID(), created_at: this.now() };
    this.m.conns.set(c.id, c); return { ...c };
  }
  async insertConnection(r: Partial<ConnectionRow> & { session_id: string; device: ConnectionRow["device"] }) {
    return this.createConnection(r);
  }
  async updateConnection(id: string, patch: any) { const c = this.m.conns.get(id); if (c) Object.assign(c, patch); }
  async listConnections(sid: string) { return [...this.m.conns.values()].filter((c) => c.session_id === sid).map((c) => ({ ...c })); }
  async revokeExtensions(sid: string, now: string) { for (const c of this.m.conns.values()) if (c.session_id === sid && c.device === "extension" && !c.revoked_at) { c.revoked_at = now; c.token_hash = null; } }
  async revokePhoneElsewhere(e: string, keep: string, now: string) { for (const c of this.m.conns.values()) if (c.phone_e164 === e && c.device === "phone" && !c.revoked_at && c.id !== keep) c.revoked_at = now; }
  async activePhoneByE164(e: string) { for (const c of this.m.conns.values()) if (c.phone_e164 === e && c.device === "phone" && !c.messaging_channel && !c.revoked_at && c.verified_at && c.consent_at) return { ...c }; return null; }
  async activePhoneByAddress(channel: MessagingChannel, address: string) {
    const c = [...this.m.conns.values()].find(c => c.device === "phone" && c.messaging_channel === channel &&
      c.messaging_address === address && !c.revoked_at && c.verified_at && c.consent_at);
    return c ? { ...c } : null;
  }
  async issuePhoneInvite(sid: string, hash: string, expiresAt: string) {
    this.phoneInvites.set(sid, { hash, expiresAt, connectionId: null });
  }
  async claimPhoneInvite(hash: string, identity: MessagingIdentity) {
    const invited = [...this.phoneInvites].find(([, invite]) => invite.hash === hash);
    if (!invited) return null;
    const [sessionId, invite] = invited;
    const now = this.now();
    if (invite.expiresAt <= now || (this.m.sessions.get(sessionId)?.expires_at ?? "") <= now) return null;
    if (invite.connectionId) {
      const c = this.m.conns.get(invite.connectionId);
      return c && !c.revoked_at && c.messaging_channel === identity.channel && c.messaging_address === identity.address ? { ...c } : null;
    }
    const connection = this.createConnection({
      session_id: sessionId, device: "phone", phone_e164: identity.phone, consent_at: now, verified_at: now,
      messaging_channel: identity.channel, messaging_address: identity.address, messaging_chat_id: identity.chatId,
    });
    for (const c of this.m.conns.values()) {
      if (c.id === connection.id || c.device !== "phone" || c.revoked_at) continue;
      if (c.session_id === sessionId || (identity.phone && c.phone_e164 === identity.phone) ||
          (c.messaging_channel === identity.channel && c.messaging_address === identity.address)) c.revoked_at = now;
    }
    invite.connectionId = connection.id;
    return connection;
  }
  async clearPhoneInvite(sid: string) { this.phoneInvites.delete(sid); }
  private hits = new Map<string, { channel: string; result: string; received_at: string }>();
  async recordWebhook(channel: string, result: string) { this.hits.set(channel, { channel, result, received_at: new Date().toISOString() }); }
  async lastWebhooks() { return [...this.hits.values()]; }
  phoneUsers = new Map<string, { sender: string; channel: MessagingChannel; first_seen_at: string; last_message_at: string }>();
  async recordPhoneUser(sender: string, channel: MessagingChannel) {
    const now = this.now();
    const seen = this.phoneUsers.get(sender);
    this.phoneUsers.set(sender, { sender, channel, first_seen_at: seen?.first_seen_at ?? now, last_message_at: now });
  }
  async insertEvent(r: any) {
    if (this.m.events.some((e) => e.session_id === r.session_id && e.event_id === r.event_id)) return false;
    this.m.events.push({ ...r, id: randomUUID(), created_at: this.now() }); return true;
  }
  async hasEvent(sid: string, eid: string) { return this.m.events.some((e) => e.session_id === sid && e.event_id === eid); }
  async listEvents(sid: string, limit: number) { return this.m.events.filter((e) => e.session_id === sid && e.type !== "activity").slice(-limit).reverse(); }
  async insertCommand(r: NewCommand) {
    if (r.provider_message_id) {
      for (const c of this.m.cmds.values()) {
        if (c.provider_message_id !== r.provider_message_id) continue;
        if (c.session_id !== r.session_id) throw new Error("Cannot read SMS command for this session.");
        return { ...c };
      }
    }
    const c: CommandRow = { ...r, id: randomUUID(), created_at: this.now(), acked_at: null, error: null, status: r.status ?? "pending" };
    this.m.cmds.set(c.id, c);
    return { ...c };
  }
  async smsCommand(sid: string, messageId: string) {
    const c = [...this.m.cmds.values()].find((c) => c.session_id === sid && c.provider_message_id === messageId);
    return c ? { ...c } : null;
  }
  async latestSmsPlan(sid: string, verifiedAt: string) {
    const c = [...this.m.cmds.values()].findLast((c) => c.session_id === sid && c.source === "sms" &&
      (c.type === "setup_workspace" || c.type === "start_focus") && c.created_at >= verifiedAt);
    return c ? { ...c } : null;
  }
  async queueSmsDraft(sid: string, id: string, now: string, expires: string) {
    const c = this.m.cmds.get(id);
    if (!c || c.session_id !== sid || c.status !== "draft" || c.expires_at <= now) return false;
    Object.assign(c, { status: "pending", expires_at: expires });
    return true;
  }
  async pendingCommands(sid: string, now: string) { return [...this.m.cmds.values()].filter((c) => c.session_id === sid && c.status === "pending" && c.expires_at > now); }
  async getCommand(sid: string, id: string) { const c = this.m.cmds.get(id); return c && c.session_id === sid ? { ...c } : null; }
  async ackCommand(sid: string, id: string, status: any, error: string | null, now: string) {
    const c = this.m.cmds.get(id); if (!c || c.session_id !== sid || c.status !== "pending") return null;
    Object.assign(c, { status, error, acked_at: now }); return { ...c };
  }
  // ---- accounts ----
  private users = (this.m.users ??= new Map());
  private logins = (this.m.logins ??= new Map());
  async createUser(r: any) {
    const u: UserRow = { ...r, id: randomUUID(), created_at: this.now(), onboarded_at: null, current_session_id: null };
    this.users.set(u.id, u); return { ...u };
  }
  async userById(id: string) { const u = this.users.get(id); return u ? { ...u } : null; }
  async updateUser(id: string, patch: any) { const u = this.users.get(id); if (u) Object.assign(u, patch); }
  async personalityForSession(sessionId: string) {
    const userId = this.m.sessions.get(sessionId)?.user_id;
    return (userId && this.users.get(userId)?.personality) || null;
  }
  async deleteUser(id: string) {
    for (const group of this.challenges.values()) {
      if (group.ownerId === id) this.challenges.delete(group.inviteCode);
      else group.membership.delete(id);
    }
    for (const s of [...this.m.sessions.values()]) if (s.user_id === id) {
      this.m.sessions.delete(s.id);
      this.m.events = this.m.events.filter((e) => e.session_id !== s.id);
      for (const c of [...this.m.conns.values()]) if (c.session_id === s.id) this.m.conns.delete(c.id);
    }
    for (const [h, l] of [...this.logins]) if (l.user_id === id) this.logins.delete(h);
    this.driveConnections.delete(id);
    this.services.delete(id);
    this.users.delete(id);
  }
  private driveConnections = (this.m.googleDrive ??= new Map());
  async googleDriveConnection(userId: string) {
    return this.driveConnections.get(userId) ?? null;
  }
  async connectGoogleDrive(userId: string, connection: GoogleDriveConnection) {
    if (!this.users.has(userId) || this.driveConnections.has(userId)) return false;
    this.driveConnections.set(userId, connection);
    return true;
  }
  async disconnectGoogleDrive(userId: string) {
    const connection = this.driveConnections.get(userId) ?? null;
    this.driveConnections.delete(userId);
    return connection;
  }
  private services = (this.m.services ??= new Map());
  async connectorConnections(userId: string) {
    return [...(this.services.get(userId)?.values() ?? [])];
  }
  async connectService(userId: string, connection: ConnectorConnection) {
    if (!this.users.has(userId)) return false;
    const connections = this.services.get(userId) ?? new Map<Connector, ConnectorConnection>();
    if (connections.has(connection.provider)) return false;
    connections.set(connection.provider, connection);
    this.services.set(userId, connections);
    return true;
  }
  async updateServiceToken(userId: string, connection: ConnectorConnection, nextToken: string) {
    const connections = this.services.get(userId);
    const current = connections?.get(connection.provider);
    if (!current || current.id !== connection.id || current.encrypted_token !== connection.encrypted_token) return false;
    connections!.set(connection.provider, { ...current, encrypted_token: nextToken });
    return true;
  }
  async disconnectService(userId: string, provider: Connector) {
    const connections = this.services.get(userId);
    const connection = connections?.get(provider) ?? null;
    connections?.delete(provider);
    return connection;
  }
  async createLogin(h: string, userId: string, exp: string) { this.logins.set(h, { user_id: userId, expires_at: exp }); }
  async userByLogin(h: string, now: string) { const l = this.logins.get(h); return l && l.expires_at > now ? this.userById(l.user_id) : null; }
  async deleteLogin(h: string) { this.logins.delete(h); }
  async extendLogin(h: string, exp: string) { const l = this.logins.get(h); if (l) l.expires_at = exp; }
  async sessionIdsForUser(userId: string) { return [...this.m.sessions.values()].filter((s) => s.user_id === userId).map((s) => s.id); }
  async eventsForSessions(ids: string[], types: string[], since: string, limit: number) {
    const want = new Set(ids), kinds = new Set(types);
    return this.m.events.filter((e) => want.has(e.session_id) && kinds.has(e.type) && e.occurred_at >= since)
      .sort((a, b) => a.occurred_at.localeCompare(b.occurred_at)).slice(-limit);
  }
  async createChallenge(userId: string, name: string, code: string) {
    if (!this.users.has(userId)) throw new Error("db: workspace missing");
    if (this.challenges.has(code)) return null;
    const id = randomUUID();
    this.challenges.set(code, { id, name, inviteCode: code, ownerId: userId, membership: new Map([[userId, this.now()]]) });
    return id;
  }
  async joinChallenge(userId: string, code: string) {
    const group = this.challenges.get(code);
    if (!group) return null;
    if (!this.users.has(userId)) throw new Error("db: workspace missing");
    if (!group.membership.has(userId)) group.membership.set(userId, this.now());
    return group.id;
  }
  async listChallenges(userId: string): Promise<Challenge[]> {
    const now = this.now();
    return [...this.challenges.values()]
      .filter(group => group.membership.has(userId))
      .sort((a, b) => b.membership.get(userId)!.localeCompare(a.membership.get(userId)!) || a.id.localeCompare(b.id))
      .map(({ id, name, inviteCode, membership }) => ({
        id, name, inviteCode,
        members: [...membership].sort(([a, at], [b, bt]) => at.localeCompare(bt) || a.localeCompare(b))
          .map(([id, joinedAt]) => {
            const user = this.users.get(id)!;
            const live = user.current_session_id ? this.m.sessions.get(user.current_session_id) : undefined;
            const timer = live && live.user_id === id && live.status === "active" && live.expires_at > now ? live : null;
            const focusing = timer !== null && timer.ends_at > now;
            const scores = this.m.events.filter(e => e.occurred_at >= joinedAt && e.occurred_at <= now
              && typeof e.data.lockinStartedAt === "string" && typeof e.data.lockinFinishedAt === "string"
              && e.data.lockinFinishedAt >= joinedAt && this.m.sessions.get(e.session_id)?.user_id === id);
            const lockIns = new Set(scores.map(e => `${e.session_id}:${e.data.lockinStartedAt}`));
            if (timer && timer.ends_at <= now && timer.ends_at >= joinedAt && !/^(setting up bodi|getting started)$/i.test(timer.task)) {
              lockIns.add(`${timer.id}:${timer.started_at}`);
            }
            return { id, name: user.name, focusing, lockIns: lockIns.size, joinedAt };
          }).sort((a, b) => b.lockIns - a.lockIns),
      }));
  }
}

function pgStore(databaseUrl: string): Store {
  const pool = new Pool(pgPoolConfig(databaseUrl));
  // An idle connection dropped by the server must not crash the instance; the pool reconnects on next use.
  pool.on("error", (e) => console.warn("db_pool_error", e.message));
  return new PgStore(pool);
}

let store: Store | null = null;
/** DATABASE_URL (plain Postgres) wins, then Supabase, then the in-memory store. */
export function db(): Store {
  if (store) return store;
  const databaseUrl = process.env.DATABASE_URL;
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  store = databaseUrl ? pgStore(databaseUrl)
    : url && key ? new SupaStore(createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }))
    : new MemStore();
  return store;
}
