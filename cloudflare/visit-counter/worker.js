// Visit counter for https://ustczzl.github.io/, run on Cloudflare with a D1 database.
//
// Each visit adds one to a row for the visitor's city. A row holds the city, the country code,
// a position rounded to 0.1 degree and the number of visits. IP addresses are never stored:
// a visitor's own address is only sent back to that visitor.
//
//   GET  /ping                                       -> 204, so the page can pick the fastest address
//   POST /visit   {"count": true|false, "tz": "..."} -> { you, places, totals }
//   GET  /places                                     -> { places, totals }

import { HOME } from "./zones.js";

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
    const { pathname } = new URL(request.url);
    if (request.method === "OPTIONS" || pathname === "/ping") {
      return new Response(null, { status: 204, headers });
    }

    try {
      if (pathname === "/visit" && request.method === "POST") {
        const body = await request.json().catch(() => ({}));
        const you = locate(request, String(body?.tz || ""));
        // Only page loads of the real site count. Previews and other pages do not.
        if (body?.count === true && origin === SITE && you && !isMachine(request, you)) {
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
