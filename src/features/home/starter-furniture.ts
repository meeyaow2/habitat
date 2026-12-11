import { furniturePlacementIssues, objectBounds, type FloorDoc, type PlanObject, type Rect, type RoomShape } from "./model";

const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

/** Clearance in front of a wardrobe, in the object's local +Y direction. */
function wardrobeAccess(object: PlanObject): Rect {
  const b = objectBounds(object);
  switch ((object.rotation + 360) % 360) {
    case 90: return { x: b.x - 60, y: b.y, width: 60, height: b.height };
    case 180: return { x: b.x, y: b.y - 60, width: b.width, height: 60 };
    case 270: return { x: b.x + b.width, y: b.y, width: 60, height: b.height };
    default: return { x: b.x, y: b.y + b.height, width: b.width, height: 60 };
  }
}

function wallPlacements(room: RoomShape, object: PlanObject): PlanObject[] {
  const placements: PlanObject[] = [];
  // Room bounds follow wall centre lines. Allow for the inside face of exterior walls.
  const inset = 10;
  for (const rotation of [0, 90, 180, 270]) {
    const width = rotation % 180 ? object.height : object.width;
    const height = rotation % 180 ? object.width : object.height;
    if (width > room.width - inset * 2 || height > room.height - inset * 2) continue;
    for (const fraction of [0.5, 0, 1, 0.25, 0.75]) {
      let x = room.x + inset + (room.width - inset * 2 - width) * fraction;
      let y = room.y + inset + (room.height - inset * 2 - height) * fraction;
      if (rotation === 0) y = room.y + inset;
      if (rotation === 90) x = room.x + room.width - inset - width;
      if (rotation === 180) y = room.y + room.height - inset - height;
      if (rotation === 270) x = room.x + inset;
      placements.push({ ...object, rotation, x: x + width / 2 - object.width / 2, y: y + height / 2 - object.height / 2 });
    }
  }
  return placements;
}

/** Choose bedroom defaults together so the headboard and wardrobe back touch walls. */
export function furnishStarterBedrooms(doc: FloorDoc): FloorDoc {
  let objects = doc.objects;
  for (const room of doc.rooms.filter((r) => r.roomType === "bedroom")) {
    const bedroomObjects = objects.filter((o) => {
      const b = objectBounds(o);
      return b.x + b.width / 2 > room.x && b.x + b.width / 2 < room.x + room.width && b.y + b.height / 2 > room.y && b.y + b.height / 2 < room.y + room.height;
    });
    const bed = bedroomObjects.find((o) => o.furnitureType?.startsWith("bed"));
    const wardrobe = bedroomObjects.find((o) => o.furnitureType === "wardrobe");
    if (!bed) continue;
    const others = objects.filter((o) => o.id !== bed.id && o.id !== wardrobe?.id);
    let best: PlanObject[] = [bed, ...(wardrobe ? [wardrobe] : [])];
    let bestScore = Infinity;
    for (const candidateBed of wallPlacements(room, bed)) {
      const wardrobes = wardrobe ? wallPlacements(room, wardrobe) : [null];
      for (const candidateWardrobe of wardrobes) {
        const candidates = [candidateBed, ...(candidateWardrobe ? [candidateWardrobe] : [])];
        const next = { ...doc, objects: [...others, ...candidates] };
        let score = candidates.reduce((sum, o) => sum + furniturePlacementIssues(next, o).length * 10000, 0);
        if (candidateWardrobe && overlaps(wardrobeAccess(candidateWardrobe), objectBounds(candidateBed))) score += 5000;
        const b = objectBounds(candidateBed);
        // Keep a usable aisle beside a double bed and prefer the original orientation where practical.
        const gaps = candidateBed.rotation % 180 ? [b.y - room.y, room.y + room.height - b.y - b.height] : [b.x - room.x, room.x + room.width - b.x - b.width];
        score += gaps.reduce((sum, gap) => sum + Math.max(0, 55 - gap), 0);
        score += candidateBed.rotation === bed.rotation ? 0 : 5;
        if (score < bestScore) { bestScore = score; best = candidates; }
      }
    }
    objects = [...others, ...best];
  }
  return { ...doc, objects };
}
