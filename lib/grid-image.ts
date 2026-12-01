import { band } from "./pollution-colors";
import type { Surface } from "../types/map";

// One pixel per supplied regional cell. Transparent pixels represent missing coverage.
export function gridImage(grid: NonNullable<Surface["grid"]>) {
  const canvas = document.createElement("canvas");
  canvas.width = grid.values[0].length;
  canvas.height = grid.values.length;
  const context = canvas.getContext("2d")!;
  grid.values.forEach((row, y) =>
    row.forEach((value, x) => {
      if (value === null) return;
      context.fillStyle = band(value)[2];
      context.fillRect(x, y, 1, 1);
    }),
  );
  return canvas.toDataURL();
}
