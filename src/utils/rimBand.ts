/*
  A RING ON THE RIM'S REAL EDGE, FROM THE SERVER'S COARSE CUT-OUT AND THE PHOTO (CD, 4 December: "it doesn't trace the
  wheel always perfectly"). From render.xix3D's rimBand.ts (21 October: a smooth ring, not the cut-out's staircase).

  The server's cut-out is a rough region: a 512 px mask scaled with nearest-neighbour steps, grown about 3 px past the
  wheel, sometimes a little oversized. The ring used to be drawn just OUTSIDE that region, so every error showed. Now:

  1. The cut-out is blurred and cut back to a narrow ramp, so its staircase becomes one smooth curve (the 0.5 line).
  2. That line is pulled in by the server's growth, and from each point of it the photo is searched along the normal,
     about 8 photo px either way, for the strongest change in brightness: the rim's edge against the tyre. Where that
     edge is clear the point moves onto it; where it is not (a black wheel on a black tyre, a wheel foot hidden by the
     ground or a fender) the point stays on the cut-out's line. The moves are smoothed along the outline, and a move
     that disagrees with its neighbours is dropped. No ellipse is fitted: a fitted ellipse missed hidden wheel feet
     (WheelLift, 19 October).
  3. The ring is a band CENTRED on that edge, and the wheel's own fill (what lifts out of the dimmed photo) ends on it.

  The blur is three box passes (a Gaussian to within a pixel), done by hand: the canvas `filter` property is missing in
  Safari. Everything here is plain arrays, so it runs anywhere (and in a test outside a browser).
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
export function blur(src: Float32Array, w: number, h: number, sigma: number): Float32Array {
  const r = Math.max(1, Math.round(sigma));
  const a = Float32Array.from(src);
  const b = new Float32Array(src.length);

  for (let pass = 0; pass < 3; pass++) {
    boxPass(a, b, w, h, r, true);
    boxPass(b, a, w, h, r, false);
  }

  return a;
}

export interface EdgeRingOptions {
  /** The ring's width, in grid pixels. */
  bw: number;
  /** Grid pixels per pixel of the server's cut-out: the staircase to smooth away. */
  step: number;
  /** How far the server grew its mask past the wheel, in grid pixels: the edge starts that far inside. */
  pull: number;
  /** How far either side of that line to look for the rim's edge in the photo, in grid pixels. */
  reach: number;
  /** The photo's brightness on the same grid (0..1, w*h), slightly blurred; null: no snapping. */
  lum: Float32Array | null;
}

export interface EdgeRing {
  /** The ring's alpha (0..255, w*h): a band of width `bw` centred on the edge. */
  ring: Uint8ClampedArray;
  /** The wheel inside that edge (0..255, w*h), anti-aliased: what lifts out of the photo. */
  fill: Uint8ClampedArray;
  /** Share of the outline that found the rim's edge in the photo (0..1). */
  snapped: number;
  /** The edge itself, in grid pixels (x0, y0, x1, y1, ...), for checks. */
  edge: Float32Array;
}

/** Below this change in brightness across 1.5 px (0..1), there is no edge worth moving to. */
const MIN_EDGE = 0.05;
/** The edge must stand out this many times over the search line's average. */
const MIN_CONTRAST = 2;
/** A nearer edge is preferred: the score falls by this share at the end of the search. */
const NEAR_BIAS = 0.35;

/** The ring for the one wheel marked 1 in `mask` (w*h). */
export function edgeRing(mask: Uint8Array, w: number, h: number, o: EdgeRingOptions): EdgeRing {
  const ring = new Uint8ClampedArray(w * h);
  const fill = new Uint8ClampedArray(w * h);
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
  if (x1 < 0) return { ring, fill, snapped: 0, edge: new Float32Array(0) };

  // 1. The cut-out as one smooth curve: its 0.5 line.
  const sSmooth = Math.max(1, 1.1 * o.step);
  const R = Math.ceil(o.reach + o.pull + o.bw) + 2;
  const pad = Math.ceil(3 * sSmooth) + R + 2;
  const cx0 = Math.max(0, x0 - pad);
  const cy0 = Math.max(0, y0 - pad);
  const cw = Math.min(w, x1 + pad + 1) - cx0;
  const ch = Math.min(h, y1 + pad + 1) - cy0;
  const m = new Float32Array(cw * ch);

  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) m[y * cw + x] = mask[(y + cy0) * w + x + cx0] ? 1 : 0;
  const soft = blur(m, cw, ch, sSmooth);

  for (let i = 0; i < soft.length; i++) soft[i] = smoothstep(0.35, 0.65, soft[i]);
  // The outline's normals, from a wider blur so they turn smoothly round the staircase.
  const g = blur(soft, cw, ch, Math.max(2, 1.5 * o.step));
  const px: number[] = [];
  const py: number[] = [];

  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const a = soft[y * cw + x] - 0.5;

      if (x + 1 < cw) {
        const b = soft[y * cw + x + 1] - 0.5;

        if (a < 0 !== b < 0) {
          px.push(x + a / (a - b));
          py.push(y);
        }
      }
      if (y + 1 < ch) {
        const b = soft[(y + 1) * cw + x] - 0.5;

        if (a < 0 !== b < 0) {
          px.push(x);
          py.push(y + a / (a - b));
        }
      }
    }
  }
  const n = px.length;
  const nx = new Float32Array(n);
  const ny = new Float32Array(n);

  for (let k = 0; k < n; k++) {
    const x = Math.min(cw - 2, Math.max(1, Math.round(px[k])));
    const y = Math.min(ch - 2, Math.max(1, Math.round(py[k])));
    const gx = g[y * cw + x + 1] - g[y * cw + x - 1];
    const gy = g[(y + 1) * cw + x] - g[(y - 1) * cw + x];
    const len = Math.hypot(gx, gy) || 1;

    // Outward: the cut-out is 1 inside, so its slope points in.
    nx[k] = -gx / len;
    ny[k] = -gy / len;
  }

  // 2. Each point, pulled in by the server's growth, looks for the rim's edge along its normal.
  const L = o.lum;
  const lumAt = (x: number, y: number) => {
    const X = Math.min(w - 1.001, Math.max(0, x + cx0));
    const Y = Math.min(h - 1.001, Math.max(0, y + cy0));
    const xi = Math.floor(X);
    const yi = Math.floor(Y);
    const fx = X - xi;
    const fy = Y - yi;
    const i = yi * w + xi;

    return (L![i] * (1 - fx) + L![i + 1] * fx) * (1 - fy) + (L![i + w] * (1 - fx) + L![i + w + 1] * fx) * fy;
  };
  const off = new Float32Array(n);
  const wt = new Float32Array(n);
  let found = 0;

  for (let k = 0; k < n; k++) {
    wt[k] = 0.25;
    if (!L || o.reach <= 0) continue;
    const bx = px[k] - nx[k] * o.pull;
    const by = py[k] - ny[k] * o.pull;
    const scores: number[] = [];
    let best = -1;
    let bi = 0;
    let sum = 0;

    for (let t = -o.reach, j = 0; t <= o.reach + 1e-6; t += 0.5, j++) {
      const qx = bx + nx[k] * t;
      const qy = by + ny[k] * t;
      // Brighter inside than out: a rim against its tyre. The tyre's own edges (against a fender, the ground or the
      // arch's shadow) run the other way and are not taken; a dark wheel on a dark tyre finds nothing and stays put.
      const d = Math.max(0, lumAt(qx - nx[k] * 0.75, qy - ny[k] * 0.75) - lumAt(qx + nx[k] * 0.75, qy + ny[k] * 0.75));
      const s = d * (1 - (NEAR_BIAS * Math.abs(t)) / o.reach);

      scores.push(s);
      sum += d;
      if (s > best) {
        best = s;
        bi = j;
      }
    }
    if (best < MIN_EDGE || best < MIN_CONTRAST * (sum / scores.length)) continue;
    // Between the samples: the peak of a parabola through the best and its neighbours.
    let t = -o.reach + bi * 0.5;

    if (bi > 0 && bi < scores.length - 1) {
      const a = scores[bi - 1];
      const c = scores[bi + 1];
      const den = a - 2 * best + c;

      if (den < 0) t += (0.5 * 0.5 * (a - c)) / den;
    }
    off[k] = t;
    wt[k] = 1;
    found++;
  }

  // Smoothed along the outline (splatted on the grid and blurred, so no ordering is needed); a move that disagrees
  // with its neighbours is dropped and the rest smoothed again.
  const sigma = Math.max(3, 2.5 * o.step);
  const smooth = () => {
    const A = new Float32Array(cw * ch);
    const B = new Float32Array(cw * ch);

    for (let k = 0; k < n; k++) {
      const i = Math.round(py[k]) * cw + Math.round(px[k]);

      A[i] += off[k] * wt[k];
      B[i] += wt[k];
    }
    const Ab = blur(A, cw, ch, sigma);
    const Bb = blur(B, cw, ch, sigma);
    const out = new Float32Array(n);

    for (let k = 0; k < n; k++) {
      const i = Math.round(py[k]) * cw + Math.round(px[k]);

      out[k] = Bb[i] > 1e-6 ? Ab[i] / Bb[i] : 0;
    }

    return out;
  };
  let sm = smooth();

  for (let k = 0; k < n; k++) {
    if (wt[k] === 1 && Math.abs(off[k] - sm[k]) > Math.max(1.5, 0.35 * o.reach)) {
      off[k] = 0;
      wt[k] = 0.25;
      found--;
    }
  }
  sm = smooth();

  // 3. The edge, the band centred on it, and the wheel inside it.
  const edge = new Float32Array(2 * n);
  const best = new Float32Array(cw * ch).fill(1e9);
  const side = new Float32Array(cw * ch);
  const rr = Math.ceil(o.bw / 2 + o.reach + o.pull + 2);

  for (let k = 0; k < n; k++) {
    const ex = px[k] + nx[k] * (sm[k] - o.pull);
    const ey = py[k] + ny[k] * (sm[k] - o.pull);

    edge[2 * k] = ex + cx0;
    edge[2 * k + 1] = ey + cy0;
    const xa = Math.max(0, Math.floor(ex - rr));
    const xb = Math.min(cw - 1, Math.ceil(ex + rr));
    const ya = Math.max(0, Math.floor(ey - rr));
    const yb = Math.min(ch - 1, Math.ceil(ey + rr));

    for (let y = ya; y <= yb; y++) {
      for (let x = xa; x <= xb; x++) {
        const dx = x - ex;
        const dy = y - ey;
        const d2 = dx * dx + dy * dy;
        const i = y * cw + x;

        if (d2 < best[i]) {
          best[i] = d2;
          side[i] = dx * nx[k] + dy * ny[k];
        }
      }
    }
  }
  const hw = o.bw / 2;

  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const i = y * cw + x;
      const o2 = (y + cy0) * w + x + cx0;
      const near = best[i] < 1e8;

      ring[o2] = near ? Math.round(255 * (1 - smoothstep(hw - 0.6, hw + 0.6, Math.sqrt(best[i])))) : 0;
      fill[o2] = near ? Math.round(255 * Math.min(1, Math.max(0, 0.5 - side[i]))) : soft[i] >= 0.5 ? 255 : 0;
    }
  }

  return { ring, fill, snapped: n ? Math.max(0, found) / n : 0, edge };
}
