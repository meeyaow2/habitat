import { describe, expect, it } from "vitest";
import { createOwnGuestHome, isGuestHome } from "@/features/guest/data";
import { duplicateArrangement, homeArrangements, saveArrangement, switchArrangement } from "@/features/guest/arrangements";
import { furnitureAccessBlocked, furnitureAccessZones, type FloorDoc, type PlanObject } from "@/features/home/model";

const legacyHome = () => createOwnGuestHome("hdb_4_room");

describe("saved home arrangements", () => {
  it("opens an older home as Option A without changing its furniture", () => {
    const home = legacyHome();
    expect(homeArrangements(home)).toEqual([{ id: "a", name: "Option A", doc: home.doc }]);
  });

  it("copies the current unsaved drawing and preserves A while B changes", () => {
    const home = legacyHome();
    const edited = { ...home.doc, objects: home.doc.objects.map((object, i) => i === 0 ? { ...object, width: 185 } : object) };
    const copied = duplicateArrangement(home, edited);
    expect(copied.doc).toEqual(edited);
    expect(copied.doc.objects[0]).not.toBe(edited.objects[0]);
    const changedB = { ...copied.doc, objects: copied.doc.objects.map((object, i) => i === 0 ? { ...object, x: object.x + 35, width: 210 } : object) };
    const returned = switchArrangement(copied, changedB, "a");
    expect(returned.doc).toEqual(edited);
    const backToB = switchArrangement(returned, returned.doc, copied.activeArrangementId!);
    expect(backToB.doc).toEqual(changedB);
  });

  it("round trips both arrangements and the active selection through browser JSON", () => {
    const home = legacyHome();
    const copied = duplicateArrangement(home, home.doc);
    const saved = saveArrangement(copied, { ...copied.doc, objects: [] });
    const restored = JSON.parse(JSON.stringify(saved));
    expect(isGuestHome(restored)).toBe(true);
    expect(homeArrangements(restored)).toHaveLength(2);
    expect(restored.doc.objects).toEqual([]);
    expect(switchArrangement(restored, restored.doc, "a").doc.objects.length).toBeGreaterThan(0);
  });
});

describe("furniture access space", () => {
  const wardrobe: PlanObject = { id: "wardrobe", kind: "furniture", assetId: null, furnitureType: "wardrobe", label: "Wardrobe", x: 100, y: 100, width: 180, height: 60, rotation: 0 };
  const floor: FloorDoc = { rooms: [{ id: "room", name: "Bedroom", roomType: "bedroom", x: 0, y: 0, width: 500, height: 500, sortOrder: 0 }], objects: [wardrobe], geometry: { walls: [], openings: [], dimensions: [], labels: [] } };
  it("checks the front of a wardrobe after rotating it", () => {
    const rotated = { ...wardrobe, rotation: 90 };
    const zone = furnitureAccessZones(rotated)[0];
    expect(Math.max(...zone.map((point) => point.x))).toBeCloseTo(160);
    expect(Math.min(...zone.map((point) => point.x))).toBeCloseTo(100);
  });
  it("reports a bed blocking the wardrobe front without blocking editing", () => {
    expect(furnitureAccessBlocked(floor, wardrobe)).toBe(false);
    const bed = { ...wardrobe, id: "bed", furnitureType: "bed_single", x: 150, y: 180, width: 95, height: 195 };
    expect(furnitureAccessBlocked({ ...floor, objects: [wardrobe, bed] }, wardrobe)).toBe(true);
  });
});
