import { describe, expect, it } from "vitest";
import type { Opening, Wall } from "@/features/home/cad";
import { counterBackWall, counterInserts, counterUnder, slabAround, toLocal, toPlan } from "@/features/home/dollhouse-fittings";
import { centre, objectBounds, type FloorDoc, type PlanObject } from "@/features/home/model";
import { instantiateFloor, TEMPLATES } from "@/features/home/templates";

const object = (id: string, furnitureType: string, x: number, y: number, width: number, height: number, rotation = 0): PlanObject => ({
  id, kind: furnitureType === "sink" || furnitureType === "hob" ? "fixture" : "furniture", assetId: null, furnitureType, label: furnitureType, x, y, width, height, rotation,
});
const doc = (objects: PlanObject[], walls: Wall[] = [], openings: Opening[] = []): FloorDoc => ({ rooms: [], objects, geometry: { walls, openings, dimensions: [], labels: [] } });
const area = (pieces: { w: number; d: number }[]) => pieces.reduce((sum, piece) => sum + piece.w * piece.d, 0);

describe("dollhouse fittings", () => {
  it("maps plan points into an object's frame and back for every quarter turn", () => {
    for (const rotation of [0, 90, 180, 270]) {
      const counter = object("c", "counter", 100, 200, 240, 60, rotation);
      const point = { x: 180, y: 260 };
      const local = toLocal(counter, point);
      const back = toPlan(counter, local);
      expect(back.x).toBeCloseTo(point.x, 6);
      expect(back.y).toBeCloseTo(point.y, 6);
    }
    // The back of a counter turned 90° faces -x on the plan, matching the 3D group rotation.
    const turned = object("c", "counter", 0, 0, 240, 60, 90);
    const back = toPlan(turned, { x: 0, z: -0.3 });
    expect(back.x).toBeCloseTo(150, 6);
    expect(back.y).toBeCloseTo(30, 6);
  });

  it("finds the sinks and hobs set into a counter, in the counter's frame", () => {
    const counter = object("c", "counter", 0, 0, 240, 60, 90);
    const hob = object("h", "hob", 0, 0, 60, 48, 90);
    // Centre the hob 50 cm along the counter from its middle.
    const c = centre(objectBounds(counter));
    hob.x = c.x - 30; hob.y = c.y + 50 - 24;
    const loose = object("s", "sink", 600, 600, 70, 48);
    const plan = doc([counter, hob, loose]);
    const inserts = counterInserts(plan, counter);
    expect(inserts).toHaveLength(1);
    expect(inserts[0].type).toBe("hob");
    // Counter turned 90°: plan +y runs along the counter's local +x.
    expect(inserts[0].x).toBeCloseTo(0.5, 6);
    expect(inserts[0].z).toBeCloseTo(0, 6);
    expect(counterUnder(plan, hob)?.id).toBe("c");
    expect(counterUnder(plan, loose)).toBeNull();
  });

  it("keeps a worktop rim around an insert pushed past the counter edge", () => {
    const counter = object("c", "counter", 0, 0, 100, 60);
    const sink = object("s", "sink", 50, 30, 70, 48);
    const [insert] = counterInserts(doc([counter, sink]), counter);
    expect(insert.x + insert.w / 2).toBeLessThanOrEqual(0.5 - 0.03 + 1e-9);
  });

  it("splits a slab around holes without overlap or gaps", () => {
    const holes = [{ x: -0.3, z: 0.05, w: 0.4, d: 0.3 }, { x: 0.5, z: 0, w: 0.2, d: 0.2 }];
    const pieces = slabAround(2, 0.6, holes);
    expect(area(pieces)).toBeCloseTo(2 * 0.6 - 0.4 * 0.3 - 0.2 * 0.2, 6);
    for (const hole of holes) {
      for (const piece of pieces) {
        const overlapX = Math.min(piece.x + piece.w / 2, hole.x + hole.w / 2) - Math.max(piece.x - piece.w / 2, hole.x - hole.w / 2);
        const overlapZ = Math.min(piece.z + piece.d / 2, hole.z + hole.d / 2) - Math.max(piece.z - piece.d / 2, hole.z - hole.d / 2);
        expect(overlapX <= 1e-9 || overlapZ <= 1e-9).toBe(true);
      }
    }
    expect(area(slabAround(1, 0.5, []))).toBeCloseTo(0.5, 6);
  });

  it("hangs wall cabinets only on a wall behind the counter with no window over it", () => {
    const wall: Wall = { id: "w", a: { x: 0, y: 0 }, b: { x: 400, y: 0 }, thickness: 20 };
    const side: Wall = { id: "side", a: { x: 0, y: 0 }, b: { x: 0, y: 300 }, thickness: 20 };
    // Unturned, a counter's back (-Z, the top of its 2D symbol) is against the top wall.
    const counter = object("c", "counter", 50, 10, 200, 60);
    expect(counterBackWall([side, wall], [], counter)?.id).toBe("w");
    const window: Opening = { id: "o", wallId: "w", kind: "window", offset: 150, width: 120, height: 120, sill: 90 } as Opening;
    expect(counterBackWall([wall], [window], counter)).toBeNull();
    // A counter standing in the room, away from any wall, gets none.
    expect(counterBackWall([wall], [], object("c2", "counter", 50, 120, 200, 60))).toBeNull();
  });

  it("gives the 3-room starter a fitted L-shaped kitchen", () => {
    const template = TEMPLATES.find((candidate) => candidate.key === "hdb_3_room")!;
    const floor = instantiateFloor(template.floors[0]);
    const counters = floor.objects.filter((o) => o.furnitureType === "counter");
    expect(counters).toHaveLength(2);
    for (const fixture of floor.objects.filter((o) => o.furnitureType === "sink" || o.furnitureType === "hob")) {
      expect(counterUnder(floor, fixture)).not.toBeNull();
    }
    const withCabinets = counters.filter((counter) => counterBackWall(floor.geometry.walls, floor.geometry.openings, counter));
    expect(withCabinets).toHaveLength(1);
    expect(counterInserts(floor, withCabinets[0]).map((insert) => insert.type)).toEqual(["hob"]);
  });
});
