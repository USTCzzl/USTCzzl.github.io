// Visit counter for https://ustczzl.github.io/, run as a Cloudflare Worker with a D1 database.
//
// Each visit adds one to a row for the visitor's city. A row holds the city, the country code,
// a position rounded to 0.1 degree and the number of visits. IP addresses are never stored:
// a visitor's own address is only sent back to that visitor.
//
//   POST /visit   body {"count": true|false} -> { you, places, totals }
//   GET  /places                            -> { places, totals }

const SITE = "https://ustczzl.github.io";
const PREVIEW = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
const PLACES_SHOWN = 400;

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const headers = {
      "Access-Control-Allow-Origin": origin === SITE || PREVIEW.test(origin) ? origin : SITE,
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Cache-Control": "no-store",
      "Content-Type": "application/json; charset=utf-8",
      Vary: "Origin"
    };
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers });
    }

    const { pathname } = new URL(request.url);
    try {
      if (pathname === "/visit" && request.method === "POST") {
        const body = await request.json().catch(() => ({}));
        const you = whereFrom(request);
        // Only page loads of the real site count. Previews and other pages do not.
        if (body?.count === true && origin === SITE && you) {
          await record(env.DB, you);
        }
        const ip = request.headers.get("CF-Connecting-IP") || "";
        return reply({ you: you && { ...you, ip }, ...(await places(env.DB)) }, headers);
      }
      if (pathname === "/places" && request.method === "GET") {
        return reply(await places(env.DB), headers);
      }
      return reply({ error: "not found" }, headers, 404);
    } catch {
      return reply({ error: "unavailable" }, headers, 503);
    }
  }
};

function reply(value, headers, status = 200) {
  return new Response(JSON.stringify(value), { status, headers });
}

const round = (value) => Math.round(value * 10) / 10;

// Cloudflare already knows roughly where a request comes from, so no lookup service is needed.
export function whereFrom(request) {
  const cf = request.cf || {};
  const lat = Number(cf.latitude);
  const lon = Number(cf.longitude);
  if (!cf.latitude || !Number.isFinite(lat) || !Number.isFinite(lon)) {
    return null;
  }
  return {
    city: String(cf.city || "").slice(0, 80),
    region: String(cf.region || "").slice(0, 80),
    country: String(cf.country || "").slice(0, 2),
    lat: round(lat),
    lon: round(lon)
  };
}

async function record(db, place) {
  const id = place.city
    ? `${place.country}|${place.region}|${place.city}`
    : `${place.country}|${place.lat},${place.lon}`;
  const today = new Date().toISOString().slice(0, 10);
  await db
    .prepare(
      `INSERT INTO places (id, city, country, lat, lon, visits, first_seen, last_seen)
       VALUES (?1, ?2, ?3, ?4, ?5, 1, ?6, ?6)
       ON CONFLICT(id) DO UPDATE SET visits = visits + 1, last_seen = ?6`
    )
    .bind(id, place.city, place.country, place.lat, place.lon, today)
    .run();
}

async function places(db) {
  const { results } = await db
    .prepare(`SELECT city, country, lat, lon, visits, last_seen FROM places ORDER BY visits DESC, last_seen DESC LIMIT ${PLACES_SHOWN}`)
    .all();
  const totals = await db
    .prepare("SELECT COUNT(*) AS places, COALESCE(SUM(visits), 0) AS visits FROM places")
    .first();
  return { places: results || [], totals: { places: totals?.places || 0, visits: totals?.visits || 0 } };
}
