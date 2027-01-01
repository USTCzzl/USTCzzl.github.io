// Street data is loaded only for an explicitly selected area. No address search,
// visitor identifiers or coordinates are sent to an external geocoder.
import { VectorTile, Pbf } from "./assets/data/vector-tile.js";

// Polygons and linework in the original tile coordinate system. Omit
// boundaries, addresses and businesses; keep useful physical landmarks.
const fills = {
  district: "#1c2a36", commerce: "#253343", green: "#1d403e", park: "#234842",
  pitch: "#2c5550", school: "#2b4151", college: "#26486d", hospital: "#413444",
  block: "#354956", water: "#081e31"
};
const strokes = {
  river: ["#1a5274", 1.7], path: ["#536373", 0.7], street: ["#566878", 1],
  minor: ["#627789", 1.45], road: ["#8494a4", 1.85], main: ["#c1ab8c", 2.15],
  express: ["#d1a874", 2.6], rail: ["#ad99a5", 1.15], metro: ["#8fa9d6", 1.9]
};
const surface = {
  wood: "green", forest: "green", grass: "park", park: "green", garden: "park", pitch: "pitch",
  stadium: "pitch", sports_centre: "pitch", school: "school", hospital: "hospital", library: "school",
  college: "college", university: "college", commercial: "commerce", industrial: "commerce",
  retail: "commerce", residential: "district", cemetery: "green", railway: "commerce"
};
const road = {
  motorway: "express", trunk: "main", primary: "road", secondary: "minor", tertiary: "minor",
  minor: "street", service: "street", path: "path", track: "path", transit: "metro", rail: "rail",
  busway: "street", raceway: "path", aeroway: "road"
};
const sites = {
  college: 2, university: 2, railway: 3, town_hall: 3, library: 4, museum: 4, monument: 4,
  hospital: 5, attraction: 5, stadium: 5, park: 5, theatre: 6, school: 7, office: 9, gate: 10
};
const placeRank = { city: 1, town: 2, suburb: 3, borough: 3, village: 4, quarter: 5, neighbourhood: 6, hamlet: 7 };

export function decodeTile(bytes) {
  const { layers } = new VectorTile(new Pbf(bytes));
  const paths = Object.create(null);
  const labels = [];
  for (const key of ["water", "waterway", "landuse", "landcover", "building", "transportation",
    "place", "water_name", "aerodrome_label", "poi", "transportation_name"]) {
    const layer = layers[key];
    if (!layer) continue;
    const unit = 4096 / layer.extent;
    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i);
      const p = f.properties;
      const kind = p.class;
      const style = key === "water" ? "water" : key === "waterway" ? "river" :
        key === "building" ? "block" : key === "transportation" ? road[kind] :
        key === "landuse" || key === "landcover" ? surface[kind] : null;
      if (style && typeof style === "string") {
        const lines = paths[style] ||= [];
        for (const points of f.loadGeometry()) {
          if (points.length < 2) continue;
          const path = [];
          let x = 0, y = 0;
          for (const point of points) {
            const px = Math.round(point.x * unit), py = Math.round(point.y * unit);
            path.push(px - x, py - y);
            x = px; y = py;
          }
          lines.push(path);
        }
        continue;
      }
      const rank = key === "place" ? placeRank[kind] :
        key === "poi" ? sites[kind] :
        key === "aerodrome_label" ? 3 :
        key === "water_name" ? 5 :
        key === "transportation_name" && road[kind] ? (["primary","trunk","motorway"].includes(kind) ? 6 : 8) : 0;
      let name = p["name:en"] || p.name_en || p.name;
      if (typeof rank !== "number" || !rank || !name || typeof name !== "string") continue;
      name = name.replace("University of Science and Technology of China", "USTC")
        .replace(/^USTC \((.+) Campus\)$/, "USTC · $1 Campus");
      if (name.length > 45 || /^(\d+|[A-Z]?\d+[A-Z]?)$/.test(name)) continue;
      const central = f.loadGeometry()[0];
      if (!central?.length) continue;
      const point = central[Math.floor((central.length - 1) / 2)];
      const x = Math.round(point.x * unit), y = Math.round(point.y * unit);
      if (x < 0 || x >= 4096 || y < 0 || y >= 4096) continue;
      const type = key === "water_name" ? "water" : key === "transportation_name" ? "road" :
        key === "place" ? "place" : kind === "railway" ? "station" : "site";
      const important = name.startsWith("USTC ·") || p.name === "中国科大东区";
      labels.push([x, y, important ? 0 : rank, type, p.name === "中国科大东区" ? "中国科大东区站" : name]);
    }
  }
  return { paths, labels };
}

const packs = [
  [11,1690,1692,832,833, () => import("./assets/data/map/hefei.js")],
  [11,1817,1819,805,807, () => import("./assets/data/map/tokyo.js")],
  [11,1613,1615,1015,1017, () => import("./assets/data/map/singapore.js")],
  [14,13528,13529,6661,6662, () => import("./assets/data/map/ustc.js")]
];
const D = Math.PI / 180;
const mercator = lat => (1 - Math.asinh(Math.tan(lat * D)) / Math.PI) / 2;
const latitude = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) / D;
const inverseMiller = y => (Math.atan(Math.exp(y * D / 1.25)) - Math.PI / 4) / (0.4 * D);
const edge = y => 1.25 * Math.log(Math.tan(Math.PI / 4 + 0.4 * latitude(y) * D)) / D;

function geometry(tile) {
  if (tile.geometry) return tile.geometry;
  const geometry = Object.create(null);
  for (const [key, lines] of Object.entries(tile.paths)) {
    const path = new Path2D();
    for (const line of lines) {
      let x = line[0], y = line[1];
      path.moveTo(x, y);
      for (let i = 2; i < line.length; i += 2) path.lineTo(x += line[i], y += line[i + 1]);
      if (fills[key]) path.closePath();
    }
    geometry[key] = path;
  }
  tile.geometry = geometry;
  return geometry;
}

function surfaceTile(g, tile, left, top, width, height, names) {
  const geo = geometry(tile);
  g.save();
  g.beginPath();
  g.rect(left - 0.45, top - 0.45, width + 0.9, height + 0.9);
  g.clip();
  g.fillStyle = "#172733";
  g.fillRect(left - 1, top - 1, width + 2, height + 2);
  g.translate(left, top);
  g.scale(width / 4096, height / 4096);
  g.lineJoin = "round";
  g.lineCap = "round";
  for (const [key, color] of Object.entries(fills)) {
    if (!geo[key]) continue;
    g.fillStyle = color;
    g.fill(geo[key]);
  }
  const weight = Math.min(2.2, Math.max(0.64, (width / 550) ** 0.55));
  const px = 4096 / width;
  for (const [key, [color, thickness]] of Object.entries(strokes)) {
    if (!geo[key]) continue;
    if (["express","main","road","minor"].includes(key)) {
      g.strokeStyle = "#101d29";
      g.lineWidth = (thickness * weight + 1.3) * px;
      g.stroke(geo[key]);
    }
    if (key === "rail") g.setLineDash([3 * px, 3 * px]);
    g.strokeStyle = color;
    g.lineWidth = px * thickness * weight;
    g.stroke(geo[key]);
    if (key === "rail") g.setLineDash([]);
  }
  g.restore();
  for (const [x, y, rank, kind, name] of tile.labels) {
    names.push([left + x * width / 4096, top + y * height / 4096, rank, kind, name]);
  }
}

const provider = "https://tiles.openfreemap.org/planet";
async function get(url) {
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), 7500);
  try {
    const response = await fetch(url, {signal: timeout.signal, credentials: "omit", referrerPolicy: "no-referrer"});
    if (!response.ok) throw new Error("Map data unavailable");
    return await response.arrayBuffer();
  } finally {
    clearTimeout(timer);
  }
}

export function createDetail(invalidate) {
  const local = new Map(), cache = new Map(), jobs = new Set(), errors = new Map();
  let template = null, retry = 0;
  // Resolve the provider's rotating tile path once. Never accept a different origin.
  async function load(id) {
    if (!template) {
      template = get(provider).then(bytes => {
        const url = JSON.parse(new TextDecoder().decode(bytes)).tiles[0];
        if (!url.startsWith(provider + "/") || !url.includes("{z}/{x}/{y}")) throw new Error("Unknown map source");
        return url;
      }).catch(err => {
        template = null;
        retry = Date.now() + 30000;
        throw err;
      });
    }
    const url = (await template).replace("{z}/{x}/{y}", id);
    return decodeTile(new Uint8Array(await get(url)));
  }
  function request(id) {
    if (jobs.has(id) || jobs.size >= 5 || Date.now() < Math.max(retry, errors.get(id) || 0)) return;
    jobs.add(id);
    load(id).then(tile => {
      cache.set(id, tile);
      if (cache.size > 46) cache.delete(cache.keys().next().value);
    }).catch(() => {
      errors.set(id, Date.now() + 45000);
      if (errors.size > 90) errors.delete(errors.keys().next().value);
    }).finally(() => {
      jobs.delete(id);
      invalidate();
    });
  }
  return function paint(g, view, size, k, settled) {
    const { width, height } = size;
    const names = [];
    const level = Math.log2(k * 360 / 480);
    if (level < 4.8) return { names, status: "" };
    const north = mercator(inverseMiller(view.y + height / (2 * k)));
    const south = mercator(inverseMiller(view.y - height / (2 * k)));
    const center = (view.lon + 180) / 360;
    const start = center - width / (720 * k), end = 2 * center - start;
    let drewAny = false;
    const draw = (tile, n, x, y) => {
      drewAny = true;
      const left = (x / n - start) * 360 * k;
      const top = height / 2 + (view.y - edge(y / n)) * k;
      surfaceTile(g, tile, left, top, 360 * k / n, (edge(y / n) - edge((y + 1) / n)) * k, names);
    };

    // Packaged vector extracts remain usable without a tile server.
    let covered = false, waiting = false;
    for (const [z, x1, x2, y1, y2, source] of packs) {
      const n = 2 ** z;
      if (level < z - 2.2 || start * n > x2 + 1 || end * n < x1 ||
          south * n < y1 || north * n > y2 + 1) continue;
      if (!local.has(source)) {
        local.set(source, null);
        source().then(data => local.set(source, data.default)).catch(() => local.set(source, false)).finally(invalidate);
      }
      const tiles = local.get(source);
      if (tiles === false) continue;
      if (start*n >= x1 && end*n <= x2+1 && north*n >= y1 && south*n <= y2+1 && level < z + 1.2) {
        covered = true;
        waiting = !tiles;
      }
      if (!tiles) continue;
      for (let x = Math.max(x1, Math.floor(start*n)); x <= Math.min(x2, Math.floor(end*n)); x++) {
        for (let y = Math.max(y1, Math.floor(north*n)); y <= Math.min(y2, Math.floor(south*n)); y++) {
          const tile = tiles[`${z}/${x}/${y}`];
          if (tile) draw(tile, n, x, y);
        }
      }
    }
    if (covered) return { names, status: waiting ? "Loading map…" : "" };

    const z = Math.min(14, Math.floor(level)), n = 2 ** z;
    let missing = 0, failed = false;
    for (let x = Math.floor(start*n); x <= Math.floor(end*n); x++) {
      for (let y = Math.floor(north*n); y <= Math.floor(south*n); y++) {
        const id = `${z}/${(x % n + n) % n}/${y}`;
        const tile = cache.get(id);
        if (!tile) {
          missing++;
          if (settled) request(id);
          if (Date.now() < Math.max(retry, errors.get(id) || 0)) failed = true;
          continue;
        }
        cache.delete(id);
        cache.set(id, tile);
        draw(tile, n, x, y);
      }
    }
    const status = !settled || !missing ? "" : failed ? "Some street data is offline" : "Loading map…";
    // A failed detail request should not strand the reader at an empty block.
    const useRegion = settled && failed && !drewAny && !jobs.size && level > 7;
    return { names, status, useRegion };
  };
}
