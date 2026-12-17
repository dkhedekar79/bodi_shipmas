import "server-only";
import { db } from "./db";
import { DRIVE_MIME, driveAccessToken, driveConfig, listDriveFiles, readDriveExcerpt, type DriveFile } from "./google-drive";
import { HttpError } from "./http";

const settings = "Connect Google Drive and choose files in Bodi Settings on your laptop.";

type DriveIntent = { action: "find" | "open" | "read"; query: string; duration: number | null };
type DriveResult = { reply: string } | { file: DriveFile; connectionId: string; duration: number | null; task: string };

export function parseDriveText(text: string): DriveIntent | null {
  const input = text.trim();
  const command = /^(find|open|read)\s+(?:in|from)(?:\s+google)?\s+drive\s*:\s*(.*)$/i.exec(input);
  const natural = command ? null : /^(find|open|read)\s+(.+?)\s+(?:in|from)\s+(?:my\s+)?(?:google\s+)?drive(?:\s+(and focus for .+))?\.?$/i.exec(input);
  if (!command && !natural) return null;
  const action = (command ?? natural)![1].toLowerCase() as DriveIntent["action"];
  const subject = command ? command[2] : [natural![2], natural![3]].filter(Boolean).join(" ");
  const focus = action === "open" ? /\s+and\s+focus\s+for\s+(\d+)\s*(?:min(?:ute)?s?)\s*\.?$/i.exec(subject) : null;
  return {
    action,
    query: (focus ? subject.slice(0, focus.index) : subject).trim().slice(0, 200),
    duration: focus ? Number(focus[1]) : null,
  };
}

const normalize = (text: string) => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export function matchDriveFiles(files: DriveFile[], query: string) {
  const term = normalize(query);
  if (!term) return [];
  const exact = files.filter(file => normalize(file.name) === term);
  if (exact.length) return exact;
  const words = term.split(" ");
  return files.filter(file => {
    const title = normalize(file.name);
    return words.every(word => title.includes(word));
  });
}

export async function runDriveText(intent: DriveIntent, userId: string | null | undefined): Promise<DriveResult> {
  if (!normalize(intent.query)) return { reply: "Include a title or keywords, like “Find in Drive: Biology Notes”." };
  if (intent.duration !== null && (intent.duration < 1 || intent.duration > 90)) {
    return { reply: "Pick a focus time from 1 to 90 minutes." };
  }
  const config = driveConfig();
  if (!config || !userId) return { reply: settings };
  try {
    const connection = await db().googleDriveConnection(userId);
    if (!connection) return { reply: settings };
    const token = await driveAccessToken(config, userId, connection);
    const { files, truncated } = await listDriveFiles(token);
    if ((await db().googleDriveConnection(userId))?.id !== connection.id) return { reply: settings };
    const matches = matchDriveFiles(files, intent.query);
    if (matches.length === 0) return {
      reply: truncated ? "I didn’t find that title in the first 500 accessible files. Open Bodi Settings to check the connection."
        : "I couldn’t find that among the files you chose in Bodi Settings.",
    };
    const titles = matches.slice(0, 5).map(file => file.name.replace(/\s+/g, " ").slice(0, 100));
    if (intent.action === "find") return { reply: `Found ${titles.join("; ")}${matches.length > 5 || truncated ? " (more files may match)" : ""}. To open one on your laptop, text “Open from Drive:” followed by its title.` };
    if (matches.length > 1 || truncated) {
      const hint = truncated
        ? "There are too many accessible files to check for a unique match. Open Bodi Settings to choose a file."
        : "Use the full title, or open the file from Bodi Settings if the titles are identical.";
      return { reply: `Drive matches: ${titles.join("; ")}. ${hint}` };
    }
    const file = matches[0];
    if (intent.action === "open") {
      return { file, connectionId: connection.id, duration: intent.duration, task: intent.query };
    }
    if (file.mimeType === DRIVE_MIME.pdf) return { reply: "I can open PDFs on your laptop. Text “Open from Drive:” followed by the PDF title." };
    const excerpt = await readDriveExcerpt(token, file);
    if ((await db().googleDriveConnection(userId))?.id !== connection.id) return { reply: settings };
    return { reply: excerpt ? `From ${titles[0]}:\n${excerpt}` : "Google Drive returned no readable text from this file." };
  } catch (error) {
    return { reply: error instanceof HttpError ? error.message : "I couldn’t reach Google Drive. Try again in a moment." };
  }
}
