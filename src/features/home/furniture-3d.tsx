"use client";

import * as React from "react";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { PlanObject } from "./model";

const WOOD = "#b69872";
const FABRIC = "#c2b8a5";
const WHITE = "#f5f2eb";

function Part({ size, at, colour = WOOD, soft = false }: { size: [number, number, number]; at: [number, number, number]; colour?: string; soft?: boolean }) {
  const [w, h, d] = size;
  const geometry = React.useMemo(() => new RoundedBoxGeometry(w, h, d, soft ? 3 : 1, Math.min(w, h, d) * (soft ? 0.22 : 0.06)), [w, h, d, soft]);
  React.useEffect(() => () => geometry.dispose(), [geometry]);
  return <mesh position={at} geometry={geometry} castShadow receiveShadow><meshStandardMaterial color={colour} roughness={soft ? 0.95 : 0.65} /></mesh>;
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
      <Part size={[w * 0.96, 0.18, d * 0.97]} at={[0, 0.42, 0]} colour={WHITE} soft />
      <Part size={[w, 0.88, 0.07]} at={[0, 0.44, -d / 2 + 0.035]} />
      <Part size={[w * 0.96, 0.035, d * 0.64]} at={[0, 0.525, d * 0.15]} colour="#ded8ca" soft />
      <Part size={[w * 0.95, 0.04, d * 0.23]} at={[0, 0.555, d * 0.34]} colour="#84796a" soft />
      {Array.from({ length: pillows }, (_, i) => <Part key={i} size={[w * 0.78 / pillows, 0.1, d * 0.17]} at={[(i - (pillows - 1) / 2) * w / pillows, 0.55, -d * 0.33]} colour={WHITE} soft />)}
    </>;
  } else if (type === "sofa" || type === "armchair") {
    const seats = type === "sofa" ? 3 : 1;
    parts = <>
      {[-1, 1].flatMap((x) => [-1, 1].map((z) => <Part key={`foot-${x}-${z}`} size={[0.06, 0.14, 0.06]} at={[x * w * 0.4, 0.07, z * d * 0.35]} colour="#51483e" />))}
      <Part size={[w, 0.24, d]} at={[0, 0.25, 0]} colour={FABRIC} soft />
      <Part size={[w, 0.65, d * 0.18]} at={[0, 0.58, -d * 0.41]} colour={FABRIC} soft />
      {[-1, 1].map((side) => <Part key={side} size={[w * 0.08, 0.48, d]} at={[side * w * 0.46, 0.46, 0]} colour={FABRIC} soft />)}
      {Array.from({ length: seats }, (_, i) => <Part key={i} size={[w * 0.8 / seats - 0.025, 0.14, d * 0.73]} at={[(i - (seats - 1) / 2) * w * 0.8 / seats, 0.44, d * 0.07]} colour="#a3b4a8" soft />)}
      {Array.from({ length: seats }, (_, i) => (
        <Part key={`back-${i}`} size={[w * 0.79 / seats, 0.3, d * 0.16]} at={[(i - (seats - 1) / 2) * w * 0.8 / seats, 0.67, -d * 0.26]} colour="#d8cdb9" soft />
      ))}
      {type === "sofa" && <group position={[-w * 0.29, 0.63, 0]} rotation={[0.24, 0.25, -0.2]}>
        <Part size={[w * 0.15, 0.25, d * 0.15]} at={[0, 0, 0]} colour="#838d76" soft />
      </group>}
    </>;
  } else if (type === "dining_table" || type === "desk" || type === "coffee_table") {
    const h = type === "coffee_table" ? 0.4 : 0.75;
    parts = <>
      <Part size={[w, 0.06, d]} at={[0, h, 0]} colour="#c9ab81" soft />
      {[-1, 1].flatMap((x) => [-1, 1].map((z) => <Part key={`${x}-${z}`} size={[0.045, h - 0.03, 0.045]} at={[x * w * 0.4, h / 2, z * d * 0.37]} colour="#655a4f" />))}
    </>;
  } else if (type === "dining_chair") {
    parts = <><Part size={[w, 0.07, d]} at={[0, 0.45, 0]} /><Part size={[w, 0.4, 0.05]} at={[0, 0.68, -d / 2]} />{[-1, 1].flatMap((x) => [-1, 1].map((z) => <Part key={`${x}-${z}`} size={[0.04, 0.42, 0.04]} at={[x * w * 0.4, 0.22, z * d * 0.4]} />))}</>;
  } else if (type === "shelf") {
    parts = <>
      {[-1, 1].map((side) => <Part key={side} size={[0.025, 1.8, d]} at={[side * (w / 2 - 0.013), 0.9, 0]} />)}
      <Part size={[w, 1.8, 0.02]} at={[0, 0.9, -d / 2 + 0.01]} />
      {[0.05, 0.48, 0.91, 1.34, 1.77].map((height) => <Part key={height} size={[w, 0.025, d]} at={[0, height, 0]} />)}
    </>;
  } else if (type === "toilet") {
    parts = <><Part size={[w * 0.75, 0.36, d * 0.65]} at={[0, 0.2, d * 0.1]} colour={WHITE} soft /><Part size={[w, 0.06, d * 0.75]} at={[0, 0.41, d * 0.1]} colour="#ffffff" soft /><Part size={[w * 0.9, 0.7, d * 0.23]} at={[0, 0.35, -d * 0.36]} colour={WHITE} soft /></>;
  } else if (type === "sink" || type === "basin") {
    parts = <><Part size={[w, 0.85, d]} at={[0, 0.425, 0]} colour="#c8b59f" /><Part size={[w, 0.045, d]} at={[0, 0.88, 0]} colour={WHITE} /><Part size={[w * 0.7, 0.018, d * 0.6]} at={[0, 0.908, 0]} colour="#a9bab9" soft /><Part size={[0.035, 0.22, 0.035]} at={[0, 1, -d * 0.35]} colour="#8a9391" /></>;
  } else if (type === "shower") {
    parts = <><Part size={[w, 0.035, d]} at={[0, 0.018, 0]} colour="#deded8" /><mesh position={[w / 2 - 0.01, 0.95, 0]}><boxGeometry args={[0.015, 1.9, d]} /><meshStandardMaterial color="#b9d4d2" transparent opacity={0.22} roughness={0.15} depthWrite={false} /></mesh></>;
  } else if (type === "wardrobe" || type === "cabinet" || type === "tv_console" || type === "counter") {
    const h = type === "wardrobe" ? 2.1 : type === "counter" ? 0.9 : 0.55;
    const doors = Math.max(2, Math.round(w / 0.6));
    parts = <>
      <Part size={[w, h, d - 0.024]} at={[0, h / 2, -0.012]} colour={type === "counter" ? "#c1bbae" : WOOD} />
      {Array.from({ length: doors }, (_, i) => <group key={i}>
        <Part size={[w / doors - 0.012, h - 0.06, 0.025]} at={[(i - (doors - 1) / 2) * w / doors, h / 2, d / 2 - 0.013]} colour={type === "wardrobe" ? "#d5bc98" : WHITE} />
        <Part size={[0.018, Math.min(0.22, h * 0.25), 0.018]} at={[(i - (doors - 1) / 2) * w / doors + w / doors * 0.32, h * 0.5, d / 2]} colour="#7e776c" />
      </group>)}
      {type === "counter" && <Part size={[w + 0.02, 0.04, d + 0.02]} at={[0, h, 0]} colour="#ede6db" />}
      {type === "tv_console" && <Part size={[w * 0.78, 0.72, 0.045]} at={[0, h + 0.5, -d * 0.15]} colour="#293735" />}
    </>;
  } else if (type === "hob") {
    parts = <><Part size={[w, 0.035, d]} at={[0, 0.93, 0]} colour="#394440" />{[-1, 1].flatMap((x) => [-1, 1].map((z) => <mesh key={`${x}-${z}`} position={[x * w * 0.25, 0.952, z * d * 0.25]}><cylinderGeometry args={[Math.min(w, d) * 0.15, Math.min(w, d) * 0.15, 0.008, 20]} /><meshStandardMaterial color="#1e2625" roughness={0.4} /></mesh>))}</>;
  } else {
    parts = <Part size={[w, 0.65, d]} at={[0, 0.325, 0]} colour={WHITE} />;
  }
  return <group position={[(object.x + object.width / 2) / 100, 0, (object.y + object.height / 2) / 100]} rotation={[0, -object.rotation * Math.PI / 180, 0]}>{parts}</group>;
}
