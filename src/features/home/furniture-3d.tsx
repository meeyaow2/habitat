"use client";

import { useFrame } from "@react-three/fiber";
import * as React from "react";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { slabAround, type LocalRect } from "./dollhouse-fittings";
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
  /** Kitchen: muted sage fronts under a warm grey quartz worktop, so the run reads as one fitted unit. */
  fronts: "#a9b19d",
  quartz: "#c9c0b1",
  steel: "#b4b9b7",
  steelLight: "#d3d6d4",
  steelDark: "#7c8280",
  glass: "#1d2221",
  appliance: "#ecebe7",
} as const;

/** Section cap on a cut tall unit: lighter than the wall caps so a large cut never reads as a hole. */
const SECTION_CAP = "#8a7f72";
/** Half-width of the side-on band (sine of about 7°) where a tall piece keeps its current cut. */
const SECTION_BAND = 0.12;
/** Objects moved here are neither drawn nor hit by clicks. */
const HIDDEN_LAYER = 31;

type Finish = "soft" | "wood" | "paint" | "gloss" | "metal";
const ROUGHNESS: Record<Finish, number> = { soft: 0.96, wood: 0.62, paint: 0.55, gloss: 0.28, metal: 0.34 };

/** A world-space section plane shared by every part of one tall unit. */
type SectionCut = { plane: THREE.Plane; planes: THREE.Plane[] };
const SectionContext = React.createContext<SectionCut | null>(null);

/** Raycast as usual, but ignore hits on the part of a mesh that the section plane has clipped away. */
function clippedRaycast(plane: THREE.Plane) {
  return function raycast(this: THREE.Mesh, raycaster: THREE.Raycaster, hits: THREE.Intersection[]) {
    const start = hits.length;
    THREE.Mesh.prototype.raycast.call(this, raycaster, hits);
    for (let i = hits.length - 1; i >= start; i--) if (plane.distanceToPoint(hits[i].point) < 0) hits.splice(i, 1);
  };
}

/** Move a section plane to height y (m), or far above everything to switch it off. */
function placeSection(section: SectionCut, y: number | null) {
  section.plane.constant = y ?? 1000;
}

function setShown(object: THREE.Object3D, shown: boolean) {
  object.traverse((child) => child.layers.set(shown ? 0 : HIDDEN_LAYER));
}

/** Deterministic pseudo-random sequence so textures look the same on every visit. */
function seeded(seed: number) {
  let value = seed;
  return () => {
    value = (value * 16807) % 2147483647;
    return (value - 1) / 2147483646;
  };
}

const grainTextures: Partial<Record<"u" | "v", THREE.Texture>> = {};
/**
 * A pale, low-contrast grain that multiplies the part's colour. "u" runs the
 * grain across a face's width, "v" up its height.
 */
function grainTexture(axis: "u" | "v") {
  if (grainTextures[axis] || typeof document === "undefined") return grainTextures[axis] ?? null;
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, size, size);
  const random = seeded(axis === "u" ? 31 : 47);
  for (let line = 0; line < 64; line++) {
    const at = random() * size;
    const width = 1 + random() * 2.2;
    const alpha = 0.035 + random() * 0.06;
    context.fillStyle = random() > 0.25 ? `rgba(105,74,44,${alpha})` : `rgba(255,255,255,${alpha * 2})`;
    const phase = random() * 6;
    for (let t = 0; t < size; t += 4) {
      const wobble = Math.sin(t / 41 + phase) * 1.6;
      if (axis === "u") context.fillRect(t, at + wobble, 4, width);
      else context.fillRect(at + wobble, t, width, 4);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  grainTextures[axis] = texture;
  return texture;
}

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
  const section = React.useContext(SectionContext);
  const raycast = React.useMemo(() => section ? { raycast: clippedRaycast(section.plane) } : {}, [section]);
  // Long parts carry the grain along their length; tall parts carry it upright.
  const grain = finish === "wood" && w > 0.06 && (h > 0.06 || d > 0.06) ? grainTexture(h > Math.max(w, d) ? "v" : w >= d ? "u" : "v") : null;
  return (
    <mesh position={at} rotation={rotation} geometry={geometry} castShadow receiveShadow {...raycast}>
      {soft
        // A little sheen at grazing angles is what makes upholstery read as fabric rather than plastic.
        ? <meshPhysicalMaterial color={colour} roughness={ROUGHNESS.soft} sheen={0.45} sheenRoughness={0.8} sheenColor="#fffaf2" clippingPlanes={section?.planes ?? null} />
        : <meshStandardMaterial color={colour} roughness={ROUGHNESS[finish]} metalness={finish === "metal" ? 0.55 : 0} map={grain} clippingPlanes={section?.planes ?? null} />}
    </mesh>
  );
}

/** A round or elliptical solid: cylinder radii in metres, scaled to rx × rz. */
function Ellipse({ at, rx, rz, h, taper = 1, colour = P.porcelain, finish = "gloss", rotation }: {
  at: [number, number, number]; rx: number; rz: number; h: number; taper?: number; colour?: string; finish?: Finish; rotation?: [number, number, number];
}) {
  return (
    <mesh position={at} rotation={rotation} scale={[rx, 1, rz]} castShadow receiveShadow>
      <cylinderGeometry args={[1, taper, h, 36]} />
      <meshStandardMaterial color={colour} roughness={ROUGHNESS[finish]} metalness={finish === "metal" ? 0.55 : 0} />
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

/** An invisible box that still takes clicks, for fixtures drawn by the unit they sit in. */
function HitBox({ w, h, d, y }: { w: number; h: number; d: number; y: number }) {
  return (
    <mesh position={[0, y + h / 2, 0]}>
      <boxGeometry args={[w, h, d]} />
      <meshBasicMaterial colorWrite={false} depthWrite={false} />
    </mesh>
  );
}

function Sofa({ w, d, armchair }: { w: number; d: number; armchair: boolean }) {
  const upholstery = armchair ? "#78846b" : "#b69d82";
  const cushions = armchair ? "#aab392" : "#d1b99f";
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
    <Part size={[w, baseTop - foot, d]} at={[0, (baseTop + foot) / 2, 0]} colour={upholstery} finish="soft" radius={0.04} />
    {[-1, 1].map((side) => (
      <Part key={side} size={[arm, 0.62 - foot, d]} at={[side * (w / 2 - arm / 2), (0.62 + foot) / 2, 0]} colour={upholstery} finish="soft" radius={0.05} />
    ))}
    <Part size={[inner + 0.01, 0.8 - foot, backDepth]} at={[0, (0.8 + foot) / 2, -d / 2 + backDepth / 2]} colour={upholstery} finish="soft" radius={0.05} />
    {Array.from({ length: seats }, (_, i) => {
      const x = -inner / 2 + seatWidth * (i + 0.5);
      return <group key={i}>
        <Part size={[seatWidth - 0.014, 0.15, seatDepth]} at={[x, baseTop + 0.07, d / 2 - seatDepth / 2 - 0.01]} colour={cushions} finish="soft" radius={0.05} />
        <Part size={[seatWidth - 0.02, 0.4, 0.15]} at={[x, baseTop + 0.35, -d / 2 + backDepth + 0.06]} rotation={[-0.16, 0, 0]} colour={cushions} finish="soft" radius={0.06} />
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
    {/* A throw folded in three across the foot: a flat top layer and a rounded fold edge facing the pillows. */}
    <Part size={[w + 0.012, 0.045, throwDepth]} at={[0, mattressTop + 0.06, d / 2 - throwDepth / 2 - 0.05]} colour={P.olive} finish="soft" radius={0.018} />
    <Part size={[w + 0.004, 0.07, 0.07]} at={[0, mattressTop + 0.07, d / 2 - throwDepth - 0.05]} colour={P.olive} finish="soft" radius={0.032} />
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

/** Wardrobes, cabinets and TV consoles: carcass, recessed plinth and separate door fronts. */
function Storage({ w, d, type }: { w: number; d: number; type: string }) {
  const tvConsole = type === "tv_console";
  const wardrobe = type === "wardrobe";
  const h = wardrobe ? 2.1 : tvConsole ? 0.46 : 0.8;
  const plinth = tvConsole ? 0.12 : 0.08;
  const front = 0.022;
  const doors = Math.max(tvConsole ? 3 : 2, Math.round(w / (wardrobe ? 0.46 : 0.5)));
  const doorWidth = w / doors;
  // Wardrobes are pale oak all round so their sides never read as another wall.
  const carcass = wardrobe ? P.oakPale : P.oak;
  const fronts = P.oak;
  const doorHeight = h - plinth - 0.02;
  const screen = Math.min(w * 0.82, 1.45);
  return <>
    {tvConsole
      ? <Legs w={w - 0.06} d={d - 0.06} top={plinth} inset={0.04} size={0.035} colour={P.oakDeep} />
      : <Part size={[w - 0.04, plinth, d - 0.08]} at={[0, plinth / 2, -0.04]} colour={P.oakDeep} radius={0.004} />}
    <Part size={[w, h - plinth, d - front]} at={[0, (h + plinth) / 2, -front / 2]} colour={carcass} radius={0.008} />
    {Array.from({ length: doors }, (_, i) => {
      const x = -w / 2 + doorWidth * (i + 0.5);
      // Doors work in pairs, so handles sit on the meeting edges.
      const handleSide = i % 2 === 0 ? 1 : -1;
      const handleLength = wardrobe ? 0.34 : tvConsole ? 0.12 : 0.16;
      const handleY = wardrobe ? plinth + doorHeight * 0.5 : tvConsole ? plinth + doorHeight * 0.55 : plinth + doorHeight - 0.08;
      return <group key={i}>
        <Part size={[doorWidth - 0.008, doorHeight, front]} at={[x, plinth + doorHeight / 2 + 0.005, d / 2 - front / 2]} colour={fronts} radius={0.004} />
        <Part
          size={tvConsole ? [handleLength, 0.016, 0.016] : [0.016, handleLength, 0.016]}
          at={tvConsole ? [x, handleY, d / 2 + 0.008] : [x + handleSide * (doorWidth / 2 - 0.05), handleY, d / 2 + 0.008]}
          colour={P.metal} finish="gloss" radius={0.006}
        />
      </group>;
    })}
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

/**
 * A solid block over `rect` from y0 to y1 that steps down to `floor` under each
 * hole, so a recessed bowl is never covered by the cabinet it sits in.
 */
function CarcassAround({ rect, holes, y0, y1, floor, colour, finish }: {
  rect: LocalRect; holes: LocalRect[]; y0: number; y1: number; floor: number; colour: string; finish: Finish;
}) {
  const local = holes.map((hole) => ({ ...hole, x: hole.x - rect.x, z: hole.z - rect.z }));
  return <>
    {slabAround(rect.w, rect.d, local).map((piece, i) => (
      <Part key={i} size={[piece.w, y1 - y0, piece.d]} at={[rect.x + piece.x, (y0 + y1) / 2, rect.z + piece.z]} colour={colour} finish={finish} radius={0.002} />
    ))}
    {floor > y0 + 0.01 && holes.map((hole, i) => (
      <Part key={`under${i}`} size={[hole.w, floor - y0, hole.d]} at={[hole.x, (y0 + floor) / 2, hole.z]} colour={colour} finish={finish} radius={0.002} />
    ))}
  </>;
}

/** A pipe from the floor of a group up `h` metres. */
function Pipe({ at, h, r = 0.012, colour = P.steelDark }: { at: [number, number, number]; h: number; r?: number; colour?: string }) {
  return (
    <mesh position={at} castShadow>
      <cylinderGeometry args={[r, r, h, 14]} />
      <meshStandardMaterial color={colour} roughness={ROUGHNESS.metal} metalness={0.55} />
    </mesh>
  );
}

/** A gooseneck mixer tap standing on a worktop, its spout reaching towards +Z. */
function Tap({ at, height = 0.3, reach = 0.17 }: { at: [number, number, number]; height?: number; reach?: number }) {
  const r = reach / 2;
  return <group position={at}>
    <Ellipse at={[0, 0.008, 0]} rx={0.028} rz={0.028} h={0.016} colour={P.steelDark} finish="metal" />
    <Pipe at={[0, height / 2, 0]} h={height} />
    <mesh position={[0, height, r]} rotation={[0, Math.PI / 2, 0]} castShadow>
      <torusGeometry args={[r, 0.012, 10, 24, Math.PI]} />
      <meshStandardMaterial color={P.steelDark} roughness={ROUGHNESS.metal} metalness={0.55} />
    </mesh>
    <Pipe at={[0, height - 0.025, reach]} h={0.05} r={0.013} />
    <Part size={[0.07, 0.014, 0.016]} at={[0.045, height * 0.62, 0]} colour={P.steelDark} finish="metal" radius={0.006} />
  </group>;
}

/** A small basin mixer: short column and a straight spout towards +Z. */
function BasinTap({ at }: { at: [number, number, number] }) {
  return <group position={at}>
    <Pipe at={[0, 0.08, 0]} h={0.16} r={0.014} />
    <Part size={[0.022, 0.022, 0.11]} at={[0, 0.15, 0.055]} colour={P.steelDark} finish="metal" radius={0.009} />
    <Part size={[0.012, 0.012, 0.07]} at={[0, 0.175, -0.01]} rotation={[0.5, 0, 0]} colour={P.steelDark} finish="metal" radius={0.005} />
  </group>;
}

/**
 * An open recess below a worktop hole: base and four inner walls, so the bowl
 * reads as depth from above rather than as a painted rectangle.
 */
function Bowl({ hole, top, depth, colour }: { hole: LocalRect; top: number; depth: number; colour: string }) {
  const wall = 0.008;
  return <group position={[hole.x, top, hole.z]}>
    <Part size={[hole.w, wall, hole.d]} at={[0, -depth, 0]} colour={colour} finish="gloss" radius={0.002} />
    {[-1, 1].map((side) => <Part key={`x${side}`} size={[wall, depth, hole.d]} at={[side * (hole.w / 2 - wall / 2), -depth / 2, 0]} colour={colour} finish="gloss" radius={0.002} />)}
    {[-1, 1].map((side) => <Part key={`z${side}`} size={[hole.w, depth, wall]} at={[0, -depth / 2, side * (hole.d / 2 - wall / 2)]} colour={colour} finish="gloss" radius={0.002} />)}
    <Ellipse at={[0, -depth + 0.006, 0]} rx={0.028} rz={0.028} h={0.004} colour={P.steelDark} finish="metal" />
  </group>;
}

export type Insert = LocalRect & { type: string };

/** Worktop height and thickness (m): a 4 cm slab on 86 cm units gives a standard 90 cm counter. */
const WORKTOP = { top: 0.9, thickness: 0.04, overhang: 0.02 };
const SINK_DEPTH = 0.17;

/** A sink insert: one bowl, plus a ribbed drainer when the insert is wide enough. */
function sinkLayout(insert: LocalRect) {
  const drainer = insert.w >= 0.62;
  const bowlW = drainer ? Math.min(0.44, insert.w - 0.24) : insert.w - 0.08;
  const bowlD = Math.max(0.2, insert.d - 0.13);
  const hole: LocalRect = { x: insert.x - insert.w / 2 + 0.04 + bowlW / 2, z: insert.z + insert.d / 2 - 0.045 - bowlD / 2, w: bowlW, d: bowlD };
  const drain: LocalRect | null = drainer ? { x: (hole.x + hole.w / 2 + insert.x + insert.w / 2) / 2, z: hole.z, w: insert.x + insert.w / 2 - (hole.x + hole.w / 2) - 0.06, d: bowlD - 0.04 } : null;
  return { hole, drain, tap: [hole.x, WORKTOP.top, insert.z - insert.d / 2 + 0.045] as [number, number, number] };
}

/** Run of base-unit fronts along a counter: drawers under a hob, doors under a sink, drawer-and-door elsewhere. */
type FrontZone = { x0: number; x1: number; kind: "drawers" | "sink" | "door" };
function frontZones(w: number, inserts: Insert[]): FrontZone[] {
  const fixed: FrontZone[] = inserts
    .map((insert): FrontZone => ({ x0: Math.max(-w / 2, insert.x - Math.max(insert.w / 2, 0.3)), x1: Math.min(w / 2, insert.x + Math.max(insert.w / 2, 0.3)), kind: insert.type === "hob" ? "drawers" : "sink" }))
    .sort((a, b) => a.x0 - b.x0);
  for (let i = 1; i < fixed.length; i++) {
    if (fixed[i].x0 < fixed[i - 1].x1) fixed[i].x0 = fixed[i - 1].x1 = (fixed[i].x0 + fixed[i - 1].x1) / 2;
  }
  const zones: FrontZone[] = [];
  let x = -w / 2;
  for (const zone of [...fixed, null]) {
    const end = zone ? zone.x0 : w / 2;
    const gap = end - x;
    if (gap > 0.15) {
      const count = Math.max(1, Math.round(gap / 0.55));
      for (let i = 0; i < count; i++) zones.push({ x0: x + (gap * i) / count, x1: x + (gap * (i + 1)) / count, kind: "door" });
    } else if (gap > 1e-4) {
      if (zones.length) zones[zones.length - 1].x1 = end;
      else if (zone) zone.x0 = x;
    }
    if (zone) {
      zones.push({ ...zone });
      x = zone.x1;
    }
  }
  return zones;
}

/** One painted front with a slim bar handle near its top edge. */
function Front({ x0, x1, y0, y1, z }: { x0: number; x1: number; y0: number; y1: number; z: number }) {
  const gap = 0.004;
  const w = x1 - x0 - gap, h = y1 - y0 - gap;
  if (w < 0.02 || h < 0.02) return null;
  const handle = Math.min(0.26, w * 0.5);
  return <>
    <Part size={[w, h, 0.018]} at={[(x0 + x1) / 2, (y0 + y1) / 2, z]} colour={P.fronts} finish="paint" radius={0.003} />
    <Part size={[handle, 0.012, 0.014]} at={[(x0 + x1) / 2, y1 - Math.min(0.045, h * 0.3), z + 0.016]} colour={P.steelDark} finish="metal" radius={0.005} />
  </>;
}

/**
 * Fitted base units: recessed plinth, carcass, painted fronts laid out around
 * the sink and hob, and a 4 cm worktop with a real opening for each sink bowl.
 */
function Counter({ w, d, inserts }: { w: number; d: number; inserts: Insert[] }) {
  const plinth = 0.1;
  const carcassTop = WORKTOP.top - WORKTOP.thickness;
  const frontZ = d / 2 - WORKTOP.overhang - 0.009;
  const sinks = inserts.filter((insert) => insert.type === "sink").map(sinkLayout);
  const hobs = inserts.filter((insert) => insert.type === "hob");
  const slab = slabAround(w, d, sinks.map((sink) => sink.hole));
  return <>
    <Part size={[w - 0.02, plinth, d - 0.1]} at={[0, plinth / 2, -0.05]} colour={P.oakDeep} radius={0.004} />
    <CarcassAround rect={{ x: 0, z: -(WORKTOP.overhang + 0.018) / 2, w, d: d - WORKTOP.overhang - 0.018 }} holes={sinks.map((sink) => sink.hole)} y0={plinth} y1={carcassTop} floor={WORKTOP.top - SINK_DEPTH - 0.02} colour={P.paint} finish="paint" />
    {frontZones(w, inserts).map((zone, i) => {
      const y0 = plinth, y1 = carcassTop - 0.004;
      if (zone.kind === "drawers") {
        const split = [y0, y0 + (y1 - y0) * 0.38, y0 + (y1 - y0) * 0.76, y1];
        return <React.Fragment key={i}>{split.slice(0, 3).map((y, j) => <Front key={j} x0={zone.x0} x1={zone.x1} y0={y} y1={split[j + 1]} z={frontZ} />)}</React.Fragment>;
      }
      if (zone.kind === "sink" && zone.x1 - zone.x0 > 0.7) {
        const mid = (zone.x0 + zone.x1) / 2;
        return <React.Fragment key={i}><Front x0={zone.x0} x1={mid} y0={y0} y1={y1} z={frontZ} /><Front x0={mid} x1={zone.x1} y0={y0} y1={y1} z={frontZ} /></React.Fragment>;
      }
      if (zone.kind === "sink") return <Front key={i} x0={zone.x0} x1={zone.x1} y0={y0} y1={y1} z={frontZ} />;
      const drawer = y1 - 0.17;
      return <React.Fragment key={i}><Front x0={zone.x0} x1={zone.x1} y0={drawer} y1={y1} z={frontZ} /><Front x0={zone.x0} x1={zone.x1} y0={y0} y1={drawer} z={frontZ} /></React.Fragment>;
    })}
    {slab.map((piece, i) => (
      <Part key={i} size={[piece.w, WORKTOP.thickness, piece.d]} at={[piece.x, WORKTOP.top - WORKTOP.thickness / 2, piece.z]} colour={P.quartz} finish="gloss" radius={0.0012} />
    ))}
    {/* A thin upstand where the worktop meets the wall. */}
    <Part size={[w, 0.06, 0.012]} at={[0, WORKTOP.top + 0.03, -d / 2 + 0.006]} colour={P.quartz} finish="gloss" radius={0.003} />
    {sinks.map((sink, i) => <group key={`sink${i}`}>
      <Bowl hole={sink.hole} top={WORKTOP.top} depth={SINK_DEPTH} colour={P.steel} />
      {sink.drain && <Drainer rect={sink.drain} />}
      <Tap at={sink.tap} />
    </group>)}
    {hobs.map((hob, i) => <HobTop key={`hob${i}`} rect={hob} />)}
  </>;
}

/** Shallow ribs pressed into the drainer beside a sink bowl. */
function Drainer({ rect }: { rect: LocalRect }) {
  const ribs = Math.max(3, Math.floor(rect.w / 0.035));
  return <>{Array.from({ length: ribs }, (_, i) => (
    <Part key={i} size={[0.006, 0.003, rect.d]} at={[rect.x - rect.w / 2 + (rect.w * (i + 0.5)) / ribs, WORKTOP.top + 0.0015, rect.z]} colour={P.steelDark} finish="metal" radius={0.001} />
  ))}</>;
}

/** Black glass hob plate with four cooking zones and a touch-control strip at the front. */
function HobTop({ rect }: { rect: LocalRect }) {
  const r = Math.min(rect.w, rect.d) * 0.2;
  const y = WORKTOP.top + 0.0045;
  const zones: [number, number, number][] = [[-0.24, -0.2, r], [0.24, -0.2, r * 0.75], [-0.24, 0.17, r * 0.75], [0.24, 0.17, r]];
  return <group position={[rect.x, 0, rect.z]}>
    <Part size={[rect.w, 0.007, rect.d]} at={[0, y, 0]} colour={P.glass} finish="gloss" radius={0.003} />
    {zones.map(([x, z, radius], i) => (
      <mesh key={i} position={[x * rect.w, y + 0.0037, z * rect.d]} rotation={[-Math.PI / 2, 0, 0]} raycast={noRaycast}>
        <ringGeometry args={[radius * 0.86, radius, 40]} />
        <meshStandardMaterial color="#6b7370" roughness={0.4} />
      </mesh>
    ))}
    {[-2, -1, 0, 1, 2].map((i) => (
      <mesh key={`c${i}`} position={[i * 0.03, y + 0.0037, rect.d / 2 - 0.035]} rotation={[-Math.PI / 2, 0, 0]} raycast={noRaycast}>
        <circleGeometry args={[0.007, 16]} />
        <meshStandardMaterial color="#8e9592" roughness={0.4} />
      </mesh>
    ))}
  </group>;
}

/**
 * Wall cabinets along the back of a counter, opening over the hob for a slim
 * chimney hood. Only shown where the wall behind them is drawn full height.
 */
function UpperCabinets({ w, d, inserts }: { w: number; d: number; inserts: Insert[] }) {
  const depth = 0.34, y0 = 1.46, y1 = 2.16;
  const z = -d / 2 + depth / 2;
  const hoods = inserts.filter((insert) => insert.type === "hob").map((hob) => ({ x0: Math.max(-w / 2, hob.x - 0.31), x1: Math.min(w / 2, hob.x + 0.31) }));
  const runs: { x0: number; x1: number }[] = [];
  let x = -w / 2;
  for (const hood of [...hoods].sort((a, b) => a.x0 - b.x0)) {
    if (hood.x0 - x > 0.2) runs.push({ x0: x, x1: hood.x0 });
    x = Math.max(x, hood.x1);
  }
  if (w / 2 - x > 0.2) runs.push({ x0: x, x1: w / 2 });
  return <>
    {runs.map((run, i) => {
      const doors = Math.max(1, Math.round((run.x1 - run.x0) / 0.5));
      const step = (run.x1 - run.x0) / doors;
      return <group key={i}>
        <Part size={[run.x1 - run.x0 - 0.004, y1 - y0, depth - 0.02]} at={[(run.x0 + run.x1) / 2, (y0 + y1) / 2, z - 0.01]} colour={P.paint} finish="paint" radius={0.004} />
        {Array.from({ length: doors }, (_, j) => {
          const dx0 = run.x0 + step * j, dx1 = dx0 + step;
          return <group key={j}>
            <Part size={[step - 0.006, y1 - y0 - 0.006, 0.018]} at={[(dx0 + dx1) / 2, (y0 + y1) / 2, z + depth / 2 - 0.009]} colour={P.fronts} finish="paint" radius={0.003} />
            <Part size={[Math.min(0.2, step * 0.45), 0.012, 0.014]} at={[(dx0 + dx1) / 2, y0 + 0.04, z + depth / 2 + 0.007]} colour={P.steelDark} finish="metal" radius={0.005} />
          </group>;
        })}
      </group>;
    })}
    {hoods.map((hood, i) => {
      const hx = (hood.x0 + hood.x1) / 2;
      return <group key={`hood${i}`}>
        <Part size={[hood.x1 - hood.x0 - 0.04, 0.035, 0.46]} at={[hx, 1.62, -d / 2 + 0.23]} colour={P.steelLight} finish="metal" radius={0.006} />
        <Part size={[0.22, y1 - 1.637, 0.2]} at={[hx, (1.637 + y1) / 2, -d / 2 + 0.1]} colour={P.steelLight} finish="metal" radius={0.004} />
      </group>;
    })}
  </>;
}

/** Where wall cabinets hang: always shown, or only while the camera sees the inside of an exterior wall. */
export type WallMount = "always" | { mid: { x: number; z: number }; outward: { x: number; z: number } };

function WallMounted({ mount, children }: { mount: WallMount; children: React.ReactNode }) {
  const group = React.useRef<THREE.Group>(null);
  useFrame(({ camera }) => {
    if (!group.current) return;
    // Matches the dollhouse cut: an exterior wall is full height unless the camera is outside it.
    const shown = mount === "always" || (camera.position.x - mount.mid.x) * mount.outward.x + (camera.position.z - mount.mid.z) * mount.outward.z <= 0.1;
    setShown(group.current, shown);
  }, -1);
  return <group ref={group}>{children}</group>;
}

/**
 * Tall units seen from behind would hide the room in front of them, so they
 * are sectioned at the interior wall cut with a dark cap, like the walls.
 * Seen from the front they stay full height.
 */
function TallSection({ height, top, w, d, children }: { height: number | null; top: number; w: number; d: number; children: React.ReactNode }) {
  const section = React.useMemo<SectionCut>(() => {
    const plane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1000);
    return { plane, planes: [plane] };
  }, []);
  const group = React.useRef<THREE.Group>(null);
  const cap = React.useRef<THREE.Mesh>(null);
  const scratch = React.useMemo(() => ({ at: new THREE.Vector3(), front: new THREE.Vector3(), turn: new THREE.Quaternion() }), []);
  // Which side the camera was last on, and the cut height being eased towards the goal.
  const cut = React.useRef<{ behind: boolean; y: number | null }>({ behind: false, y: null });
  useFrame(({ camera }, delta) => {
    if (!group.current || !cap.current) return;
    let goal = top;
    if (height !== null) {
      group.current.getWorldPosition(scratch.at);
      group.current.getWorldQuaternion(scratch.turn);
      scratch.front.set(0, 0, 1).applyQuaternion(scratch.turn);
      const dx = camera.position.x - scratch.at.x, dz = camera.position.z - scratch.at.z;
      const facing = (dx * scratch.front.x + dz * scratch.front.z) / Math.max(Math.hypot(dx, dz), 1e-6);
      // A band of about 7° either side of side-on keeps the cut from flickering as the view crosses it.
      if (facing < -SECTION_BAND) cut.current.behind = true;
      else if (facing > SECTION_BAND) cut.current.behind = false;
      if (cut.current.behind) goal = height;
    }
    // Ease between the cut and full height so the piece rises or lowers instead of popping.
    const previous = cut.current.y;
    let y = previous === null || height === null ? goal : THREE.MathUtils.damp(previous, goal, 12, Math.min(delta, 0.1));
    if (Math.abs(y - goal) < 0.002) y = goal;
    cut.current.y = y;
    const cutting = y < top - 0.002;
    placeSection(section, cutting ? y : null);
    cap.current.position.y = y + 0.01;
    setShown(cap.current, cutting);
  }, -1);
  return <group ref={group}>
    <SectionContext.Provider value={section}>{children}</SectionContext.Provider>
    <mesh ref={cap} position={[0, top + 0.01, 0]} receiveShadow>
      <boxGeometry args={[w, 0.02, d]} />
      <meshStandardMaterial color={SECTION_CAP} roughness={0.8} />
    </mesh>
  </group>;
}

function Toilet({ w, d }: { w: number; d: number }) {
  const cisternD = Math.min(0.19, d * 0.28);
  const rz = (d - cisternD) / 2 - 0.01, rx = w / 2 - 0.02;
  const bowlZ = -d / 2 + cisternD + rz;
  return <>
    <Part size={[w - 0.03, 0.4, cisternD]} at={[0, 0.6, -d / 2 + cisternD / 2]} colour={P.porcelain} finish="gloss" radius={0.03} />
    <Part size={[w - 0.01, 0.025, cisternD + 0.01]} at={[0, 0.81, -d / 2 + cisternD / 2]} colour="#ffffff" finish="gloss" radius={0.01} />
    <Ellipse at={[0, 0.828, -d / 2 + cisternD / 2]} rx={0.03} rz={0.03} h={0.012} colour={P.steel} finish="metal" />
    <Ellipse at={[0, 0.17, bowlZ - rz * 0.25]} rx={rx * 0.55} rz={rz * 0.55} h={0.34} taper={1.15} />
    <Ellipse at={[0, 0.32, bowlZ]} rx={rx} rz={rz} h={0.16} taper={0.7} />
    {/* Seat ring and the open bowl inside it. */}
    <Ellipse at={[0, 0.411, bowlZ]} rx={rx + 0.005} rz={rz + 0.005} h={0.022} colour="#ffffff" />
    <Ellipse at={[0, 0.4225, bowlZ + 0.012]} rx={rx * 0.6} rz={rz * 0.64} h={0.002} colour="#aab9ba" finish="gloss" />
  </>;
}

/** Wall-hung vanity with two drawers, a stone top and a bowl recessed into it. */
function Basin({ w, d }: { w: number; d: number }) {
  const top = 0.85, slab = 0.03, cabinetD = d - 0.02;
  const hole: LocalRect = { x: 0, w: Math.min(0.42, w - 0.14), d: Math.min(0.3, d - 0.13), z: 0 };
  hole.z = d / 2 - 0.045 - hole.d / 2;
  return <>
    <CarcassAround rect={{ x: 0, z: -0.01, w, d: cabinetD }} holes={[hole]} y0={top - 0.4} y1={top - slab} floor={top - 0.14} colour={P.oak} finish="wood" />
    {[0.64, 0.75].map((y, i) => <group key={i}>
      <Part size={[w - 0.012, 0.1 + i * 0.008, 0.014]} at={[0, y - i * 0.004, d / 2 - 0.02 + 0.007]} colour={P.oak} radius={0.003} />
      <Part size={[Math.min(0.16, w * 0.35), 0.01, 0.012]} at={[0, y + 0.03 - i * 0.004, d / 2 - 0.004]} colour={P.steelDark} finish="metal" radius={0.004} />
    </group>)}
    {slabAround(w, d, [hole]).map((piece, i) => (
      <Part key={i} size={[piece.w, slab, piece.d]} at={[piece.x, top - slab / 2, piece.z]} colour={P.stone} finish="gloss" radius={0.001} />
    ))}
    <Bowl hole={hole} top={top} depth={0.12} colour={P.porcelain} />
    <BasinTap at={[0, top, -d / 2 + 0.04]} />
  </>;
}

/** Low tray with a linear drain, a framed fixed glass screen and an exposed riser with a rain head. */
function Shower({ w, d }: { w: number; d: number }) {
  return <>
    <Part size={[w, 0.035, d]} at={[0, 0.0175, 0]} colour="#e6e5df" finish="gloss" radius={0.008} />
    <Part size={[w - 0.16, 0.004, 0.045]} at={[0, 0.037, -d / 2 + 0.075]} colour={P.steelDark} finish="metal" radius={0.0015} />
    {Array.from({ length: 9 }, (_, i) => (
      <Part key={i} size={[0.003, 0.002, 0.028]} at={[-(w - 0.2) / 2 + ((w - 0.2) * i) / 8, 0.0395, -d / 2 + 0.075]} colour={P.screen} finish="paint" radius={0.0008} />
    ))}
    <mesh position={[w / 2 - 0.012, 0.99, 0]} raycast={noRaycast}>
      <boxGeometry args={[0.01, 1.9, d - 0.02]} />
      <meshStandardMaterial color="#c4dbd8" transparent opacity={0.22} roughness={0.08} depthWrite={false} />
    </mesh>
    <Part size={[0.022, 0.025, d]} at={[w / 2 - 0.012, 0.047, 0]} colour={P.metal} finish="metal" radius={0.004} />
    <Part size={[0.022, 0.02, d]} at={[w / 2 - 0.012, 1.95, 0]} colour={P.metal} finish="metal" radius={0.004} />
    <Part size={[0.022, 1.9, 0.022]} at={[w / 2 - 0.012, 0.99, -d / 2 + 0.011]} colour={P.metal} finish="metal" radius={0.004} />
    <Ellipse at={[0, 1.05, -d / 2 + 0.012]} rx={0.065} rz={0.065} h={0.014} rotation={[Math.PI / 2, 0, 0]} colour={P.steel} finish="metal" />
    <Part size={[0.022, 0.022, 0.08]} at={[0, 1.05, -d / 2 + 0.055]} colour={P.steelDark} finish="metal" radius={0.008} />
    <Pipe at={[0, 1.52, -d / 2 + 0.035]} h={0.92} r={0.013} />
    <Part size={[0.024, 0.024, 0.26]} at={[0, 1.975, -d / 2 + 0.155]} colour={P.steelDark} finish="metal" radius={0.01} />
    <Ellipse at={[0, 1.955, -d / 2 + 0.29]} rx={0.11} rz={0.11} h={0.014} colour={P.steel} finish="metal" />
  </>;
}

function Fridge({ w, d }: { w: number; d: number }) {
  const h = 1.8, door = 0.045, split = 0.66;
  const bodyD = d - door;
  return <>
    <Part size={[w - 0.01, 0.06, bodyD - 0.04]} at={[0, 0.03, -door / 2 - 0.02]} colour={P.screen} finish="paint" radius={0.004} />
    <Part size={[w, h - 0.06, bodyD]} at={[0, 0.06 + (h - 0.06) / 2, -door / 2]} colour={P.appliance} finish="paint" radius={0.02} />
    <Part size={[w - 0.006, split - 0.07, door]} at={[0, 0.06 + (split - 0.07) / 2, d / 2 - door / 2]} colour={P.appliance} finish="gloss" radius={0.014} />
    <Part size={[w - 0.006, h - split - 0.006, door]} at={[0, split + (h - split) / 2, d / 2 - door / 2]} colour={P.appliance} finish="gloss" radius={0.014} />
    <Part size={[0.022, 0.3, 0.03]} at={[w / 2 - 0.06, split + 0.25, d / 2 + 0.012]} colour={P.steelDark} finish="metal" radius={0.008} />
    <Part size={[0.022, 0.22, 0.03]} at={[w / 2 - 0.06, split - 0.2, d / 2 + 0.012]} colour={P.steelDark} finish="metal" radius={0.008} />
  </>;
}

function Washer({ w, d }: { w: number; d: number }) {
  const h = 0.85, doorY = 0.43, r = Math.min(w * 0.3, 0.17);
  return <>
    <Part size={[w, h, d - 0.01]} at={[0, h / 2, -0.005]} colour={P.appliance} finish="paint" radius={0.02} />
    <Part size={[w - 0.03, 0.1, 0.012]} at={[0, h - 0.075, d / 2 - 0.004]} colour="#dcdcd8" finish="gloss" radius={0.004} />
    <Ellipse at={[w / 2 - 0.1, h - 0.075, d / 2 + 0.008]} rx={0.025} rz={0.025} h={0.02} rotation={[Math.PI / 2, 0, 0]} colour={P.steel} finish="metal" />
    <mesh position={[0, doorY, d / 2 + 0.004]} castShadow>
      <torusGeometry args={[r, 0.026, 12, 40]} />
      <meshStandardMaterial color={P.steel} roughness={ROUGHNESS.metal} metalness={0.55} />
    </mesh>
    <Ellipse at={[0, doorY, d / 2 + 0.002]} rx={r - 0.01} rz={r - 0.01} h={0.012} rotation={[Math.PI / 2, 0, 0]} colour="#2f3a3c" finish="gloss" />
  </>;
}

/** A floor lamp: weighted base, slim pole and a warm linen drum shade. */
function FloorLamp({ w, d }: { w: number; d: number }) {
  const r = Math.min(w, d) / 2;
  return <>
    <Ellipse at={[0, 0.012, 0]} rx={r * 0.75} rz={r * 0.75} h={0.024} colour={P.metal} finish="metal" />
    <Pipe at={[0, 0.74, 0]} h={1.44} r={0.011} colour={P.metal} />
    <mesh position={[0, 1.42, 0]} castShadow>
      <cylinderGeometry args={[r * 0.82, r, 0.3, 40, 1, true]} />
      <meshStandardMaterial color={P.linenLight} roughness={0.95} side={THREE.DoubleSide} emissive="#ffd9a0" emissiveIntensity={0.3} />
    </mesh>
  </>;
}

/** Contact-shadow strength: heavier for pieces whose whole base meets the floor. */
function shadowStrength(type: string, mounted: boolean) {
  if (type === "shower" || mounted) return 0;
  if (type.startsWith("bed") || ["sofa", "armchair", "wardrobe", "counter", "cabinet", "shelf", "fridge", "washer", "sink", "hob"].includes(type)) return 0.62;
  if (type === "floor_lamp" || type === "basin") return 0.3;
  return 0.42;
}

/** Tall pieces that are sectioned when seen from behind. */
export const TALL_TYPES = ["wardrobe", "shelf", "fridge"];
const TALL_HEIGHT: Record<string, number> = { wardrobe: 2.1, shelf: 1.8, fridge: 1.8 };

/**
 * Local furniture coordinates match the 2D symbol, including the headboard at -Z.
 * - inserts: sinks and hobs set into this counter, in the counter's frame.
 * - mounted: this sink or hob is drawn by the counter it sits in.
 * - uppers: hang wall cabinets above this counter.
 * - section: cut height (m) for tall units seen from behind, or null.
 */
export function Furniture3D({ object, inserts = [], mounted = false, uppers = null, section = null }: {
  object: PlanObject;
  inserts?: Insert[];
  mounted?: boolean;
  uppers?: WallMount | null;
  section?: number | null;
}) {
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
  // A wall-hung basin leaves open space beneath it; the hit box fills its footprint down to the floor
  // so a tap on or just under it doesn't fall through to the toilet beside it.
  else if (type === "basin") parts = <><Basin w={w} d={d} /><HitBox w={w} h={0.86} d={d} y={0} /></>;
  else if (type === "shower") parts = <Shower w={w} d={d} />;
  else if (type === "sink" || type === "hob") parts = mounted
    // Tall enough over a sink to include its tap, which the counter draws.
    ? <HitBox w={w} h={type === "sink" ? 0.22 : 0.04} d={d} y={WORKTOP.top - 0.01} />
    // A sink or hob on its own gets a single base unit of its own footprint.
    : <Counter w={w} d={d} inserts={[{ type, x: 0, z: 0, w: Math.max(0.1, w - 0.06), d: Math.max(0.1, d - 0.1) }]} />;
  else if (type === "counter") parts = <>
    <Counter w={w} d={d} inserts={inserts} />
    {uppers && <WallMounted mount={uppers}><UpperCabinets w={w} d={d} inserts={inserts} /></WallMounted>}
  </>;
  else if (type === "fridge") parts = <Fridge w={w} d={d} />;
  else if (type === "washer") parts = <Washer w={w} d={d} />;
  // The pole is only 2 cm thick; a hit box the size of the lamp's own footprint makes it easy to tap.
  else if (type === "floor_lamp") parts = <><FloorLamp w={w} d={d} /><HitBox w={w} h={1.58} d={d} y={0} /></>;
  else if (type === "wardrobe" || type === "cabinet" || type === "tv_console") parts = <Storage w={w} d={d} type={type} />;
  else parts = <Part size={[w, 0.65, d]} at={[0, 0.325, 0]} colour={P.paint} finish="paint" />;
  if (TALL_TYPES.includes(type)) {
    const cut = section !== null && section < TALL_HEIGHT[type] ? section : null;
    parts = <TallSection height={cut} top={TALL_HEIGHT[type]} w={w} d={d}>{parts}</TallSection>;
  }
  const strength = shadowStrength(type, mounted);
  return (
    <group position={[(object.x + object.width / 2) / 100, 0, (object.y + object.height / 2) / 100]} rotation={[0, -object.rotation * Math.PI / 180, 0]}>
      {strength > 0 && <ContactShadow w={w} d={d} strength={strength} />}
      {parts}
    </group>
  );
}
