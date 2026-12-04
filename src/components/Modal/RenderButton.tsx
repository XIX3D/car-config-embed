import { createSignal, onCleanup, onMount, type JSX } from "solid-js";

/*
  THE RENDER BUTTON, AS render.xix3D DRAWS IT (CD, 4 December: "the render button looks not like the animated render
  button from render.xix ... I tell you not to every time"). A port of render.xix3D's MetalCta / RenderCta
  (src/components/render/RenderGlassBadge.tsx): the live chromatic metal (a WebGL shader, PILL_METAL, GLSL verbatim),
  a dark scrim over it, the turning flare ring, the white rim, and the white word with its star on a soft dark well.
  Faster churn under the mouse or keyboard focus; slower, dimmer and without the ring when there is nothing to render.

  Cost: one small canvas per button that is on screen. No context opens until the button is first seen, drawing stops
  while it is out of sight, and the context is released when the button goes (the window closes). Reduced motion draws
  the metal once and holds it; no WebGL at all shows the still metal gradient under the same scrim, ring and word.
*/

// PILL_METAL, the pill's metal settings in render.xix3D, baked into the shader below.
const VERT = "attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}";
// render.xix3D's ChromaticMetalShader fragment, with PILL_METAL's values as constants (edge refraction is 0 for a pill).
const FRAG = `precision highp float;
uniform vec2 uR;uniform float uT;
const float SCALE=0.07,STRETCH=0.5,ANGLE=65.,REPEATS=2.,PHASE=0.1,EVO=0.07,ROUGH=0.15,DEPTH=0.,SPLIT=0.35;
float hash(vec2 p){vec3 p3=fract(vec3(p.x,p.y,p.x)*0.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
float noise(vec2 p){vec2 i=floor(p);vec2 f=fract(p);f=f*f*(3.-2.*f);
return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.,1.)),f.x),f.y);}
float fbm(vec2 p){float v=0.,a=0.55;for(int i=0;i<3;i++){v+=a*noise(p);p=p*2.03+vec2(3.7,1.9);a*=0.45;}return v;}
vec3 stopColor(int i){
if(i==0)return vec3(0.969,0.910,1.);if(i==1)return vec3(0.110,0.024,0.188);if(i==2)return vec3(0.839,0.545,1.);
if(i==3)return vec3(0.071,0.016,0.122);if(i==4)return vec3(0.969,0.910,1.);return vec3(0.098,0.016,0.157);}
vec3 ramp(float t){float x=fract(t)*6.;float b=floor(x);int i=int(b);int n=i+1;if(n>=6)n=0;
return mix(stopColor(i),stopColor(n),smoothstep(0.40,0.60,x-b));}
float field(vec2 p){float e0=uT*EVO*6.2831853;vec2 e=vec2(cos(e0),sin(e0))*0.6;float w=0.8+DEPTH*2.5;
vec2 q=vec2(fbm(p+e),fbm(p+vec2(5.2,1.3)-e));
vec2 r=vec2(fbm(p+w*q+vec2(1.7,9.2)),fbm(p+w*q+vec2(8.3,2.8)));return fbm(p+w*r);}
void main(){vec2 uv=gl_FragCoord.xy/uR;vec2 c=uv-0.5;c.x*=uR.x/uR.y;
float rad=radians(ANGLE);vec2 d=vec2(cos(rad),sin(rad));
vec2 p=vec2(dot(c,d),dot(c,vec2(-d.y,d.x))*STRETCH)*SCALE*2.5;
float band=field(p)*REPEATS+uT*PHASE+(noise(p*12.)-0.5)*ROUGH*0.4;float s=SPLIT*0.04;
gl_FragColor=vec4(ramp(band+s).r,ramp(band).g,ramp(band-s).b,1.);}`;

/** How much faster the metal churns under the mouse or focus (render.xix3D CTA_HOT_SPEED). */
const HOT = 2.4;
/** Nothing to render: the metal keeps moving, slower (render.xix3D RenderCta). */
const IDLE = 0.6;

/**
 * The live metal in `box`. Returns its clean-up; on any failure it leaves the still metal showing.
 * Reduced motion holds the metal still, unless `calm` gives a slow rate to keep it turning at (the render orb).
 */
export function liveMetal(box: HTMLElement, speed: () => number, calm = 0): () => void {
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  const still = reduce && !calm;
  const fail = () => box.classList.add("st");
  let stopAll = () => {};

  const init = () => {
    const canvas = document.createElement("canvas");
    // No MSAA: one triangle covers the canvas; the button's edge is the CSS clip.
    const gl = canvas.getContext("webgl", { antialias: false, premultipliedAlpha: false });

    if (!gl || gl.isContextLost()) return fail();
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;

      gl.shaderSource(s, src);
      gl.compileShader(s);

      return s;
    };
    const vs = sh(gl.VERTEX_SHADER, VERT);
    const fs = sh(gl.FRAGMENT_SHADER, FRAG);
    const prog = gl.createProgram()!;

    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.warn("[xix3D] Render button metal did not compile:", gl.getShaderInfoLog(fs));

      return fail();
    }
    const buf = gl.createBuffer();

    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const a = gl.getAttribLocation(prog, "a");

    gl.enableVertexAttribArray(a);
    gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    const uR = gl.getUniformLocation(prog, "uR");
    const uT = gl.getUniformLocation(prog, "uT");

    box.appendChild(canvas);

    // Time is summed from clamped steps, so a speed change or a pause never jumps the pattern (render.xix3D).
    let elapsed = 0;
    let rate = 1;
    let last = performance.now();
    let raf = 0;
    let running = false;
    let inView = true;
    const draw = (now: number) => {
      const dt = Math.min(Math.max(now - last, 0), 50) / 1000;

      last = now;
      rate += ((reduce ? calm : speed()) - rate) * Math.min(1, dt / 0.18);
      elapsed += dt * rate;
      gl.uniform1f(uT, elapsed);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    const resize = () => {
      const r = box.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      canvas.width = Math.max(1, Math.round(r.width * dpr));
      canvas.height = Math.max(1, Math.round(r.height * dpr));
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(uR, canvas.width, canvas.height);
      draw(last);
    };
    // 60 a second at most, even on a 120 Hz screen.
    const frame = (now: number) => {
      if (now - last >= 14.5) draw(now);
      raf = requestAnimationFrame(frame);
    };
    const sync = () => {
      const go = !still && inView;

      if (go && !running) {
        running = true;
        last = performance.now();
        raf = requestAnimationFrame(frame);
      } else if (!go && running) {
        running = false;
        cancelAnimationFrame(raf);
      }
    };
    const ro = new ResizeObserver(resize);
    const seen = new IntersectionObserver((e) => {
      inView = e.some((x) => x.isIntersecting);
      sync();
    });
    const lost = (e: Event) => {
      e.preventDefault();
      stopAll();
      fail();
    };

    canvas.addEventListener("webglcontextlost", lost);
    resize();
    ro.observe(box);
    seen.observe(box);
    stopAll = () => {
      running = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
      seen.disconnect();
      canvas.removeEventListener("webglcontextlost", lost);
      gl.deleteBuffer(buf);
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      canvas.remove();
    };
  };

  // No context until the button is first seen: a copy hidden by the layout never opens one.
  if (typeof IntersectionObserver === "undefined" || typeof ResizeObserver === "undefined") {
    fail();

    return () => {};
  }
  const first = new IntersectionObserver((e) => {
    if (!e.some((x) => x.isIntersecting)) return;
    first.disconnect();
    init();
  });

  first.observe(box);

  return () => {
    first.disconnect();
    stopAll();
  };
}

export function RenderButton(props: { disabled: boolean; onClick: () => void; class?: string; children: JSX.Element }) {
  let metal!: HTMLSpanElement;
  // Mouse only (a tap has no leave to end it), plus keyboard focus.
  const [hot, setHot] = createSignal(false);

  onMount(() => onCleanup(liveMetal(metal, () => (props.disabled ? IDLE : hot() ? HOT : 1))));

  return (
    <button
      type="button"
      class={`xw-btn ai ${props.class ?? ""}`}
      disabled={props.disabled}
      onClick={() => props.onClick()}
      onPointerEnter={(e) => e.pointerType === "mouse" && setHot(true)}
      onPointerLeave={() => setHot(false)}
      onFocus={() => setHot(true)}
      onBlur={() => setHot(false)}
    >
      <span class="xw-cta-m" ref={metal} aria-hidden="true" />
      <span class="xw-cta-s" aria-hidden="true" />
      <span class="xw-cta-ring" aria-hidden="true" />
      <span class="xw-cta-rim" aria-hidden="true" />
      <span class="xw-cta-l">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 1.5c1.1 5.6 4.9 9.4 10.5 10.5C16.9 13.1 13.1 16.9 12 22.5 10.9 16.9 7.1 13.1 1.5 12 7.1 10.9 10.9 7.1 12 1.5Z" fill="currentColor" />
        </svg>
        {props.children}
      </span>
    </button>
  );
}
