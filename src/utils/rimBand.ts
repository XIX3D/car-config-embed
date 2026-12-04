/*
  A SMOOTH RING ROUND ONE WHEEL, FROM ITS COARSE CUT-OUT. Copied from render.xix3D (src/lib/rimBand.ts, CD 21 October:
  "I see jagged lines for the wheels when this was not the case before"), so the window's wheels get the studio's ring.

  The server's cut-out is as small as the photo, so its edge is a staircase. The mask is blurred and cut back to a narrow
  ramp (the staircase becomes one smooth curve with an anti-aliased edge), that smooth wheel is blurred again to find the
  edge `bw` pixels further out, and the ring is the difference. The blur is three box passes (a Gaussian to within a
  pixel), done by hand: the canvas `filter` property is missing in Safari.
*/

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));

  return t * t * (3 - 2 * t);
}

/** One box-blur pass along rows (or columns), zero outside the picture. */
function boxPass(src: Float32Array, dst: Float32Array, w: number, h: number, r: number, rows: boolean) {
  const len = rows ? w : h;
  const lines = rows ? h : w;
  const stride = rows ? 1 : w;
  const step = rows ? w : 1;
  const inv = 1 / (2 * r + 1);

  for (let l = 0; l < lines; l++) {
    const base = l * step;
    let sum = 0;

    for (let i = 0; i <= Math.min(r, len - 1); i++) sum += src[base + i * stride];
    for (let i = 0; i < len; i++) {
      dst[base + i * stride] = sum * inv;
      const add = i + r + 1;
      const sub = i - r;

      if (add < len) sum += src[base + add * stride];
      if (sub >= 0) sum -= src[base + sub * stride];
    }
  }
}

/** Gaussian blur of `sigma` pixels, as three box passes each way. */
function blur(src: Float32Array, w: number, h: number, sigma: number): Float32Array {
  const r = Math.max(1, Math.round(sigma));
  const a = Float32Array.from(src);
  const b = new Float32Array(src.length);

  for (let pass = 0; pass < 3; pass++) {
    boxPass(a, b, w, h, r, true);
    boxPass(b, a, w, h, r, false);
  }

  return a;
}

/**
 * The ring's alpha (0..255, w*h) for the one wheel marked 1 in `mask`.
 * `bw` is the ring's width in pixels; `step` is how many pixels of this grid one pixel of the source cut-out covers.
 */
export function ringAlpha(mask: Uint8Array, w: number, h: number, bw: number, step: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h);
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!mask[y * w + x]) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  if (x1 < 0) return out;
  const sSmooth = Math.max(1, 1.1 * step);
  const sOut = Math.max(0.8, bw / 0.84); // the 20 % line of a blurred straight edge lies 0.84 sigma outside it
  const pad = Math.ceil(3 * Math.max(sSmooth, sOut)) + 2;
  const cx0 = Math.max(0, x0 - pad);
  const cy0 = Math.max(0, y0 - pad);
  const cw = Math.min(w, x1 + pad + 1) - cx0;
  const ch = Math.min(h, y1 + pad + 1) - cy0;
  const m = new Float32Array(cw * ch);

  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) m[y * cw + x] = mask[(y + cy0) * w + x + cx0] ? 1 : 0;
  const soft = blur(m, cw, ch, sSmooth);

  for (let i = 0; i < soft.length; i++) soft[i] = smoothstep(0.35, 0.65, soft[i]);
  const grown = blur(soft, cw, ch, sOut);

  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const i = y * cw + x;
      const ring = smoothstep(0.12, 0.3, grown[i]) - soft[i];

      out[(y + cy0) * w + x + cx0] = Math.round(255 * Math.min(1, Math.max(0, ring)));
    }
  }

  return out;
}
