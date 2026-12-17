import type { PlanObject } from "./model";

type Part =
  | { kind: "rect"; x: number; y: number; width: number; height: number; radius: number; fill: string }
  | { kind: "line"; x1: number; y1: number; x2: number; y2: number };

const WOOD = "#bf9872";
const LINEN = "#fcf4e6";
const OLIVE = "#a2aa88";
const TERRACOTTA = "#b9806a";
const INK = "#715f51";

export function furniturePlanStyle(object: PlanObject) {
  const type = object.furnitureType;
  const w = object.width;
  const d = object.height;
  const parts: Part[] = [];
  const rect = (x: number, y: number, width: number, height: number, fill: string, round = 5) => {
    const radius = Math.min(round, w * width / 2, d * height / 2);
    parts.push({ kind: "rect", x: w * x, y: d * y, width: w * width, height: d * height, radius, fill });
  };
  const line = (x1: number, y1: number, x2: number, y2: number) => {
    parts.push({ kind: "line", x1: w * x1, y1: d * y1, x2: w * x2, y2: d * y2 });
  };
  let fill = "#e3ded2";
  let stroke = INK;

  if (type === "armchair" || type === "sofa") {
    fill = type === "armchair" ? "#7d896b" : "#b59d85";
    rect(.14, .035, .72, .25, type === "armchair" ? OLIVE : "#d7c3ad", 9);
    rect(.17, .31, .66, .64, type === "armchair" ? "#c2c8a9" : "#eedcc8", 9);
    rect(.035, .10, .13, .80, fill, 9);
    rect(.835, .10, .13, .80, fill, 9);
    if (type === "sofa") {
      line(.39, .33, .39, .93);
      line(.61, .33, .61, .93);
      rect(.19, .35, .15, .24, TERRACOTTA);
    }
  } else if (type === "bed_single" || type === "bed_double") {
    fill = WOOD;
    rect(.045, .065, .91, .90, LINEN, 8);
    rect(.055, .35, .89, .59, "#cbd1b8", 7);
    rect(.055, .77, .89, .17, OLIVE);
    const pillows = type === "bed_double" ? 2 : 1;
    for (let i = 0; i < pillows; i++) rect(.13 + i * .39, .12, pillows === 2 ? .35 : .74, .17, LINEN, 7);
  } else if (type === "coffee_table" || type === "dining_table" || type === "desk") {
    fill = WOOD;
    rect(.055, .075, .89, .85, "#ddbc95", 9);
    line(.15, .22, .86, .22);
    line(.15, .75, .86, .75);
  } else if (type === "dining_chair") {
    fill = WOOD;
    rect(.12, .25, .76, .64, LINEN, 8);
    rect(.10, .06, .80, .17, "#a88060");
  } else if (type === "wardrobe" || type === "cabinet" || type === "shelf" || type === "tv_console" || type === "counter") {
    fill = type === "counter" ? "#acb599" : "#caa680";
    rect(.035, .08, .93, .69, type === "counter" ? "#ede4d2" : "#dec29e");
    line(.05, .80, .95, .80);
    line(.50, .81, .50, .96);
    line(.22, .88, .39, .88);
    line(.61, .88, .78, .88);
  } else if (type === "hob") {
    fill = "#505754";
    stroke = "#c6cfcb";
  } else if (type === "fridge" || type === "washer" || type === "sink" || type === "shower") {
    fill = "#d8e0de";
    stroke = "#647875";
  } else if (type === "floor_lamp") {
    fill = "#e5c78d";
  } else if (type === "toilet" || type === "basin") {
    fill = "#f8f1e5";
  }

  return { fill, stroke, parts };
}
