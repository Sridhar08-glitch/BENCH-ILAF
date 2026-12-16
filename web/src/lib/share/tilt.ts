// Maths for the tilting wallet pass: where the pointer (or the phone) points becomes a rotation and a sheen position.
// Pure functions, so they can be tested without a browser.

export const MAX_TILT = 14;

export interface Tilt {
  /** Rotation around the horizontal axis, in degrees (positive tips the top away). */
  rx: number;
  /** Rotation around the vertical axis, in degrees. */
  ry: number;
  /** Where the pointer is on the card, -1 (start) to 1 (end), same for y. */
  x: number;
  y: number;
}

export const FLAT: Tilt = { rx: 0, ry: 0, x: 0, y: 0 };

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Number.isFinite(n) ? n : 0));
}

function from(x: number, y: number, max: number): Tilt {
  const cx = clamp(x, -1, 1);
  const cy = clamp(y, -1, 1);
  // Round to a tenth of a degree so tiny moves do not repaint.
  return { rx: Math.round(-cy * max * 10) / 10 || 0, ry: Math.round(cx * max * 10) / 10 || 0, x: cx, y: cy };
}

/** The tilt for a pointer at (clientX, clientY) over a box. The card leans toward the pointer. */
export function tiltFromPoint(clientX: number, clientY: number, box: { left: number; top: number; width: number; height: number }, max = MAX_TILT): Tilt {
  if (!(box.width > 0) || !(box.height > 0)) return FLAT;
  return from(((clientX - box.left) / box.width) * 2 - 1, ((clientY - box.top) / box.height) * 2 - 1, max);
}

/**
 * The tilt for a phone held at beta (front to back, about 45 degrees when read in the hand) and gamma (left to right).
 * A swing of 30 degrees either way is a full tilt.
 */
export function tiltFromOrientation(beta: number | null, gamma: number | null, max = MAX_TILT): Tilt {
  if (beta === null || gamma === null) return FLAT;
  return from(gamma / 30, (beta - 45) / 30, max);
}
