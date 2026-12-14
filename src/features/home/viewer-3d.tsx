"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as React from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { Segmented } from "@/components/ui/segmented";
import { add, dist, doorSymbol, lerp, mul, perp, pointInPolygon, polygonArea, polygonCentroid, wallDir, wallSegments, wallsFromPolygons, type Pt, type Wall } from "./cad";
import { boundsOf, centre, newId, docBounds, objectBounds, roomAt, roomPolygon, type FloorDoc, type PlanObject } from "./model";
import { Furniture3D } from "./furniture-3d";
import { PLAN } from "./palette";
import { floorTexture } from "./dollhouse-surfaces";

/**
 * Live 3D view generated from the same drawing as the 2D plan — walls,
 * door/window openings, room floors, furniture and appliance pins. There is
 * no separate 3D model to maintain; edits appear here immediately.
 */
type Pin = { name: string; tone: "neutral" | "warning" | "danger" };

const m = (cm: number) => cm / 100;
const WALL_COLOUR = "#ece9e2";

type SceneBounds = { width: number; depth: number; height: number };

function Controls({ target, direction, bounds }: {
  target: THREE.Vector3;
  direction: THREE.Vector3;
  bounds: SceneBounds;
}) {
  const { camera, gl, size } = useThree();
  const controls = React.useRef<OrbitControls | null>(null);
  React.useLayoutEffect(() => {
    if (!(camera instanceof THREE.PerspectiveCamera)) return;
    const basis = new THREE.PerspectiveCamera();
    basis.position.copy(direction);
    basis.lookAt(0, 0, 0);
    basis.updateMatrixWorld();
    const vertical = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const horizontal = vertical * size.width / Math.max(size.height, 1);
    let distance = 2;
    for (const x of [-bounds.width / 2, bounds.width / 2]) {
      for (const z of [-bounds.depth / 2, bounds.depth / 2]) {
        for (const y of [-0.24, bounds.height]) {
          const corner = new THREE.Vector3(x, y - target.y, z).applyMatrix4(basis.matrixWorldInverse);
          const frame = Math.max(Math.abs(corner.x) / Math.max(horizontal, 0.05), Math.abs(corner.y) / vertical);
          distance = Math.max(distance, corner.z + 1 + frame * 1.19);
        }
      }
    }
    camera.position.copy(target).addScaledVector(direction, distance);
    camera.far = Math.max(300, distance * 8);
    camera.updateProjectionMatrix();
    camera.lookAt(target);
    const orbit = new OrbitControls(camera, gl.domElement);
    orbit.target.copy(target);
    orbit.enableDamping = true;
    orbit.maxPolarAngle = Math.PI / 2.24;
    orbit.minDistance = 1.5;
    orbit.maxDistance = Math.max(80, distance * 5);
    orbit.update();
    controls.current = orbit;
    return () => {
      controls.current = null;
      orbit.dispose();
    };
  }, [bounds, camera, direction, gl, size.width, size.height, target]);
  useFrame(() => controls.current?.update(), -2);
  return null;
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
      <meshStandardMaterial attach="material-0" map={texture} color={texture ? "#ffffff" : "#dec9a8"} roughness={0.9} />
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

export function Viewer3D({ doc, wallHeight, pins, onOpenAsset, onEditObject }: { doc: FloorDoc; wallHeight: number; pins: Record<string, Pin>; onOpenAsset?: (assetId: string) => void; onEditObject?: (objectId: string) => void }) {
  const [showLabels, setShowLabels] = React.useState(false);
  const labels = React.useRef<(HTMLDivElement | null)[]>([]);
  const [cut, setCut] = React.useState<"full" | "cutaway">("cutaway");
  const [angle, setAngle] = React.useState<"angled" | "overhead">("angled");
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const selected = doc.objects.find((object) => object.id === selectedId);
  const [hover, setHover] = React.useState<string | null>(null);
  const [surfaces, setSurfaces] = React.useState<{ wood: THREE.Texture | null; tile: THREE.Texture | null }>({ wood: null, tile: null });
  React.useEffect(() => {
    const wood = floorTexture(false);
    const tile = floorTexture(true);
    setSurfaces({ wood, tile });
    return () => { wood?.dispose(); tile?.dispose(); };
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
  const direction = React.useMemo(() => angle === "overhead"
    ? new THREE.Vector3(0, 1, 0.001).normalize()
    : new THREE.Vector3(0.47, 0.83, 0.75).normalize(), [angle]);
  const bounds = React.useMemo(() => ({ width: m(b.width) + 0.4, depth: m(b.height) + 0.4, height: m(wallHeight) }), [b.width, b.height, wallHeight]);

  function wallOutward(wall: Wall) {
    const mid = lerp(wall.a, wall.b, 0.5);
    const normal = perp(wallDir(wall));
    const sample = wall.thickness / 2 + 3;
    const inside = (side: number) => roomPolygons.some((polygon) => pointInPolygon(add(mid, mul(normal, side * sample)), polygon));
    const positive = inside(1), negative = inside(-1);
    return positive === negative ? null : mul(normal, positive ? -1 : 1);
  }
  const [viewKey, setViewKey] = React.useState(0);
  const lightTarget = React.useMemo(() => {
    const object = new THREE.Object3D();
    object.position.set(cx, 0, cz);
    return object;
  }, [cx, cz]);

  return (
    <div className="relative size-full bg-[var(--plan-bg)]">
      <Canvas key={`${viewKey}-${angle}`} shadows dpr={[1, 1.5]} camera={{ fov: 39, near: 0.05, far: 300 }} onPointerMissed={() => setSelectedId(null)} onCreated={({ gl }) => { gl.shadowMap.type = THREE.PCFShadowMap; }} aria-label="3D view of the drawing">
        <color attach="background" args={["#dedbd3"]} />
        <hemisphereLight args={["#fff8ee", "#877e73", 0.85]} />
        <primitive object={lightTarget} />
        <directionalLight target={lightTarget} position={[cx - 7, 13, cz + 7]} intensity={2.6} castShadow shadow-mapSize={[2048, 2048]} shadow-camera-left={-span} shadow-camera-right={span} shadow-camera-top={span} shadow-camera-bottom={-span} shadow-camera-far={100} shadow-normalBias={0.014} shadow-radius={3} shadow-bias={-0.0001} />
        <Controls target={target} direction={direction} bounds={bounds} />
        {showLabels && <RoomLabels anchors={roomAnchors} labels={labels} />}

        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[cx, -0.235, cz]} receiveShadow>
          <planeGeometry args={[span * 4, span * 4]} />
          <meshStandardMaterial color="#dedbd3" />
        </mesh>

        {doc.rooms.map((room, index) => (
          <RoomFloor key={room.id} pts={roomPolygons[index]} texture={["bathroom", "kitchen", "balcony", "utility"].includes(room.roomType) ? surfaces.tile : surfaces.wood} />
        ))}

        {walls.map((w) => {
          const renderWall = (H: number) => <group>
            {wallSegments(w, openings).map(([t0, t1], i) => (
              <group key={i}>
                <WallPiece w={w} t0={t0} t1={t1} y0={0} y1={H - 2} />
                <WallPiece w={w} t0={t0} t1={t1} y0={H - 2} y1={H} colour="#585752" />
                <WallPiece w={{ ...w, thickness: w.thickness + 1.5 }} t0={t0} t1={t1} y0={0} y1={8} colour="#d4cbbd" />
              </group>
            ))}
            {openings.filter((o) => o.wallId === w.id).map((o) => {
              const t0 = o.offset - o.width / 2, t1 = o.offset + o.width / 2;
              if (o.kind === "window") {
                const bottom = Math.min(o.sill, H);
                const top = Math.min(o.sill + o.height, H);
                const middle = (t0 + t1) / 2;
                const frame = { ...w, thickness: Math.max(5, w.thickness * 0.5) };
                const rail = Math.min(4, (top - bottom) / 3, (t1 - t0) / 5);
                return (
                  <group key={o.id}>
                    <WallPiece w={w} t0={t0} t1={t1} y0={0} y1={Math.min(o.sill, H)} />
                    <WallPiece w={w} t0={t0} t1={t1} y0={Math.min(o.sill + o.height, H)} y1={H} />
                    <WallPiece w={{ ...w, thickness: 2 }} t0={t0} t1={t1} y0={Math.min(o.sill, H)} y1={Math.min(o.sill + o.height, H)} colour="#bccbd0" opacity={0.22} />
                    <WallPiece w={frame} t0={t0} t1={t1} y0={bottom} y1={bottom + rail} colour="#777a75" />
                    <WallPiece w={frame} t0={t0} t1={t1} y0={top - rail} y1={top} colour="#777a75" />
                    <WallPiece w={frame} t0={t0} t1={t0 + rail} y0={bottom} y1={top} colour="#777a75" />
                    <WallPiece w={frame} t0={t1 - rail} t1={t1} y0={bottom} y1={top} colour="#777a75" />
                    <WallPiece w={frame} t0={middle - rail / 2} t1={middle + rail / 2} y0={bottom} y1={top} colour="#777a75" />
                  </group>
                );
              }
              return <WallPiece key={o.id} w={w} t0={t0} t1={t1} y0={Math.min(o.height, H)} y1={H} />;
            })}
          </group>;
          const outward = cut === "cutaway" && angle !== "overhead" ? wallOutward(w) : null;
          const height = cut === "full" ? wallHeight : Math.min(wallHeight, angle === "overhead" ? 70 : outward ? 235 : 155);
          return outward
            ? <ExteriorCut key={w.id} mid={lerp(w.a, w.b, 0.5)} outward={outward}>{renderWall(Math.min(wallHeight, 46))}{renderWall(height)}</ExteriorCut>
            : <group key={w.id}>{renderWall(height)}</group>;
        })}

        {/* Door leaves (open 90°) and sliding panels, from the same symbol as the plan */}
        {openings.filter((o) => o.kind === "door").map((o) => {
          const w = walls.find((x) => x.id === o.wallId);
          if (!w) return null;
          const sym = doorSymbol(w, o);
          const h = Math.min(o.height, cut === "full" ? wallHeight : Math.min(wallHeight, angle === "overhead" ? 70 : 190));
          const slab = (a: Pt, b: Pt, depth: number, key: string) => {
            const mid = lerp(a, b, 0.5);
            return (
              <mesh key={key} position={[m(mid.x), m(h / 2), m(mid.y)]} rotation={[0, -Math.atan2(b.y - a.y, b.x - a.x), 0]} castShadow>
                <boxGeometry args={[m(dist(a, b)), m(h), depth]} />
                <meshStandardMaterial color="#c9b79c" />
              </mesh>
            );
          };
          return (
            <group key={`door-${o.id}`}>
              {sym.leaves.map((lf, i) => slab(lf.hinge, lf.tip, 0.04, `l${i}`))}
              {sym.panels.filter((pn) => !pn.hidden).map((pn, i) => slab(lerp(pn.pts[0], pn.pts[3], 0.5), lerp(pn.pts[1], pn.pts[2], 0.5), Math.max(0.02, m(dist(pn.pts[0], pn.pts[3]))), `p${i}`))}
            </group>
          );
        })}

        {doc.objects.filter((object) => object.furnitureType === "coffee_table").map((table) => {
          const center = centre(objectBounds(table));
          const room = roomAt(doc.rooms, center);
          if (!room || room.roomType !== "living") return null;
          const polygon = roomPolygon(room);
          const halfWidth = Math.min(105, table.width / 2 + 45);
          const halfDepth = Math.min(85, table.height / 2 + 40);
          if (![-1, 1].every((x) => [-1, 1].every((y) => pointInPolygon({ x: center.x + x * halfWidth, y: center.y + y * halfDepth }, polygon)))) return null;
          return <mesh key={table.id} position={[m(center.x), 0.015, m(center.y)]} receiveShadow raycast={() => {}}>
            <boxGeometry args={[m(halfWidth * 2), 0.014, m(halfDepth * 2)]} />
            <meshStandardMaterial color="#8f8373" roughness={1} />
          </mesh>;
        })}

        {doc.objects.filter((o) => o.kind === "furniture" || o.kind === "fixture").map((o) => <group key={o.id} onClick={(event) => { event.stopPropagation(); setSelectedId(o.id); }}>
          <Furniture3D object={o} />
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
              onPointerOver={(e) => { e.stopPropagation(); setHover(pin.name); document.body.style.cursor = "pointer"; }}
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
        {hover ? <span className="font-medium text-fg">{hover}</span> : "Select furniture for sizes · drag to orbit · scroll to zoom"}
      </div>
      <div className="absolute left-3 right-3 top-3 flex flex-wrap items-center justify-end gap-2">
        <button type="button" aria-pressed={showLabels} onClick={() => setShowLabels((value) => !value)} className="h-8 rounded-md border border-line bg-surface px-2.5 text-xs font-medium text-fg-muted shadow-xs aria-pressed:bg-accent-soft aria-pressed:text-accent-soft-fg">Room labels</button>
        <Segmented size="sm" label="Viewing angle" value={angle} onChange={setAngle} options={[{ value: "angled", label: "Angled" }, { value: "overhead", label: "From above" }]} />
        <button type="button" onClick={() => setViewKey((k) => k + 1)} className="h-8 rounded-md border border-line bg-surface px-2.5 text-xs font-medium text-fg-muted shadow-xs hover:text-fg">Reset view</button>
        <Segmented size="sm" label="Walls" value={cut} onChange={setCut} options={[{ value: "full", label: "Full walls" }, { value: "cutaway", label: "Dollhouse" }]} />
      </div>
      {selected && <div className="absolute bottom-20 left-3 right-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface/95 p-3 shadow-sm sm:left-auto sm:max-w-sm" role="status">
        <div><p className="text-sm font-semibold">{selected.label || "Furniture"}</p><p className="text-sm text-fg-muted">{Math.round(selected.width)} × {Math.round(selected.height)} cm footprint</p><p className="text-xs text-fg-subtle">Furniture height is illustrative.</p></div>
        {onEditObject && <button type="button" className="rounded-md bg-accent px-3 py-2 text-sm font-medium text-white" onClick={() => onEditObject(selected.id)}>Move or resize</button>}
        <button type="button" className="px-2 py-2 text-sm text-fg-muted" onClick={() => setSelectedId(null)} aria-label="Close furniture details">Close</button>
      </div>}
    </div>
  );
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
