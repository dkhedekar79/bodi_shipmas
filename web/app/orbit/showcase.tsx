import type { CSSProperties } from "react";
import { standings } from "./film";

function Pointer() {
  return <span className="agent-pointer">
    <svg viewBox="0 0 24 24" width="24" height="24"><path d="M2 2 22 11 14 14 11 22Z" fill="#6554e8" stroke="white" strokeWidth="1.6" strokeLinejoin="round"/></svg>
    <b>Bodi</b>
  </span>;
}

export function Draft() {
  return <div className="writing" aria-hidden="true">
    <div className="source-page">
      <span>NASA Science</span>
      <b>Saturn facts</b>
      <i/><i/><i/>
    </div>
    <div className="draft-page">
      <div className="doc-bar">
        <svg viewBox="0 0 24 24" fill="none"><path fill="#597ae8" d="M4 1h11l5 5v17H4z"/><path fill="#aec6ff" d="M15 1v6h5z"/><path stroke="white" d="M7 11h10M7 14h10M7 17h7"/></svg>
        Saturn poster <small>Saved ✓</small>
      </div>
      <div className="draft-body">
        <strong>Saturn</strong>
        <span>Its rings look solid from Earth.</span>
        <span>Up close, they’re billions of</span>
        <span>pieces of ice and rock.</span>
        <small>Source · NASA Science</small>
      </div>
      <Pointer />
    </div>
  </div>;
}

export function Design() {
  return <div className="film-studio" aria-hidden="true">
    <div className="print-view">
      <div className="print-art"/>
      <div className="print-scan"/>
      <b>SATURN</b>
      <span>06 &nbsp; / &nbsp; The ringed planet</span>
    </div>
    <div className="prompt-box">
      <div><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="9" cy="9" r="1.7"/><path d="m4 18 5-5 3 3 4-5 5 6"/></svg>Image editor</div>
      <span>Saturn in golden light,</span>
      <span>rings against a starry sky.</span>
      <footer>4 × 5 <b>✦ &nbsp; Generate</b></footer>
      <Pointer />
    </div>
  </div>;
}

const activity = [
  { label: "Working", minutes: 20, color: "#8ae7d2" },
  { label: "Distracted", minutes: 2, color: "#ff9d97" },
  { label: "Idle", minutes: 2, color: "#ffd18a" },
  { label: "Away", minutes: 1, color: "#afa4ff" },
];
const total = activity.reduce((sum, item) => sum + item.minutes, 0);

export function FocusTime() {
  return <div className="time-study" role="img" aria-label="Example session with 20 minutes working, 2 distracted, 2 idle and 1 away.">
    <div className="minute-plot">
      <svg viewBox="0 0 220 220" fill="none">
        <defs>
          <mask id="elapsed-ring">
            <circle className="time-reveal" cx="110" cy="110" r="88" stroke="white" strokeWidth="21" pathLength="100" strokeDasharray="100" />
          </mask>
        </defs>
        <circle cx="110" cy="110" r="102" stroke="#d2dafc8a" strokeWidth="4" pathLength="120" strokeDasharray=".18 1.82" />
        <circle cx="110" cy="110" r="88" stroke="#a5acdc20" strokeWidth="10" />
        <g mask="url(#elapsed-ring)">
          {activity.map(({ label, minutes, color }, i) => {
            const start = activity.slice(0,i).reduce((n,a) => n+a.minutes,0);
            return <circle key={label} cx="110" cy="110" r="88" stroke={color} strokeWidth="10" pathLength={total}
              strokeDasharray={`${minutes-.16} ${total}`} strokeDashoffset={-start} />;
          })}
        </g>
      </svg>
      <strong>{activity[0].minutes * 100 / total}%</strong><span>Focused</span>
    </div>
    <ul>
      {activity.map(({ label, color, minutes }, i) => <li key={label} style={{ "--tone": color, "--row": i } as CSSProperties}>
        <span>{label}</span><strong>{minutes} min</strong>
      </li>)}
    </ul>
  </div>;
}

const weekMinutes = [25, 45, 30, 85, 65, 95, 135];
const peak = Math.max(...weekMinutes);
const weekPoints = weekMinutes.map((minutes, i) => ({
  minutes, day: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][i],
  x: i * 100 / 6, y: 100 - 100 * minutes / peak,
}));

export function Week() {
  const line = weekPoints.map(({ x, y }) => [x, y].join(",")).join(" ");
  return <div className="film-week" role="img" aria-label="Example week with eight hours of focus across seven days.">
    <strong>{weekMinutes.reduce((sum, n) => sum + n, 0) / 60} hours of focus</strong>
    <div className="star-chart">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none">
        <defs>
          <linearGradient id="constellation" x2="0" y2="1">
            <stop stopColor="#97e6ff" stopOpacity=".4"/>
            <stop offset="1" stopColor="#6b45e2" stopOpacity="0"/>
          </linearGradient>
        </defs>
        <polygon points={`0,100 ${line} 100,100`} fill="url(#constellation)"/>
        <polyline points={line} fill="none" stroke="#b0f0ff" strokeWidth="2" vectorEffect="non-scaling-stroke"/>
      </svg>
      {weekPoints.map(({x,y,day,minutes},i) =>
        <div className="waypoint" key={day} style={{ left:x+"%", "--level":y+"%", "--day":i } as CSSProperties}>
          <span>{minutes}m</span><b>{day}</b>
        </div>
      )}
    </div>
  </div>;
}

export function Challenge() {
  return <div className="group-demo" role="img" aria-label="Example leaderboard for the last seven days. Your Focus Score of 94 puts you in first place.">
    <div className="board-title">Focus Score <span>·</span> Last 7 days</div>
    {standings.map(({ name, score, rank, height, tint },i) =>
      <div key={name} className="stand" style={{ "--index": i - 1, "--lift": `${100*height}dvh`, "--tint": tint, "--place": rank } as CSSProperties}>
        <div className="score-copy"><span>{name}</span><strong>{score}</strong></div>
        <div className="place">{rank}</div>
      </div>
    )}
  </div>;
}
