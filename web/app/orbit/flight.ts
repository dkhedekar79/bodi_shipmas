import { lastMark } from "./film";

// Each group of three points after launch describes a cubic flight leg.
// Coordinates are fractions of the frame, with apparent height controlling depth.
type Mark = readonly [x: number, y: number, height: number];
const wide: Mark[] = [
  [.711,.483,.61],
  [.88,.29,.54], [.59,.18,.22], [.5,.49,.365],
  [.39,.72,.28], [.88,.74,.38], [.794,.232,.189],
  [.95,.47,.22], [.57,.76,.19], [.787,.533,.215],
  [.633,.743,.125], [.265,.654,.22], [.203,.371,.171],
  [.26,.177,.19], [.33,.86,.39], [.157,.515,.237],
  [.07,.26,.18], [.31,.09,.32], [.467,.235,.17],
  [.58,.68,.32], [.86,.22,.24], [.866,.744,.175],
  [.75,.58,.165], [.33,.87,.215], [.137,.422,.163],
  [.40,.24,.175], [.702,.52,.16], [.812,.268,.178],
  [.91,.51,.16], [.65,.88,.19], [.839,.34,.189],
  [.69,.93,.23], [.466,.225,.32], [.712,.49,.54],
];
const tall: Mark[] = [
  [.5,.315,.40],
  [.86,.36,.24], [.16,.62,.2], [.5,.49,.255],
  [.87,.38,.22], [.41,.11,.14], [.852,.195,.114],
  [.67,.34,.13], [.284,.43,.13], [.807,.629,.114],
  [.616,.775,.11], [.25,.56,.16], [.154,.38,.115],
  [.13,.42,.13], [.23,.63,.23], [.174,.303,.106],
  [.065,.19,.12], [.59,.445,.24], [.845,.191,.112],
  [.605,.073,.156], [.04,.61,.19], [.161,.602,.125],
  [.56,.82,.14], [.85,.55,.135], [.827,.372,.127],
  [.429,.19,.15], [.102,.6,.12], [.158,.441,.114],
  [.633,.18,.12], [.363,.73,.122], [.167,.314,.111],
  [.34,.35,.215], [.86,.16,.19], [.50,.304,.342],
];

export function route(progress: number, mobile: boolean) {
  const path = mobile ? tall : wide;
  const leg = Math.min(lastMark - 1, Math.floor(progress));
  const i = 3 * leg;
  const f = progress - leg;
  // Ease the tangent to zero at the hover points so even a reversal is continuous.
  const u = f * f * (3 - 2 * f), v = 1 - u;
  function point(k: 0 | 1 | 2) {
    return v*v*v*path[i][k] + 3*v*v*u*path[i+1][k] + 3*v*u*u*path[i+2][k] + u*u*u*path[i+3][k];
  }
  const facing = mobile ? [.34,0,-.56,-.51,.59,.62,-.62,.54,-.41,.37,.52,.21] : [.34,0,-.5,-.56,.53,.61,-.48,-.7,.52,-.44,-.61,-.21];
  return { x:point(0), y:point(1), height:point(2), yaw:facing[leg]*v + facing[leg+1]*u };
}

// Integrate heading and bank from actual travel, not scroll direction alone.
// The body trails the gaze, the feet trail the body, and braking levels the wings.
export function pilot() {
  let last = route(0,false);
  let time = -1, heading = 0, bank = 0, lift = 0, effort = 0, phase = 0;
  return (p: number, t: number, aspect: number, mobile: boolean) => {
    const mark = route(p,mobile);
    const dt = Math.min(.1,Math.max(0,t-time));
    const moving = time > 0 && dt > 0;
    const dx = moving ? (mark.x-last.x)*aspect/dt : 0;
    const dy = moving ? (mark.y-last.y)/dt : 0;
    const dz = moving ? (mark.height-last.height)/dt : 0;
    const speed = Math.hypot(dx,dy,dz);
    const follow = (value:number, target:number, rate:number) =>
      moving ? value + (target-value)*(1-Math.exp(-dt*rate)) : target;
    const turn = Math.tanh(dx*3);
    const climb = Math.tanh(dy*4);
    const drive = Math.tanh(speed*3.8);
    const lead = follow(heading,turn,14);
    bank = follow(bank, -.68*turn + .34*(heading-turn) + .22*turn*climb, 6);
    heading = follow(heading,turn,8);
    lift = follow(lift,climb,8);
    effort = follow(effort,drive,6);
    if (!moving) phase = 0;
    else phase += dt*(2.35+effort*4.2);
    last = mark;
    time = t;
    const hover = 1-effort;
    const drift = .018 * hover * Math.min(1,mark.height*4);
    return {
      x: mark.x + drift*Math.sin(t*1.22)/aspect,
      y: mark.y + drift*(Math.sin(t*1.76)*.78 + Math.sin(t*.93)*.32),
      height: mark.height * (1 + .024*hover*Math.sin(t*.98)),
      yaw: mark.yaw*hover + heading*1.02,
      pitch: effort*.54 + lift*.44 + Math.sin(phase)*.036,
      roll: bank + hover*Math.sin(t*1.28)*.06,
      gaze: (lead-heading)*.49 + heading*.13, effort, phase,
    };
  };
}
