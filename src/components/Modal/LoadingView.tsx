import { createEffect, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import type { LoadingStep } from "../../types";
import { Frame } from "./Frame";
import { liveMetal } from "./RenderButton";
import { IconSwap } from "./icons";
import { ringAlpha } from "../../utils/rimBand";

/*
  WHILE IT RENDERS, RENDER.XIX3D'S OWN SCREEN (CD, 4 December, pressing Render for Velos: "this middle thing looks frozen,
  doesn't seem to match render.xix either and where are all the animations and highlighting of the wheel").

  The CSS orb that stood here held still. Now, as in render.xix3D's RenderStudio (its RENDERING OVERLAY): the photo
  under a dark, slightly blurred scrim; the orb is the Render button's live metal (the same shader, RenderButton.tsx),
  its dark scrim, the flare ring turning round it, a white rim and the star, with a blue glow breathing behind; under it
  one word, "Rendering", and "1 of 2" for a batch. Once mask_complete brings the wheel cut-out, the studio's WheelLift:
  the wheels at full brightness with a shadow, the blue glow breathing round their own edge, a band of the button's
  metal travelling round each rim (a smooth ring drawn from the cut-out, rimBand.ts), the orb steps aside and the word
  drops to the foot.

  Reduced motion: the metal turns slowly, the glow, ring and rims hold still.
*/

/** How slowly the orb's metal turns with reduced motion. */
const CALM = 0.3;

/** The orb: render.xix3D's render orb, one WebGL context, released when the wheels light up or the screen goes. */
function Orb(props: { out?: boolean }) {
  let metal!: HTMLSpanElement;

  onMount(() => onCleanup(liveMetal(metal, () => 1, CALM)));

  return (
    <div class={`xw-ro ${props.out ? "out" : ""}`} aria-hidden="true">
      <span class="xw-ro-glow" />
      <div class="xw-ro-ball">
        <span class="xw-cta-m" ref={metal} />
        <span class="xw-cta-s" />
        <span class="xw-cta-ring" />
        <span class="xw-cta-rim" />
        <svg viewBox="0 0 24 24">
          <path d="M12 1.5c1.1 5.6 4.9 9.4 10.5 10.5C16.9 13.1 13.1 16.9 12 22.5 10.9 16.9 7.1 13.1 1.5 12 7.1 10.9 10.9 7.1 12 1.5Z" fill="#fff" />
        </svg>
      </div>
    </div>
  );
}

type Rim = { band: string; cx: number; cy: number };

/** One band per wheel of the cut-out: a few pixels wide, just outside its edge, as a PNG (alpha) the size of the picture (render.xix3D WheelLift). */
async function rimsOf(url: string, boxW: number, boxH: number): Promise<Rim[]> {
  const img = new Image();

  img.src = url;
  await img.decode();
  const k = Math.min(1600 / Math.max(boxW, boxH, 1), Math.min(2, window.devicePixelRatio || 1));
  const W = Math.max(8, Math.round((boxW || 720) * k));
  const H = Math.max(8, Math.round((boxH || 405) * k));
  const c = document.createElement("canvas");

  c.width = W;
  c.height = H;
  const g = c.getContext("2d", { willReadFrequently: true });

  if (!g) return [];
  g.drawImage(img, 0, 0, W, H);
  const d = g.getImageData(0, 0, W, H).data;
  // A wheel is white and solid; the rest is transparent (or black).
  const on = (i: number) => d[i * 4 + 3] > 127 && d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2] > 384;
  const label = new Int16Array(W * H);
  const found: { n: number; sx: number; sy: number }[] = [];

  for (let i = 0; i < W * H; i++) {
    if (label[i] || !on(i)) continue;
    const id = found.length + 1;
    const comp = { n: 0, sx: 0, sy: 0 };
    const stack = [i];

    label[i] = id;
    while (stack.length) {
      const q = stack.pop()!;
      const x = q % W;

      comp.n++;
      comp.sx += x;
      comp.sy += (q - x) / W;
      for (const r of [x > 0 ? q - 1 : -1, x < W - 1 ? q + 1 : -1, q - W, q + W]) {
        if (r >= 0 && r < W * H && !label[r] && on(r)) {
          label[r] = id;
          stack.push(r);
        }
      }
    }
    found.push(comp);
  }
  // Specks are not wheels.
  const wheels = found.map((f, i) => ({ ...f, id: i + 1 })).filter((f) => f.n >= W * H * 0.002);
  // About 3 CSS pixels across, whatever size the picture is drawn at.
  const t = Math.max(1.5, 3 * (W / (boxW || W)));
  const step = Math.max(1, W / Math.max(1, img.naturalWidth));
  const out: Rim[] = [];

  for (const w of wheels) {
    const only = new Uint8Array(W * H);

    for (let i = 0; i < W * H; i++) if (label[i] === w.id) only[i] = 1;
    const alpha = ringAlpha(only, W, H, t, step);
    const ring = g.createImageData(W, H);

    for (let i = 0; i < W * H; i++) {
      ring.data[i * 4] = ring.data[i * 4 + 1] = ring.data[i * 4 + 2] = 255;
      ring.data[i * 4 + 3] = alpha[i];
    }
    const bc = document.createElement("canvas");

    bc.width = W;
    bc.height = H;
    bc.getContext("2d")!.putImageData(ring, 0, 0);
    out.push({ band: bc.toDataURL("image/png"), cx: w.sx / w.n / W, cy: w.sy / w.n / H });
  }

  return out;
}

/** The wheels lift out of the dimmed photo through the server's cut-out (render.xix3D WheelLift). */
function WheelLift(props: { cutout: string; photo: string }) {
  let root!: HTMLDivElement;
  const [rims, setRims] = createSignal<Rim[]>([]);
  const [bare, setBare] = createSignal(false);

  createEffect(() => {
    let live = true;

    onCleanup(() => (live = false));
    rimsOf(props.cutout, root.clientWidth, root.clientHeight).then(
      (r) => live && (setRims(r), setBare(!r.length)),
      () => live && setBare(true),
    );
  });
  const Cut = () => (
    <div class="xw-wl-cut">
      <img src={props.photo} alt="" draggable={false} />
    </div>
  );

  return (
    <div class="xw-wl" ref={root} aria-hidden="true" style={{ "--cut": `url("${props.cutout}")` }}>
      <div class="xw-wl-box"><Cut /></div>
      <div class="xw-wl-edge"><Cut /></div>
      {/* Only when the band could not be drawn: a pale violet edge shimmering. */}
      <Show when={bare()}>
        <div class="xw-wl-edge b"><Cut /></div>
      </Show>
      <For each={rims()}>
        {(r) => (
          <div class="xw-wl-rim" style={{ "--band": `url("${r.band}")`, "--cx": `${(r.cx * 100).toFixed(2)}%`, "--cy": `${(r.cy * 100).toFixed(2)}%` }}>
            <i />
            <i class="b" />
          </div>
        )}
      </For>
    </div>
  );
}

type Of = { n: number; total: number } | null | undefined;

/** "Rendering", and "1 of 2" for a batch. */
function Words(props: { of: Of; class?: string }) {
  return (
    <div class={`xw-lvt ${props.class ?? ""}`}>
      <b>Rendering</b>
      <Show when={props.of && props.of.total > 1}>
        <span>
          {props.of!.n} of {props.of!.total}
        </span>
      </Show>
    </div>
  );
}

/**
 * `wordsBelow`: a phone. Its picture is short, so the foot of it is where the front wheel stands; once the wheels are
 * lit the word goes to the line under the picture instead of over the wheel.
 */
export function LoadingOverlay(props: { photo?: string | null; cutout?: string | null; of?: Of; wordsBelow?: boolean }) {
  const cut = () => (props.cutout && props.photo ? props.cutout : null);
  // The orb steps aside where it stands (render.xix3D's lift-orb-out: to nothing and 0.6 its size in 260 ms), then goes,
  // which releases its WebGL context.
  const [orbOn, setOrbOn] = createSignal(true);

  createEffect(() => {
    if (!cut()) return setOrbOn(true);
    const t = window.setTimeout(() => setOrbOn(false), 260);

    onCleanup(() => clearTimeout(t));
  });

  return (
    <div class="xw-lvo" role="status">
      <Show when={cut()} keyed>
        {(url) => <WheelLift cutout={url} photo={props.photo!} />}
      </Show>
      <div class="xw-lvw">
        <Show when={orbOn()}>
          <Orb out={!!cut()} />
        </Show>
        <Show when={!cut()}>
          <Words of={props.of} />
        </Show>
      </div>
      {/* With the wheels lit the word drops to the foot of the photo, off the car (lift-low); a phone puts it under. */}
      <Show when={cut() && !props.wordsBelow}>
        <div class="xw-lvw low">
          <Words of={props.of} />
        </div>
      </Show>
    </div>
  );
}

interface LoadingViewProps {
  phone: boolean;
  ar: number;
  previewDataUrl: string | null;
  /** Kept for the callers; the screen no longer spells the steps. */
  loadingSteps?: LoadingStep[];
  currentStep?: number;
  /** Which render of the batch is being made, for "2 of 5". */
  of?: { n: number; total: number } | null;
  /** The wheel cut-out the server sent for this photo, once its mask is made. */
  cutout?: string | null;
  onAspect: (ar: number) => void;
}

/** S1: the photo the visitor gave, dimmed, with the render screen over it. */
export function LoadingView(props: LoadingViewProps) {
  return (
    <Frame
      phone={props.phone}
      ar={props.ar}
      picClass="ld"
      pic={
        <>
          <img
            class="xw-fg"
            src={props.previewDataUrl ?? ""}
            alt=""
            draggable={false}
            onLoad={(e) => props.onAspect(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)}
          />
          <LoadingOverlay photo={props.previewDataUrl} cutout={props.cutout} of={props.of} wordsBelow={props.phone} />
          {/* The photo's swap, top right over the render screen as in render.xix3D (its change-car button, z 4 over the
              overlay), the same button as on the result; it waits while the render runs. */}
          <button class="xw-ib tr xw-ib-up" aria-label="Change the car photo" title="Finish rendering first" disabled>
            <IconSwap />
          </button>
        </>
      }
      under={
        <div class="xw-lvr">
          <Show when={props.phone && props.cutout && props.previewDataUrl}>
            <Words of={props.of} class="dark" />
          </Show>
        </div>
      }
    />
  );
}
