// Two Cloudflare hosts share a single counter. No IP, location, timezone,
// visitor identifier, or user-agent value is written to the database.
const SITE = "https://ustczzl.github.io";
const UTC8 = 8 * 60 * 60 * 1000;
const today = () => new Date(Date.now() + UTC8).toISOString().slice(0, 10);

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    const headers = {
      "Access-Control-Allow-Origin": SITE,
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff"
    };
    const empty = status => new Response(null, { status, headers });
    const reply = (day, count) => Response.json({ day, today: count }, { headers });

    if (pathname === "/visit" || pathname === "/places") return empty(410);
    if (pathname === "/ping") return empty(204);
    if (pathname !== "/today") return empty(404);
    if (request.method === "OPTIONS") return empty(204);
    try {
      if (request.method === "GET") {
        const day = today();
        const row = await env.DB.prepare("SELECT visitors FROM daily_visitors WHERE day = ?1")
          .bind(day).first();
        return reply(day, row?.visitors ?? 0);
      }
      if (request.method !== "POST") return empty(405);
      if (request.headers.get("Origin") !== SITE) return empty(403);
      if (Number(request.headers.get("Content-Length")) > 10) return empty(400);
      const input = await request.text();
      const day = today();
      if (input !== day) return empty(409);
      const row = await env.DB.prepare(
        `INSERT INTO daily_visitors(day, visitors) VALUES (?1, 1)
         ON CONFLICT(day) DO UPDATE SET visitors = visitors + 1
         RETURNING visitors`
      ).bind(day).first();
      return reply(day, row.visitors);
    } catch {
      return empty(503);
    }
  }
};
