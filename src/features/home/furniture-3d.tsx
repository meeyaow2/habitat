"use client";

import type { PlanObject } from "./model";

const WOOD = "#b78e69";
const FABRIC = "#80978c";
const WHITE = "#f5f2eb";

function Part({ size, at, colour = WOOD }: { size: [number, number, number]; at: [number, number, number]; colour?: string }) {
  return <mesh position={at} castShadow receiveShadow><boxGeometry args={size} /><meshStandardMaterial color={colour} roughness={0.8} /></mesh>;
}

/** Local furniture coordinates match the 2D symbol, including the headboard at -Z. */
export function Furniture3D({ object }: { object: PlanObject }) {
  const w = object.width / 100, d = object.height / 100;
  const type = object.furnitureType;
  let parts;
  if (type?.startsWith("bed")) {
    const pillows = type === "bed_double" ? 2 : 1;
    parts = <>
      <Part size={[w, 0.22, d]} at={[0, 0.22, 0]} />
      <Part size={[w * 0.96, 0.18, d * 0.97]} at={[0, 0.42, 0]} colour={WHITE} />
      <Part size={[w, 0.88, 0.07]} at={[0, 0.44, -d / 2 + 0.035]} />
      <Part size={[w * 0.96, 0.035, d * 0.64]} at={[0, 0.525, d * 0.15]} colour="#b5c5ba" />
      {Array.from({ length: pillows }, (_, i) => <Part key={i} size={[w * 0.78 / pillows, 0.1, d * 0.17]} at={[(i - (pillows - 1) / 2) * w / pillows, 0.55, -d * 0.33]} colour={WHITE} />)}
    </>;
  } else if (type === "sofa" || type === "armchair") {
    const seats = type === "sofa" ? 3 : 1;
    parts = <>
      <Part size={[w, 0.24, d]} at={[0, 0.25, 0]} colour={FABRIC} />
      <Part size={[w, 0.65, d * 0.18]} at={[0, 0.58, -d * 0.41]} colour={FABRIC} />
      {[-1, 1].map((side) => <Part key={side} size={[w * 0.08, 0.48, d]} at={[side * w * 0.46, 0.46, 0]} colour={FABRIC} />)}
      {Array.from({ length: seats }, (_, i) => <Part key={i} size={[w * 0.8 / seats - 0.025, 0.14, d * 0.73]} at={[(i - (seats - 1) / 2) * w * 0.8 / seats, 0.44, d * 0.07]} colour="#a3b4a8" />)}
    </>;
  } else if (type === "dining_table" || type === "desk" || type === "coffee_table") {
    const h = type === "coffee_table" ? 0.4 : 0.75;
    parts = <>
      <Part size={[w, 0.06, d]} at={[0, h, 0]} />
      {[-1, 1].flatMap((x) => [-1, 1].map((z) => <Part key={`${x}-${z}`} size={[0.045, h - 0.03, 0.045]} at={[x * w * 0.4, h / 2, z * d * 0.37]} colour="#655a4f" />))}
    </>;
  } else if (type === "dining_chair") {
    parts = <><Part size={[w, 0.07, d]} at={[0, 0.45, 0]} /><Part size={[w, 0.4, 0.05]} at={[0, 0.68, -d / 2]} />{[-1, 1].flatMap((x) => [-1, 1].map((z) => <Part key={`${x}-${z}`} size={[0.04, 0.42, 0.04]} at={[x * w * 0.4, 0.22, z * d * 0.4]} />))}</>;
  } else if (type === "wardrobe" || type === "cabinet" || type === "shelf" || type === "tv_console" || type === "counter") {
    const h = type === "wardrobe" ? 2.1 : type === "shelf" ? 1.8 : type === "counter" ? 0.9 : 0.55;
    const doors = Math.max(2, Math.round(w / 0.6));
    parts = <>
      <Part size={[w, h, d]} at={[0, h / 2, 0]} colour={type === "counter" ? "#d4d9d2" : WOOD} />
      {Array.from({ length: doors }, (_, i) => <Part key={i} size={[w / doors - 0.012, h - 0.06, 0.025]} at={[(i - (doors - 1) / 2) * w / doors, h / 2, d / 2]} colour={WHITE} />)}
      {type === "counter" && <Part size={[w + 0.02, 0.04, d + 0.02]} at={[0, h, 0]} colour="#ede6db" />}
      {type === "tv_console" && <Part size={[w * 0.78, 0.72, 0.045]} at={[0, h + 0.5, -d * 0.15]} colour="#293735" />}
    </>;
  } else {
    const h = type === "shower" ? 0.04 : type === "hob" || type === "sink" ? 0.93 : 0.65;
    parts = <Part size={[w, type === "hob" || type === "sink" ? 0.035 : h, d]} at={[0, type === "hob" || type === "sink" ? h : h / 2, 0]} colour={type === "hob" ? "#394440" : WHITE} />;
  }
  return <group position={[(object.x + object.width / 2) / 100, 0, (object.y + object.height / 2) / 100]} rotation={[0, -object.rotation * Math.PI / 180, 0]}>{parts}</group>;
}
