# Delhi NCR basemap

Development uses the OpenStreetMap Foundation standard raster service for ordinary, interactive browser viewing. The style desaturates the street map so roads, water, parks, buildings and labels remain legible beneath forecast zones. Raster place labels are embedded in the tiles. Separate locality labels can be controlled independently.

Keep the OpenStreetMap attribution visible. Let the browser send its normal Referer and honor server cache headers. The shared service is best effort. Background downloads, tile archives, offline prefetch and automated tile sweeps are prohibited. Use a local style or mock tile responses for automated camera tests. [Tile usage policy](https://operations.osmfoundation.org/policies/tiles/) · [Attribution and license](https://www.openstreetmap.org/copyright)

For a managed deployment, set NEXT_PUBLIC_MAP_STYLE_URL to an authorized HTTPS MapLibre Style Specification v8 JSON URL before building. The provider must support browser CORS for style, tiles, sprites and glyphs, cover Delhi NCR, and permit the expected traffic. Configure public browser tokens and origin restrictions as required. Keep each source's attribution in the style. Vector styles with symbol layers allow the application to draw forecast zones beneath place labels.

The local fallback uses forecast geometry and approximate locality coordinates. Street tiles and administrative boundaries are not bundled.
