import type { ArtworkPiece } from "../types/artwork";
import type { Point } from "../routing/types";
import { pieceUrl } from "./artwork";

/**
 * Painted-pixel hit tests for artwork pieces, so a tap on a pin's art opens
 * it but a tap on the empty corners of its box falls through. The art is
 * baked into the map tiles, so nothing is hittable in the DOM: each piece's
 * whole SVG (Lottie scenery's art included) is drawn once to an offscreen
 * canvas and kept as a coverage mask.
 */

// Mask px per map unit. Coarse is plenty for a finger, and keeps the
// biggest piece (~216 x 358 units) at a few thousand cells.
const MASK_SCALE = 0.5;
// Alpha (0–255) above which a mask cell counts as painted, so soft
// shadows and antialiased edges don't widen the art.
const ALPHA_THRESHOLD = 64;

type Mask = { width: number; height: number; painted: Uint8Array };

// undefined: not started; null: failed (the box is used instead).
const masks = new Map<string, Promise<Mask | null>>();
const ready = new Map<string, Mask | null>();

async function rasterize(piece: ArtworkPiece): Promise<Mask | null> {
  try {
    const width = Math.max(1, Math.ceil(piece.box[2] * MASK_SCALE));
    const height = Math.max(1, Math.ceil(piece.box[3] * MASK_SCALE));
    const image = new Image();
    image.src = pieceUrl(piece);
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return null;
    context.drawImage(image, 0, 0, width, height);
    const { data } = context.getImageData(0, 0, width, height);
    const painted = new Uint8Array(width * height);
    for (let i = 0; i < painted.length; i++) painted[i] = data[i * 4 + 3]! > ALPHA_THRESHOLD ? 1 : 0;
    return { width, height, painted };
  } catch (error) {
    console.warn(`Artwork hit test: couldn't rasterize "${piece.id}", using its box`, error);
    return null;
  }
}

/** Starts rasterizing a piece's mask, if it isn't already. */
export function prepareArtworkHit(piece: ArtworkPiece): Promise<Mask | null> {
  let mask = masks.get(piece.id);
  if (!mask) {
    mask = rasterize(piece).then((result) => {
      ready.set(piece.id, result);
      return result;
    });
    masks.set(piece.id, mask);
  }
  return mask;
}

/**
 * How far `point` (map units) is from the piece's painted art: 0 on it,
 * else the distance to the nearest painted spot within `tolerance` map
 * units, or null for a miss. Before its mask is ready (or if it failed),
 * the piece's box stands in.
 */
export function artworkHitDistance(piece: ArtworkPiece, [x, y]: Point, tolerance: number): number | null {
  const [bx, by, bw, bh] = piece.box;
  if (x < bx - tolerance || y < by - tolerance || x > bx + bw + tolerance || y > by + bh + tolerance) return null;

  const mask = ready.get(piece.id);
  if (!mask) {
    if (!ready.has(piece.id)) void prepareArtworkHit(piece);
    const dx = Math.max(bx - x, 0, x - (bx + bw));
    const dy = Math.max(by - y, 0, y - (by + bh));
    const distance = Math.hypot(dx, dy);
    return distance <= tolerance ? distance : null;
  }

  // Scan the mask cells within the tolerance's square, keeping the nearest.
  const cx = (x - bx) * MASK_SCALE;
  const cy = (y - by) * MASK_SCALE;
  const r = tolerance * MASK_SCALE;
  let best: number | null = null;
  for (let row = Math.max(0, Math.floor(cy - r)); row <= Math.min(mask.height - 1, Math.floor(cy + r)); row++) {
    for (let col = Math.max(0, Math.floor(cx - r)); col <= Math.min(mask.width - 1, Math.floor(cx + r)); col++) {
      if (!mask.painted[row * mask.width + col]) continue;
      // Distance to the cell's nearest edge, in map units.
      const dx = Math.max(col - cx, 0, cx - (col + 1)) / MASK_SCALE;
      const dy = Math.max(row - cy, 0, cy - (row + 1)) / MASK_SCALE;
      const distance = Math.hypot(dx, dy);
      if (distance <= tolerance && (best === null || distance < best)) best = distance;
    }
  }
  return best;
}
