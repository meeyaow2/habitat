import * as THREE from "three";

export function floorTexture(tile: boolean) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const context = canvas.getContext("2d");
  if (!context) return null;

  const colours = tile
    ? ["#d6d8d3", "#daddd7", "#d2d6d2"]
    : ["#d9c3a0", "#dec9a8", "#d4bd98", "#e1cdac", "#dbc5a1"];
  const rows = tile ? 2 : 8;
  const rowHeight = 256 / rows;
  context.fillStyle = tile ? "#bfc2be" : "#bba380";
  context.fillRect(0, 0, 256, 256);

  for (let row = 0; row < rows; row++) {
    const length = tile ? 128 : 256;
    const offset = tile ? 0 : (row * 79) % 256;
    const y = row * rowHeight;
    for (let column = -1; column < Math.ceil(256 / length); column++) {
      const x = column * length + offset;
      context.fillStyle = colours[(row * 3 + column + colours.length) % colours.length];
      context.fillRect(x + 1, y + 1, length - 1, rowHeight - 1);
    }
    if (!tile) {
      for (let grain = 0; grain < 9; grain++) {
        const yGrain = y + 3 + (grain * 11 + row * 7) % 25;
        context.fillStyle = grain % 2 ? "#a0805a19" : "#fff6dd45";
        context.fillRect(0, yGrain, 256, 1);
      }
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  if (!tile) texture.repeat.set(1 / 1.2, 1 / 1.28);
  return texture;
}
