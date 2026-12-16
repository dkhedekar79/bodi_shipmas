import { expect, test } from "vitest";
import { film, lastMark, sceneAt, startAt } from "@/app/orbit/film";
import { pilot, route } from "@/app/orbit/flight";

for (const mobile of [false,true]) {
  test(`Bodi stays in frame throughout the ${mobile ? "portrait" : "landscape"} flight`, () => {
    const aspect = mobile ? .46 : 1.6;
    const fly = pilot();
    const duration = lastMark * 120;
    for(let frame=0; frame<=duration * 2; frame++) {
      const mark = fly(lastMark-Math.abs(duration-frame)/120,frame/60,aspect,mobile);
      expect(mark.height).toBeGreaterThan(.1);
      expect(Math.abs(mark.x-.5)+.36*mark.height/aspect).toBeLessThan(.5);
      expect(Math.abs(mark.y-.5)+.49*mark.height).toBeLessThan(.5);
      expect(Math.abs(mark.roll)).toBeLessThan(1.25);
    }
  });

  test(`Flight legs join without jumps at each ${mobile ? "portrait" : "landscape"} hover`, () => {
    for (let i=1;i<lastMark;i++) {
      const a=route(i-.001,mobile), b=route(i+.001,mobile);
      expect(Math.hypot(a.x-b.x,a.y-b.y,a.height-b.height,a.yaw-b.yaw)).toBeLessThan(.00005);
    }
  });
}

test("playback holds every scene for its demonstration and resumes mid-flight", () => {
  film.forEach(({ hold }, i) => {
    expect(sceneAt(startAt(i) + hold)).toBeCloseTo(i);
    if (i < lastMark) expect(sceneAt(startAt(i + .38))).toBeCloseTo(i + .38);
  });
  expect(sceneAt(1000)).toBe(lastMark);
});
