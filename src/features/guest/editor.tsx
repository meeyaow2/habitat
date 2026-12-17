"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import * as React from "react";
import { AppWindow, Copy, DoorOpen, Ellipsis, Eye, Hand, House, MousePointer2, PanelsTopLeft, Pencil, Plus, Redo2, RotateCcw, RotateCw, Ruler, ScanLine, SquareDashed, Trash2, Undo2 } from "lucide-react";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu";
import { Wordmark } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { useCoarsePointer } from "@/lib/client/use-coarse-pointer";
import { CadProperties } from "@/features/home/cad-panels";
import { polygonArea, rectPolygon, wallsFromPolygons } from "@/features/home/cad";
import type { CanvasHandle, DraftSettings, Layers, MarkerInfo, Selection, Tool } from "@/features/home/canvas";
import { AddPanel, CommitInput, LayersPanel, PanelSection } from "@/features/home/edit-panels";
import { historyReducer, initHistory } from "@/features/home/editor-store";
import { boundsOf, docBounds, furnitureSpec, moveRoom, moveWallBoundary, newId, placeAtCentre, roomPolygon, scaleFloorProportionally, type FloorDoc, type PlanObject, type RoomType } from "@/features/home/model";
import { PlanPreview } from "@/features/home/plan-preview";
import { duplicateArrangement, homeArrangements, saveArrangement, switchArrangement } from "./arrangements";
import { getTemplate } from "@/features/home/templates";
import { GuestApplianceDetails } from "./appliance-details";
import { addGuestAsset, createSampleGuestHome, GUEST_KEYS, isGuestHome, type GuestHome } from "./data";

const PlanCanvas = dynamic(() => import("@/features/home/canvas").then((m) => m.PlanCanvas), {
  ssr: false,
  loading: () => <div className="skeleton h-[620px] w-full" aria-label="Loading floor plan" />,
});

const Viewer3D = dynamic(() => import("@/features/home/viewer-3d").then((m) => m.Viewer3D), {
  ssr: false,
  loading: () => <div className="flex h-full items-center justify-center text-sm text-fg-muted">Opening your furnished home…</div>,
});

class Home3DBoundary extends React.Component<{ children: React.ReactNode; onBack: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (this.state.failed) return <div className="flex h-full flex-col items-center justify-center gap-4 px-6 text-center"><p>This browser couldn’t open the 3D view.</p><Button onClick={this.props.onBack}>Back to 2D plan</Button></div>;
    return this.props.children;
  }
}

const DEFAULT_LAYERS: Layers = { walls: true, openings: true, rooms: true, furniture: true, appliances: true, dimensions: false, labels: true, grid: true };
const SETTINGS: DraftSettings = { wallThickness: 10, snap: true, ortho: false, grid: true, layers: DEFAULT_LAYERS };
const TOOLS: { tool: Tool; label: string; icon: React.ReactNode }[] = [
  { tool: "select", label: "Select", icon: <MousePointer2 /> },
  { tool: "pan", label: "Pan", icon: <Hand /> },
  { tool: "wall", label: "Wall", icon: <PanelsTopLeft /> },
  { tool: "room", label: "Room", icon: <SquareDashed /> },
  { tool: "door", label: "Door", icon: <DoorOpen /> },
  { tool: "window", label: "Window", icon: <AppWindow /> },
];

export function GuestEditor({ initialHome, initialEdit = false, initialView = "plan" }: {
  initialHome: GuestHome;
  initialEdit?: boolean;
  initialView?: "plan" | "3d";
}) {
  const [home, setHome] = React.useState(initialHome);
  const [history, dispatch] = React.useReducer(historyReducer, initialHome.doc, initHistory);
  const [mode, setMode] = React.useState<"view" | "edit">(initialEdit && initialView === "plan" ? "edit" : "view");
  const [view, setView] = React.useState<"plan" | "3d" | "compare">(initialView);
  const [tool, setTool] = React.useState<Tool>("select");
  const [selection, setSelection] = React.useState<Selection>(null);
  const [drawerAsset, setDrawerAsset] = React.useState<string | null>(null);
  const [prompt, setPrompt] = React.useState("");
  const [hydrated, setHydrated] = React.useState(false);
  const [savedAt, setSavedAt] = React.useState("Saved in this browser.");
  const [resetOpen, setResetOpen] = React.useState(false);
  const [canvasHeight, setCanvasHeight] = React.useState(620);
  const [mobileControlsOpen, setMobileControlsOpen] = React.useState(false);
  const planContainerRef = React.useRef<HTMLElement>(null);
  const [showFloorTools, setShowFloorTools] = React.useState(false);
  const [showDimensionControls, setShowDimensionControls] = React.useState(false);
  const [showClearances, setShowClearances] = React.useState(false);
  const [showMeasurements, setShowMeasurements] = React.useState(false);
  const [dimensionBasis, setDimensionBasis] = React.useState<"width" | "depth">("width");
  const [dimensionMetres, setDimensionMetres] = React.useState("");
  const canvasRef = React.useRef<CanvasHandle>(null);
  // On touchscreens a drag on a piece only moves it; resizing waits for an explicit Resize.
  const coarse = useCoarsePointer();
  const [resizingId, setResizingId] = React.useState<string | null>(null);
  const [pieceSelected3d, setPieceSelected3d] = React.useState(false);
  const doc = history.present;
  const arrangements = homeArrangements({ ...home, doc });
  const activeArrangement = home.activeArrangementId ?? arrangements[0].id;
  const selectedFurniture = selection?.kind === "object" ? doc.objects.find((object) => object.id === selection.id && object.kind === "furniture") : undefined;
  const resizing = !!selectedFurniture && resizingId === selectedFurniture.id;
  const resizeSelection = (size: { width?: number; height?: number }) => {
    if (!selectedFurniture) return;
    commit({ ...doc, objects: doc.objects.map((o) => o.id === selectedFurniture.id ? { ...o, ...size } : o) });
  };
  const sizeInput = (v: string) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 10 && n <= 2000 ? n : null; };
  const flatBounds = React.useMemo(() => boundsOf(doc.rooms) ?? { x: 0, y: 0, width: 0, height: 0 }, [doc.rooms]);
  const floorAreaM2 = React.useMemo(() => doc.rooms.reduce((sum, room) => sum + polygonArea(roomPolygon(room)), 0) / 10000, [doc.rooms]);
  const template = getTemplate(home.templateKey);
  const targetDimensionCm = Number(dimensionMetres) * 100;
  const scaleFactor = targetDimensionCm > 0 ? targetDimensionCm / (dimensionBasis === "width" ? flatBounds.width : flatBounds.height) : 0;

  React.useEffect(() => {
    const key = GUEST_KEYS[initialHome.kind];
    try {
      const parsed = JSON.parse(localStorage.getItem(key) ?? "null");
      if (isGuestHome(parsed) && parsed.kind === initialHome.kind) {
        // Browser storage is the guest data source; hydrate it after the server shell mounts.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setHome(parsed);
        dispatch({ type: "reset", doc: parsed.doc });
      }
      localStorage.setItem(GUEST_KEYS.last, initialHome.kind);
    } catch {}
    setHydrated(true);
  }, [initialHome.kind]);

  React.useEffect(() => {
    const container = planContainerRef.current;
    if (!container) return;
    const resize = () => {
      const viewport = window.visualViewport?.height ?? window.innerHeight;
      const top = container.getBoundingClientRect().top + window.scrollY;
      setCanvasHeight(Math.max(320, viewport - top));
    };
    // Header rows wrap as options change; measure their actual height.
    const observer = new ResizeObserver(resize);
    for (const sibling of Array.from(container.parentElement?.parentElement?.children ?? [])) {
      if (sibling !== container.parentElement) observer.observe(sibling);
    }
    resize();
    window.addEventListener("resize", resize);
    window.visualViewport?.addEventListener("resize", resize);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", resize);
      window.visualViewport?.removeEventListener("resize", resize);
    };
  }, []);

  React.useEffect(() => {
    if (!hydrated) return;
    const next = saveArrangement(home, doc);
    try {
      localStorage.setItem(GUEST_KEYS[next.kind], JSON.stringify(next));
      setSavedAt("Saved in this browser.");
    } catch {
      setSavedAt("Could not save in this browser.");
    }
  }, [doc, home, hydrated]);

  React.useEffect(() => {
    if (mobileControlsOpen && window.innerWidth < 768) {
      document.getElementById("layout-editing-controls")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [mobileControlsOpen]);

  const markers = React.useMemo(() => Object.fromEntries(home.assets.map((a) => [a.id, {
    name: a.name, categoryId: a.categoryId, tone: a.warrantyTone === "warning" ? "warning" : "neutral", reason: a.note ?? null,
  } satisfies MarkerInfo])), [home.assets]);
  const selectedAsset = home.assets.find((a) => a.id === drawerAsset) ?? null;
  const assetName = (id: string) => home.assets.find((a) => a.id === id)?.name ?? "Appliance";
  const commit = (next: FloorDoc) => dispatch({ type: "commit", doc: next });

  const switchMode = (next: "view" | "edit") => {
    setView("plan");
    setMode(next);
    setTool("select");
    setSelection(null);
    if (next === "edit") setDrawerAsset(null);
  };

  const addFurniture = (type: string) => {
    const spec = furnitureSpec(type);
    if (!spec) return;
    const at = canvasRef.current?.viewCentre() ?? { x: 650, y: 420 };
    const pos = placeAtCentre({ width: spec.w, height: spec.h }, at);
    const object: PlanObject = { id: newId(), kind: "furniture", assetId: null, furnitureType: spec.value, label: spec.label, ...pos, width: spec.w, height: spec.h, rotation: 0 };
    commit({ ...doc, objects: [...doc.objects, object] });
    setSelection({ kind: "object", id: object.id });
  };

  const addSpace = (roomType: RoomType, name: string, width: number, height: number) => {
    const bounds = docBounds(doc) ?? { x: 0, y: 0, width: 800, height: 600 };
    const x = Math.round(bounds.x);
    const y = Math.round(bounds.y + bounds.height + 40);
    const polygon = rectPolygon({ x, y, width, height });
    const room = { id: newId(), name, roomType, x, y, width, height, sortOrder: doc.rooms.length, polygon };
    const walls = wallsFromPolygons([polygon], newId, { interior: 10, exterior: 20 });
    commit({ ...doc, rooms: [...doc.rooms, room], geometry: { ...doc.geometry, walls: [...doc.geometry.walls, ...walls] } });
    setTool("select");
    setSelection({ kind: "room", id: room.id });
    window.setTimeout(() => canvasRef.current?.focusRect({ x, y, width, height }), 0);
  };

  const removeSelection = () => {
    if (!selection) return;
    if (selection.kind === "room") commit({ ...doc, rooms: doc.rooms.filter((r) => r.id !== selection.id) });
    else if (selection.kind === "object") commit({ ...doc, objects: doc.objects.filter((o) => o.id !== selection.id) });
    else if (selection.kind === "wall") commit({ ...doc, geometry: { ...doc.geometry, walls: doc.geometry.walls.filter((w) => w.id !== selection.id), openings: doc.geometry.openings.filter((o) => o.wallId !== selection.id) } });
    else if (selection.kind === "opening") commit({ ...doc, geometry: { ...doc.geometry, openings: doc.geometry.openings.filter((o) => o.id !== selection.id) } });
    else if (selection.kind === "dimension") commit({ ...doc, geometry: { ...doc.geometry, dimensions: doc.geometry.dimensions.filter((d) => d.id !== selection.id) } });
    else if (selection.kind === "label") commit({ ...doc, geometry: { ...doc.geometry, labels: doc.geometry.labels.filter((l) => l.id !== selection.id) } });
    setSelection(null);
  };

  const rotateSelection = () => {
    if (selection?.kind !== "object") return;
    commit({ ...doc, objects: doc.objects.map((o) => o.id === selection.id ? { ...o, rotation: (o.rotation + 90) % 360 } : o) });
  };

  const duplicateSelection = () => {
    if (selection?.kind !== "object") return;
    const source = doc.objects.find((o) => o.id === selection.id);
    if (!source || source.kind === "asset") return;
    const copy = { ...source, id: newId(), x: source.x + 30, y: source.y + 30 };
    commit({ ...doc, objects: [...doc.objects, copy] });
    setSelection({ kind: "object", id: copy.id });
  };

  const nudgeSelection = (dx: number, dy: number) => {
    if (!selection) return;
    if (selection.kind === "object") commit({ ...doc, objects: doc.objects.map((o) => o.id === selection.id ? { ...o, x: o.x + dx, y: o.y + dy } : o) });
    if (selection.kind === "room") commit({ ...doc, rooms: doc.rooms.map((r) => r.id === selection.id && !r.locked ? moveRoom(r, dx, dy) : r) });
    if (selection.kind === "wall") commit(moveWallBoundary(doc, selection.id, dx, dy));
  };

  const addAppliance = (categoryId: string) => {
    const at = canvasRef.current?.viewCentre() ?? { x: 720, y: 500 };
    const next = addGuestAsset({ ...home, doc }, categoryId, at);
    setHome(next);
    dispatch({ type: "reset", doc: next.doc });
    const placed = next.doc.objects[next.doc.objects.length - 1];
    setSelection({ kind: "object", id: placed.id });
  };

  const moveAsset = () => {
    const object = doc.objects.find((o) => o.assetId === drawerAsset);
    setDrawerAsset(null);
    switchMode("edit");
    if (object) setSelection({ kind: "object", id: object.id });
  };

  const changeArrangement = (id?: string) => {
    const next = id ? switchArrangement(home, doc, id) : duplicateArrangement(home, doc);
    setHome(next);
    dispatch({ type: "reset", doc: next.doc });
    setSelection(null);
    setDrawerAsset(null);
    setView("plan");
    setMode("edit");
    try { localStorage.setItem(GUEST_KEYS[next.kind], JSON.stringify(next)); } catch { setSavedAt("Could not save in this browser."); }
  };

  const exportPlan = () => {
    try {
      const image = canvasRef.current?.exportPng();
      if (!image) throw new Error("Plan is not ready");
      const link = document.createElement("a");
      link.href = image;
      link.download = `habitat-${arrangements.find((option) => option.id === activeArrangement)?.name.replaceAll(" ", "-").toLowerCase() ?? "plan"}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch {
      toast.error("Couldn’t download your plan. Please try again.");
    }
  };

  const resetSample = () => {
    const fresh = createSampleGuestHome();
    setHome(fresh);
    dispatch({ type: "reset", doc: fresh.doc });
    setSelection(null);
    setDrawerAsset(null);
    setMode("view");
    setView("plan");
    try { localStorage.setItem(GUEST_KEYS.sample, JSON.stringify(fresh)); } catch {}
    setResetOpen(false);
  };

  return (
    <div className="flex min-h-dvh flex-col bg-bg">
      <header className="flex min-h-16 flex-wrap items-center gap-3 border-b border-line bg-surface px-4 py-2 sm:px-6">
        <Link href="/" aria-label="Habitat home"><Wordmark /></Link>
        <div className="h-5 w-px bg-line" aria-hidden />
        <div className="min-w-0 basis-[calc(100%-9rem)] sm:basis-auto sm:flex-1">
          {home.kind === "own" ? (
            <Input
              aria-label="Home name"
              value={home.name}
              maxLength={60}
              onChange={(event) => setHome((current) => ({ ...current, name: event.target.value }))}
              onBlur={() => setHome((current) => ({ ...current, name: current.name.trim() || "My home" }))}
              className="h-8 w-full max-w-64 border-transparent bg-transparent px-2 text-sm font-semibold hover:border-line focus:border-line"
            />
          ) : <p className="truncate text-sm font-semibold">{home.name}</p>}
          <p className="px-2 text-xs text-fg-subtle">{home.kind === "sample" ? "Editable sample · separate from your home" : savedAt}</p>
        </div>
        <Segmented value={view} onChange={(next) => { setView(next); if (next === "3d") setMode("view"); }} label="Home view" options={[{ value: "plan", label: "2D plan" }, { value: "3d", label: "3D home" }]} />
        <Segmented value={mode} onChange={switchMode} label="Editor mode" options={[{ value: "view", label: "View", icon: <Eye /> }, { value: "edit", label: "Edit layout", icon: <Pencil /> }]} />
        {home.kind === "sample" ? <Button variant="ghost" size="sm" onClick={() => setResetOpen(true)}><RotateCcw aria-hidden /> Reset sample</Button> : <Button asChild variant="ghost" size="sm"><Link href="/"><House aria-hidden /> New home</Link></Button>}
      </header>

      <div className="flex flex-wrap items-center gap-2 border-b border-line bg-surface px-4 py-2 sm:px-6" aria-label="Saved arrangements">
        <span className="mr-1 basis-full text-sm text-fg-muted sm:basis-auto">Try a different setup</span>
        {arrangements.map((option) => <Button key={option.id} size="sm" variant={activeArrangement === option.id ? "primary" : "secondary"} aria-pressed={activeArrangement === option.id} onClick={() => changeArrangement(option.id)}>{option.name}</Button>)}
        {arrangements.length < 2 && <Button size="sm" variant="secondary" onClick={() => changeArrangement()} disabled={!hydrated}>Copy to Option B</Button>}
        {arrangements.length > 1 && <Button size="sm" variant="secondary" aria-pressed={view === "compare"} onClick={() => { setView(view === "compare" ? "plan" : "compare"); setMode("view"); }}>Compare arrangements</Button>}
        <Button size="sm" variant="ghost" onClick={exportPlan} disabled={view !== "plan"} className="sm:ml-auto">Download plan</Button>
      </div>

      {mode === "edit" && (
        <div className="flex items-center gap-1 overflow-x-auto border-b border-line bg-surface px-3 py-2" aria-label="Plan tools">
          <button type="button" aria-expanded={mobileControlsOpen} aria-controls="layout-editing-controls" onClick={() => setMobileControlsOpen((open) => !open)} className="flex h-9 shrink-0 items-center rounded-md bg-accent-soft px-3 text-sm text-accent-soft-fg md:hidden">{mobileControlsOpen ? "Hide furniture & sizes" : "Furniture & sizes"}</button>
          <button type="button" onClick={() => canvasRef.current?.fit()} className="flex h-9 shrink-0 items-center rounded-md px-3 text-sm text-fg-muted hover:bg-surface-muted">Fit plan</button>
          {TOOLS.filter((item) => showFloorTools || item.tool === "select" || item.tool === "pan").map((item) => <button key={item.tool} type="button" onClick={() => setTool(item.tool)} aria-pressed={tool === item.tool} className={cn("flex h-9 shrink-0 items-center gap-1.5 rounded-md px-3 text-sm [&_svg]:size-4", tool === item.tool ? "bg-accent text-white" : "text-fg-muted hover:bg-surface-muted hover:text-fg")}>{item.icon}{item.label}</button>)}
          <button type="button" aria-pressed={showFloorTools} onClick={() => { setShowFloorTools((value) => !value); setTool("select"); }} className="flex h-9 shrink-0 items-center rounded-md px-3 text-sm text-fg-muted hover:bg-surface-muted">Adjust floor plan</button>
          <span className="mx-2 h-5 w-px shrink-0 bg-line" />
          <button type="button" onClick={() => dispatch({ type: "undo" })} disabled={!history.past.length} className="flex h-9 shrink-0 items-center gap-1.5 rounded-md px-3 text-sm font-medium text-fg-muted hover:bg-surface-muted disabled:opacity-30" aria-label="Undo"><Undo2 className="size-4" /> Undo</button>
          <button type="button" onClick={() => dispatch({ type: "redo" })} disabled={!history.future.length} className="flex h-9 shrink-0 items-center gap-1.5 rounded-md px-3 text-sm font-medium text-fg-muted hover:bg-surface-muted disabled:opacity-30" aria-label="Redo"><Redo2 className="size-4" /> Redo</button>
          <span className="mx-2 h-5 w-px shrink-0 bg-line" />
          <button type="button" onClick={() => setShowDimensionControls((value) => !value)} aria-pressed={showDimensionControls} className={cn("flex h-9 shrink-0 items-center gap-1.5 rounded-md px-3 text-sm", showDimensionControls ? "bg-accent-soft text-accent-soft-fg" : "text-fg-muted hover:bg-surface-muted")}><Ruler className="size-4" /> Adjust dimensions</button>
          <button type="button" onClick={() => setShowMeasurements((value) => !value)} aria-pressed={showMeasurements} className={cn("flex h-9 shrink-0 items-center gap-1.5 rounded-md px-3 text-sm", showMeasurements ? "bg-accent-soft text-accent-soft-fg" : "text-fg-muted hover:bg-surface-muted")}><ScanLine className="size-4" /> Show measurements</button>
          <button type="button" onClick={() => setShowClearances((value) => !value)} aria-pressed={showClearances} className={cn("flex h-9 shrink-0 items-center gap-1.5 rounded-md px-3 text-sm", showClearances ? "bg-accent-soft text-accent-soft-fg" : "text-fg-muted hover:bg-surface-muted")}>Show access space</button>
          <span className="ml-auto hidden text-xs text-fg-subtle lg:block">Household shelter walls stay fixed</span>
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        {mode === "edit" && (
          <aside id="layout-editing-controls" className={cn("order-2 max-h-[60dvh] overflow-y-auto border-t border-line bg-surface md:order-none md:block md:max-h-none md:w-[290px] md:shrink-0 md:border-r md:border-t-0", !mobileControlsOpen && "hidden")} aria-label="Layout editing controls">
            {showDimensionControls && <PanelSection title="Adjust dimensions">
              <div className="flex flex-col gap-3">
                <p className="text-xs text-fg-muted">Current footprint ≈ {(flatBounds.width / 100).toFixed(2)} m × {(flatBounds.height / 100).toFixed(2)} m · modeled area ≈ {floorAreaM2.toFixed(1)} m².</p>
                <div className="grid grid-cols-2 gap-1 rounded-md bg-surface-muted p-1" role="group" aria-label="Overall dimension to set">
                  {(["width", "depth"] as const).map((basis) => <button key={basis} type="button" onClick={() => setDimensionBasis(basis)} aria-pressed={dimensionBasis === basis} className={cn("rounded px-2 py-1.5 text-xs font-medium capitalize", dimensionBasis === basis ? "bg-surface text-fg shadow-sm" : "text-fg-muted")}>{basis}</button>)}
                </div>
                <label className="text-xs font-medium" htmlFor="overall-dimension">Known overall {dimensionBasis}</label>
                <div className="relative"><Input id="overall-dimension" type="number" min="2" max="50" step="0.1" value={dimensionMetres} onChange={(event) => setDimensionMetres(event.target.value)} placeholder={(dimensionBasis === "width" ? flatBounds.width / 100 : flatBounds.height / 100).toFixed(2)} className="pr-9" /><span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-fg-subtle">m</span></div>
                {scaleFactor > 0 && <p className="rounded-md bg-accent-soft px-2.5 py-2 text-xs text-accent-soft-fg">Preview: ≈ {(flatBounds.width * scaleFactor / 100).toFixed(2)} m × {(flatBounds.height * scaleFactor / 100).toFixed(2)} m. Furniture keeps its real size.</p>}
                <Button size="sm" variant="primary" disabled={!Number.isFinite(scaleFactor) || scaleFactor < 0.25 || scaleFactor > 4} onClick={() => { commit(scaleFloorProportionally(doc, scaleFactor)); setDimensionMetres(""); }}>Apply proportional change</Button>
                <p className="text-xs text-fg-muted">For one room, select it and enter its approximate width and depth below. Irregular rooms can still be adjusted by dragging a wall.</p>
                {template?.reference && <div className="border-t border-line pt-3 text-xs text-fg-muted"><p className="font-medium text-fg">Reference: {template.reference.totalAreaM2} m² total</p><p>{template.reference.internalAreaM2} m² internal · {template.reference.separateSpaces}</p><p className="mt-1">{template.reference.note}</p><a href={template.reference.url} target="_blank" rel="noreferrer" className="mt-2 inline-block font-medium text-accent hover:underline">View HDB source</a></div>}
              </div>
            </PanelSection>}
            <AddPanel onAddRoom={() => addSpace("other", "New room", 300, 260)} onAddBalcony={() => addSpace("balcony", "Balcony", 280, 140)} onAddFurniture={addFurniture} />
            <PanelSection title="Warranty markers">
              <p className="mb-2 text-xs text-fg-muted">A marker pins an appliance’s warranty and service details to the plan. It doesn’t add furniture.</p>
              <div className="flex flex-wrap gap-1.5">{[["air_conditioner", "Aircon warranty"], ["washing_machine", "Washing machine warranty"], ["refrigerator", "Fridge warranty"]].map(([value, label]) => <Button key={value} size="sm" variant="secondary" onClick={() => addAppliance(value)}><Plus aria-hidden /> {label}</Button>)}</div>
            </PanelSection>
            <CadProperties doc={doc} selection={selection} onChange={commit} onDelete={removeSelection} onDuplicate={duplicateSelection} onRotate={rotateSelection} onNudge={nudgeSelection} assetName={assetName} illustrative level={null} onOpenAsset={(id) => { setDrawerAsset(id); switchMode("view"); }} />
            <LayersPanel doc={doc} selection={selection} onSelect={setSelection} assetName={assetName} />
          </aside>
        )}

        <main ref={planContainerRef} className="relative min-w-0 flex-1 bg-[var(--plan-bg)]" aria-label="Floor plan editor">
          {view === "compare" ? <div className="grid gap-4 p-4 lg:grid-cols-2">
            {arrangements.map((option) => <section key={option.id} className="rounded-xl border border-line bg-surface p-4"><div className="mb-3 flex items-center justify-between"><h2 className="font-semibold">{option.name}</h2><Button size="sm" variant="secondary" onClick={() => changeArrangement(option.id)}>Edit {option.name}</Button></div><PlanPreview rooms={option.doc.rooms} objects={option.doc.objects} geometry={option.doc.geometry} labels title={option.name} className="aspect-[4/3] w-full" /></section>)}
          </div> : view === "3d" ? <div style={{ height: canvasHeight }}><Home3DBoundary onBack={() => setView("plan")}><Viewer3D doc={doc} wallHeight={260} pins={markers} onOpenAsset={setDrawerAsset} onEditObject={(id) => { switchMode("edit"); setSelection({ kind: "object", id }); }} onSelectionChange={setPieceSelected3d} touch={coarse} /></Home3DBoundary></div> : <PlanCanvas ref={canvasRef} doc={doc} editable={mode === "edit"} tool={tool} settings={SETTINGS} extent={{ width: 1900, height: 1450 }} selection={selection} onSelect={setSelection} onCommit={commit} markers={markers} onOpenAsset={setDrawerAsset} onDropAsset={() => {}} onCursor={() => {}} onPrompt={setPrompt} onRequestText={() => {}} onMeasure={() => {}} illustrative height={canvasHeight} ariaLabel={`${home.name} floor plan`} showMeasurements={showMeasurements} showClearances={showClearances} onDeleteSelection={removeSelection} furnitureHandles={!coarse ? "full" : resizing ? "resize" : "move"} onKeyDown={(event) => {
            if ((event.key === "Delete" || event.key === "Backspace") && selection?.kind === "object") { event.preventDefault(); removeSelection(); }
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") { event.preventDefault(); dispatch({ type: event.shiftKey ? "redo" : "undo" }); }
          }} />}
          {mode === "edit" && selectedFurniture && (coarse ? (
            // Touchscreens: one row, so the plan stays visible. Resize and Done stay in the row;
            // copying and removing sit in the piece menu.
            <div className="absolute left-3 right-3 top-3 flex items-center gap-1.5 rounded-lg border border-line bg-surface p-1.5 pl-3 shadow-sm" aria-label="Selected furniture actions">
              {resizing ? <>
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{selectedFurniture.label || "Furniture"}</span>
                <div className="w-24 shrink-0"><CommitInput key={`w-${selectedFurniture.id}`} id="selected-width" label="Width" hideLabel prefix="W" type="number" step="5" min="10" suffix="cm" value={String(Math.round(selectedFurniture.width))} onCommit={(v) => { const width = sizeInput(v); if (width) resizeSelection({ width }); }} /></div>
                <div className="w-24 shrink-0"><CommitInput key={`d-${selectedFurniture.id}`} id="selected-depth" label="Depth" hideLabel prefix="D" type="number" step="5" min="10" suffix="cm" value={String(Math.round(selectedFurniture.height))} onCommit={(v) => { const height = sizeInput(v); if (height) resizeSelection({ height }); }} /></div>
                <Button variant="primary" className="h-10 shrink-0" onClick={() => setResizingId(null)}>Done</Button>
              </> : <>
                <p className="min-w-0 flex-1 truncate text-sm"><span className="font-medium">{selectedFurniture.label || "Furniture"}</span><span className="text-fg-muted"> · {Math.round(selectedFurniture.width)} × {Math.round(selectedFurniture.height)} cm</span></p>
                <Button variant="secondary" className="h-10 shrink-0" onClick={() => setResizingId(selectedFurniture.id)}>Resize</Button>
                <Button size="icon" variant="secondary" className="size-10 shrink-0" aria-label="Rotate piece 90°" onClick={rotateSelection}><RotateCw aria-hidden /></Button>
                <Menu>
                  <MenuTrigger asChild><Button size="icon" variant="ghost" className="size-10 shrink-0" aria-label="Piece actions"><Ellipsis aria-hidden /></Button></MenuTrigger>
                  <MenuContent>
                    <MenuItem onSelect={duplicateSelection}><Copy aria-hidden /> Copy piece</MenuItem>
                    <MenuItem tone="danger" onSelect={removeSelection}><Trash2 aria-hidden /> Remove piece</MenuItem>
                  </MenuContent>
                </Menu>
              </>}
            </div>
          ) : (
            <div className="absolute left-1/2 top-3 flex max-w-[95%] -translate-x-1/2 flex-wrap items-center justify-center gap-2 rounded-lg border border-line bg-surface p-2 shadow-sm" aria-label="Selected furniture actions">
              <span className="px-2 text-sm">{selectedFurniture.label} · {Math.round(selectedFurniture.width)} × {Math.round(selectedFurniture.height)} cm</span>
              <Button size="sm" variant="secondary" onClick={rotateSelection}>Rotate piece</Button><Button size="sm" variant="secondary" onClick={duplicateSelection}>Copy piece</Button><Button size="sm" variant="danger-ghost" onClick={removeSelection}>Remove piece</Button>
            </div>
          ))}
          <div className="pointer-events-none absolute bottom-3 left-3 right-3 flex items-end justify-between gap-3">
            {/* On phones the 3D selection bar takes this spot while a piece is selected. */}
            <p className={cn("max-w-xl rounded-md border border-line bg-surface/95 px-3 py-2 text-xs text-fg-muted shadow-sm", view === "3d" && pieceSelected3d && "hidden sm:block")}>{view === "compare" ? "Choose an option to keep exploring. Each arrangement is saved separately." : showClearances && mode === "edit" ? "Dashed areas show suggested space to use wardrobes and pull out dining chairs. Adjust freely." : view === "3d" ? coarse ? "Pinch to zoom · drag to look around · switch to 2D plan to rearrange furniture" : "Drag to look around · scroll or pinch to zoom · switch to 2D plan to rearrange furniture" : mode === "edit" ? selection?.kind === "object" ? coarse ? resizing ? "Drag a round corner handle, or type the width and depth" : "Drag the piece to move it · Resize changes its size · the arrow button turns it 90°" : "Drag to move · corner handles resize · round handle rotates · × removes · Alt/Option ignores wall snap" : prompt || "Start with furniture: select a piece and drag it anywhere on the plan." : "Select a warranty marker to see warranty and maintenance details."}</p>
            <p className="hidden rounded-md border border-line bg-surface/95 px-3 py-2 text-xs text-fg-subtle shadow-sm sm:block">{savedAt}</p>
          </div>
        </main>

        {mode === "view" && <GuestApplianceDetails asset={selectedAsset} onClose={() => setDrawerAsset(null)} onMove={moveAsset} />}
      </div>

      <ConfirmDialog open={resetOpen} onOpenChange={setResetOpen} title="Reset the sample home?" description="This restores the original sample layout and appliances. Your own home is not changed." confirmLabel="Reset sample" onConfirm={resetSample} />
    </div>
  );
}
