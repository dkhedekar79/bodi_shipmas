import * as T from "three";

// Orthographic ray/sphere intersection. Rotate longitude under the camera,
// with separate winds aloft and a fixed grazing light on the atmosphere.
export function horizon(canvas: HTMLCanvasElement, lunar: boolean, cabin: boolean) {
  const context = canvas.getContext("webgl2", { alpha:true, powerPreference:"low-power" });
  if (!context) return;
  const renderer = new T.WebGLRenderer({ canvas, context, alpha:true });
  renderer.setSize(1672, 941, false);
  const scene = new T.Scene();
  const camera = new T.Camera();
  const loader = new T.TextureLoader();
  let pending = 2, frame = 0, last = 0, disposed = false;
  function ready() {
    if (--pending || disposed) return;
    update(0);
    canvas.parentElement?.setAttribute("data-lit", "");
  }
  const ground = loader.load(lunar ? "/orbit/ice.webp" : "/orbit/earth.webp", ready);
  const clouds = loader.load("/orbit/clouds.webp", ready);
  ground.wrapS = clouds.wrapS = T.RepeatWrapping;
  const material = new T.ShaderMaterial({
    uniforms: {
      ground:{value:ground}, clouds:{value:clouds}, time:{value:0},
      lunar:{value:lunar}, cabin:{value:cabin},
    },
    vertexShader:`
      varying vec2 v;
      void main(){ v=uv; gl_Position=vec4(position.xy,0.,1.); }
    `,
    fragmentShader:`
      varying vec2 v;
      uniform float time;
      uniform bool lunar, cabin;
      uniform sampler2D ground, clouds;
      float hash(vec2 p) {
        vec3 q=fract(p.xyx*vec3(.1031,.11369,.13787));
        q+=dot(q,q.yzx+19.19);
        return fract((q.x+q.y)*q.z);
      }
      void main(){
        vec2 point=vec2(v.x*1.777, v.y);
        vec2 star=(point+vec2(time*.001,0.))*156.;
        float intensity=hash(floor(star));
        vec2 delta=fract(star)-.5;
        float sparkle=smoothstep(.9,1.,intensity)*exp(-dot(delta,delta)*110.);
        vec3 sky=vec3(.004,.012,.036)+sparkle*vec3(.68,.8,1.);
        float wave=.033*sin(time*.12);
        vec2 center=lunar ? vec2(2.18,-1.57) : cabin ? vec2(2.02,-1.25) : vec2(1.32,-1.76);
        vec2 p=(point-center-vec2(wave,wave*.6))/(lunar?2.06:cabin?2.0:2.15);
        float limb=length(p)-1.;
        vec3 haze=lunar ? vec3(.2,.25,.32) : vec3(.12,.48,.98);
        sky+=haze*(.65*exp(-abs(limb)*240.)+.15*exp(-abs(limb)*31.));
        if(limb<0.){
          vec3 n=vec3(p,sqrt(max(0.,1.-dot(p,p))));
          vec2 uv=vec2(.52+atan(n.x,n.z)/6.28318+time*.008, .5+asin(n.y)/3.14159);
          vec3 land=texture2D(ground,uv).rgb;
          float cloud=texture2D(clouds,uv+vec2(.06+time*.0012,0.)).r;
          float whorl=texture2D(clouds,uv*3.+vec2(time*.002,0.)).r;
          float light=max(0.,dot(n,normalize(vec3(.7,.8,.4))));
          vec3 blue=land*vec3(.42,.68,.96)+vec3(.024,.095,.19);
          vec3 surface=mix(blue,vec3(.94,.97,1.),clamp(cloud*.84+whorl*.44,0.,1.));
          if(lunar) surface=vec3(.66,.76,.92)*smoothstep(.23,1.,texture2D(ground,uv*vec2(2.,1.)).r);
          vec3 color=surface*(.2+light*1.18);
          color+=haze*pow(1.-n.z,6.)+.42*pow(1.-n.z,26.);
          sky=mix(sky,color,smoothstep(0.,.00065,-limb));
        }
        if(cabin){
          float sun=distance(point,vec2(1.69,.743+wave*.6));
          sky+=vec3(1.,.76,.55)*(.85*exp(-sun*62.)+.22*exp(-sun*9.));
        }
        gl_FragColor=vec4(sky,1.);
      }`,
  });
  const plane = new T.Mesh(new T.PlaneGeometry(2,2), material);
  plane.frustumCulled = false;
  scene.add(plane);
  function update(now:number) {
    if (disposed || document.hidden) return;
    frame = requestAnimationFrame(update);
    if (last && now-last < 40) return;
    material.uniforms.time.value += Math.min(.08,(now-last)/1000);
    last=now;
    renderer.render(scene,camera);
  }
  function visibility() {
    cancelAnimationFrame(frame);
    if (!pending && !document.hidden) update(performance.now());
  }
  document.addEventListener("visibilitychange",visibility);
  return () => {
    disposed=true;
    cancelAnimationFrame(frame);
    document.removeEventListener("visibilitychange",visibility);
    canvas.parentElement?.removeAttribute("data-lit");
    plane.geometry.dispose();
    ground.dispose(); clouds.dispose(); material.dispose(); renderer.dispose();
  };
}
