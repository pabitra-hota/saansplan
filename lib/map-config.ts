import type { StyleSpecification } from "maplibre-gl";

export const INITIAL_VIEW = { longitude: 77.209, latitude: 28.6139, zoom: 9.5 };
export const MIN_ZOOM = 8;
export const MAX_ZOOM = 18;
export const OSM_ATTRIBUTION =
  '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>';

export const OFFLINE_STYLE: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [
    {
      id: "map-ground",
      type: "background",
      paint: { "background-color": "#eef1ed" },
    },
  ],
};

const developmentStyle: StyleSpecification = {
  version: 8,
  sources: {
    streets: {
      type: "raster",
      tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
      tileSize: 256,
      maxzoom: 19,
      attribution: OSM_ATTRIBUTION,
    },
  },
  layers: [
    ...OFFLINE_STYLE.layers,
    {
      id: "street-map",
      type: "raster",
      source: "streets",
      paint: {
        "raster-saturation": -0.8,
        "raster-contrast": -0.1,
        "raster-brightness-min": 0.15,
        "raster-opacity": 0.88,
      },
    },
  ],
};

export const MAP_STYLE =
  process.env.NEXT_PUBLIC_MAP_STYLE_URL?.trim() || developmentStyle;
