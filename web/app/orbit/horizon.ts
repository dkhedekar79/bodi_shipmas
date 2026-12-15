import * as T from "three";
import { satellite } from "./satellite";

const fragment = /* glsl */ `
  varying vec2 v;
  uniform vec2 origin, span;
  uniform float time, pixel;
  uniform sampler2D ground, detail, lights;
  uniform bool cabin;

  vec3 hash(vec2 p) {
    vec3 q = fract(p.xyx * vec3(.1031,.11369,.13787));
    q += dot(q,q.yzx+19.19);
    return fract((q.xxy+q.yzz)*q.zyx);
  }
  vec3 stars(vec2 point, float density) {
    vec2 cell=point*density;
    vec3 r=hash(floor(cell));
    vec2 d=(fract(cell)-.12-.76*r.xy)/density;
    float size=max(pixel*.65,.00044+.00052*r.z);
    float radius=dot(d,d)/(size*size);
    float power=pow(r.z,16.);
    return mix(vec3(.55,.74,1.),vec3(1.,.89,.72),r.y*r.y)
      *power*(exp(-radius*1.6)+.087*power*exp(-radius*.08));
  }

  // Rotate the pole away from the camera. The visible latitudes fit in a
  // 1664-row strip of an 8192 x 4096 globe, starting at row 512 from the north.
  vec2 coords(vec3 n) {
    vec2 yz=mat2(.9,.43589,-.43589,.9)*n.yz;
    float latitude=asin(yz.x)/3.14159265;
    return vec2(atan(n.x,yz.y)/6.2831853,(latitude+.03125)/.40625);
  }

  #ifdef LUNAR
  vec3 surface(vec3 n, float limb, float dawn) {
    vec2 uv=coords(n)+vec2(.798+time*.0025,0.);
    #ifdef FULL_MOON_MAP
      vec2 colorUV=vec2(uv.x,.46875+uv.y*.40625);
    #else
      vec2 colorUV=uv;
    #endif
    float rock=texture2D(ground,colorUV).r;
    float broad=texture2D(ground,colorUV,2.).r;
    // LRO tangent-space relief with grazing light from the upper right.
    vec2 slope=texture2D(detail,uv).rg*2.-1.;
    float ridges=dot(slope,vec2(.89,.46));
    float incidence=dot(n,normalize(vec3(.88,.62,-.24)));
    float sun=smoothstep(-.11,.58,incidence+.85*ridges);
    float albedo=clamp(.48+1.26*(rock-.52)+1.16*(rock-broad),.05,1.);
    vec3 regolith=albedo*(vec3(.063,.105,.19)+sun*vec3(.99,1.06,1.16));
    return regolith+.085*vec3(.62,.76,1.)*exp(-limb*180.);
  }
  #else
  vec3 surface(vec3 n, float limb, float dawn) {
    vec2 uv=coords(n)+vec2((cabin?.602:.57)+time*.0032,0.);
    vec3 land=texture2D(ground,uv).rgb;
    float water=smoothstep(.025,.19,land.b-land.r);
    float cities=texture2D(lights,uv).r;
    // Trace a slightly higher sphere for weather. Cloud shadows fall west
    // of the cloud deck, stretching out as the sun approaches the horizon.
    vec2 p=n.xy/1.002;
    vec3 cap=vec3(p,sqrt(max(0.,1.-dot(p,p))));
    vec2 weather=coords(cap)+vec2((cabin?.323:.241)+time*.00346,0.);
    float vapor=texture2D(detail,weather).r;
    float broad=texture2D(detail,weather,2.4).r;
    float shade=texture2D(detail,weather+vec2(.0011,.0017)).r;
    float cloud=smoothstep(.002,.92,vapor+.26*(vapor-broad));
    float relief=clamp(.88+.36*(vapor-broad)+.24*(vapor-shade),.56,1.18);
    float altitude=dot(n,normalize(vec3(.88,.55,-.46)));
    float day=smoothstep(-.16,.38,altitude);
    float light=sqrt(max(0.,altitude));
    float dusk=exp(-abs(altitude)*6.);
    vec3 ocean=vec3(.006,.067,.174)+.15*land;
    vec3 terrain=mix(land*vec3(.47,.59,.64)+vec3(.009,.05,.084),ocean,water);
    vec3 glint=vec3(.94,.84,.67)*water*pow(dawn,7.)*exp(-limb*8.)*(.65-.5*vapor);
    terrain=(terrain*(.09+day*.56+light*.66)+.89*glint)*(1.-.64*shade);
    vec3 town=vec3(1.,.64,.28)*smoothstep(.12,.92,cities);
    town+=.32*vec3(1.,.43,.16)*smoothstep(.13,.64,texture2D(lights,uv,2.).r);
    terrain+=town*(1.-smoothstep(-.18,.17,altitude));
    vec3 white=vec3(.047,.083,.155)+vec3(.67,.8,.98)*(.54*day+.75*light);
    white+=vec3(.13,.085,.04)*dusk+.26*glint;
    vec3 color=mix(terrain,white*relief,cloud*.96);
    vec3 haze=mix(vec3(.025,.125,.42),vec3(.13,.48,1.),day);
    color+=haze*(.16+.68*exp(-limb*11.))*(.24+.76*day);
    color=mix(color,vec3(.38,.72,1.)*(.24+.74*day),.72*exp(-limb*53.));
    return color;
  }
  #endif

  void main() {
    vec2 point=(origin+span*v)*vec2(1.77683,1.);
    float drift=sin(time*.081);
    #ifdef LUNAR
      vec2 center=vec2(2.023,-1.51);
      float radius=2.066;
    #else
      float portrait=1.-smoothstep(.34,.66,span.x);
      vec2 center=cabin ? vec2(1.578,-1.423) : vec2(1.32,-1.595-.078*portrait);
      float radius=cabin ? 2.0 : 1.897;
    #endif
    center+=vec2(.047*drift,.021*sin(time*.105));
    vec2 offset=point-center;
    float limb=radius-length(offset);
    float sunrise=(cabin?1.462:1.551)+.048*sin(time*.05);
    if (!cabin) sunrise=min(sunrise,(origin.x+.92*span.x)*1.777);
    vec2 source=vec2(sunrise,center.y+sqrt(radius*radius-pow(abs(sunrise-center.x),2.)));
    float dawn=exp(-abs(point.x-sunrise)*1.8);
    vec3 color;
    if(limb<0.) {
      vec2 pos=point+vec2(.00094*time,.00017*time);
      // Twilight sky through the cabin glass. The haze follows the moving limb.
      float twilight=exp(limb*3.8);
      vec3 sky=mix(vec3(.094,.14,.42),vec3(.42,.49,.92),smoothstep(-.86,.0,limb));
      #ifdef LUNAR
        sky=mix(vec3(.24,.38,.81),vec3(.95,.63,.73),exp(limb*2.65));
      #endif
      color=sky+vec3(.31,.09,.025)*twilight+.84*stars(pos,67.)+.4*stars(pos+.18,151.);
      color+=vec3(.008,.017,.031)*exp(limb*4.);
    } else {
      vec2 p=offset/radius;
      vec3 n=vec3(p,sqrt(max(0.,1.-dot(p,p))));
      color=surface(n,limb,dawn)*vec3(.95,.95,.97)+vec3(.063,.086,.178);
    }
    #ifdef LUNAR
      color+=vec3(.25,.33,.46)*exp(-abs(limb)/max(.00094,pixel))*.4;
    #else
      float shade=smoothstep(cabin?.65:.26,sunrise,point.x);
      float h=abs(limb);
      color+=vec3(.05,.31,.89)*(.19+.81*shade)*(.77*exp(-h*112.)+.23*exp(-h*20.));
      color+=vec3(.69,.89,1.)*(.09+.91*shade)*exp(-h*390.);
      vec2 ray=point-source;
      ray.y+=.009*sin(.13*time);
      float d=length(ray);
      vec3 gold=vec3(1.,.66,.34);
      color+=gold*(1.85*exp(-d*68.)+.31*exp(-d*12.)+.083*exp(-d*3.6));
      color+=gold*.55*exp(-abs(ray.y)*810.-abs(ray.x)*12.);
      color+=vec3(.74,.88,1.)*.25*exp(-abs(ray.y)*210.-abs(ray.x)*4.);
    #endif
    // Fine dither preserves the faint falloff above the limb on 8-bit displays.
    gl_FragColor=vec4(color+(hash(gl_FragCoord.xy).x-.5)/255.,1.);
  }
`;

export function horizon(canvas: HTMLCanvasElement, lunar: boolean, cabin: boolean) {
  const projection = canvas.parentElement!;
  const frame = projection.parentElement!;
  const context = canvas.getContext("webgl2", { alpha: true, powerPreference: "low-power" });
  if (!context) return;
  // Switching reduced motion off can reuse a context after texture uploads.
  // Three initializes its 3D placeholders before resetting 2D unpack flags.
  context.pixelStorei(context.UNPACK_FLIP_Y_WEBGL, false);
  context.pixelStorei(context.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  const renderer = new T.WebGLRenderer({ canvas, context, alpha: true });
  const scene = new T.Scene();
  const camera = new T.OrthographicCamera(0,1,1,0,.1,20);
  camera.position.z=5;
  const observatory = lunar ? satellite(scene) : null;
  const loader = new T.TextureLoader();
  const compact = renderer.capabilities.maxTextureSize < 8192 || matchMedia("(max-width: 760px)").matches;
  let pending = lunar ? 2 : 3, raf = 0, previous = 0, disposed = false;
  function load(name: string) {
    const texture = loader.load(`/orbit/${name}.webp`, () => {
      if (--pending || disposed) return;
      resize();
      resume();
    });
    // Cloud, city and lunar albedo maps use only luminance. Keep just one
    // byte per texel on the GPU, including their mip levels.
    if (name.startsWith("clouds") || name.startsWith("lunar") || name === "lights") {
      texture.format = T.RedFormat;
    }
    texture.wrapS = T.RepeatWrapping;
    texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    return texture;
  }
  const colorMap = lunar ? ["lunar", "lunar-4k"] : ["earth-8k", "earth"];
  const ground = load(colorMap[compact ? 1 : 0]);
  const detail = load(lunar ? "relief" : compact ? "clouds-4k" : "clouds");
  const lights = lunar ? null : load("lights");
  const origin = new T.Vector2(), span = new T.Vector2();
  const material = new T.ShaderMaterial({
    defines: lunar ? { LUNAR: 1, ...(compact && { FULL_MOON_MAP: 1 }) } : {},
    uniforms: {
      ground: { value: ground }, detail: { value: detail }, lights: { value: lights },
      time: { value: 0 }, cabin: { value: cabin }, pixel: { value: 0 },
      origin: { value: origin }, span: { value: span },
    },
    vertexShader: `
      varying vec2 v;
      void main(){ v=uv; gl_Position=vec4(position.xy,0.,1.); }
    `,
    fragmentShader: fragment,
    depthTest: false, depthWrite: false,
  });
  const plane = new T.Mesh(new T.PlaneGeometry(2,2), material);
  plane.renderOrder=-1;
  plane.frustumCulled = false;
  scene.add(plane);

  // Only shade the visible crop of the cover projection, excluding the solid
  // left side of the cabin. Respect Retina density within a 4 MP frame budget.
  function resize() {
    const w = frame.clientWidth, h = frame.clientHeight;
    const pw = projection.clientWidth, ph = projection.clientHeight;
    if (!w || !h || !pw || !ph) return;
    const anchor = parseFloat(getComputedStyle(frame).getPropertyValue("--anchor") || "50") / 100;
    const top = (ph-h)/2, left = (pw-w)*anchor;
    const start = cabin ? Math.max(left, pw*.439) : left;
    const width = w+left-start;
    const scale = Math.min(devicePixelRatio, 2.5, Math.sqrt(4_000_000/(width*h)));
    canvas.style.cssText = `left:${start}px;top:${top}px;width:${width}px;height:${h}px`;
    origin.set(start/pw,top/ph);
    span.set(width/pw,h/ph);
    camera.right=width/h;
    camera.updateProjectionMatrix();
    renderer.setSize(Math.round(width*scale),Math.round(h*scale),false);
    material.uniforms.pixel.value = 1/(scale*ph);
  }
  const observer = new ResizeObserver(resize);
  observer.observe(frame);
  function draw(now: number) {
    if (disposed || document.hidden) return;
    raf = requestAnimationFrame(draw);
    if (previous && now-previous < 32) return;
    if (previous) material.uniforms.time.value += Math.min(.1,(now-previous)/1000);
    previous = now;
    observatory?.move(material.uniforms.time.value,camera.right,compact);
    renderer.render(scene,camera);
    if (!projection.hasAttribute("data-lit")) projection.setAttribute("data-lit","");
  }
  function resume() {
    cancelAnimationFrame(raf);
    previous = 0;
    if (!pending && !context?.isContextLost()) draw(performance.now());
  }
  function lost() {
    cancelAnimationFrame(raf);
    projection.removeAttribute("data-lit");
  }
  canvas.addEventListener("webglcontextlost",lost);
  canvas.addEventListener("webglcontextrestored",resume);
  document.addEventListener("visibilitychange",resume);
  return () => {
    disposed = true;
    cancelAnimationFrame(raf);
    observer.disconnect();
    canvas.removeEventListener("webglcontextlost",lost);
    canvas.removeEventListener("webglcontextrestored",resume);
    document.removeEventListener("visibilitychange",resume);
    projection.removeAttribute("data-lit");
    observatory?.dispose();
    plane.geometry.dispose();
    ground.dispose(); detail.dispose(); lights?.dispose(); material.dispose(); renderer.dispose();
  };
}
