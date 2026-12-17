"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as React from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { ChevronDown, ChevronUp, X } from "lucide-react";
import { Menu, MenuCheckboxItem, MenuContent, MenuLabel, MenuRadioGroup, MenuRadioItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
import { Segmented } from "@/components/ui/segmented";
import { add, dist, doorSymbol, lerp, mul, perp, pointInPolygon, polygonArea, polygonCentroid, wallDir, wallSegments, wallsFromPolygons, type Pt, type Wall } from "./cad";
import { boundsOf, centre, newId, docBounds, objectBounds, roomAt, roomPolygon, type FloorDoc, type PlanObject, type Rect } from "./model";
import { Furniture3D, type WallMount } from "./furniture-3d";
import { counterBackWall, counterInserts, counterUnder } from "./dollhouse-fittings";
import { PLAN } from "./palette";
import { floorTexture, surfaceRepeatMetres, type Surface } from "./dollhouse-surfaces";

/**
 * Live 3D view generated from the same drawing as the 2D plan — walls,
 * door/window openings, room floors, furniture and appliance pins. There is
 * no separate 3D model to maintain; edits appear here immediately.
 */
type Pin = { name: string; tone: "neutral" | "warning" | "danger" };

const m = (cm: number) => cm / 100;
const WALL_COLOUR = "#f2eee7";
/** Dark section-cut cap on top of every cut wall, so wall thickness reads like an architectural model. */
const CAP_COLOUR = "#4d4a45";
const CAP = 3;
const SKIRTING_COLOUR = "#ddd4c6";
const DOOR_COLOUR = "#d3bb98";
const FRAME_COLOUR = "#6f716c";
/**
 * Dollhouse cut heights (cm). Exterior walls nearest the camera drop to a low
 * kerb, interior walls stop at roughly table-to-shoulder height so they divide
 * rooms without hiding the furniture behind them, and far exterior walls stay
 * full height with their windows to give the rooms depth.
 */
const CUT = { near: 42, interior: 118, overhead: 70 };
/** Default opening view: 24° round from the plan's bottom edge, 60° above the horizon (steeper on portrait screens). */
const AZIMUTH = THREE.MathUtils.degToRad(24);
const ELEVATION = THREE.MathUtils.degToRad(60);
const ELEVATION_PORTRAIT = THREE.MathUtils.degToRad(66);

/** Plan extent in metres; `nearHeight` is the cut height of the walls nearest the camera. */
type SceneBounds = { width: number; depth: number; height: number; nearHeight: number };

/** How far a pointer may wander before a press counts as a drag: finger taps wobble more than clicks. */
const TAP_SLOP = { mouse: 4, touch: 10 };

function Controls({ target, overhead, bounds }: {
  target: THREE.Vector3;
  overhead: boolean;
  bounds: SceneBounds;
}) {
  const { camera, gl, size } = useThree();
  const controls = React.useRef<OrbitControls | null>(null);
  React.useLayoutEffect(() => {
    // Portrait screens look down more steeply so the plan fills the taller frame.
    const elevation = size.width < size.height * 0.8 ? ELEVATION_PORTRAIT : ELEVATION;
    const direction = overhead
      ? new THREE.Vector3(0, 1, 0.001).normalize()
      : new THREE.Vector3(Math.cos(elevation) * Math.sin(AZIMUTH), Math.sin(elevation), Math.cos(elevation) * Math.cos(AZIMUTH));
    if (!(camera instanceof THREE.PerspectiveCamera)) return;
    const basis = new THREE.PerspectiveCamera();
    basis.position.copy(direction);
    basis.lookAt(0, 0, 0);
    basis.updateMatrixWorld();
    const vertical = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const horizontal = vertical * size.width / Math.max(size.height, 1);
    // Fit the plan's bounding box to the viewport, then re-centre on what is
    // actually drawn: tall far walls and low near walls make the box lopsided on screen.
    const corners: THREE.Vector3[] = [];
    for (const x of [-bounds.width / 2, bounds.width / 2]) {
      for (const z of [-bounds.depth / 2, bounds.depth / 2]) {
        // Corners on the camera side only rise to the cut height of the near walls.
        const near = x * direction.x + z * direction.z > 0;
        for (const y of [-0.24, near ? bounds.nearHeight : bounds.height]) {
          corners.push(new THREE.Vector3(x, y - target.y, z).applyMatrix4(basis.matrixWorldInverse));
        }
      }
    }
    let distance = 2, offsetX = 0, offsetY = 0;
    for (let pass = 0; pass < 4; pass++) {
      distance = 2;
      for (const corner of corners) {
        const frame = Math.max(Math.abs(corner.x - offsetX) / Math.max(horizontal, 0.05) * 1.04, Math.abs(corner.y - offsetY) / vertical * 1.06);
        distance = Math.max(distance, corner.z + 1 + frame);
      }
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const corner of corners) {
        const depth = distance - 1 - corner.z;
        minX = Math.min(minX, (corner.x - offsetX) / depth); maxX = Math.max(maxX, (corner.x - offsetX) / depth);
        minY = Math.min(minY, (corner.y - offsetY) / depth); maxY = Math.max(maxY, (corner.y - offsetY) / depth);
      }
      offsetX += (minX + maxX) / 2 * distance;
      offsetY += (minY + maxY) / 2 * distance;
    }
    const right = new THREE.Vector3().setFromMatrixColumn(basis.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(basis.matrixWorld, 1);
    const focus = target.clone().addScaledVector(right, offsetX).addScaledVector(up, offsetY);
    camera.position.copy(focus).addScaledVector(direction, distance);
    camera.far = Math.max(300, distance * 8);
    camera.updateProjectionMatrix();
    camera.lookAt(focus);
    const orbit = new OrbitControls(camera, gl.domElement);
    orbit.target.copy(focus);
    orbit.enableDamping = true;
    orbit.maxPolarAngle = Math.PI / 2.24;
    orbit.minDistance = 1.5;
    orbit.rotateSpeed = 0.7;
    // Zooming out stops while the home is still big enough to read and pick from.
    orbit.maxDistance = distance * 2;
    orbit.update();
    controls.current = orbit;

    // A tap that wobbles by a few pixels should select a piece without also turning the view,
    // so single-pointer moves reach the orbit controls only once they leave a small dead zone.
    // These capture listeners on the canvas run before the controls' own listeners.
    const element = gl.domElement;
    const pressed = new Map<number, { x: number; y: number }>();
    let dragging = false;
    const onDown = (event: PointerEvent) => {
      pressed.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pressed.size > 1) dragging = true;
    };
    const onMove = (event: PointerEvent) => {
      const start = pressed.get(event.pointerId);
      if (!start || dragging) return;
      const slop = event.pointerType === "mouse" ? TAP_SLOP.mouse : TAP_SLOP.touch;
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) < slop) event.stopImmediatePropagation();
      else dragging = true;
    };
    const onUp = (event: PointerEvent) => {
      pressed.delete(event.pointerId);
      if (pressed.size === 0) dragging = false;
    };
    element.addEventListener("pointerdown", onDown, true);
    element.addEventListener("pointermove", onMove, true);
    element.addEventListener("pointerup", onUp, true);
    element.addEventListener("pointercancel", onUp, true);
    return () => {
      element.removeEventListener("pointerdown", onDown, true);
      element.removeEventListener("pointermove", onMove, true);
      element.removeEventListener("pointerup", onUp, true);
      element.removeEventListener("pointercancel", onUp, true);
      controls.current = null;
      orbit.dispose();
    };
  }, [bounds, camera, overhead, gl, size.width, size.height, target]);
  useFrame(() => controls.current?.update(), -2);
  return null;
}

/** Soft image-based light so the tops and sides of furniture shade differently, as in a lit model. */
function SceneEnvironment() {
  const gl = useThree((state) => state.gl);
  const environment = React.useMemo(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const room = new RoomEnvironment();
    const texture = pmrem.fromScene(room, 0.04).texture;
    room.dispose();
    pmrem.dispose();
    return texture;
  }, [gl]);
  React.useEffect(() => () => environment.dispose(), [environment]);
  return <primitive object={environment} attach="environment" />;
}

let wallShadeTexture: THREE.Texture | null = null;
/** Vertical gradient (strong at the top edge) used for the shading where walls meet the floor. */
function wallShade() {
  if (wallShadeTexture || typeof document === "undefined") return wallShadeTexture;
  const canvas = document.createElement("canvas");
  canvas.width = 4;
  canvas.height = 64;
  const context = canvas.getContext("2d");
  if (!context) return null;
  const gradient = context.createLinearGradient(0, 0, 0, 64);
  gradient.addColorStop(0, "#fff");
  gradient.addColorStop(0.35, "#5a5a5a");
  gradient.addColorStop(1, "#000");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 4, 64);
  wallShadeTexture = new THREE.CanvasTexture(canvas);
  return wallShadeTexture;
}

const noRaycast = () => {};

/** A soft dark band on the floor along one side of a wall segment. */
function WallFloorShade({ w, t0, t1, side }: { w: Wall; t0: number; t1: number; side: 1 | -1 }) {
  const texture = wallShade();
  if (!texture || t1 - t0 < 5) return null;
  const d = wallDir(w);
  const width = 0.3;
  const mid = add(add(w.a, mul(d, (t0 + t1) / 2)), mul(perp(d), side * (w.thickness / 2)));
  return (
    <group position={[m(mid.x), 0.011, m(mid.y)]} rotation={[0, -Math.atan2(d.y, d.x), 0]}>
      <mesh position={[0, 0, side * width / 2]} rotation={[-Math.PI / 2, 0, side > 0 ? 0 : Math.PI]} raycast={noRaycast}>
        <planeGeometry args={[m(t1 - t0), width]} />
        <meshBasicMaterial color="#3a2f24" alphaMap={texture} transparent opacity={0.4} depthWrite={false} />
      </mesh>
    </group>
  );
}

/**
 * Glazed wall tiles on the bathroom side of a wall run, up to door-head
 * height (or the cut). UVs are in metres so the 30 cm grid stays true to size.
 */
function WallTiles({ w, t0, t1, side, top, texture }: { w: Wall; t0: number; t1: number; side: 1 | -1; top: number; texture: THREE.Texture | null }) {
  const length = m(t1 - t0), height = m(top);
  const geometry = React.useMemo(() => {
    const plane = new THREE.PlaneGeometry(length, height);
    const uv = plane.attributes.uv;
    const metres = surfaceRepeatMetres("wallTile");
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * length / metres, uv.getY(i) * height / metres);
    return plane;
  }, [length, height]);
  React.useEffect(() => () => geometry.dispose(), [geometry]);
  if (!texture || t1 - t0 < 5 || top < 20) return null;
  const d = wallDir(w);
  const mid = add(w.a, mul(d, (t0 + t1) / 2));
  return (
    <group position={[m(mid.x), height / 2, m(mid.y)]} rotation={[0, -Math.atan2(d.y, d.x), 0]}>
      <mesh geometry={geometry} position={[0, 0, side * m(w.thickness / 2 + 0.9)]} rotation={[0, side > 0 ? 0 : Math.PI, 0]} receiveShadow raycast={noRaycast}>
        <meshStandardMaterial map={texture} roughness={0.34} />
      </mesh>
    </group>
  );
}

/**
 * A rug that ties the coffee table to the nearest sofa: it runs under the
 * sofa's front legs and stays inside the room. It is decorative and never selectable.
 */
function seatingRug(doc: FloorDoc, table: PlanObject): Rect | null {
  const tb = objectBounds(table);
  const c = centre(tb);
  const room = roomAt(doc.rooms, c);
  if (!room || room.roomType !== "living") return null;
  const polygon = roomPolygon(room);
  const fits = (r: Rect) => [[r.x, r.y], [r.x + r.width, r.y], [r.x + r.width, r.y + r.height], [r.x, r.y + r.height]]
    .every(([x, y]) => pointInPolygon({ x, y }, polygon));
  const sofa = doc.objects
    .filter((o) => (o.furnitureType === "sofa" || o.furnitureType === "armchair") && roomAt(doc.rooms, centre(objectBounds(o)))?.id === room.id)
    .sort((a, b) => dist(centre(objectBounds(a)), c) - dist(centre(objectBounds(b)), c))[0];
  const candidates: Rect[] = [];
  if (sofa) {
    const sb = objectBounds(sofa);
    const sc = centre(sb);
    const tuck = 30;
    let x0 = Math.min(tb.x - 35, sb.x + 15), x1 = Math.max(tb.x + tb.width + 35, sb.x + sb.width - 15);
    let y0 = Math.min(tb.y - 35, sb.y + 15), y1 = Math.max(tb.y + tb.height + 35, sb.y + sb.height - 15);
    if (Math.abs(sc.y - c.y) >= Math.abs(sc.x - c.x)) {
      if (sc.y > c.y) { y0 = tb.y - 35; y1 = sb.y + tuck; } else { y0 = sb.y + sb.height - tuck; y1 = tb.y + tb.height + 35; }
    } else if (sc.x > c.x) { x0 = tb.x - 35; x1 = sb.x + tuck; } else { x0 = sb.x + sb.width - tuck; x1 = tb.x + tb.width + 35; }
    if (x1 > x0 && y1 > y0) candidates.push({ x: x0, y: y0, width: x1 - x0, height: y1 - y0 });
  }
  candidates.push({ x: tb.x - 40, y: tb.y - 35, width: tb.width + 80, height: tb.height + 70 });
  return candidates.find(fits) ?? null;
}

function Rug({ rect }: { rect: Rect }) {
  const border = Math.min(8, rect.width / 8, rect.height / 8);
  return (
    <group position={[m(rect.x + rect.width / 2), 0, m(rect.y + rect.height / 2)]}>
      <mesh position={[0, 0.011, 0]} receiveShadow raycast={noRaycast}>
        <boxGeometry args={[m(rect.width), 0.012, m(rect.height)]} />
        <meshStandardMaterial color="#6f675c" roughness={1} />
      </mesh>
      <mesh position={[0, 0.0175, 0]} receiveShadow raycast={noRaycast}>
        <boxGeometry args={[m(rect.width - border * 2), 0.002, m(rect.height - border * 2)]} />
        <meshStandardMaterial color="#a39886" roughness={1} />
      </mesh>
    </group>
  );
}

function ExteriorCut({ mid, outward, children }: {
  mid: Pt;
  outward: Pt | null;
  children: [React.ReactNode, React.ReactNode];
}) {
  const low = React.useRef<THREE.Group>(null);
  const high = React.useRef<THREE.Group>(null);
  useFrame(({ camera }) => {
    if (!outward || !low.current || !high.current) return;
    const facing = (camera.position.x - m(mid.x)) * outward.x + (camera.position.z - m(mid.y)) * outward.y;
    low.current.visible = facing > 0.1;
    high.current.visible = !low.current.visible;
  }, -1);
  return <><group ref={low} visible={false}>{children[0]}</group><group ref={high}>{children[1]}</group></>;
}

/** A box spanning wall distance [t0, t1] and height [y0, y1]. */
function WallPiece({ w, t0, t1, y0, y1, colour = WALL_COLOUR, opacity = 1 }: { w: Wall; t0: number; t1: number; y0: number; y1: number; colour?: string; opacity?: number }) {
  if (t1 - t0 < 0.5 || y1 - y0 < 0.5) return null;
  const d = wallDir(w);
  const mid = add(w.a, mul(d, (t0 + t1) / 2));
  const angle = -Math.atan2(d.y, d.x);
  return (
    <mesh position={[m(mid.x), m((y0 + y1) / 2), m(mid.y)]} rotation={[0, angle, 0]} castShadow receiveShadow>
      <boxGeometry args={[m(t1 - t0), m(y1 - y0), m(w.thickness)]} />
      <meshStandardMaterial color={colour} transparent={opacity < 1} opacity={opacity} depthWrite={opacity === 1} />
    </mesh>
  );
}

function RoomFloor({ pts, texture }: { pts: Pt[]; texture: THREE.Texture | null }) {
  const geometry = React.useMemo(() => {
    const shape = new THREE.Shape(pts.map((p) => new THREE.Vector2(m(p.x), -m(p.y))));
    return new THREE.ExtrudeGeometry(shape, { depth: 0.22, bevelEnabled: false });
  }, [pts]);
  React.useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh geometry={geometry} rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.215, 0]} receiveShadow>
      <meshStandardMaterial attach="material-0" map={texture} color={texture ? "#ffffff" : "#dec9a8"} roughness={0.78} />
      <meshStandardMaterial attach="material-1" color="#978c7e" roughness={0.9} />
    </mesh>
  );
}

function RoomLabels({ anchors, labels }: {
  anchors: THREE.Vector3[];
  labels: React.RefObject<(HTMLDivElement | null)[]>;
}) {
  const projected = React.useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera, size }) => {
    for (const [index, anchor] of anchors.entries()) {
      const label = labels.current[index];
      if (!label) continue;
      projected.copy(anchor).project(camera);
      const visible = Math.abs(projected.x) < 0.94 && Math.abs(projected.y) < 0.8 && Math.abs(projected.z) < 1;
      label.style.visibility = visible ? "visible" : "hidden";
      const x = (projected.x + 1) * size.width / 2;
      const y = (1 - projected.y) * size.height / 2;
      label.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%)`;
    }
  });
  return null;
}

export function Viewer3D({ doc, wallHeight, pins, onOpenAsset, onEditObject, onSelectionChange, touch = false }: {
  doc: FloorDoc;
  wallHeight: number;
  pins: Record<string, Pin>;
  onOpenAsset?: (assetId: string) => void;
  onEditObject?: (objectId: string) => void;
  /** Lets the page tuck its own hint away while a piece is selected on a phone. */
  onSelectionChange?: (selected: boolean) => void;
  /** The primary input is a finger: hints talk about pinching rather than scrolling. */
  touch?: boolean;
}) {
  const [showLabels, setShowLabels] = React.useState(false);
  const labels = React.useRef<(HTMLDivElement | null)[]>([]);
  const [cut, setCut] = React.useState<"full" | "cutaway">("cutaway");
  const [angle, setAngle] = React.useState<"angled" | "overhead">("angled");
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const selected = doc.objects.find((object) => object.id === selectedId);
  const hasSelection = !!selected;
  React.useEffect(() => onSelectionChange?.(hasSelection), [hasSelection, onSelectionChange]);
  const [hover, setHover] = React.useState<string | null>(null);
  const [surfaces, setSurfaces] = React.useState<Partial<Record<Surface, THREE.Texture | null>>>({});
  React.useEffect(() => {
    const made = { wood: floorTexture("wood"), tile: floorTexture("tile"), bath: floorTexture("bath"), wallTile: floorTexture("wallTile") };
    setSurfaces(made);
    return () => Object.values(made).forEach((texture) => texture?.dispose());
  }, []);
  const roomPolygons = React.useMemo(() => doc.rooms.map(roomPolygon), [doc.rooms]);
  const roomAnchors = React.useMemo(() => roomPolygons.map((polygon) => {
    const centre = polygonCentroid(polygon);
    return new THREE.Vector3(m(centre.x), 1.2, m(centre.y));
  }), [roomPolygons]);

  const walls = React.useMemo(
    () => (doc.geometry.walls.length ? doc.geometry.walls : wallsFromPolygons(doc.rooms.map((r) => roomPolygon(r)), newId)),
    [doc.geometry.walls, doc.rooms],
  );
  const openings = doc.geometry.walls.length ? doc.geometry.openings : [];

  const floorBounds = docBounds(doc);
  const points = walls.flatMap((wall) => [wall.a, wall.b]);
  if (floorBounds) points.push(
    { x: floorBounds.x, y: floorBounds.y },
    { x: floorBounds.x + floorBounds.width, y: floorBounds.y + floorBounds.height },
  );
  const b = boundsOf(points.map((p) => ({ x: p.x, y: p.y, width: 0, height: 0 }))) ?? { x: 0, y: 0, width: 800, height: 600 };
  const cx = m(b.x + b.width / 2), cz = m(b.y + b.height / 2);
  const span = Math.max(m(b.width), m(b.height), 4);
  const target = React.useMemo(() => new THREE.Vector3(cx, 0.85, cz), [cx, cz]);
  // Framing assumes the dollhouse cut, so switching wall modes never moves the camera.
  const bounds = React.useMemo(() => ({
    width: m(b.width) + 0.3,
    depth: m(b.height) + 0.3,
    height: m(wallHeight),
    nearHeight: m(Math.min(wallHeight, CUT.near)),
  }), [b.width, b.height, wallHeight]);

  function insideSides(wall: Wall) {
    const mid = lerp(wall.a, wall.b, 0.5);
    const normal = perp(wallDir(wall));
    const sample = wall.thickness / 2 + 3;
    return ([1, -1] as const).filter((side) => roomPolygons.some((polygon) => pointInPolygon(add(mid, mul(normal, side * sample)), polygon)));
  }
  function wallOutward(wall: Wall) {
    const sides = insideSides(wall);
    return sides.length === 1 ? mul(perp(wallDir(wall)), -sides[0]) : null;
  }
  const bathrooms = roomPolygons.filter((_, index) => doc.rooms[index].roomType === "bathroom");
  /** Stretches of wall run [t0, t1] (cm along the wall) that face into a bathroom on each side. */
  function bathroomRuns(wall: Wall, t0: number, t1: number) {
    if (!bathrooms.length) return [];
    const dir = wallDir(wall), normal = perp(dir);
    const sample = wall.thickness / 2 + 3, step = 5;
    const runs: { side: 1 | -1; t0: number; t1: number }[] = [];
    for (const side of [1, -1] as const) {
      let start: number | null = null;
      for (let t = t0; t <= t1 + 0.001; t += step) {
        const at = Math.min(t, t1);
        const inside = bathrooms.some((polygon) => pointInPolygon(add(add(wall.a, mul(dir, at)), mul(normal, side * sample)), polygon));
        if (inside && start === null) start = Math.max(t0, at - step / 2);
        if ((!inside || at >= t1) && start !== null) {
          runs.push({ side, t0: start, t1: inside ? t1 : at - step / 2 });
          start = null;
        }
      }
    }
    return runs;
  }
  const dollhouse = cut === "cutaway" && angle === "angled";
  /** Kitchen fittings derived from the plan: worktop inserts, which fixtures they draw, and where wall cabinets hang. */
  const fittings = new Map<string, { inserts?: ReturnType<typeof counterInserts>; mounted?: boolean; uppers?: WallMount | null }>();
  for (const object of doc.objects) {
    if (object.furnitureType === "counter") {
      const wall = counterBackWall(walls, openings, object);
      const outward = wall && wallOutward(wall);
      const mid = wall && lerp(wall.a, wall.b, 0.5);
      const uppers: WallMount | null = !wall || angle === "overhead" ? null
        : cut === "full" ? "always"
        : outward && mid ? { mid: { x: m(mid.x), z: m(mid.y) }, outward: { x: outward.x, z: outward.y } } : null;
      fittings.set(object.id, { inserts: counterInserts(doc, object), uppers });
    } else if (object.furnitureType === "sink" || object.furnitureType === "hob") {
      fittings.set(object.id, { mounted: counterUnder(doc, object) !== null });
    }
  }
  const [viewKey, setViewKey] = React.useState(0);
  const lightTarget = React.useMemo(() => {
    const object = new THREE.Object3D();
    object.position.set(cx, 0, cz);
    return object;
  }, [cx, cz]);
  const rugs = doc.objects.filter((object) => object.furnitureType === "coffee_table")
    .map((table) => ({ id: table.id, rect: seatingRug(doc, table) }))
    .filter((rug): rug is { id: string; rect: Rect } => rug.rect !== null);

  /** One wall at cut height H: solid runs, openings, frames, sills and door leaves. */
  function renderWall(w: Wall, H: number) {
    const solid = (t0: number, t1: number, y0: number, y1: number, key: string) => y1 - y0 < 0.5 ? null : <group key={key}>
      <WallPiece w={w} t0={t0} t1={t1} y0={y0} y1={y1 >= H ? H - CAP : y1} />
      {y1 >= H && <WallPiece w={{ ...w, thickness: w.thickness + 0.2 }} t0={t0} t1={t1} y0={H - CAP} y1={H} colour={CAP_COLOUR} />}
    </group>;
    const sides = insideSides(w);
    return <group>
      {wallSegments(w, openings).map(([t0, t1], i) => (
        <group key={i}>
          {solid(t0, t1, 0, H, "s")}
          {bathroomRuns(w, t0, t1).map((run) => <WallTiles key={`t${run.side}${run.t0}`} w={w} t0={run.t0} t1={run.t1} side={run.side} top={Math.min(H - CAP, 210)} texture={surfaces.wallTile ?? null} />)}
          <WallPiece w={{ ...w, thickness: w.thickness + 1.6 }} t0={t0} t1={t1} y0={0} y1={Math.min(9, H - CAP)} colour={SKIRTING_COLOUR} />
          {sides.map((side) => <WallFloorShade key={side} w={w} t0={t0} t1={t1} side={side} />)}
        </group>
      ))}
      {openings.filter((o) => o.wallId === w.id).map((o) => {
        const t0 = o.offset - o.width / 2, t1 = o.offset + o.width / 2;
        if (o.kind === "window") {
          // A wall cut below the sill shows no window at all.
          if (H <= o.sill + 6) return <group key={o.id}>{solid(t0, t1, 0, H, "low")}</group>;
          const bottom = o.sill;
          const top = Math.min(o.sill + o.height, H);
          const middle = (t0 + t1) / 2;
          // Frame and glass sit in the middle of the wall so the reveal shows the wall's thickness.
          const frame = { ...w, thickness: Math.max(5, w.thickness * 0.45) };
          const rail = Math.min(4, (top - bottom) / 3, (t1 - t0) / 5);
          return (
            <group key={o.id}>
              {solid(t0, t1, 0, bottom, "below")}
              {solid(t0, t1, o.sill + o.height, H, "above")}
              <WallPiece w={{ ...w, thickness: w.thickness + 5 }} t0={t0 - 4} t1={t1 + 4} y0={bottom - 3} y1={bottom} colour="#f8f5ef" />
              <WallPiece w={{ ...w, thickness: 1.5 }} t0={t0} t1={t1} y0={bottom} y1={top} colour="#b7ccd2" opacity={0.3} />
              <WallPiece w={frame} t0={t0} t1={t1} y0={bottom} y1={bottom + rail} colour={FRAME_COLOUR} />
              {top === o.sill + o.height && <WallPiece w={frame} t0={t0} t1={t1} y0={top - rail} y1={top} colour={FRAME_COLOUR} />}
              <WallPiece w={frame} t0={t0} t1={t0 + rail} y0={bottom} y1={top} colour={FRAME_COLOUR} />
              <WallPiece w={frame} t0={t1 - rail} t1={t1} y0={bottom} y1={top} colour={FRAME_COLOUR} />
              <WallPiece w={frame} t0={middle - rail / 2} t1={middle + rail / 2} y0={bottom} y1={top} colour={FRAME_COLOUR} />
            </group>
          );
        }
        const head = Math.min(o.height, H);
        const jamb = { ...w, thickness: w.thickness + 2.4 };
        const sym = o.kind === "door" ? doorSymbol(w, o) : null;
        const leafHeight = Math.max(0, head - (head < o.height ? 0 : 1));
        const slab = (a: Pt, c: Pt, depth: number, key: string) => {
          const mid = lerp(a, c, 0.5);
          return (
            <group key={key} position={[m(mid.x), 0, m(mid.y)]} rotation={[0, -Math.atan2(c.y - a.y, c.x - a.x), 0]}>
              <mesh position={[0, m(leafHeight / 2), 0]} castShadow receiveShadow>
                <boxGeometry args={[m(dist(a, c)), m(leafHeight), depth]} />
                <meshStandardMaterial color={DOOR_COLOUR} roughness={0.6} />
              </mesh>
              {head < o.height && <mesh position={[0, m(leafHeight) + 0.004, 0]}>
                <boxGeometry args={[m(dist(a, c)), 0.008, depth + 0.002]} />
                <meshStandardMaterial color={CAP_COLOUR} />
              </mesh>}
            </group>
          );
        };
        return (
          <group key={o.id}>
            {solid(t0, t1, o.height, H, "head")}
            {/* Slim architraves keep the opening visually tied to its wall. */}
            <WallPiece w={jamb} t0={t0 - 4} t1={t0} y0={0} y1={head} colour="#e6e0d6" />
            <WallPiece w={jamb} t0={t1} t1={t1 + 4} y0={0} y1={head} colour="#e6e0d6" />
            {H > o.height + CAP && <WallPiece w={jamb} t0={t0 - 4} t1={t1 + 4} y0={o.height} y1={o.height + 4} colour="#e6e0d6" />}
            {sym && leafHeight > 4 && <>
              {sym.leaves.map((leaf, i) => slab(leaf.hinge, leaf.tip, 0.04, `l${i}`))}
              {sym.panels.filter((panel) => !panel.hidden).map((panel, i) => slab(lerp(panel.pts[0], panel.pts[3], 0.5), lerp(panel.pts[1], panel.pts[2], 0.5), Math.max(0.02, m(dist(panel.pts[0], panel.pts[3]))), `p${i}`))}
            </>}
          </group>
        );
      })}
    </group>;
  }

  return (
    <div className="relative size-full bg-[var(--plan-bg)]">
      <Canvas
        key={`${viewKey}-${angle}`}
        shadows
        dpr={[1, 1.75]}
        camera={{ fov: 32, near: 0.05, far: 300 }}
        scene={{ environmentIntensity: 0.32 }}
        gl={{ toneMapping: THREE.NeutralToneMapping, toneMappingExposure: 0.97 }}
        onPointerMissed={() => setSelectedId(null)}
        onCreated={({ gl }) => { gl.shadowMap.type = THREE.PCFShadowMap; gl.localClippingEnabled = true; }}
        aria-label="3D view of the drawing"
      >
        <color attach="background" args={["#e3e0d9"]} />
        <SceneEnvironment />
        <hemisphereLight args={["#fffaf1", "#b3a590", 0.42]} />
        <primitive object={lightTarget} />
        {/* Key light from the upper left of the default view: lit tops, a lit side and a shaded side on every piece. */}
        <directionalLight target={lightTarget} position={[cx - 8, 9.5, cz + 4.5]} intensity={2.9} color="#fff2df" castShadow shadow-mapSize={[2048, 2048]} shadow-camera-left={-span} shadow-camera-right={span} shadow-camera-top={span} shadow-camera-bottom={-span} shadow-camera-far={100} shadow-normalBias={0.02} shadow-radius={6} shadow-bias={-0.0002} />
        <directionalLight target={lightTarget} position={[cx + 9, 6, cz + 2]} intensity={0.8} color="#eef1f4" />
        <Controls target={target} overhead={angle === "overhead"} bounds={bounds} />
        {showLabels && <RoomLabels anchors={roomAnchors} labels={labels} />}

        {/* The ground only carries the home's shadow, so it always matches the background. */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[cx, -0.235, cz]} receiveShadow raycast={noRaycast}>
          <planeGeometry args={[span * 4, span * 4]} />
          <shadowMaterial opacity={0.13} color="#3a3128" />
        </mesh>

        {doc.rooms.map((room, index) => (
          <RoomFloor key={room.id} pts={roomPolygons[index]} texture={(room.roomType === "bathroom" ? surfaces.bath : ["kitchen", "balcony", "utility"].includes(room.roomType) ? surfaces.tile : surfaces.wood) ?? null} />
        ))}

        {walls.map((w) => {
          if (cut === "full") return <group key={w.id}>{renderWall(w, wallHeight)}</group>;
          if (angle === "overhead") return <group key={w.id}>{renderWall(w, Math.min(wallHeight, CUT.overhead))}</group>;
          const outward = wallOutward(w);
          return outward
            ? <ExteriorCut key={w.id} mid={lerp(w.a, w.b, 0.5)} outward={outward}>{renderWall(w, Math.min(wallHeight, CUT.near))}{renderWall(w, wallHeight)}</ExteriorCut>
            : <group key={w.id}>{renderWall(w, Math.min(wallHeight, CUT.interior))}</group>;
        })}

        {rugs.map((rug) => <Rug key={rug.id} rect={rug.rect} />)}

        {doc.objects.filter((o) => o.kind === "furniture" || o.kind === "fixture").map((o) => <group key={o.id} onClick={(event) => { event.stopPropagation(); setSelectedId(o.id); }}>
          <Furniture3D object={o} {...fittings.get(o.id)} section={dollhouse ? m(CUT.interior) : null} />
          {selectedId === o.id && <SelectionFootprint object={o} />}
        </group>)}

        {doc.objects.filter((o) => o.kind === "asset" && o.assetId && pins[o.assetId]).map((o) => {
          const pin = pins[o.assetId!];
          const c = centre(objectBounds(o));
          const colour = pin.tone === "danger" ? PLAN.danger : pin.tone === "warning" ? PLAN.warning : PLAN.accent;
          const top = 1.3;
          return (
            <group
              key={o.id}
              position={[m(c.x), 0, m(c.y)]}
              onPointerOver={(e) => { e.stopPropagation(); setHover(`${pin.name} · warranty marker`); document.body.style.cursor = "pointer"; }}
              onPointerOut={() => { setHover(null); document.body.style.cursor = ""; }}
              onClick={(e) => { e.stopPropagation(); onOpenAsset?.(o.assetId!); }}
            >
              <mesh position={[0, top / 2, 0]}><cylinderGeometry args={[0.02, 0.02, top, 8]} /><meshStandardMaterial color={colour} /></mesh>
              <mesh position={[0, top, 0]} castShadow><sphereGeometry args={[0.14, 24, 16]} /><meshStandardMaterial color={colour} /></mesh>
            </group>
          );
        })}
      </Canvas>
      {showLabels && doc.rooms.map((room, index) => (
        <div
          key={room.id}
          ref={(element) => { labels.current[index] = element; }}
          className="pointer-events-none invisible absolute left-0 top-0 max-w-40 rounded-md border border-line bg-surface/95 px-2 py-1 text-center text-xs shadow-sm"
        >
          <p className="font-semibold">{room.name}</p>
          <p className="text-fg-muted">{(polygonArea(roomPolygons[index]) / 10000).toFixed(1)} m²</p>
        </div>
      ))}
      <div className="pointer-events-none absolute bottom-20 left-3 hidden rounded-md sm:block border border-line bg-surface/95 px-3 py-2 text-xs text-fg-muted shadow-sm">
        {hover ? <span className="font-medium text-fg">{hover}</span> : `Select furniture for sizes · drag to orbit · ${touch ? "pinch" : "scroll"} to zoom`}
      </div>
      {/* Phones: one row. The walls toggle and Reset view stay visible; angle and labels sit in View options. */}
      <div className="absolute right-3 top-3 flex flex-nowrap items-center gap-1.5 sm:hidden" aria-label="3D view controls">
        <Segmented size="sm" className="shrink-0" label="Walls" value={cut} onChange={setCut} options={[{ value: "full", label: "Full walls" }, { value: "cutaway", label: "Dollhouse" }]} />
        <button type="button" onClick={() => setViewKey((k) => k + 1)} className="h-8 shrink-0 whitespace-nowrap rounded-md border border-line bg-surface px-2.5 text-xs font-medium text-fg-muted shadow-xs hover:text-fg">Reset view</button>
        <Menu>
          <MenuTrigger asChild>
            <button type="button" className="flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-line bg-surface pl-2.5 pr-2 text-xs font-medium text-fg-muted shadow-xs hover:text-fg data-[state=open]:text-fg">View options <ChevronDown className="size-3.5" aria-hidden /></button>
          </MenuTrigger>
          <MenuContent className="min-w-44">
            <MenuLabel>Viewing angle</MenuLabel>
            <MenuRadioGroup value={angle} onValueChange={(value) => setAngle(value as "angled" | "overhead")}>
              <MenuRadioItem value="angled">Angled</MenuRadioItem>
              <MenuRadioItem value="overhead">From above</MenuRadioItem>
            </MenuRadioGroup>
            <MenuSeparator />
            <MenuCheckboxItem checked={showLabels} onCheckedChange={(checked) => setShowLabels(checked === true)}>Room labels</MenuCheckboxItem>
          </MenuContent>
        </Menu>
      </div>
      <div className="absolute left-3 right-3 top-3 hidden flex-wrap items-center justify-end gap-2 sm:flex">
        <button type="button" aria-pressed={showLabels} onClick={() => setShowLabels((value) => !value)} className="h-8 rounded-md border border-line bg-surface px-2.5 text-xs font-medium text-fg-muted shadow-xs aria-pressed:bg-accent-soft aria-pressed:text-accent-soft-fg">Room labels</button>
        <Segmented size="sm" label="Viewing angle" value={angle} onChange={setAngle} options={[{ value: "angled", label: "Angled" }, { value: "overhead", label: "From above" }]} />
        <button type="button" onClick={() => setViewKey((k) => k + 1)} className="h-8 rounded-md border border-line bg-surface px-2.5 text-xs font-medium text-fg-muted shadow-xs hover:text-fg">Reset view</button>
        <Segmented size="sm" label="Walls" value={cut} onChange={setCut} options={[{ value: "full", label: "Full walls" }, { value: "cutaway", label: "Dollhouse" }]} />
      </div>
      {selected && <PhoneSelectionBar key={selected.id} object={selected} onEdit={onEditObject} onClose={() => setSelectedId(null)} />}
      {selected && <div className="absolute bottom-20 right-3 hidden max-w-sm flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface/95 p-3 shadow-sm sm:flex" role="status">
        <div><p className="text-sm font-semibold">{selected.label || "Furniture"}</p><p className="text-sm text-fg-muted">{Math.round(selected.width)} × {Math.round(selected.height)} cm footprint</p><p className="text-xs text-fg-subtle">Furniture height is illustrative.</p></div>
        {onEditObject && <button type="button" className="rounded-md bg-accent px-3 py-2 text-sm font-medium text-white" onClick={() => onEditObject(selected.id)}>Move or resize</button>}
        <button type="button" className="px-2 py-2 text-sm text-fg-muted" onClick={() => setSelectedId(null)} aria-label="Close furniture details">Close</button>
      </div>}
    </div>
  );
}

/**
 * Phones: a one-line bar at the foot of the view with the piece's name and size, so the
 * model above stays visible and tappable. "Piece details" opens the note and the edit action.
 */
function PhoneSelectionBar({ object, onEdit, onClose }: { object: PlanObject; onEdit?: (objectId: string) => void; onClose: () => void }) {
  const [open, setOpen] = React.useState(false);
  return <div className="absolute bottom-3 left-3 right-3 rounded-lg border border-line bg-surface/95 shadow-sm sm:hidden" role="status">
    {open && <div id="selected-piece-more" className="flex items-center justify-between gap-3 border-b border-line px-3 py-2">
      <p className="text-xs text-fg-subtle">Furniture height is illustrative.</p>
      {onEdit && <button type="button" className="shrink-0 rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-white" onClick={() => onEdit(object.id)}>Move or resize</button>}
    </div>}
    <div className="flex items-center gap-1 py-1 pl-3 pr-1">
      <p className="min-w-0 flex-1 truncate text-sm"><span className="font-semibold">{object.label || "Furniture"}</span><span className="text-fg-muted"> · {Math.round(object.width)} × {Math.round(object.height)} cm</span></p>
      <button type="button" aria-expanded={open} aria-controls="selected-piece-more" onClick={() => setOpen((value) => !value)} className="flex h-9 shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2 text-sm text-fg-muted hover:bg-surface-muted">Piece details{open ? <ChevronDown className="size-4" aria-hidden /> : <ChevronUp className="size-4" aria-hidden />}</button>
      <button type="button" aria-label="Close furniture details" onClick={onClose} className="flex size-9 items-center justify-center rounded-md text-fg-muted hover:bg-surface-muted"><X className="size-4" aria-hidden /></button>
    </div>
  </div>;
}

/** A floor-level outline uses the same centre and rotation as the actual object. */
function SelectionFootprint({ object }: { object: PlanObject }) {
  const w = m(object.width), d = m(object.height);
  return <group position={[m(object.x + object.width / 2), 0.02, m(object.y + object.height / 2)]} rotation={[0, -object.rotation * Math.PI / 180, 0]}>
    {[-1, 1].map((side) => <group key={side}>
      <mesh position={[0, 0, side * d / 2]}><boxGeometry args={[w + 0.04, 0.02, 0.025]} /><meshBasicMaterial color={PLAN.accent} /></mesh>
      <mesh position={[side * w / 2, 0, 0]}><boxGeometry args={[0.025, 0.02, d + 0.04]} /><meshBasicMaterial color={PLAN.accent} /></mesh>
    </group>)}
  </group>;
}
