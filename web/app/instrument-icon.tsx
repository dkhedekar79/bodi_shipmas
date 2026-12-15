const paths = {
  dashboard: "M3 10 12 3l9 7v9a2 2 0 0 1-2 2h-4v-7H9v7H5a2 2 0 0 1-2-2z",
  planner: "M7 2v4m10-4v4M3 10h18M5 4h14q2 0 2 2v13q0 2-2 2H5q-2 0-2-2V6q0-2 2-2Zm2 11 3 3 6-5",
  lockin: "M20.8 9a9 9 0 1 1-6-6M16 12a4 4 0 1 1-4-4m0 4 8-8m-3-1v4h4",
  progress: "M4 20v-7m5 7V8m5 12V4m5 16V10",
  challenges: "M15 20v-1a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v1M12 7.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0Zm4-3a3.5 3.5 0 0 1 0 6.5m2 3a5 5 0 0 1 4 5v1",
  account: "M3 7h8m5 0h5M3 17h3m5 0h10M16 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Zm-5 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Z",
  time: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l3 2",
  devices: "M11 17H4q-2 0-2-2V6q0-2 2-2h13v2M8 17v3m-3 0h6m4-11h6q1 0 1 1v10q0 1-1 1h-6q-1 0-1-1V10q0-1 1-1Zm3 9h.1",
  arrow: "M4 12h16m-6-6 6 6-6 6",
  star: "M11 4c-.7 5.6-2.4 7.3-8 8 5.6.7 7.3 2.4 8 8 .7-5.6 2.4-7.3 8-8-5.6-.7-7.3-2.4-8-8Zm8-2v5m-2.5-2.5h5",
};
export function Icon({ name, size = 18 }: { name: keyof typeof paths; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}
