import { publicConditions } from "../../../lib/public-conditions";

import { archivedConditions } from "../../../lib/station-archive";
import { parseIstHour } from "../../../lib/ist-hour";

export async function GET(request: Request) {
  const key = new URL(request.url).searchParams.get("hour");
  const stamp = key === null ? undefined : parseIstHour(key);
  if (stamp !== undefined && !Number.isFinite(stamp))
    return Response.json({ error: "Invalid IST hour" }, { status: 400 });
  try {
    let data;
    if (
      stamp !== undefined &&
      key &&
      (key <= "2026-01-01T05" || stamp < Date.now() - 86400000)
    ) {
      data = await archivedConditions(stamp);
    } else if (stamp !== undefined && stamp > Date.now() + 48 * 3600000) {
      data = {
        generated_at: new Date(stamp).toISOString(),
        locations: [],
        map_surfaces: [],
      };
    } else {
      data = await publicConditions(stamp);
    }
    return Response.json(data, {
      headers: { "Cache-Control": "public, max-age=60, s-maxage=300" },
    });
  } catch {
    return Response.json(
      { error: "Current conditions are temporarily unavailable." },
      { status: 503 },
    );
  }
}
