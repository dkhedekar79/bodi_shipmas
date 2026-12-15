import * as T from "three";
import { satellite } from "./satellite";

const fragment = /* glsl */ `
  varying vec2 v;
  uniform float aspect;
  uniform float time;
  uniform sampler2D ground, detail, lights;


  vec3 hash(vec2 p) {
    vec3 q = fract(p.xyx * vec3(.1031,.11369,.13787));
    q += dot(q,q.yzx+19.19);
    return fract((q.xxy+q.yzz)*q.zyx);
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
    vec2 uv=coords(n)+vec2(.59+time*.0032,0.);
    vec3 land=texture2D(ground,uv).rgb;
    float water=smoothstep(.025,.19,land.b-land.r);
    float cities=texture2D(lights,uv).r;
    // Trace a slightly higher sphere for weather. Cloud shadows fall west
    // of the cloud deck, stretching out as the sun approaches the horizon.
    vec2 p=n.xy/1.002;
    vec3 cap=vec3(p,sqrt(max(0.,1.-dot(p,p))));
    vec2 weather=coords(cap)+vec2(.323+time*.00346,0.);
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
    // The lower portion of the sky is a transparent atmosphere over the
    // nebula. The planet stays centered on portrait and ultrawide screens.
    vec2 point=vec2((v.x-.5)*aspect,v.y);
    float drift=sin(time*.052);
    float radius=max(3.3,aspect*aspect*.46);
    #ifdef LUNAR
      vec2 center=vec2(-aspect*.22,.39-radius);
    #else
      vec2 center=vec2(.04*drift,.52-radius);
    #endif
    vec2 offset=point-center;
    float limb=radius-length(offset);
    float sunrise=aspect*(.124+.028*sin(time*.061));
    vec2 source=vec2(sunrise,center.y+sqrt(radius*radius-pow(abs(sunrise-center.x),2.)));
    float dawn=exp(-abs(point.x-sunrise)*1.6);
    float h=abs(limb);
    vec3 color=vec3(0.);
    float alpha=step(0.,limb);
    if(limb>0.) {
      vec2 p=offset/radius;
      vec3 n=vec3(p,sqrt(max(0.,1.-dot(p,p))));
      color=surface(n,limb,dawn);
    }
    #ifdef LUNAR
      color=color*vec3(.62,.61,.82)+vec3(.26,.22,.41)*exp(-h*49.);
      alpha=max(alpha,exp(-h*12.));
    #else
      float shade=.31+.69*dawn;
      color*=vec3(.64,.67,.85);
      color+=vec3(.055,.21,.85)*shade*exp(-h*9.);
      color+=vec3(.09,.43,.94)*shade*exp(-h*49.);
      color+=vec3(.58,.85,1.)*shade*exp(-h*168.);
      vec2 ray=point-source;
      float d=length(ray);
      color+=vec3(1.,.52,.34)*(2.6*exp(-d*43.)+.55*exp(-d*9.)+.09*exp(-d*3.6));
      color+=vec3(1.,.8,.63)*.65*exp(-abs(ray.y)*390.-abs(ray.x)*5.);
      alpha=max(alpha,exp(-h*6.));
    #endif
    // The context uses premultiplied alpha, so the scattered light adds
    // to the stars while the solid surface fully occludes them.
    float fade=1.-smoothstep(.85,1.,v.y);
    gl_FragColor=vec4(color+(hash(gl_FragCoord.xy).x-.5)/255.,alpha)*fade;
  }
`;

export function horizon(canvas: HTMLCanvasElement, lunar: boolean) {
  const projection = canvas.parentElement!;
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
  const material = new T.ShaderMaterial({
    defines: lunar ? { LUNAR: 1, ...(compact && { FULL_MOON_MAP: 1 }) } : {},
    uniforms: {
      ground: { value: ground }, detail: { value: detail }, lights: { value: lights },
      time: { value: 0 }, aspect: { value: 1 },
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

  function resize() {
    const w = projection.clientWidth, h = projection.clientHeight;
    if (!w || !h) return;
    const scale = Math.min(devicePixelRatio, 2, Math.sqrt(2_400_000/(w*h)));
    material.uniforms.aspect.value = camera.right = w/h;
    camera.updateProjectionMatrix();
    renderer.setSize(Math.round(w*scale),Math.round(h*scale),false);
  }
  const observer = new ResizeObserver(resize);
  observer.observe(projection);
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
