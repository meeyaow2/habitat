"use client";

import * as React from "react";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { PlanObject } from "./model";

/**
 * Illustrative 3D furniture. Every piece is built inside the object's plan
 * footprint (width × depth, rotated about its centre) so the 3D model never
 * suggests more or less floor space than the 2D editor. Local axes match the
 * 2D symbol: the back (headboard, sofa back, wardrobe carcass) is at -Z and
 * the usable front faces +Z.
 */
const P = {
  oak: "#c8ab86",
  oakPale: "#dcc6a5",
  oakDark: "#8d6b4b",
  oakDeep: "#5f4a37",
  linen: "#d8cfc0",
  linenLight: "#e6dfd2",
  bedding: "#f6f3ec",
  duvet: "#ebe5d9",
  olive: "#8f8d6b",
  terracotta: "#b9785d",
  paint: "#eee9e0",
  stone: "#e9e5de",
  porcelain: "#f8f7f3",
  metal: "#57534d",
  screen: "#1f2523",
} as const;

type Finish = "soft" | "wood" | "paint" | "gloss";
const ROUGHNESS: Record<Finish, number> = { soft: 0.96, wood: 0.62, paint: 0.55, gloss: 0.28 };

function Part({ size, at, colour = P.oak, finish = "wood", rotation, radius }: {
  size: [number, number, number];
  at: [number, number, number];
  colour?: string;
  /** soft = upholstery or bedding: rounder corners and a matte finish. */
  finish?: Finish;
  rotation?: [number, number, number];
  radius?: number;
}) {
  const [w, h, d] = size;
  const soft = finish === "soft";
  const smallest = Math.max(0.002, Math.min(w, h, d));
  const r = Math.min(radius ?? smallest * (soft ? 0.3 : 0.08), smallest / 2 - 0.0005);
  const geometry = React.useMemo(() => new RoundedBoxGeometry(Math.max(w, 0.002), Math.max(h, 0.002), Math.max(d, 0.002), soft ? 3 : 2, Math.max(r, 0)), [w, h, d, soft, r]);
  React.useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh position={at} rotation={rotation} geometry={geometry} castShadow receiveShadow>
      <meshStandardMaterial color={colour} roughness={ROUGHNESS[finish]} />
    </mesh>
  );
}

/** Four legs inset from a rectangle, from the floor up to `top`. */
function Legs({ w, d, top, inset = 0.05, size = 0.04, colour = P.oakDark, taper = false }: {
  w: number; d: number; top: number; inset?: number; size?: number; colour?: string; taper?: boolean;
}) {
  return <>
    {[-1, 1].flatMap((x) => [-1, 1].map((z) => taper
      ? <mesh key={`${x}${z}`} position={[x * (w / 2 - inset), top / 2, z * (d / 2 - inset)]} castShadow receiveShadow>
        <cylinderGeometry args={[size * 0.55, size * 0.38, top, 12]} />
        <meshStandardMaterial color={colour} roughness={0.6} />
      </mesh>
      : <Part key={`${x}${z}`} size={[size, top, size]} at={[x * (w / 2 - inset), top / 2, z * (d / 2 - inset)]} colour={colour} />))}
  </>;
}

let shadowTexture: THREE.Texture | null = null;
/** One shared soft rounded-rectangle blob, used as a contact shadow under furniture. */
function contactShadowTexture() {
  if (shadowTexture || typeof document === "undefined") return shadowTexture;
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) return null;
  const inset = 24;
  // alphaMap reads the green channel: black is clear, white is full strength.
  context.fillStyle = "#000";
  context.fillRect(0, 0, size, size);
  // Layered translucent fills approximate a blur without relying on canvas filters (Safari).
  for (let step = 0; step < 12; step++) {
    const grow = 12 - step;
    context.fillStyle = `rgba(255,255,255,${0.09 + step * 0.01})`;
    context.beginPath();
    context.roundRect(inset - grow, inset - grow, size - (inset - grow) * 2, size - (inset - grow) * 2, 10 + grow);
    context.fill();
  }
  shadowTexture = new THREE.CanvasTexture(canvas);
  return shadowTexture;
}

const noRaycast = () => {};

/** Soft darkening where a piece meets the floor. It never captures clicks. */
function ContactShadow({ w, d, strength }: { w: number; d: number; strength: number }) {
  const texture = contactShadowTexture();
  if (!texture) return null;
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.026, 0]} raycast={noRaycast} renderOrder={1}>
      <planeGeometry args={[w * 1.32 + 0.1, d * 1.32 + 0.1]} />
      <meshBasicMaterial color="#2b2219" alphaMap={texture} transparent opacity={strength} depthWrite={false} />
    </mesh>
  );
}

function Sofa({ w, d, armchair }: { w: number; d: number; armchair: boolean }) {
  const foot = 0.11;
  const arm = Math.min(0.18, Math.max(0.11, w * 0.085));
  const backDepth = Math.min(0.2, d * 0.22);
  const inner = w - arm * 2;
  const seats = armchair ? 1 : Math.max(2, Math.min(4, Math.round(inner / 0.62)));
  const seatWidth = inner / seats;
  const seatDepth = d - backDepth - 0.03;
  const baseTop = 0.3;
  return <>
    <Legs w={w} d={d} top={foot} inset={0.07} size={0.05} colour={P.oakDeep} taper />
    <Part size={[w, baseTop - foot, d]} at={[0, (baseTop + foot) / 2, 0]} colour={P.linen} finish="soft" radius={0.04} />
    {[-1, 1].map((side) => (
      <Part key={side} size={[arm, 0.62 - foot, d]} at={[side * (w / 2 - arm / 2), (0.62 + foot) / 2, 0]} colour={P.linen} finish="soft" radius={0.05} />
    ))}
    <Part size={[inner + 0.01, 0.8 - foot, backDepth]} at={[0, (0.8 + foot) / 2, -d / 2 + backDepth / 2]} colour={P.linen} finish="soft" radius={0.05} />
    {Array.from({ length: seats }, (_, i) => {
      const x = -inner / 2 + seatWidth * (i + 0.5);
      return <group key={i}>
        <Part size={[seatWidth - 0.014, 0.15, seatDepth]} at={[x, baseTop + 0.07, d / 2 - seatDepth / 2 - 0.01]} colour={P.linenLight} finish="soft" radius={0.05} />
        <Part size={[seatWidth - 0.02, 0.4, 0.15]} at={[x, baseTop + 0.35, -d / 2 + backDepth + 0.06]} rotation={[-0.16, 0, 0]} colour={P.linenLight} finish="soft" radius={0.06} />
      </group>;
    })}
    {!armchair && <Part size={[0.36, 0.34, 0.12]} at={[-inner / 2 + 0.24, baseTop + 0.34, -d / 2 + backDepth + 0.18]} rotation={[-0.3, 0.35, 0.08]} colour={P.terracotta} finish="soft" radius={0.05} />}
    {!armchair && seats > 2 && <Part size={[0.34, 0.32, 0.11]} at={[inner / 2 - 0.22, baseTop + 0.33, -d / 2 + backDepth + 0.17]} rotation={[-0.3, -0.3, -0.06]} colour={P.olive} finish="soft" radius={0.05} />}
  </>;
}

function Bed({ w, d, double }: { w: number; d: number; double: boolean }) {
  const pillows = double ? 2 : 1;
  const headboard = 0.07;
  const frameTop = 0.3;
  const mattressTop = 0.52;
  const sleepLength = d - headboard;
  const sleepCentre = headboard / 2;
  const coverStart = -d / 2 + headboard + 0.5;
  const coverLength = d / 2 - coverStart;
  const throwDepth = Math.min(0.5, d * 0.24);
  const pillowSpan = (w - 0.12) / pillows;
  return <>
    <Legs w={w - 0.04} d={d - 0.04} top={0.08} inset={0.06} size={0.06} colour={P.oakDeep} />
    <Part size={[w, frameTop - 0.08, sleepLength]} at={[0, (frameTop + 0.08) / 2, sleepCentre]} colour={P.oak} />
    <Part size={[w, 1.02, headboard]} at={[0, 0.55, -d / 2 + headboard / 2]} colour={P.oak} radius={0.015} />
    <Part size={[w - 0.1, 0.46, 0.06]} at={[0, 0.8, -d / 2 + headboard + 0.025]} colour={P.linen} finish="soft" radius={0.03} />
    <Part size={[w - 0.05, mattressTop - frameTop + 0.02, sleepLength - 0.05]} at={[0, (mattressTop + frameTop) / 2, sleepCentre]} colour={P.bedding} finish="soft" radius={0.05} />
    {/* The duvet drapes just past the mattress edge and is folded back below the pillows. */}
    <Part size={[w + 0.005, 0.07, coverLength]} at={[0, mattressTop + 0.01, coverStart + coverLength / 2]} colour={P.duvet} finish="soft" radius={0.03} />
    <Part size={[w - 0.01, 0.035, 0.22]} at={[0, mattressTop + 0.05, coverStart + 0.1]} colour={P.bedding} finish="soft" radius={0.015} />
    <Part size={[w + 0.01, 0.03, throwDepth]} at={[0, mattressTop + 0.055, d / 2 - throwDepth / 2 - 0.04]} colour={P.olive} finish="soft" radius={0.012} />
    {Array.from({ length: pillows }, (_, i) => (
      <Part key={i} size={[pillowSpan - 0.05, 0.13, 0.36]} at={[-((w - 0.12) / 2) + pillowSpan * (i + 0.5), mattressTop + 0.07, -d / 2 + headboard + 0.24]} rotation={[-0.22, 0, 0]} colour={P.bedding} finish="soft" radius={0.06} />
    ))}
    {double && <Part size={[0.42, 0.11, 0.26]} at={[0, mattressTop + 0.1, -d / 2 + headboard + 0.46]} rotation={[-0.35, 0, 0]} colour={P.linen} finish="soft" radius={0.05} />}
  </>;
}

/** Dining tables, desks and coffee tables: a top on an apron, with open space underneath. */
function Table({ w, d, height, coffee }: { w: number; d: number; height: number; coffee: boolean }) {
  const top = coffee ? 0.04 : 0.035;
  const legInset = Math.min(0.08, Math.min(w, d) * 0.12);
  return <>
    <Part size={[w, top, d]} at={[0, height - top / 2, 0]} colour={P.oak} radius={coffee ? 0.018 : 0.01} />
    <Part size={[w - legInset * 2 - 0.02, 0.06, d - legInset * 2 - 0.02]} at={[0, height - top - 0.03, 0]} colour={P.oakDark} radius={0.006} />
    <Legs w={w} d={d} top={height - top} inset={legInset} size={coffee ? 0.05 : 0.045} colour={P.oakDark} taper={coffee} />
  </>;
}

function DiningChair({ w, d }: { w: number; d: number }) {
  const seat = 0.45;
  return <>
    <Legs w={w} d={d} top={seat - 0.02} inset={0.04} size={0.032} colour={P.oakDark} />
    <Part size={[w - 0.02, 0.04, d - 0.02]} at={[0, seat, 0]} colour={P.oak} />
    <Part size={[w - 0.08, 0.035, d - 0.08]} at={[0, seat + 0.035, 0.01]} colour={P.linen} finish="soft" radius={0.015} />
    {[-1, 1].map((x) => <Part key={x} size={[0.032, 0.42, 0.032]} at={[x * (w / 2 - 0.04), seat + 0.21, -d / 2 + 0.035]} colour={P.oakDark} />)}
    <Part size={[w - 0.04, 0.12, 0.025]} at={[0, seat + 0.36, -d / 2 + 0.035]} colour={P.oak} />
  </>;
}

/** Wardrobes, cabinets, TV consoles and kitchen counters: carcass, recessed plinth and separate door fronts. */
function Storage({ w, d, type }: { w: number; d: number; type: string }) {
  const counter = type === "counter";
  const tvConsole = type === "tv_console";
  const wardrobe = type === "wardrobe";
  const h = wardrobe ? 2.1 : counter ? 0.88 : tvConsole ? 0.46 : 0.8;
  const plinth = tvConsole ? 0.12 : 0.08;
  const front = 0.022;
  const doors = Math.max(tvConsole ? 3 : 2, Math.round(w / (wardrobe ? 0.46 : 0.5)));
  const doorWidth = w / doors;
  // Wardrobes are pale oak all round so their sides never read as another wall.
  const carcass = counter ? P.paint : wardrobe ? P.oakPale : P.oak;
  const fronts = counter ? P.paint : P.oak;
  const doorHeight = h - plinth - (counter ? 0.01 : 0.02);
  const screen = Math.min(w * 0.82, 1.45);
  return <>
    {tvConsole
      ? <Legs w={w - 0.06} d={d - 0.06} top={plinth} inset={0.04} size={0.035} colour={P.oakDeep} />
      : <Part size={[w - 0.04, plinth, d - 0.08]} at={[0, plinth / 2, -0.04]} colour={P.oakDeep} radius={0.004} />}
    <Part size={[w, h - plinth, d - front]} at={[0, (h + plinth) / 2, -front / 2]} colour={carcass} finish={counter ? "paint" : "wood"} radius={0.008} />
    {Array.from({ length: doors }, (_, i) => {
      const x = -w / 2 + doorWidth * (i + 0.5);
      // Doors work in pairs, so handles sit on the meeting edges.
      const handleSide = i % 2 === 0 ? 1 : -1;
      const handleLength = wardrobe ? 0.34 : tvConsole ? 0.12 : 0.16;
      const handleY = wardrobe ? plinth + doorHeight * 0.5 : tvConsole ? plinth + doorHeight * 0.55 : plinth + doorHeight - 0.08;
      return <group key={i}>
        <Part size={[doorWidth - 0.008, doorHeight, front]} at={[x, plinth + doorHeight / 2 + (counter ? 0 : 0.005), d / 2 - front / 2]} colour={fronts} finish={counter ? "paint" : "wood"} radius={0.004} />
        <Part
          size={tvConsole ? [handleLength, 0.016, 0.016] : [0.016, handleLength, 0.016]}
          at={tvConsole ? [x, handleY, d / 2 + 0.008] : [x + handleSide * (doorWidth / 2 - 0.05), handleY, d / 2 + 0.008]}
          colour={P.metal} finish="gloss" radius={0.006}
        />
      </group>;
    })}
    {counter && <Part size={[w, 0.035, d + 0.01]} at={[0, h + 0.017, 0.005]} colour={P.stone} finish="gloss" radius={0.006} />}
    {tvConsole && <group position={[0, h, -d * 0.12]}>
      <Part size={[0.22, 0.018, 0.16]} at={[0, 0.009, 0]} colour={P.metal} finish="gloss" />
      <Part size={[0.04, 0.12, 0.03]} at={[0, 0.07, 0]} colour={P.metal} finish="gloss" />
      <Part size={[screen, screen * 0.57, 0.035]} at={[0, 0.1 + screen * 0.285, 0]} colour={P.screen} finish="gloss" radius={0.008} />
    </group>}
  </>;
}

function Shelf({ w, d }: { w: number; d: number }) {
  const h = 1.8;
  const levels = [0.06, 0.48, 0.9, 1.32, 1.77];
  const books = ["#a58e70", "#d9d2c4", "#7f8a78", "#b9785d", "#cfc3ac"];
  return <>
    {[-1, 1].map((side) => <Part key={side} size={[0.025, h, d]} at={[side * (w / 2 - 0.013), h / 2, 0]} />)}
    <Part size={[w, h, 0.012]} at={[0, h / 2, -d / 2 + 0.006]} colour={P.paint} finish="paint" />
    {levels.map((level) => <Part key={level} size={[w - 0.02, 0.025, d]} at={[0, level, 0]} />)}
    {levels.slice(0, 3).map((level, row) => (
      <group key={`books-${level}`}>
        {Array.from({ length: 4 }, (_, i) => (
          <Part key={i} size={[0.035, 0.24 - (i % 2) * 0.03, d * 0.7]} at={[Math.min(w / 2 - 0.05, -w / 2 + 0.08 + i * 0.045 + row * 0.12), level + 0.13 - (i % 2) * 0.015, 0]} colour={books[(i + row) % books.length]} finish="paint" radius={0.003} />
        ))}
      </group>
    ))}
  </>;
}

function Toilet({ w, d }: { w: number; d: number }) {
  return <>
    <Part size={[w * 0.62, 0.36, d * 0.58]} at={[0, 0.18, d * 0.12]} colour={P.porcelain} finish="gloss" radius={0.08} />
    <Part size={[w * 0.92, 0.05, d * 0.68]} at={[0, 0.39, d * 0.14]} colour="#ffffff" finish="gloss" radius={0.025} />
    <Part size={[w * 0.96, 0.38, d * 0.24]} at={[0, 0.58, -d / 2 + d * 0.12]} colour={P.porcelain} finish="gloss" radius={0.03} />
  </>;
}

/** Wall-hung vanity: open floor below reads as usable space. */
function Basin({ w, d }: { w: number; d: number }) {
  return <>
    <Part size={[w, 0.42, d - 0.02]} at={[0, 0.58, -0.01]} colour={P.oak} radius={0.008} />
    <Part size={[w, 0.03, d]} at={[0, 0.805, 0]} colour={P.stone} finish="gloss" radius={0.006} />
    <Part size={[w * 0.66, 0.1, d * 0.62]} at={[0, 0.86, d * 0.05]} colour={P.porcelain} finish="gloss" radius={0.04} />
    <Part size={[0.025, 0.18, 0.025]} at={[0, 0.9, -d / 2 + 0.05]} colour={P.metal} finish="gloss" radius={0.01} />
  </>;
}

function Shower({ w, d }: { w: number; d: number }) {
  return <>
    <Part size={[w, 0.04, d]} at={[0, 0.02, 0]} colour="#e2e1db" finish="gloss" radius={0.01} />
    <mesh position={[w / 2 - 0.01, 0.97, 0]} raycast={noRaycast}>
      <boxGeometry args={[0.012, 1.9, d]} />
      <meshStandardMaterial color="#b9d4d2" transparent opacity={0.25} roughness={0.1} depthWrite={false} />
    </mesh>
    <Part size={[0.02, 0.02, d]} at={[w / 2 - 0.01, 1.92, 0]} colour={P.metal} finish="gloss" />
    <Part size={[0.025, 1.1, 0.025]} at={[-w / 2 + 0.08, 1.4, -d / 2 + 0.06]} colour={P.metal} finish="gloss" radius={0.01} />
    <Part size={[0.16, 0.02, 0.16]} at={[-w / 2 + 0.16, 1.95, -d / 2 + 0.14]} colour={P.metal} finish="gloss" radius={0.008} />
  </>;
}

/** Hobs and sinks sit in a counter top, so they only draw the worktop insert. */
function Hob({ w, d }: { w: number; d: number }) {
  return <>
    <Part size={[w, 0.012, d]} at={[0, 0.922, 0]} colour="#262c2a" finish="gloss" radius={0.004} />
    {[-1, 1].flatMap((x) => [-1, 1].map((z) => (
      <mesh key={`${x}${z}`} position={[x * w * 0.24, 0.93, z * d * 0.24]}>
        <cylinderGeometry args={[Math.min(w, d) * 0.15, Math.min(w, d) * 0.15, 0.004, 24]} />
        <meshStandardMaterial color="#4a514e" roughness={0.4} />
      </mesh>
    )))}
  </>;
}

function Sink({ w, d }: { w: number; d: number }) {
  return <>
    <Part size={[w, 0.012, d]} at={[0, 0.922, 0]} colour="#c9cdcb" finish="gloss" radius={0.004} />
    <Part size={[w * 0.7, 0.01, d * 0.62]} at={[0, 0.928, d * 0.04]} colour="#9fa6a4" finish="gloss" radius={0.004} />
    <Part size={[0.025, 0.24, 0.025]} at={[0, 1.04, -d / 2 + 0.06]} colour={P.metal} finish="gloss" radius={0.01} />
  </>;
}

/** Contact-shadow strength: heavier for pieces whose whole base meets the floor. */
function shadowStrength(type: string) {
  if (type === "hob" || type === "sink" || type === "shower") return 0;
  if (type.startsWith("bed") || ["sofa", "armchair", "wardrobe", "counter", "cabinet", "shelf"].includes(type)) return 0.62;
  return 0.42;
}

/** Local furniture coordinates match the 2D symbol, including the headboard at -Z. */
export function Furniture3D({ object }: { object: PlanObject }) {
  const w = object.width / 100, d = object.height / 100;
  const type = object.furnitureType ?? "";
  let parts: React.ReactNode;
  if (type.startsWith("bed")) parts = <Bed w={w} d={d} double={type === "bed_double"} />;
  else if (type === "sofa" || type === "armchair") parts = <Sofa w={w} d={d} armchair={type === "armchair"} />;
  else if (type === "dining_table" || type === "desk") parts = <Table w={w} d={d} height={0.75} coffee={false} />;
  else if (type === "coffee_table") parts = <Table w={w} d={d} height={0.4} coffee />;
  else if (type === "dining_chair") parts = <DiningChair w={w} d={d} />;
  else if (type === "shelf") parts = <Shelf w={w} d={d} />;
  else if (type === "toilet") parts = <Toilet w={w} d={d} />;
  else if (type === "basin") parts = <Basin w={w} d={d} />;
  else if (type === "sink") parts = <Sink w={w} d={d} />;
  else if (type === "shower") parts = <Shower w={w} d={d} />;
  else if (type === "hob") parts = <Hob w={w} d={d} />;
  else if (type === "wardrobe" || type === "cabinet" || type === "tv_console" || type === "counter") parts = <Storage w={w} d={d} type={type} />;
  else parts = <Part size={[w, 0.65, d]} at={[0, 0.325, 0]} colour={P.paint} finish="paint" />;
  const strength = shadowStrength(type);
  return (
    <group position={[(object.x + object.width / 2) / 100, 0, (object.y + object.height / 2) / 100]} rotation={[0, -object.rotation * Math.PI / 180, 0]}>
      {strength > 0 && <ContactShadow w={w} d={d} strength={strength} />}
      {parts}
    </group>
  );
}
