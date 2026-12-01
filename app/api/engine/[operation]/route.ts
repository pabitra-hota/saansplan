// The browser only sees the public response fields, never Python credentials.
import { NextRequest } from "next/server";
const getPaths: Record<string, string> = {
  forecast: "forecast",
  evaluation: "evaluation",
};
const postPaths: Record<string, string> = {
  advisor: "agents/advisor",
  chat: "agents/chat",
};
type Context = { params: Promise<{ operation: string }> };

async function forward(request: NextRequest, { params }: Context) {
  const { operation } = await params;
  const paths = request.method === "GET" ? getPaths : postPaths;
  if (!Object.hasOwn(paths, operation))
    return Response.json({ error: "Unknown operation" }, { status: 404 });
  const url = new URL(
    "/api/" + paths[operation],
    process.env.SAANSPLAN_ENGINE_URL || "http://127.0.0.1:8000",
  );
  if (operation === "forecast") {
    for (const key of ["issue_date", "mode"]) {
      const value = request.nextUrl.searchParams.get(key);
      if (value) url.searchParams.set(key, value);
    }
  }
  try {
    const res = await fetch(url, {
      method: request.method,
      ...(request.method === "POST"
        ? {
            headers: { "Content-Type": "application/json" },
            body: await request.text(),
            cache: "no-store" as const,
          }
        : { next: { revalidate: operation === "forecast" ? 120 : 600 } }),
      signal: AbortSignal.timeout(60000),
    });
    if (!res.ok)
      return Response.json(
        { error: "Model request unavailable" },
        { status: res.status },
      );
    return Response.json(await res.json(), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return Response.json(
      { error: "SaansPlan engine unavailable" },
      { status: 503 },
    );
  }
}
export const GET = forward;
export const POST = forward;
