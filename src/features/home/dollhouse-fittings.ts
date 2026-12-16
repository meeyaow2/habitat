import { add, dot, mul, perp, sub, wallDir, wallLength, type Opening, type Pt, type Wall } from "./cad";
import { centre, objectBounds, type FloorDoc, type PlanObject } from "./model";

/**
 * Plan-derived fitting details for the 3D dollhouse. Everything here is
 * computed from the editable drawing, so moving a counter, sink or hob in 2D
 * moves its 3D cut-outs and wall cabinets with it.
 */

/** A rectangle in an object's local frame, in metres, centre-based (x across the front, z towards the front). */
export type LocalRect = { x: number; z: number; w: number; d: number };

/** Fixtures drawn as an insert in a worktop rather than as a free-standing unit. */
export const WORKTOP_FIXTURES = ["sink", "hob"] as const;

const radians = (object: Pick<PlanObject, "rotation">) => object.rotation * Math.PI / 180;

/** A plan point (cm) in an object's local frame (m). Matches the 2D symbol and the 3D group rotation. */
export function toLocal(object: PlanObject, p: Pt) {
  const cx = object.x + object.width / 2, cy = object.y + object.height / 2;
  const a = radians(object);
  const dx = p.x - cx, dy = p.y - cy;
  return { x: (dx * Math.cos(a) + dy * Math.sin(a)) / 100, z: (-dx * Math.sin(a) + dy * Math.cos(a)) / 100 };
}

/** An object's local point (m) back on the plan (cm). */
export function toPlan(object: PlanObject, local: { x: number; z: number }): Pt {
  const a = radians(object);
  const x = local.x * 100, z = local.z * 100;
  return {
    x: object.x + object.width / 2 + x * Math.cos(a) - z * Math.sin(a),
    y: object.y + object.height / 2 + x * Math.sin(a) + z * Math.cos(a),
  };
}

/** Sinks and hobs whose centre sits on this counter, as worktop cut-outs in the counter's frame. */
export function counterInserts(doc: FloorDoc, counter: PlanObject): (LocalRect & { id: string; type: string })[] {
  if (counter.furnitureType !== "counter") return [];
  const w = counter.width / 100, d = counter.height / 100;
  return doc.objects.flatMap((object) => {
    if (object.id === counter.id || !WORKTOP_FIXTURES.includes(object.furnitureType as (typeof WORKTOP_FIXTURES)[number])) return [];
    const c = toLocal(counter, centre(objectBounds(object)));
    if (Math.abs(c.x) > w / 2 || Math.abs(c.z) > d / 2) return [];
    const turned = ((Math.round((object.rotation - counter.rotation) / 90) % 2) + 2) % 2 === 1;
    // Leave a rim of worktop all round so the insert always reads as set into the counter.
    const iw = Math.min(turned ? object.height / 100 : object.width / 100, w - 0.06);
    const id = Math.min(turned ? object.width / 100 : object.height / 100, d - 0.1);
    const x = Math.max(-w / 2 + 0.03 + iw / 2, Math.min(w / 2 - 0.03 - iw / 2, c.x));
    const z = Math.max(-d / 2 + 0.06 + id / 2, Math.min(d / 2 - 0.04 - id / 2, c.z));
    return [{ id: object.id, type: object.furnitureType!, x, z, w: iw, d: id }];
  });
}

/** The counter a sink or hob is set into, if any. */
export function counterUnder(doc: FloorDoc, fixture: PlanObject): PlanObject | null {
  if (!WORKTOP_FIXTURES.includes(fixture.furnitureType as (typeof WORKTOP_FIXTURES)[number])) return null;
  return doc.objects.find((candidate) => candidate.furnitureType === "counter" && counterInserts(doc, candidate).some((insert) => insert.id === fixture.id)) ?? null;
}

/**
 * Split a w × d slab into rectangles that leave the given holes open, so a
 * worktop can have real openings for a sink bowl without CSG.
 */
export function slabAround(w: number, d: number, holes: LocalRect[]): LocalRect[] {
  const clampX = (x: number) => Math.max(-w / 2, Math.min(w / 2, x));
  const xs = [...new Set([-w / 2, w / 2, ...holes.flatMap((h) => [clampX(h.x - h.w / 2), clampX(h.x + h.w / 2)])])].sort((a, b) => a - b);
  const pieces: LocalRect[] = [];
  for (let i = 0; i < xs.length - 1; i++) {
    const x0 = xs[i], x1 = xs[i + 1];
    if (x1 - x0 < 1e-4) continue;
    const mid = (x0 + x1) / 2;
    const cuts = holes
      .filter((h) => mid > h.x - h.w / 2 && mid < h.x + h.w / 2)
      .map((h) => [Math.max(-d / 2, h.z - h.d / 2), Math.min(d / 2, h.z + h.d / 2)] as const)
      .sort((a, b) => a[0] - b[0]);
    let z = -d / 2;
    for (const [z0, z1] of [...cuts, [d / 2, d / 2] as const]) {
      if (z0 - z > 1e-4) pieces.push({ x: mid, z: (z + z0) / 2, w: x1 - x0, d: z0 - z });
      z = Math.max(z, z1);
    }
  }
  return pieces;
}

/**
 * The wall directly behind a counter, if wall cabinets make sense there:
 * the counter's back must run along it and no window may sit above the counter.
 */
export function counterBackWall(walls: Wall[], openings: Opening[], counter: PlanObject): Wall | null {
  if (counter.furnitureType !== "counter") return null;
  const d = counter.height / 100;
  const back = toPlan(counter, { x: 0, z: -d / 2 });
  const across = sub(toPlan(counter, { x: 1, z: 0 }), toPlan(counter, { x: 0, z: 0 }));
  const unitAcross = mul(across, 1 / 100);
  for (const wall of walls) {
    const dir = wallDir(wall);
    if (Math.abs(dot(dir, perp(unitAcross))) > 0.05) continue;
    const offset = sub(back, wall.a);
    if (Math.abs(dot(offset, perp(dir))) > wall.thickness / 2 + 12) continue;
    const ends = [-1, 1].map((side) => dot(sub(add(back, mul(unitAcross, side * counter.width / 2)), wall.a), dir));
    const t0 = Math.min(...ends), t1 = Math.max(...ends);
    if (t1 < 0 || t0 > wallLength(wall)) continue;
    const window = openings.some((o) => o.wallId === wall.id && o.kind === "window" && o.offset + o.width / 2 > t0 - 5 && o.offset - o.width / 2 < t1 + 5);
    return window ? null : wall;
  }
  return null;
}
