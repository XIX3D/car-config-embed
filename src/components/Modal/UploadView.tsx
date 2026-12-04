import { createEffect, createSignal, For, onCleanup, onMount, Show, type ComponentProps } from "solid-js";
import { thumb, thumbFallback } from "../../utils/thumb";
import type { Variant } from "../../types";
import { VALID_IMAGE_TYPES, MAX_FILE_SIZE_BYTES, MAX_IMAGE_DIMENSION } from "../../constants";
import { Frame } from "./Frame";
import { PickerView } from "./PickerView";
import { IconBack, IconCamera, IconCheck, IconUpload } from "./icons";
import { RenderButton } from "./RenderButton";

interface UploadViewProps {
  phone: boolean;
  ar: number;
  variants: Variant[];
  selectedVariantIds: string[];
  /** Finishes already rendered (or rendering) on this photo: shown, not offered again. */
  doneVariantIds: string[];
  previewUrl: string | null;
  /** The wheel's own photo: a finish with no photo of its own shows the wheel, never a bare colour. */
  wheelImage?: string;
  onFileSelect: (file: File) => void;
  onToggleVariant: (id: string) => void;
  onRender: () => void;
  onChangePhoto: () => void;
  /** A file the widget cannot use: "Can't use that photo". */
  onBadFile: () => void;
  onAspect: (ar: number) => void;
  /** A dealer's code: with a photo in, the brand and wheel picker replaces the one wheel's finishes. */
  picker?: Omit<ComponentProps<typeof PickerView>, "phone" | "ar" | "previewUrl" | "onChangePhoto">;
}

const variantImage = (v: Variant) => v.reference_image_paths?.[0] || v.reference_image || "";

/**
 * B2, "Upload a photo." (the studio's own screen), and once a photo is in, B3: the photo as big
 * as the render will be, the brand's one wheel and its finishes in the bar, Render at the right.
 */
export function UploadView(props: UploadViewProps) {
  const [drag, setDrag] = createSignal(false);
  let fileInputRef: HTMLInputElement | undefined;

  const done = (id: string) => props.doneVariantIds.includes(id);
  const picked = () => props.selectedVariantIds.filter((id) => !done(id)).length;
  const multi = () => props.variants.length > 1;

  const handleFile = (file: File) => {
    // HEIC, anything over 20 MB or 8K: the same one screen the server's refusals land on.
    if (!VALID_IMAGE_TYPES.includes(file.type as (typeof VALID_IMAGE_TYPES)[number]) || file.size > MAX_FILE_SIZE_BYTES) {
      props.onBadFile();

      return;
    }

    const url = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      URL.revokeObjectURL(url);
      if (img.naturalWidth > MAX_IMAGE_DIMENSION || img.naturalHeight > MAX_IMAGE_DIMENSION) {
        props.onBadFile();

        return;
      }
      props.onAspect(img.naturalWidth / img.naturalHeight);
      props.onFileSelect(file);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      props.onBadFile();
    };
    img.src = url;
  };

  const handlePaste = (e: ClipboardEvent) => {
    const item = Array.from(e.clipboardData?.items ?? []).find((i) => i.kind === "file" && i.type.startsWith("image/"));
    const file = item?.getAsFile();

    if (file) {
      e.preventDefault();
      handleFile(file);
    }
  };

  /* EVERY FINISH AS A PICTURE (dealer notes, 18 November: "show the thumbnails instead of colours", and on a brand's
     wheel "images not loading", white circles): the finish's own photo, else the wheel's, at the size drawn; a
     finish that has only a colour wears it as the ring round the wheel's photo. */
  const pictureOf = (v: Variant) => variantImage(v) || props.wheelImage || "";
  const Swatches = () => (
    <For each={props.variants}>
      {(v) => (
        <button
          type="button"
          class={`xw-sw ${multi() ? "" : "solo"} ${props.selectedVariantIds.includes(v.id) || done(v.id) ? "on" : ""} ${done(v.id) ? "done" : ""}`}
          disabled={!multi() || done(v.id)}
          aria-pressed={props.selectedVariantIds.includes(v.id)}
          title={v.variant_name}
          onClick={() => props.onToggleVariant(v.id)}
        >
          <span class="xw-wc" style={!pictureOf(v) && v.hex_color ? { background: v.hex_color } : !variantImage(v) && v.hex_color ? { "border-color": v.hex_color } : undefined}>
            <Show when={pictureOf(v)}>
              <img src={thumb(pictureOf(v), 160)} alt="" decoding="async" onError={thumbFallback(pictureOf(v))} />
            </Show>
            <i class="xw-tk"><IconCheck /></i>
          </span>
          <b>{v.variant_name}</b>
        </button>
      )}
    </For>
  );

  // The word sits in the middle of the button: with no count beside it, a space as wide as the star balances it.
  const Render = () => (
    <RenderButton disabled={picked() === 0} onClick={() => props.onRender()}>
      {/* With nothing picked it says what to do, as render.xix3D's button does. */}
      {picked() === 0 && multi() ? "Pick a finish" : "Render"}
      <Show when={picked() > 1} fallback={<span class="xw-bal" aria-hidden="true" />}>
        <span class="xw-chip">{picked()} renders</span>
      </Show>
    </RenderButton>
  );
  /* EVERY FINISH IN REACH (dealer notes, 18 November: "I'm pretty sure there's a 3rd option"): the row scrolls when
     the window is narrow, and then it fades at the edge that has more, so the next finish is plainly there. */
  let row: HTMLDivElement | undefined;
  const [more, setMore] = createSignal({ l: false, r: false });
  const measure = () => {
    if (!row) return;
    setMore({ l: row.scrollLeft > 2, r: row.scrollLeft + row.clientWidth < row.scrollWidth - 2 });
  };
  const page = (dir: number) => row?.scrollBy({ left: dir * row.clientWidth * 0.7, behavior: "smooth" });
  // The row exists only once a photo is in: it is watched from the moment it is drawn.
  const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
  const watchRow = (el: HTMLDivElement) => {
    row = el;
    ro?.observe(el);
    queueMicrotask(measure);
  };

  // A new list of finishes (another wheel) changes what is past each edge: the arrows are worked out again.
  createEffect(() => {
    void props.variants.length;
    queueMicrotask(measure);
  });
  onCleanup(() => ro?.disconnect());

  // Paste works anywhere while this screen is up: nothing inside the window has focus to take it.
  onMount(() => {
    window.addEventListener("paste", handlePaste);
    onCleanup(() => window.removeEventListener("paste", handlePaste));
  });

  return (
    <div>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
        style={{ display: "none" }}
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];

          e.currentTarget.value = "";
          if (file) handleFile(file);
        }}
      />
      <Show
        when={props.previewUrl}
        fallback={
          <div
            class={`xw-drop ${drag() ? "drag" : ""}`}
            role="button"
            aria-label="Upload a car photo"
            onClick={() => fileInputRef?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              const file = e.dataTransfer?.files[0];

              if (file) handleFile(file);
            }}
          >
            <svg class="xw-dash" aria-hidden="true">
              <rect x="0" y="0" width="100%" height="100%" rx="22" />
            </svg>
            <div>
              <div class="xw-orb"><IconUpload /></div>
              <h2>Upload a photo of your car</h2>
            </div>
          </div>
        }
      >
        <Show
          when={props.picker}
          fallback={
        <Frame
          phone={props.phone}
          ar={props.ar}
          pic={
            <>
              <img class="xw-fg" src={props.previewUrl!} alt="" draggable={false} />
              <button class="xw-ib tr" aria-label="Use a different photo" onClick={() => props.onChangePhoto()}>
                <IconCamera />
              </button>
            </>
          }
          bar={
            <>
              {/* EVERY FINISH ON ONE LINE AND IN REACH (CD, 4 December: the wheels "not aligned properly nor are they
                  all visible"): the row scrolls inside its own space beside Render, a mouse wheel scrolls it sideways,
                  and an arrow sits beside (never on) each edge that has more. */}
              <div class="xw-bwrap">
                <Show when={more().l}>
                  <button type="button" class="xw-bar l" aria-label="Earlier finishes" onClick={() => page(-1)}><IconBack /></button>
                </Show>
                <div
                  class={`xw-bcol ${more().l ? "ml" : ""} ${more().r ? "mr" : ""}`}
                  ref={watchRow}
                  onScroll={measure}
                  onWheel={(e) => {
                    if (!row || Math.abs(e.deltaX) > Math.abs(e.deltaY) || row.scrollWidth <= row.clientWidth) return;
                    e.preventDefault();
                    row.scrollLeft += e.deltaY;
                  }}
                >
                  <Show when={multi()}>
                    <span class="xw-pickl">Pick a finish</span>
                  </Show>
                  <Swatches />
                </div>
                <Show when={more().r}>
                  <button type="button" class="xw-bar r" aria-label="More finishes" onClick={() => page(1)}><IconBack /></button>
                </Show>
              </div>
              <Render />
            </>
          }
          phoneUnder={
            <>
              <Show when={multi()}>
                <div class="xw-pickp">Pick a finish</div>
              </Show>
              <div class={`xw-sws ${multi() ? "" : "solo"}`}>
                <Swatches />
              </div>
            </>
          }
          phoneBar={<Render />}
        />
          }
        >
          <PickerView {...props.picker!} phone={props.phone} ar={props.ar} previewUrl={props.previewUrl!} onChangePhoto={() => props.onChangePhoto()} />
        </Show>
      </Show>
    </div>
  );
}
