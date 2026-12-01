import registry from "../aimodel/config/locations.json";

export const localities = registry.locations.map(({ id, name, lon, lat }) => ({
  id,
  name,
  coordinates: [lon, lat] as [number, number],
}));

export function isModelLocation(id: string) {
  return localities.some((location) => location.id === id);
}
