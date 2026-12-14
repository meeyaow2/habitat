import { newId, type FloorDoc } from "@/features/home/model";
import type { GuestHome } from "./data";

export type Arrangement = { id: string; name: string; doc: FloorDoc };

/** Older saved homes become Option A without changing their drawing. */
export function homeArrangements(home: GuestHome): Arrangement[] {
  const options = home.arrangements;
  if (!Array.isArray(options) || options.length === 0 || !options.some((option) => option.id === home.activeArrangementId)) {
    return [{ id: "a", name: "Option A", doc: home.doc }];
  }
  return options.map((option) => option.id === home.activeArrangementId ? { ...option, doc: home.doc } : option);
}

export function saveArrangement(home: GuestHome, doc: FloorDoc): GuestHome {
  const options = homeArrangements(home);
  const activeId = options.find((option) => option.id === home.activeArrangementId)?.id ?? options[0].id;
  return {
    ...home, doc, activeArrangementId: activeId,
    arrangements: options.map((option) => option.id === activeId ? { ...option, doc } : option),
    updatedAt: new Date().toISOString(),
  };
}

export function duplicateArrangement(home: GuestHome, doc: FloorDoc): GuestHome {
  const saved = saveArrangement(home, doc);
  const options = saved.arrangements!;
  const copy = { id: newId(), name: `Option ${String.fromCharCode(65 + options.length)}`, doc: structuredClone(doc) };
  return { ...saved, doc: copy.doc, activeArrangementId: copy.id, arrangements: [...options, copy] };
}

export function switchArrangement(home: GuestHome, doc: FloorDoc, id: string): GuestHome {
  const saved = saveArrangement(home, doc);
  const option = saved.arrangements!.find((candidate) => candidate.id === id);
  return option ? { ...saved, doc: option.doc, activeArrangementId: option.id } : saved;
}
