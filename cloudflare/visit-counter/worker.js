// Both public hostnames share two aggregate counts. The reporting day is UTC+8.
// Neither the request's IP nor any location, user agent or visitor ID is read.
const SITE = "https://ustczzl.github.io";
const today = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);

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
    if (pathname === "/visit" || pathname === "/places") return empty(410);
    if (pathname === "/ping") return empty(204);
    if (pathname !== "/counts" && pathname !== "/today") return empty(404);
    if (request.method === "OPTIONS") return empty(204);

    const read = day => env.DB.prepare(
      `SELECT s.total, COALESCE(d.visitors, 0) AS today
       FROM site_visitors s LEFT JOIN daily_visitors d ON d.day = ?1
       WHERE s.id = 1`
    ).bind(day);
    const reply = (day, row) => Response.json({ day, total: row.total, today: row.today }, { headers });
    try {
      if (request.method === "GET") {
        const day = today();
        return reply(day, await read(day).first());
      }
      if (request.method !== "POST") return empty(405);
      if (request.headers.get("Origin") !== SITE) return empty(403);
      if (Number(request.headers.get("Content-Length")) > 96) return empty(400);
      // /today supports the previous daily-only client while cached pages expire.
      const input = pathname === "/today"
        ? { day: await request.text(), first: false }
        : await request.json().catch(() => null);
      const day = today();
      if (!input || typeof input.first !== "boolean") return empty(400);
      if (input.day !== day) return empty(409);

      // One transaction for the day, the optional first visit and the resulting totals.
      const statements = [
        env.DB.prepare(
          `INSERT INTO daily_visitors(day, visitors) VALUES (?1, 1)
           ON CONFLICT(day) DO UPDATE SET visitors = visitors + 1`
        ).bind(day)
      ];
      if (input.first) statements.push(env.DB.prepare("UPDATE site_visitors SET total = total + 1 WHERE id = 1"));
      statements.push(read(day));
      const result = await env.DB.batch(statements);
      return reply(day, result.at(-1).results[0]);
    } catch {
      return empty(503);
    }
  }
};
