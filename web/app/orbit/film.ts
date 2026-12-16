// Seconds at rest, before the camera flies to the next mark.
export const film = [
  { id: "intro", name: "Overview", hold: 1.9 },
  { id: "noise", name: "Distractions", hold: 2.1 },
  { id: "text", name: "Text to start", hold: 4.2 },
  { id: "draft", name: "Writing in Chrome", hold: 4.6 },
  { id: "design", name: "Creating artwork", hold: 4.3 },
  { id: "work", name: "Your workspace", hold: 2.8 },
  { id: "vision", name: "Bodi Vision", hold: 3.6 },
  { id: "block", name: "Smart blocking", hold: 3.8 },
  { id: "time", name: "Time tracking", hold: 4.5 },
  { id: "week", name: "Weekly progress", hold: 3.4 },
  { id: "group", name: "Group challenges", hold: 4.4 },
  { id: "setup", name: "Setup", hold: 0 },
] as const;

export type Chapter = typeof film[number]["id"];
export const mark = (id: Chapter) => film.findIndex(s => s.id === id);
export const lastMark = film.length - 1;
export const transit = 1.25;

// Express autoplay in scene coordinates too, so manual control can take over
// anywhere along a leg. Hold long enough for the demo inside each shot.
const beats = film.map(({ hold }, i) => ({
  start: film.slice(0, i).reduce((sum, s) => sum + s.hold + transit, 0),
  hold,
}));
export function sceneAt(seconds: number) {
  const next = beats.findIndex(beat => beat.start > seconds);
  if (next < 0) return lastMark;
  const i = Math.max(0, next - 1);
  return i + Math.max(0, (seconds - beats[i].start - beats[i].hold) / transit);
}
export function startAt(position: number) {
  const i = Math.floor(position);
  return beats[i].start + (position === i ? 0 : beats[i].hold + (position-i) * transit);
}

export const standings = [
  { name: "Mia", rank: 2, score: 88, tint: "#80cfff", height: .153 },
  { name: "You", rank: 1, score: 94, tint: "#ffc578", height: .242 },
  { name: "Leo", rank: 3, score: 81, tint: "#b699ff", height: .105 },
] as const;
