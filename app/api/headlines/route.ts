export async function GET(request: Request) {
  const hindi = new URL(request.url).searchParams.get("language") === "hi";
  const day = new URL(request.url).searchParams.get("day");
  const stamp = Date.parse(day + "T00:00:00Z");
  const range = day && /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(stamp)
    ? "after:" + new Date(stamp - 7 * 86400000).toISOString().slice(0,10) + " before:" + new Date(stamp + 86400000).toISOString().slice(0,10)
    : "when:7d";
  const query = new URLSearchParams({
    q: hindi
      ? "दिल्ली (प्रदूषण OR मौसम OR वायु गुणवत्ता) " + range
      : "Delhi (pollution OR AQI OR weather) " + range,
    hl: hindi ? "hi" : "en-IN",
    gl: "IN",
    ceid: hindi ? "IN:hi" : "IN:en",
  });
  try {
    const feed = await fetch("https://news.google.com/rss/search?" + query, {
      next: { revalidate: 300 },
      signal: AbortSignal.timeout(8000),
    });
    if (!feed.ok) throw new Error("Feed unavailable");
    const xml = await feed.text();
    if (!xml.includes("<rss")) throw new Error("Invalid feed");
    return new Response(xml, {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "public, max-age=60, s-maxage=300",
      },
    });
  } catch {
    return Response.json(
      { error: "News service unavailable" },
      { status: 503 },
    );
  }
}
