import type { adapt } from "../lib/map-data-adapter";
export type Dataset = ReturnType<typeof adapt>;
export type Locality = Dataset["locations"][number];
export type Surface = Dataset["map_surfaces"][number];
export type Period = "today" | "tomorrow";
