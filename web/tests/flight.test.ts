import { expect, test } from "vitest";
import { pilot, route } from "@/app/orbit/flight";

for (const mobile of [false,true]) {
  test(`Bodi stays in frame throughout the ${mobile ? "portrait" : "landscape"} flight`, () => {
    const aspect = mobile ? .46 : 1.6;
    const fly = pilot();
    for(let frame=0; frame<=1440; frame++) {
      const mark = fly(6-Math.abs(720-frame)/120,frame/60,aspect,mobile);
      expect(mark.height).toBeGreaterThan(.1);
      expect(Math.abs(mark.x-.5)+.36*mark.height/aspect).toBeLessThan(.5);
      expect(Math.abs(mark.y-.5)+.49*mark.height).toBeLessThan(.5);
      expect(Math.abs(mark.roll)).toBeLessThan(1.25);
    }
  });

  test(`Flight legs join without jumps at each ${mobile ? "portrait" : "landscape"} hover`, () => {
    for (let i=1;i<6;i++) {
      const a=route(i-.001,mobile), b=route(i+.001,mobile);
      expect(Math.hypot(a.x-b.x,a.y-b.y,a.height-b.height,a.yaw-b.yaw)).toBeLessThan(.00005);
    }
  });
}
