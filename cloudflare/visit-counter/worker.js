// Visit counter for https://ustczzl.github.io/, run on Cloudflare with a D1 database.
//
// It keeps two things. One is a total and a daily number of visitors; the reporting day is UTC+8.
// The other is one row per city for the visitor map: the city, the country code, a position rounded
// to 0.1 degree and the number of visits. IP addresses are never stored: a visitor's own address is
// only sent back to that visitor.
//
//   GET  /ping                                       -> 204, so the page can pick the fastest address
//   GET  /counts                                     -> { day, total, today }
//   POST /counts  {"day": "...", "first": true|false} -> { day, total, today }
//   GET  /places                                     -> { places, totals }
//   POST /visit   {"count": true|false, "tz": "..."} -> { you, places, totals }

import { HOME } from "./zones.js";

const SITE = "https://ustczzl.github.io";
const PREVIEW = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
const PLACES_SHOWN = 400;
const today = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    const origin = request.headers.get("Origin") || "";
    const headers = {
      "Access-Control-Allow-Origin": PREVIEW.test(origin) ? origin : SITE,
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      Vary: "Origin"
    };
    const empty = status => new Response(null, { status, headers });
    if (pathname === "/ping" || request.method === "OPTIONS") return empty(204);
    if (pathname === "/visit" || pathname === "/places") {
      try {
        return await cities(pathname, request, env.DB, origin, headers);
      } catch {
        return empty(503);
      }
    }
    if (pathname !== "/counts" && pathname !== "/today") return empty(404);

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
      if (origin !== SITE) return empty(403);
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

async function cities(pathname, request, db, origin, headers) {
  if (pathname === "/places") {
    return request.method === "GET"
      ? Response.json(await places(db), { headers })
      : new Response(null, { status: 405, headers });
  }
  if (request.method !== "POST") return new Response(null, { status: 405, headers });
  const body = await request.json().catch(() => ({}));
  const you = locate(request, String(body?.tz || ""));
  // Only page loads of the real site count. Previews and other pages do not.
  if (body?.count === true && origin === SITE && you && !isMachine(request, you)) {
    await record(db, you);
  }
  const ip = request.headers.get("CF-Connecting-IP") || "";
  return Response.json({ you: you && { ...you, ip }, ...(await places(db)) }, { headers });
}

const round = (value) => Math.round(value * 10) / 10;

// Where the visitor's IP address is. Cloudflare already knows, so no lookup service is needed.
function addressPlace({ cf = {} }) {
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

const CITY_STATES = { SG: "Singapore", HK: "Hong Kong", MO: "Macao" };

// A reader behind a proxy or VPN has the proxy's address but keeps their own clock. When the two
// disagree, the clock is right about the country, though it does not know the city.
export function locate(request, zone) {
  const address = addressPlace(request);
  const home = Object.hasOwn(HOME, zone) ? HOME[zone] : null;
  const elsewhere = home && home.country !== address?.country &&
    (!address || home.country === "CN" || hoursApart(zone, request.cf?.timezone) >= 1.5);
  if (!elsewhere) {
    return address;
  }
  const city = CITY_STATES[home.country] || "";
  return {
    city,
    region: "",
    country: home.country,
    lat: home.lat,
    lon: home.lon,
    approx: !city,
    via: address && { city: address.city, country: address.country }
  };
}

function hoursApart(zoneA, zoneB) {
  if (!zoneB) {
    return 0;
  }
  const offset = (timeZone) => {
    const name = new Intl.DateTimeFormat("en", { timeZone, timeZoneName: "longOffset" })
      .formatToParts(new Date())
      .find((part) => part.type === "timeZoneName").value;
    const [, sign, hours, minutes] = name.match(/([+-])(\d\d):(\d\d)/) || ["", "+", 0, 0];
    return Number(`${sign}1`) * (Number(hours) + Number(minutes) / 60);
  };
  try {
    return Math.abs(offset(zoneA) - offset(zoneB));
  } catch {
    return 0;
  }
}

// Networks that host servers rather than people. Relays that keep the reader's own region
// (iCloud Private Relay, WARP) run on Cloudflare, Fastly and Akamai, so those are not listed.
const HOSTING = new RegExp([
  "amazon", "\\baws\\b", "microsoft", "azure", "google(?! fiber)", "digitalocean", "\\bovh", "hetzner", "linode",
  "oracle", "alibaba", "aliyun", "tencent", "ucloud", "baidu", "bytedance", "yandex", "facebook", "\\bmeta\\b", "github",
  "vultr", "choopa", "constant company", "leaseweb", "m247", "datacamp", "contabo", "scaleway", "softlayer",
  "hosting", "\\bhost", "host(inger|gator|winds)", "dedicated", "\\bcloud\\b", "\\bvps\\b", "\\bcdn\\b", "\\bidc\\b",
  "data ?cent(er|re)", "colo(cation|crossing)", "server"
].join("|"), "i");
const CRAWLER = /(?<!cu)bot\b|crawl|spider|slurp|headless|lighthouse|preview|scan|monitor|python|curl|wget|axios|phantom|selenium|puppeteer|playwright/i;

export function isMachine(request, you) {
  const agent = request.headers.get("User-Agent") || "";
  if (!agent || CRAWLER.test(agent)) {
    return true;
  }
  // A server room is where crawlers run. It is also where many VPNs come out, and those readers
  // are recognised by their clock above, so they are not turned away here.
  return !you.via && HOSTING.test(request.cf?.asOrganization || "");
}

async function record(db, place) {
  const id = place.approx
    ? `${place.country}|~`
    : place.city
      ? `${place.country}|${place.region}|${place.city}`
      : `${place.country}|${place.lat},${place.lon}`;
  const today = new Date().toISOString().slice(0, 10);
  // A row can be hidden by hand (UPDATE places SET hidden = 1 ...). The next real visit from
  // there starts it again from one.
  await db
    .prepare(
      `INSERT INTO places (id, city, country, lat, lon, approx, visits, first_seen, last_seen)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1, ?7, ?7)
       ON CONFLICT(id) DO UPDATE SET
         visits = CASE hidden WHEN 1 THEN 1 ELSE visits + 1 END,
         first_seen = CASE hidden WHEN 1 THEN ?7 ELSE first_seen END,
         last_seen = ?7,
         hidden = 0`
    )
    .bind(id, place.city, place.country, place.lat, place.lon, place.approx ? 1 : 0, today)
    .run();
}

async function places(db) {
  const { results } = await db
    .prepare(
      `SELECT city, country, lat, lon, approx, visits, last_seen FROM places
       WHERE hidden = 0 ORDER BY visits DESC, last_seen DESC LIMIT ${PLACES_SHOWN}`
    )
    .all();
  const totals = await db
    .prepare("SELECT COUNT(*) AS places, COALESCE(SUM(visits), 0) AS visits FROM places WHERE hidden = 0")
    .first();
  return { places: results || [], totals: { places: totals?.places || 0, visits: totals?.visits || 0 } };
}
