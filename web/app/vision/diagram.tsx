import { useId } from "react";
import type { VisionDiagram } from "@/lib/vision-photo";

const boxWidth = 158;
const boxHeight = 70;
const columnWidth = 200;
const rowHeight = 114;
const padding = 18;

function lines(label: string) {
  const wrapped: string[] = [];
  for (const word of label.split(/\s+/).flatMap((word) => word.match(/.{1,15}/gu) ?? [])) {
    const last = wrapped[wrapped.length - 1];
    if (last && last.length + 1 + word.length <= 15) wrapped[wrapped.length - 1] += ` ${word}`;
    else wrapped.push(word);
  }
  if (wrapped.length > 3) return [...wrapped.slice(0, 2), wrapped[2].slice(0, 14) + "…"];
  return wrapped;
}

export default function Diagram({ diagram }: { diagram: VisionDiagram }) {
  const id = useId();
  const occupiedColumns = diagram.nodes.map(({ slot }) => slot % 3);
  const occupiedRows = diagram.nodes.map(({ slot }) => Math.floor(slot / 3));
  const left = Math.min(...occupiedColumns);
  const top = Math.min(...occupiedRows);
  const width = (Math.max(...occupiedColumns) - left) * columnWidth + boxWidth + padding * 2;
  const height = (Math.max(...occupiedRows) - top) * rowHeight + boxHeight + padding * 2;
  const nodes = new Map(diagram.nodes.map(({ slot, label }) => [slot, {
    label,
    x: (slot % 3 - left) * columnWidth + boxWidth / 2 + padding,
    y: (Math.floor(slot / 3) - top) * rowHeight + boxHeight / 2 + padding,
  }]));

  return (
    <figure className="vision-diagram">
      <figcaption id={`${id}-title`}>{diagram.title}</figcaption>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-labelledby={`${id}-title`} aria-describedby={`${id}-desc`}>
        <desc id={`${id}-desc`}>
          {diagram.nodes.map(node => node.label).join(", ")}.
          {diagram.arrows.map(([from, to]) => ` ${nodes.get(from)?.label} points to ${nodes.get(to)?.label}.`).join("")}
        </desc>
        <defs>
          <marker id={id} viewBox="0 0 12 12" refX="11" refY="6" markerWidth="9" markerHeight="9" orient="auto" markerUnits="userSpaceOnUse">
            <path d="M1 1L11 6L1 11Z" fill="currentColor" />
          </marker>
        </defs>
        {diagram.arrows.map(([from, to]) => {
          const start = nodes.get(from);
          const end = nodes.get(to);
          if (!start || !end) return null;
          const dx = end.x - start.x;
          const dy = end.y - start.y;
          const edge = Math.min((boxWidth / 2 + 5) / Math.abs(dx), (boxHeight / 2 + 5) / Math.abs(dy));
          return <line key={`${from}-${to}`} x1={start.x + dx * edge} y1={start.y + dy * edge}
            x2={end.x - dx * edge} y2={end.y - dy * edge} stroke="currentColor" strokeWidth="2" markerEnd={`url(#${id})`} />;
        })}
        {Array.from(nodes, ([slot, { x, y, label }]) => {
          const text = lines(label);
          return (
            <g key={slot}>
              <rect x={x - boxWidth / 2} y={y - boxHeight / 2} width={boxWidth} height={boxHeight} rx="14" />
              <text x={x} y={y - (text.length - 1) * 10} dominantBaseline="middle" textAnchor="middle">
                {text.map((line, index) => <tspan key={index} x={x} dy={index ? 20 : 0}>{line}</tspan>)}
              </text>
            </g>
          );
        })}
      </svg>
    </figure>
  );
}
