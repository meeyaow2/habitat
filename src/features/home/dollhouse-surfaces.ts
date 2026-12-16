import * as THREE from "three";

/** Deterministic pseudo-random sequence so surfaces look the same on every visit. */
function seeded(seed: number) {
  let value = seed;
  return () => {
    value = (value * 16807) % 2147483647;
    return (value - 1) / 2147483646;
  };
}

/**
 * Procedural floor finishes for the dollhouse. Room floors use world-space UVs
 * in metres, so `repeat` sets the real size: one wood texture covers
 * 1.2 m × 1.28 m (8 planks of 16 cm), one tile texture covers 1.2 m (2 × 2 tiles of 60 cm).
 */
export function floorTexture(tile: boolean) {
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) return null;
  const random = seeded(tile ? 11 : 7);

  if (tile) {
    context.fillStyle = "#b9bcb7";
    context.fillRect(0, 0, size, size);
    const tiles = 2, step = size / tiles, grout = 3;
    for (let row = 0; row < tiles; row++) {
      for (let column = 0; column < tiles; column++) {
        const tone = 214 + Math.round(random() * 8);
        context.fillStyle = `rgb(${tone}, ${tone + 2}, ${tone - 3})`;
        context.fillRect(column * step + grout / 2, row * step + grout / 2, step - grout, step - grout);
        // Faint stone veining keeps the surface from reading as flat paint.
        for (let speck = 0; speck < 140; speck++) {
          context.fillStyle = random() > 0.5 ? "rgba(255,255,255,0.18)" : "rgba(120,118,110,0.08)";
          context.fillRect(column * step + random() * step, row * step + random() * step, 2, 2);
        }
      }
    }
  } else {
    const rows = 8, rowHeight = size / rows;
    context.fillStyle = "#9c856a";
    context.fillRect(0, 0, size, size);
    const tones = ["#d9c3a2", "#e0cbab", "#d3bc99", "#dec7a5", "#d7c09e", "#e3cfb0"];
    for (let row = 0; row < rows; row++) {
      const y = row * rowHeight;
      const offset = Math.round(((row * 0.37) % 1) * size);
      for (let column = -1; column <= 1; column++) {
        const x = column * size + offset;
        context.fillStyle = tones[Math.floor(random() * tones.length)];
        context.fillRect(x + 2, y + 2, size - 2, rowHeight - 2);
        // Long soft grain lines within each plank.
        for (let grain = 0; grain < 7; grain++) {
          const gy = y + 5 + random() * (rowHeight - 10);
          context.fillStyle = random() > 0.45 ? "rgba(150,112,70,0.13)" : "rgba(255,246,225,0.22)";
          context.fillRect(x + 2, gy, size - 2, 1 + Math.round(random()));
        }
        // An occasional darker knot-like streak.
        if (random() > 0.6) {
          context.fillStyle = "rgba(130,95,60,0.12)";
          context.fillRect(x + 40 + random() * (size - 120), y + 6 + random() * (rowHeight - 16), 60 + random() * 80, 3);
        }
      }
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  texture.repeat.set(1 / 1.2, 1 / (tile ? 1.2 : 1.28));
  return texture;
}
