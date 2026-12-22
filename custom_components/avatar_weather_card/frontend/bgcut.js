// Background removal for pictures on a plain colour (a chroma key such as grey #808080). Runs in the panel only: the result is
// saved as a transparent picture, the original is kept so the cut can be redone with other settings.
//
// What goes: the colour connected to the top edge and to the sides (so the grey of a coat stays), plus the closed gaps of that colour
// (between legs and arms) that are at least `hole` big. Phase 1 is all or nothing, phase 2 softens the edge by a few pixels.

/** The colour of the border (top edge and upper part of the sides) and how much of the border is that colour (0..1). */
export function detectColor(d, w, h) {
  const up = Math.floor(h * 0.6), ch = [[], [], []], pts = [];
  for (let x = 0; x < w; x += Math.max(1, w >> 6)) pts.push([x, 0]);
  for (let y = 0; y < up; y += Math.max(1, h >> 6)) { pts.push([0, y]); pts.push([w - 1, y]); }
  for (const [x, y] of pts) { const i = (y * w + x) * 4; ch[0].push(d[i]); ch[1].push(d[i + 1]); ch[2].push(d[i + 2]); }
  const color = ch.map((a) => { a.sort((p, q) => p - q); return a[a.length >> 1]; });
  let near = 0;
  for (const [x, y] of pts) { const i = (y * w + x) * 4; if (Math.max(Math.abs(d[i] - color[0]), Math.abs(d[i + 1] - color[1]), Math.abs(d[i + 2] - color[2])) <= 24) near++; }
  return { color, plain: near / pts.length };
}

/** True when no pixel is transparent: the picture still has its background. */
export function isOpaque(d) {
  for (let i = 3; i < d.length; i += 4) if (d[i] < 250) return false;
  return true;
}

export const hex = (c) => "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");
export const rgb = (s) => { const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(s || ""); return m ? [1, 2, 3].map((i) => parseInt(m[i], 16)) : null; };

/** For every pixel of the mask, the distance in pixels to the nearest pixel outside the mask (chamfer 3-4 approximation). */
function thickness(m, w, h) {
  const n = w * h, d = new Float32Array(n), A = 1, B = 1.4142;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = y * w + x;
    if (!m[p]) { d[p] = 0; continue; }
    let v = 1e9;
    v = Math.min(v, x > 0 ? d[p - 1] + A : A, y > 0 ? d[p - w] + A : A);
    v = Math.min(v, x > 0 && y > 0 ? d[p - w - 1] + B : B, x < w - 1 && y > 0 ? d[p - w + 1] + B : B);
    d[p] = v;
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const p = y * w + x;
    if (!m[p]) continue;
    let v = d[p];
    v = Math.min(v, x < w - 1 ? d[p + 1] + A : A, y < h - 1 ? d[p + w] + A : A);
    v = Math.min(v, x < w - 1 && y < h - 1 ? d[p + w + 1] + B : B, x > 0 && y < h - 1 ? d[p + w - 1] + B : B);
    d[p] = v;
  }
  return d;
}

/**
 * @param src   RGBA pixels (Uint8ClampedArray) of the picture with its background
 * @param color [r, g, b] of the background
 * @param tol   0..100 (45 = default): how far from the colour a pixel may be and still count as background
 * @param hole  0..100 (3 = default): how thick a closed gap must be to be removed (0 = every gap, 100 = only wide ones)
 * @param keep  protected shapes (see `shape`): [[x, y, radius] | [cx, cy, rx, ry, angle], ...] in picture pixels, nothing inside them is removed
 * @param feather 0..4: phase 2, the edge softening in pixels (0 = hard edge)
 * @returns {data, ground}: RGBA pixels with the new alpha; ground = true when the ground reaches both sides of the picture
 */
export function cutBackground(src, w, h, color, tol, hole, keep = [], feather = 1) {
  const n = w * h, [R, G, B] = color;
  const k = Math.max(0.1, tol) / 50, lo = Math.max(2, 14 * k), hi = Math.max(lo + 4, 36 * k);
  const dist = new Uint8Array(n);
  for (let p = 0, i = 0; p < n; p++, i += 4) dist[p] = Math.max(Math.abs(src[i] - R), Math.abs(src[i + 1] - G), Math.abs(src[i + 2] - B));
  // 1. the background connected to the top edge and the upper part of the sides
  const gone = new Uint8Array(n), stack = new Int32Array(n);
  let sp = 0;
  const seed = (p) => { if (!gone[p] && dist[p] < hi) { gone[p] = 1; stack[sp++] = p; } };
  const up = Math.floor(h * 0.6);
  for (let x = 0; x < w; x++) seed(x);
  for (let y = 0; y < up; y++) { seed(y * w); seed(y * w + w - 1); }
  while (sp) {
    const p = stack[--sp], x = p % w;
    if (x > 0) seed(p - 1);
    if (x < w - 1) seed(p + 1);
    if (p >= w) seed(p - w);
    if (p < n - w) seed(p + w);
  }
  // 2. closed gaps: clearly background-coloured regions, not connected to the edge. A gap is removed when it is thick enough:
  //    the radius of the largest circle that fits inside it is at least `hole` (a fraction of the picture size, so it does not
  //    depend on the resolution). A thin slit is kept, a wide opening between the legs goes.
  const cand = new Uint8Array(n);
  for (let p = 0; p < n; p++) cand[p] = !gone[p] && dist[p] < lo ? 1 : 0;
  const dt = thickness(cand, w, h);
  const minR = hole <= 0 ? 0 : Math.max(1, hole * 0.00065 * Math.sqrt(n));
  const seen = new Uint8Array(n), comp = new Int32Array(n);
  for (let s = 0; s < n; s++) {
    if (seen[s] || !cand[s]) continue;
    let cs = 0, best = 0; sp = 0; stack[sp++] = s; seen[s] = 1;
    while (sp) {
      const p = stack[--sp]; comp[cs++] = p; if (dt[p] > best) best = dt[p];
      const x = p % w, nb = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p >= w ? p - w : -1, p < n - w ? p + w : -1];
      for (const q of nb) if (q >= 0 && !seen[q] && cand[q]) { seen[q] = 1; stack[sp++] = q; }
    }
    if (best >= minR) for (let j = 0; j < cs; j++) gone[comp[j]] = 1;
  }
  // 3. the soft edge only exists next to the removed area: dilate it by 2 pixels
  const hz = new Uint8Array(n), zone = new Uint8Array(n);
  for (let y = 0; y < h; y++) {
    const o = y * w; let c = 0;
    for (let x = 0; x < w + 2; x++) {
      if (x < w) c += gone[o + x];
      if (x - 5 >= 0) c -= gone[o + x - 5];
      if (x - 2 >= 0 && x - 2 < w) hz[o + x - 2] = c > 0 ? 1 : 0;
    }
  }
  for (let x = 0; x < w; x++) {
    let c = 0;
    for (let y = 0; y < h + 2; y++) {
      if (y < h) c += hz[y * w + x];
      if (y - 5 >= 0) c -= hz[(y - 5) * w + x];
      if (y - 2 >= 0 && y - 2 < h) zone[(y - 2) * w + x] = c > 0 ? 1 : 0;
    }
  }
  // 4. phase 1, all or nothing: a pixel of the zone is removed when it is within the tolerance of the background colour, else it stays whole
  const out = new Uint8ClampedArray(n * 4), thr = (lo + hi) / 2;
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    out[i] = src[i]; out[i + 1] = src[i + 1]; out[i + 2] = src[i + 2];
    out[i + 3] = zone[p] && dist[p] <= thr ? 0 : 255;
  }
  keepShapes(out, src, w, h, keep);
  featherEdge(out, w, h, feather);
  return { data: out, ground: groundOnBothSides(out, w, h) };
}

/** Protected shapes are ellipses [cx, cy, rx, ry, angle] in picture pixels (angle in radians, turning clockwise on screen).
 *  [x, y, r] is a circle and [cx, cy, rx, ry] an ellipse that is not turned: older saved pictures have those. */
export function shape(c) {
  const [cx, cy, rx, ry = rx, an = 0] = c;
  return [cx, cy, rx, ry, an];
}

/** Puts the original pixels, fully opaque, back inside the protected shapes. Changes `out`. */
export function keepShapes(out, src, w, h, shapes) {
  for (const s of shapes) {
    const [cx, cy, rx, ry, an] = shape(s);
    if (!(rx > 0 && ry > 0)) continue;
    const ca = Math.cos(an), sa = Math.sin(an);
    const hx = Math.sqrt(rx * rx * ca * ca + ry * ry * sa * sa), hy = Math.sqrt(rx * rx * sa * sa + ry * ry * ca * ca);   // the box around it
    for (let y = Math.max(0, Math.floor(cy - hy)); y <= Math.min(h - 1, Math.ceil(cy + hy)); y++) {
      let from, to;
      if (an) {   // turned: test every pixel of the row inside the box
        from = Math.max(0, Math.floor(cx - hx)); to = Math.min(w - 1, Math.ceil(cx + hx));
        for (let x = from; x <= to; x++) {
          const dx = x + 0.5 - cx, dy = y + 0.5 - cy, u = (dx * ca + dy * sa) / rx, v = (-dx * sa + dy * ca) / ry;
          if (u * u + v * v <= 1) { const i = (y * w + x) * 4; out[i] = src[i]; out[i + 1] = src[i + 1]; out[i + 2] = src[i + 2]; out[i + 3] = 255; }
        }
        continue;
      }
      const dy = y + 0.5 - cy;
      if (dy * dy > ry * ry) continue;
      const half = rx * Math.sqrt(1 - dy * dy / (ry * ry));      // the part of this row that is inside the ellipse
      from = Math.max(0, Math.ceil(cx - half - 0.5)); to = Math.min(w - 1, Math.floor(cx + half - 0.5));
      for (let i = (y * w + from) * 4; i <= (y * w + to) * 4; i += 4) { out[i] = src[i]; out[i + 1] = src[i + 1]; out[i + 2] = src[i + 2]; out[i + 3] = 255; }
    }
  }
}
export const keepCircles = keepShapes;   // the old name

/** Finds the ellipse of the base she stands on (a plinth, a patch of ground): the left and right ends in the lowest part of the
 *  figure give its width, the lowest point in the middle its depth. Returns [cx, cy, rx, ry, 0] or null. `color` is the background. */
export function detectPedestal(d, w, h, color) {
  const th = 30, mask = new Uint8Array(w * h), rows = new Int32Array(h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = (y * w + x) * 4;
    if (d[p + 3] > 8 && (Math.abs(d[p] - color[0]) > th || Math.abs(d[p + 1] - color[1]) > th || Math.abs(d[p + 2] - color[2]) > th)) { mask[y * w + x] = 1; rows[y]++; }
  }
  let ymin = -1, ymax = -1;
  for (let y = 0; y < h; y++) if (rows[y] >= 3) { if (ymin < 0) ymin = y; ymax = y; }
  if (ymin < 0 || ymax - ymin < 100) return null;
  const y0 = ymax - Math.round(0.12 * (ymax - ymin)), minX = {}, maxX = {};
  let xl = w, xr = -1;
  for (let y = y0; y <= ymax; y++) {
    let a = -1, b = -1;
    for (let x = 0; x < w; x++) if (mask[y * w + x]) { a = x; break; }
    for (let x = w - 1; x >= 0; x--) if (mask[y * w + x]) { b = x; break; }
    if (a < 0) continue;
    minX[y] = a; maxX[y] = b; if (a < xl) xl = a; if (b > xr) xr = b;
  }
  if (xr - xl < 60) return null;
  const ys = Object.keys(minX).map(Number).filter((y) => minX[y] <= xl + 1 || maxX[y] >= xr - 1).sort((m, n) => m - n);
  if (!ys.length) return null;
  const cy = ys[Math.floor(ys.length / 2)], cx = (xl + xr) / 2, half = Math.max(4, 0.05 * (xr - xl));
  let by = -1;
  for (let y = ymax; y >= y0 && by < 0; y--) for (let x = Math.round(cx - half); x <= Math.round(cx + half); x++) if (mask[y * w + x]) { by = y; break; }
  if (by < 0) return null;
  const rx = (xr - xl) / 2 + 2, ry = by - cy + 2;
  if (ry < 6 || ry > rx) return null;
  return [Math.round(cx), Math.round(cy), Math.round(rx), Math.round(ry), 0];
}

export function groundOnBothSides(d, w, h) {
  let left = false, right = false;
  for (let y = Math.floor(h * 0.6); y < h; y++) { if (d[(y * w) * 4 + 3] > 128) left = true; if (d[(y * w + w - 1) * 4 + 3] > 128) right = true; }
  return left && right;
}

/** Phase 2: the opaque pixels within `f` pixels (8-neighbour distance) of a transparent one get an alpha that grows with the distance. In place. */
export function featherEdge(d, w, h, f) {
  f = Math.max(0, Math.min(4, Math.round(f) || 0));
  if (!f) return;
  const n = w * h, dd = new Uint8Array(n);
  for (let p = 0; p < n; p++) dd[p] = d[p * 4 + 3] === 0 ? 0 : 255;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = y * w + x; let v = dd[p]; if (!v) continue;
    if (x > 0) v = Math.min(v, dd[p - 1] + 1);
    if (y > 0) { v = Math.min(v, dd[p - w] + 1); if (x > 0) v = Math.min(v, dd[p - w - 1] + 1); if (x < w - 1) v = Math.min(v, dd[p - w + 1] + 1); }
    dd[p] = v;
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const p = y * w + x; let v = dd[p]; if (!v) continue;
    if (x < w - 1) v = Math.min(v, dd[p + 1] + 1);
    if (y < h - 1) { v = Math.min(v, dd[p + w] + 1); if (x < w - 1) v = Math.min(v, dd[p + w + 1] + 1); if (x > 0) v = Math.min(v, dd[p + w - 1] + 1); }
    dd[p] = v;
  }
  for (let p = 0; p < n; p++) if (dd[p] > 0 && dd[p] <= f) d[p * 4 + 3] = Math.round((255 * dd[p]) / (f + 1));
}

/** The eraser: strokes [size, x0, y0, x1, y1, ...] in picture pixels; every pixel within `size` / 2 of the path becomes transparent (size 1 = the pixel itself). In place. */
export function eraseStrokes(d, w, h, strokes) {
  for (const st of strokes) {
    const r = st[0] / 2, r2 = r * r, k = Math.ceil(r);
    const stamp = (cx, cy) => {
      for (let y = Math.max(0, cy - k); y <= Math.min(h - 1, cy + k); y++) for (let x = Math.max(0, cx - k); x <= Math.min(w - 1, cx + k); x++) {
        if ((x - cx) * (x - cx) + (y - cy) * (y - cy) <= r2) d[(y * w + x) * 4 + 3] = 0;
      }
    };
    let px = st[1], py = st[2]; stamp(px, py);
    for (let i = 3; i + 1 < st.length; i += 2) {
      const x1 = st[i], y1 = st[i + 1], n = Math.max(Math.abs(x1 - px), Math.abs(y1 - py));
      for (let j = 1; j <= n; j++) stamp(Math.round(px + ((x1 - px) * j) / n), Math.round(py + ((y1 - py) * j) / n));
      px = x1; py = y1;
    }
  }
}
