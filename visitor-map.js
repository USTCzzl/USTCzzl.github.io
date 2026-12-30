// Interactive Miller atlas. Geographic reference layers and recorded visits are
// independent. No country borders are drawn. See assets/data/map/NOTICE.txt.
import EARTH from "./assets/data/map/earth.js";
import { createDetail } from "./map-detail.js";
import LAND from "./assets/data/world-land.js";

const RADIANS = Math.PI / 180;
const NORTH = 80; // latitudes shown
const SOUTH = -58;
const MAX_ZOOM = 65536;

// Place names on the map. Continents show when the whole world is in view, countries once the
// reader zooms in. Countries are listed from largest to smallest, so a big name wins a clash.
// No borders are drawn and no region of China is named as a country.
const CONTINENTS = [
  ["North America", 47, -102], ["South America", -14, -59], ["Europe", 54, 16],
  ["Africa", 5, 20], ["Asia", 49, 92], ["Oceania", -25, 134]
];
const COUNTRIES = [
  ["Russia", 61, 98], ["Canada", 59, -108], ["China", 35, 103], ["United States", 39.5, -99],
  ["Brazil", -10, -53], ["Australia", -25, 134], ["India", 22, 79], ["Argentina", -35, -65],
  ["Kazakhstan", 48, 67], ["Algeria", 28, 2.6], ["DR Congo", -3, 23.5], ["Greenland", 72, -40],
  ["Saudi Arabia", 24, 45], ["Mexico", 23.5, -102], ["Indonesia", -2, 117], ["Sudan", 15.5, 30],
  ["Libya", 27, 17], ["Iran", 32.5, 54], ["Mongolia", 46.5, 103], ["Peru", -9.5, -75],
  ["Egypt", 26.5, 30], ["Ethiopia", 8.6, 39.6], ["South Africa", -29, 24.5], ["Colombia", 4, -73],
  ["Pakistan", 29.5, 69.5], ["Turkey", 39, 35], ["Chile", -30, -71], ["Myanmar", 21, 96],
  ["Afghanistan", 33.8, 66], ["Ukraine", 49, 31.3], ["France", 46.6, 2.4], ["Kenya", 0.3, 37.9],
  ["Spain", 40.2, -3.6], ["Thailand", 15.5, 101], ["Sweden", 62.5, 16], ["Iraq", 33, 43.7],
  ["Japan", 36.5, 138.5], ["Germany", 51, 10.4], ["Finland", 63.5, 26.5], ["Norway", 64, 11.5],
  ["Poland", 52, 19.4], ["Italy", 42.8, 12.5], ["Philippines", 12.5, 122], ["Malaysia", 3.8, 102],
  ["Vietnam", 15.8, 106.5], ["Nigeria", 9.5, 8.3], ["New Zealand", -41.5, 172.5],
  ["United Kingdom", 53.5, -2], ["Nepal", 28.3, 84], ["Bangladesh", 23.8, 90.3],
  ["South Korea", 36.3, 127.8], ["North Korea", 40.3, 127.2], ["Netherlands", 52.2, 5.6],
  ["Switzerland", 46.8, 8.2], ["Sri Lanka", 7.8, 80.7], ["Singapore", 1.35, 103.8]
];

// Miller projection, in degrees: x is longitude, y grows northwards.
const millerY = (latitude) => (1.25 * Math.log(Math.tan(Math.PI / 4 + 0.4 * latitude * RADIANS))) / RADIANS;
const TOP = millerY(NORTH);
const BOTTOM = millerY(SOUTH);

function landPaths() {
  const fill = new Path2D();
  const coast = new Path2D();
  let [west, east] = [Infinity, -Infinity];
  for (const ring of LAND.split(";")) {
    const values = ring.split(",").map(Number);
    let [lon, lat] = [0, 0];
    const points = [];
    for (let k = 0; k < values.length; k += 2) {
      lon += values[k];
      lat += values[k + 1];
      points.push([lon / 50, millerY(lat / 50)]);
    }
    // An island that straddles the 180th meridian is kept in one piece.
    for (let k = 1; k < points.length; k += 1) {
      points[k][0] += 360 * Math.round((points[k - 1][0] - points[k][0]) / 360);
    }
    points.forEach(([x, y], k) => {
      west = Math.min(west, x);
      east = Math.max(east, x);
      if (k) fill.lineTo(x, y);
      else fill.moveTo(x, y);
    });
    fill.closePath();
    // The data cuts Russia along the 180th meridian. The cut is not a coast, so it is not stroked.
    points.forEach(([x, y], k) => {
      const [px] = points[(k || points.length) - 1];
      const cut = Math.abs(x) > 179.9 && Math.abs(px) > 179.9;
      if (k === 0 || cut) coast.moveTo(x, y);
      else coast.lineTo(x, y);
    });
  }
  return { fill, coast, west, east };
}

// Points along the great circle, with longitudes kept continuous so the line never jumps.
function greatCircle(from, to, pieces = 120) {
  const toVector = ([latitude, longitude]) => {
    const [phi, lambda] = [latitude * RADIANS, longitude * RADIANS];
    return [Math.cos(phi) * Math.cos(lambda), Math.cos(phi) * Math.sin(lambda), Math.sin(phi)];
  };
  const [a, b] = [toVector(from), toVector(to)];
  const angle = Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
  if (angle < 0.004) return [];
  const points = [];
  for (let k = 0; k <= pieces; k += 1) {
    const [s, t] = [Math.sin((1 - k / pieces) * angle), Math.sin((k / pieces) * angle)];
    const [x, y, z] = a.map((value, axis) => (value * s + b[axis] * t) / Math.sin(angle));
    const latitude = Math.atan2(z, Math.hypot(x, y)) / RADIANS;
    let longitude = Math.atan2(y, x) / RADIANS;
    const previous = points[points.length - 1];
    if (previous) longitude += 360 * Math.round((previous[0] - longitude) / 360);
    points.push([longitude, latitude]);
  }
  return points;
}

export function createVisitorMap(container, lab) {
  const canvas = document.createElement("canvas");
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", "Map of cities, USTC and approximate visits. Use the map views and the city search to explore.");
  const ctx = canvas.getContext("2d");
  const layer = document.createElement("canvas");
  const layerCtx = layer.getContext("2d");
  const controls = document.createElement("div");
  controls.className = "map-controls";
  const css = getComputedStyle(container);
  const color = Object.fromEntries(
    ["ocean", "land", "coast", "grid", "you", "lab"].map((name) => [name, css.getPropertyValue(`--map-${name}`).trim()])
  );
  const font = css.fontFamily;
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const paths = landPaths();
  const hydro = (paths) => {
    const line = new Path2D();
    for (const data of paths) {
      let x = 0, y = 0;
      for (let i = 0; i < data.length; i += 2) {
        x += data[i]; y += data[i + 1];
        if (i) line.lineTo(x / 100, millerY(y / 100));
        else line.moveTo(x / 100, millerY(y / 100));
      }
    }
    return line;
  };
  const lakes = hydro(EARTH.lakes), rivers = hydro(EARTH.rivers);
  const paintDetail = createDetail(() => { layerKey = ""; wake(); });
  let hits = [], selected = null;
  let cooldown = 0;
  let regional = false;
  function waitForGesture() {
    clearTimeout(cooldown);
    cooldown = setTimeout(() => {
      cooldown = 0;
      layerKey = "";
      wake();
    }, 145);
  }

  let size = { width: 0, height: 0, dpr: 1 };
  let view = { lon: lab[1], y: (TOP + BOTTOM) / 2, zoom: 1 };
  let move = null; // { from, to, start, duration, onEnd }
  let auto = true; // the view follows the data until the reader moves the map
  let visitor = null; // { place, name, points }
  let route = []; // [[lon, lat], ...]
  let places = []; // all recorded visits: [{ lat, lon, visits }]
  let routeStart = Infinity;
  let pending = false;
  let onScreen = false;
  let frame = 0;
  let layerKey = "";

  const minZoom = () => Math.max(1, (360 * size.height) / (size.width * (TOP - BOTTOM)));
  const scale = (v = view) => (v.zoom * size.width) / 360;
  const clampY = (v) => {
    const half = size.height / 2 / scale(v);
    const lon = ((((v.lon + 180) % 360) + 360) % 360) - 180;
    return { ...v, lon, y: Math.min(TOP - half, Math.max(BOTTOM + half, v.y)) };
  };
  const toScreen = ([lon, lat], v = view) => {
    const k = scale(v);
    const x = lon - v.lon - 360 * Math.round((lon - v.lon) / 360);
    return [x * k + size.width / 2, (v.y - millerY(lat)) * k + size.height / 2];
  };

  // The view that holds the reader, the lab and the route between them.
  function fit(points) {
    const center = (Math.min(...points.map((p) => p[0])) + Math.max(...points.map((p) => p[0]))) / 2;
    const xs = points.map(([lon]) => lon - center);
    const ys = points.map(([, lat]) => millerY(Math.min(NORTH, Math.max(SOUTH, lat))));
    const spanX = Math.max(...xs) - Math.min(...xs) + 70;
    const spanY = Math.max(...ys) - Math.min(...ys) + 34;
    const zoom = Math.min(4, Math.max(minZoom(), Math.min(360 / spanX, (360 * size.height) / (size.width * spanY))));
    return clampY({ lon: center, y: (Math.max(...ys) + Math.min(...ys)) / 2, zoom });
  }

  // With many visits the map zooms out as far as it can. Where the whole world fits, the widest
  // empty ocean becomes the seam; on a narrow screen the view turns to where most readers are.
  function autoView() {
    // Wide screens keep the text over the Pacific. The layout sets the western edge.
    const west = parseFloat(css.getPropertyValue("--map-west"));
    if (Number.isFinite(west)) {
      const zoom = minZoom();
      return clampY({ lon: west + 180 / zoom, y: (TOP + BOTTOM) / 2, zoom });
    }
    if (places.length > 1) {
      const zoom = minZoom();
      const span = 360 / zoom;
      const weighted = [
        ...places.map((p) => [p.lon, Math.log1p(p.visits)]),
        [lab[1], 8],
        ...(visitor ? [[visitor.place[1], 4]] : [])
      ];
      let lon;
      if (span >= 359) {
        const lons = weighted.map(([x]) => ((((x + 180) % 360) + 360) % 360) - 180).sort((a, b) => a - b);
        let seam = lons[0] + 360;
        let widest = seam - lons[lons.length - 1];
        lons.forEach((x, k) => {
          if (k && x - lons[k - 1] > widest) {
            widest = x - lons[k - 1];
            seam = x;
          }
        });
        lon = seam - widest / 2 + 180;
      } else {
        let best = -1;
        for (let center = -180; center < 180; center += 5) {
          const score = weighted.reduce((sum, [x, weight]) => {
            const offset = Math.abs(x - center - 360 * Math.round((x - center) / 360));
            // Prefer a centered group of visits when several views fit the same places.
            const visible = offset < span / 2 - 14;
            return sum + (visible ? weight * (1 - (offset / span) ** 2) : 0);
          }, 0);
          if (score > best) {
            best = score;
            lon = center;
          }
        }
      }
      return clampY({ lon, y: (TOP + BOTTOM) / 2, zoom });
    }
    if (visitor) return fit(visitor.points);
    return clampY({ lon: lab[1], y: (TOP + BOTTOM) / 2, zoom: minZoom() });
  }

  function goTo(target, duration = 1500, onEnd) {
    tip.hidden = true;
    if (still || !onScreen) {
      move = null;
      view = target;
      routeStart = performance.now();
      draw();
      onEnd?.();
      return;
    }
    move = { from: view, to: target, start: performance.now(), duration, onEnd };
    wake();
  }

  function resize() {
    tip.hidden = true;
    const width = container.clientWidth;
    const height = container.clientHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1, 3200 / Math.max(1, width));
    size = { width, height, dpr };
    [canvas, layer].forEach((target) => {
      target.width = Math.round(width * dpr);
      target.height = Math.round(height * dpr);
    });
    view = auto && !pending ? autoView() : clampY({ ...view, zoom: Math.max(view.zoom, minZoom()) });
    layerKey = "";
    draw();
  }

  const viewKey = () => `${view.lon.toFixed(7)} ${view.y.toFixed(7)} ${view.zoom.toFixed(5)} ${size.width}x${size.height} ${Boolean(move || cooldown)}`;

  function paintLayer() {
    const key = viewKey();
    if (key === layerKey) return;
    layerKey = key;
    const { width, height, dpr } = size;
    const k = scale();
    const g = layerCtx;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = color.ocean;
    g.fillRect(0, 0, width, height);

    // A graticule every 30 degrees.
    g.strokeStyle = color.grid;
    g.lineWidth = 1;
    g.beginPath();
    for (let lon = Math.ceil((view.lon - 200) / 30) * 30; lon <= view.lon + 200; lon += 30) {
      const [x] = toScreen([lon, 0]);
      g.moveTo(Math.round(x) + 0.5, 0);
      g.lineTo(Math.round(x) + 0.5, height);
    }
    for (let lat = -60; lat <= 60; lat += 30) {
      const [, y] = toScreen([view.lon, lat]);
      g.moveTo(0, Math.round(y) + 0.5);
      g.lineTo(width, Math.round(y) + 0.5);
    }
    g.stroke();

    // Land, drawn again one world to either side where the map wraps around.
    const half = width / 2 / k;
    for (const shift of [-720, -360, 0, 360, 720]) {
      if (shift + paths.east < view.lon - half || shift + paths.west > view.lon + half) continue;
      g.setTransform(k * dpr, 0, 0, -k * dpr, (width / 2 + (shift - view.lon) * k) * dpr, (height / 2 + view.y * k) * dpr);
      g.fillStyle = color.land;
      g.fill(paths.fill);
      g.strokeStyle = color.coast;
      g.lineWidth = 0.9 / k;
      g.stroke(paths.coast);
      g.fillStyle = "#0b1d2b";
      g.fill(lakes);
      if (k >= 6) {
        g.strokeStyle = k > 24 ? "#416c8d" : "#305a76";
        g.lineWidth = Math.min(2, 0.9 + k/110) / k;
        g.stroke(rivers);
      }
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const detail = regional ? { names: [], status: "Regional view · Street data unavailable" }
      : paintDetail(g, view, size, k, !move && !cooldown);
    if (detail.useRegion && !auto) {
      regional = true;
      view = clampY({ ...view, zoom: size.width < 600 ? 60 : 32 });
      layerKey = "";
      tip.hidden = true;
      wake();
      return;
    }
    if (status.textContent !== detail.status) status.textContent = detail.status;
    setScale(k);
    paintNames(g,detail.names);
  }

  // Continent names at world scale, country names closer in; a name that would overlap is left out.
  const buttonArea = () => [
    controls.offsetLeft - 10,
    controls.offsetTop - 10,
    controls.offsetLeft + controls.offsetWidth + 10,
    controls.offsetTop + controls.offsetHeight + 10
  ];

  // Lay out labels in screen pixels, keeping a clear space for the controls.
  // The hit boxes below come from the same pass that places the type.
  function paintNames(g, names) {
    const { width, height } = size;
    const k = scale();
    const level = Math.log2(k * 360 / 480);
    const compact = width < 640;
    const world = view.zoom / minZoom() < 1.75;
    const taken = [buttonArea(), [width / 2 - 128, height - 67, width / 2 + 128, height]];
    const seen = new Set();
    if (!auto) {
      const scaleY = size.width < 761 ? 12 : size.height-45;
      taken.push([0, scaleY-5, size.width < 761 ? 90 : 150, scaleY+25]);
    }
    if (auto && !compact && Number.isFinite(parseFloat(css.getPropertyValue("--map-west")))) {
      const block = container.parentElement.querySelector(".visitor-text");
      taken.push([0, height * 0.41, block.offsetLeft + 384, height]);
    }
    hits = [];
    function blocked(x, y, w, h) {
      return x < 5 || y < 4 || x + w > width - 5 || y + h > height - 4 ||
        taken.some(([l,t,r,b]) => x < r && l < x + w && y < b && t < y + h);
    }
    function dot(x, y, r, fill, outline = "#0c1724", size = 1) {
      g.beginPath();
      g.arc(x, y, r, 0, 2 * Math.PI);
      g.fillStyle = fill;
      g.fill();
      g.strokeStyle = outline;
      g.lineWidth = size;
      g.stroke();
    }
    const type = {
      lab: [compact ? 12 : 14, 650, "#d5f5ff"], visit: [compact ? 12 : 13, 600, "#ffe0b3"],
      you: [13, 600, "#fbfcff"], region: [compact ? 10 : 11, 600, "#73899b"],
      city: [compact ? 10.5 : world ? 11.5 : 13, 500, world ? "#a2b2bf" : "#d0dde6"],
      small: [11, 450, "#9bafbe"], water: [11, 450, "#76b5d2"], road: [10.5, 400, "#b2c1cc"],
      place: [13, 540, "#d3dfe9"], station: [11.5, 500, "#87d8d3"], site: [11.5, 500, "#d5dce5"]
    };
    g.textBaseline = "middle";
    g.textAlign = "left";
    g.lineJoin = "round";
    function label(x, y, text, kind, info, opts = {}) {
      if (!text || x < 1 || x >= width || y < 2 || y >= height - 2) return;
      const token = text.toLowerCase();
      if (seen.has(token)) return;
      const [sz, weight, ink] = type[kind];
      const spaced = kind === "region";
      const printed = spaced ? text.toUpperCase() : text;
      g.font = `${weight} ${sz}px ${font}`;
      if ("letterSpacing" in g) g.letterSpacing = spaced ? "1.6px" : "0px";
      const w = Math.ceil(g.measureText(printed).width), h = sz + 3;
      const gap = opts.gap || 5;
      const near = [[x+gap,y], [x-gap-w,y], [x-w/2,y-gap-h/2],[x-w/2,y+gap+h/2]];
      if (kind === "lab" && compact && world) near.unshift([x-w/2, y+gap+8]);
      if (opts.preferLeft) [near[0], near[1]] = [near[1],near[0]];
      const choices = opts.flat ? [[x-w/2,y]] : near;
      const pad = opts.pad ?? (spaced ? 9 : 4);
      const pos = choices.find(([u,v]) => !blocked(u - pad, v - h/2 - 1, w + 2*pad, h + 3));
      if (!pos) return;
      const [u, v] = pos;
      seen.add(token);
      taken.push([u-pad, v-h/2-2, u+w+pad, v+h/2+2]);
      if (opts.point) dot(x, y, opts.point, ink);
      if (!spaced) {
        g.strokeStyle = "rgba(7, 17, 27, 0.86)";
        g.lineWidth = 3;
        g.strokeText(printed, u, v);
      }
      g.fillStyle = ink;
      g.fillText(printed, u, v);
      if (info) hits.push({ x, y, ...info, box: [u, v-h/2, u+w, v+h/2] });
      return true;
    }
    function mark(x, y, text, kind, info, r, hollow = false) {
      if (x < 0 || y < 0 || x >= width || y >= height) return;
      const tint = kind === "lab" ? color.lab : kind === "you" ? "#fff" : "#f1b974";
      dot(x, y, r+3.5, tint + "17", tint + "50", 1);
      dot(x, y, r, hollow ? "#162635" : tint, hollow ? tint : "#0b1522", 1.4);
      if (!label(x, y, text, kind, info, {gap:r+7, preferLeft: kind === "visit" && x < width*.9})) {
        hits.push({x, y, ...info});
      }
      taken.push([x-r-3,y-r-3,x+r+3,y+r+3]);
    }
    const [lx,ly] = toScreen([lab[1],lab[0]]);
    const homeName = level >= 9.7 ? "USTC · East Campus" : "Hefei";
    mark(lx, ly, homeName, "lab", { home: true, name: homeName }, 4.6);
    seen.add("hefei");
    const reader = visitor && toScreen([visitor.place[1],visitor.place[0]]);
    let shared = false;
    for (const place of places) {
      // A country total has no city coordinate. Stop drawing it when regional
      // detail appears. Likewise, never put a visitor pin on a street.
      if (360 / view.zoom < (place.approx ? 35 : 0.2)) continue;
      const [x,y] = toScreen([place.lon, place.lat]);
      if (reader && Math.hypot(reader[0]-x,reader[1]-y)<9) shared = true;
      const title = place.city || place.label.split(",")[0];
      const text = `${title} · ${place.visits.toLocaleString("en-US")}`;
      if (Math.hypot(lx-x,ly-y) < 11) {
        hits.unshift({place,x,y});
      } else {
        mark(x,y,text,"visit",{place},3+place.intensity*1.7,place.approx);
      }
      seen.add(title.toLowerCase());
    }
    if (reader && !shared && 360 / view.zoom >= 0.2 && Math.hypot(lx-reader[0],ly-reader[1]) > 12) {
      mark(...reader, visitor.name || "You", "you", {name:"Your estimated location"}, 3.6);
    }
    if (world || level < 5.4) {
      for (const [text,lat,lon] of world ? CONTINENTS : COUNTRIES) {
        label(...toScreen([lon,lat]),text,"region",null,{flat:true});
      }
    }
    if (selected) {
      const [text,lon,lat] = selected;
      label(...toScreen([lon,lat]),text,"city",{city:selected, name:text},{point:2.7});
    }
    let used = 0;
    if (names.length && !move) {
      names.sort((a,b)=>a[2]-b[2]);
      for (const [x,y,priority,kind,text] of names) {
        if (priority > level - 2 || x<0 || x>width || y<0 || y>height) continue;
        if (priority > 4 && used > width*height/3300) break;
        const style = kind === "place" && priority > 2 ? "small" : kind;
        const point = kind === "water" || kind === "road" ? 0 : priority < 4 ? 2.4 : 1.65;
        if (label(x,y,text,style,null,{point,flat:!point,pad:3})) used++;
      }
    }
    if (level < 9.8 || !names.length) {
      const limit = world ? (compact ? 9 : 24) : Math.max(16,width*height/6600);
      const rank = world ? 1 : Math.min(10, Math.ceil(level + 0.25));
      let count = 0;
      for (const city of EARTH.cities) {
        const [name,lon,lat,order] = city;
        if (order > rank || seen.has(name.toLowerCase())) continue;
        const [x,y] = toScreen([lon,lat]);
        if (x<6 || x>width-6 || y<6 || y>height-6 || blocked(x-3,y-3,6,6)) continue;
        const major = order < Math.max(2,rank-2);
        if (label(x,y,name,major?"city":"small",{city,name},{point:major?2:1.4,pad:world?9:4})) count++;
        if (count >= limit) break;
      }
    }
    if ("letterSpacing" in g) g.letterSpacing = "0px";
  }

  // Screen points of the route, split where it leaves one edge of the view and enters the other.
  function routePieces(points) {
    const pieces = [[]];
    points.forEach((point, k) => {
      const [x, y] = toScreen(point);
      const last = pieces[pieces.length - 1];
      const previous = last[last.length - 1];
      if (point[1] > NORTH || (previous && Math.abs(x - previous[0]) > size.width / 2)) {
        if (last.length) pieces.push([]);
        if (point[1] > NORTH) return;
      }
      pieces[pieces.length - 1].push([x, y, k]);
    });
    return pieces.filter((piece) => piece.length > 1);
  }

  function drawRoute(now) {
    const grown = still ? 1 : Math.min(1, Math.max(0, (now - routeStart) / 1500));
    const shown = route.slice(0, Math.ceil(route.length * grown));
    const [first, last] = [toScreen(route[0]), toScreen(route[route.length - 1])];
    const paint = Math.hypot(last[0] - first[0], last[1] - first[1]) < size.width / 2
      ? ctx.createLinearGradient(...first, ...last)
      : null;
    paint?.addColorStop(0, color.you);
    paint?.addColorStop(1, color.lab);
    ctx.strokeStyle = paint || color.lab;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    for (const piece of routePieces(shown)) {
      piece.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    }
    ctx.stroke();

    // A light runs from the reader to the lab every few seconds.
    if (still || grown < 1) return;
    const travel = ((now - routeStart - 1500) % 4200) / 2800;
    if (travel > 1) return;
    const head = Math.floor(travel * (route.length - 1));
    const tail = routePieces(route.slice(Math.max(0, head - 18), head + 1)).pop() || [];
    ctx.save();
    ctx.lineCap = "round";
    ctx.strokeStyle = "#ffffff";
    ctx.shadowColor = color.lab;
    ctx.shadowBlur = 8;
    for (let k = tail.length - 1; k > 0; k -= 1) {
      const age = tail.length - 1 - k;
      ctx.globalAlpha = (1 - age / 18) ** 1.6;
      ctx.lineWidth = 2.6 - age * 0.1;
      ctx.beginPath();
      ctx.moveTo(tail[k][0], tail[k][1]);
      ctx.lineTo(tail[k - 1][0], tail[k - 1][1]);
      ctx.stroke();
    }
    const end = tail[tail.length - 1];
    if (end && end[2] === head) {
      ctx.globalAlpha = 1;
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(end[0], end[1], 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function draw(now = performance.now()) {
    if (!size.width || !size.height) return;
    if (move) {
      const t = Math.min(1, (now - move.start) / move.duration);
      const e = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
      const { from, to } = move;
      const turn = to.lon - from.lon - 360 * Math.round((to.lon - from.lon) / 360);
      const zoom = from.zoom * (to.zoom / from.zoom) ** e;
      const blend = from.zoom === to.zoom ? e : (1 - from.zoom / zoom) / (1 - from.zoom / to.zoom);
      view = clampY({lon: from.lon + turn * blend, y: from.y + (to.y - from.y) * blend, zoom});
      if (t >= 1) {
        view = to;
        const { onEnd } = move;
        move = null;
        onEnd?.();
        if (routeStart === Infinity) routeStart = now;
      }
    }
    paintLayer();
    const { dpr } = size;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(layer, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (visitor && route.length && routeStart !== Infinity && view.zoom <= minZoom() * 4) {
      ctx.globalAlpha = 0.75;
      drawRoute(now);
      ctx.globalAlpha = 1;
    }
  }

  function tick(now) {
    frame = 0;
    if (pending && onScreen) {
      pending = false;
      if (auto) goTo(autoView());
      else routeStart = now;
    }
    draw(now);
    const animate = !still && route.length && view.zoom <= minZoom() * 4;
    if (onScreen && (animate || move)) frame = requestAnimationFrame(tick);
  }

  function wake() {
    if (!frame && onScreen) frame = requestAnimationFrame(tick);
  }

  // --- zoom and pan -------------------------------------------------------

  function takeOver() {
    regional = false;
    tip.hidden = true;
    if (auto || nav.querySelector('[aria-pressed="true"]')) showMode("");
    auto = false;
    selected = null;
    move = null;
    pending = false;
    if (routeStart === Infinity) routeStart = performance.now();
  }

  function zoomAt(px, py, factor, duration = 0) {
    const k = scale();
    const geoX = view.lon + (px - size.width / 2) / k;
    const geoY = view.y - (py - size.height / 2) / k;
    const zoom = Math.min(MAX_ZOOM, Math.max(minZoom(), view.zoom * factor));
    const next = zoom * size.width / 360;
    const target = clampY({ lon: geoX - (px - size.width / 2) / next, y: geoY + (py - size.height / 2) / next, zoom });
    if (duration) {
      goTo(target, duration);
    } else {
      view = target;
      waitForGesture();
      draw();
    }
  }

  function focusPlace(place) {
    const span = place.approx ? (size.width < 600 ? 58 : 78) : (size.width < 600 ? 0.22 : 0.35);
    go(place.lon, place.lat, span, "", null, () => {
      const [x, y] = toScreen([place.lon, place.lat]);
      showTip({place, x, y});
    });
  }

  // Labels are a second way to navigate. The search index is local and
  // independent of the list of visits.
  const host = container.closest(".visitors");
  const nav = document.createElement("div");
  nav.className = "map-presets";
  nav.setAttribute("role","group");
  nav.setAttribute("aria-label","Map views");
  const scaleLine = document.createElement("div");
  scaleLine.className = "map-scale";
  const status = document.createElement("div");
  status.className = "map-state";
  status.setAttribute("role","status");
  function showMode(name) {
    for (const b of nav.querySelectorAll("[data-view]")) {
      b.setAttribute("aria-pressed", b.dataset.view === name ? "true" : "false");
    }
    host.classList.toggle("is-exploring", name !== "World");
    layerKey = "";
  }
  function preset(label, description, perform) {
    const b = Object.assign(document.createElement("button"), {type:"button", textContent:label, title:description});
    b.dataset.view = label;
    b.addEventListener("click",perform);
    nav.append(b);
  }
  function reset() {
    takeOver();
    auto = true;
    selected = null;
    closeSearch();
    showMode("World");
    goTo(autoView(),650);
  }
  function go(lon,lat,span,mode="",city=null,onEnd) {
    takeOver();
    closeSearch();
    showMode(mode);
    selected = city;
    const zoom = Math.max(minZoom(),Math.min(MAX_ZOOM,360/span));
    goTo(clampY({lon, y:millerY(lat), zoom}),720,onEnd);
  }
  function home(campus) {
    if (campus) go(117.2626,31.8402,size.width<600?0.021:0.0315,"USTC");
    else go(lab[1],lab[0],size.width<600?0.224:0.35,"Hefei");
  }
  function visitCity(city) {
    if (city[0] === "Hefei") return home(false);
    go(city[1],city[2],size.width<600?0.22:0.36,"",city);
  }
  preset("World","Return to the visitor map", reset);
  preset("Hefei","Explore Hefei", () => home(false));
  preset("USTC","Explore the USTC campuses", () => home(true));
  const finder = document.createElement("div");
  finder.className = "map-search";
  const field = Object.assign(document.createElement("input"), {type:"search",placeholder:"Find a city",autocomplete:"off",spellcheck:false});
  field.setAttribute("aria-label","Find a city");
  const results = document.createElement("div");
  const searchButton = Object.assign(document.createElement("button"),{type:"button", title:"Find a city"});
  searchButton.setAttribute("aria-label","Find a city");
  searchButton.setAttribute("aria-expanded","false");
  searchButton.innerHTML = '<svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.8"/><path d="m13 13 5 5"/></svg>';
  finder.append(field,results);
  nav.append(searchButton, finder);
  function closeSearch() {
    finder.hidden = true;
    searchButton.setAttribute("aria-expanded","false");
  }
  function normalize(str) {
    return str.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/['’ -]/g, "");
  }
  function suggest() {
    const query = normalize(field.value.trim());
    const matches = c => normalize(c[0]).startsWith(query) || (c[5] && c[5].startsWith(query));
    const found = query ? EARTH.cities.filter(matches)
      .sort((a,b) => Number(normalize(b[0])===query)-Number(normalize(a[0])===query)) : [];
    results.replaceChildren();
    for (const city of found.slice(0,4)) {
      const b = Object.assign(document.createElement("button"), {type:"button",textContent:[city[0], /[\u4e00-\u9faf]/.test(query) ? city[5] : "", city[4]].filter(Boolean).join(" · ")});
      b.addEventListener("click",()=>{visitCity(city);searchButton.focus({preventScroll:true});});
      results.append(b);
    }
    if (query && !found.length) results.append(Object.assign(document.createElement("span"),{textContent:"No matching city"}));
  }
  field.addEventListener("input",suggest);
  field.addEventListener("keydown",event=>{
    if(event.key === "Enter") results.querySelector("button")?.click();
    if(event.key === "ArrowDown") results.querySelector("button")?.focus();
  });
  searchButton.addEventListener("click",()=>{
    if (!finder.hidden) return closeSearch();
    finder.hidden=false;
    searchButton.setAttribute("aria-expanded","true");
    field.value="";
    suggest();
    field.focus({preventScroll:true});
  });
  nav.addEventListener("focusout",event=>{if (!nav.contains(event.relatedTarget)) closeSearch();});
  closeSearch();
  showMode("World");
  container.addEventListener("keydown",event=>{
    if (event.key === "Escape") {
      if (!finder.hidden) {closeSearch();searchButton.focus({preventScroll:true});}
      else reset();
    }
  });
  function setScale(k) {
    if (auto) return;
    const latitude = (Math.atan(Math.exp(view.y * RADIANS / 1.25))-Math.PI/4)/(0.4*RADIANS);
    const metresPerPixel = 111195 * Math.cos(latitude*RADIANS) / k;
    const target = metresPerPixel * (size.width < 600 ? 63 : 106);
    const base = 10 ** Math.floor(Math.log10(target));
    const metres = base * (target/base >= 5 ? 5 : target/base >= 2 ? 2 : 1);
    scaleLine.style.width = `${metres/metresPerPixel}px`;
    scaleLine.textContent = metres >= 1000 ? `${metres/1000} km` : `${metres} m`;
  }

  const button = (text, name, action) => {
    const element = Object.assign(document.createElement("button"), { type: "button", textContent: text });
    if (!text) {
      // Four corners pointing outwards: back to the whole picture.
      element.innerHTML = '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4"/></svg>';
    }
    element.setAttribute("aria-label", name);
    element.title = name;
    element.addEventListener("click", action);
    controls.append(element);
  };
  button("+", "Zoom in", () => {
    takeOver();
    zoomAt(size.width / 2, size.height / 2, 2, 350);
  });
  button("−", "Zoom out", () => {
    takeOver();
    zoomAt(size.width / 2, size.height / 2, 0.5, 350);
  });
  button("", "Show everything", reset);

  // A note for the place under the pointer: where, how many visits, and when the last one was.
  const tip = document.createElement("div");
  tip.className = "map-tip";
  tip.hidden = true;
  const day = (value) => {
    const date = new Date(`${value}T12:00:00Z`);
    return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  };
  function placeAt(px,py,reach) {
    let found = null;
    let best = Infinity;
    for (const hit of hits) {
      const d = Math.hypot(px-hit.x,py-hit.y);
      const [l,t,r,b] = hit.box || [];
      const inside = px>=l-1 && px<=r+1 && py>=t-2 && py<=b+2;
      const score = (inside ? 0 : d) + (hit.place || hit.home ? 0 : 4);
      if ((inside || d < reach) && score < best) {found = hit;best = score;}
    }
    return found;
  }
  function showTip(found) {
    if (!found) {
      tip.hidden = true;
      return;
    }
    const { place, home, city, x, y } = found;
    const title = Object.assign(document.createElement("strong"), { textContent: place?.label || found.name });
    const detail = document.createElement("span");
    if (place) {
      const visits = `${place.visits.toLocaleString("en-US")} ${place.visits === 1 ? "visit" : "visits"}`;
      detail.textContent = place.last ? `${visits} · Last visit ${day(place.last)}` : visits;
    } else {
      detail.textContent = home ? "Explore USTC in Hefei" : city ? "Zoom to city" : "Based on your network";
    }
    tip.replaceChildren(title, detail);
    tip.hidden = false;
    const top = y - tip.offsetHeight - 14 < 8 ? y + 14 : y - tip.offsetHeight - 14;
    const [buttons, above, , below] = buttonArea();
    const right = top + tip.offsetHeight > above && top < below ? buttons : size.width - 8;
    const left = Math.max(6,Math.min(right - tip.offsetWidth, x - tip.offsetWidth / 2));
    tip.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  }

  const hint = document.createElement("p");
  hint.className = "map-hint";
  hint.textContent = /Mac|iPhone|iPad/.test(navigator.platform) ? "Hold ⌘ and scroll to zoom" : "Hold Ctrl and scroll to zoom";
  let hintTimer = 0;

  // A plain scroll keeps scrolling the page; with Ctrl or ⌘ (or a trackpad pinch) it zooms.
  canvas.addEventListener("wheel", (event) => {
    if (!event.ctrlKey && !event.metaKey) {
      hint.classList.add("is-shown");
      clearTimeout(hintTimer);
      hintTimer = setTimeout(() => hint.classList.remove("is-shown"), 1300);
      return;
    }
    event.preventDefault();
    takeOver();
    const box = canvas.getBoundingClientRect();
    zoomAt(event.clientX - box.left, event.clientY - box.top, Math.exp(-event.deltaY * 0.0022));
  }, { passive: false });

  canvas.addEventListener("dblclick", (event) => {
    if (move) return;
    takeOver();
    const box = canvas.getBoundingClientRect();
    zoomAt(event.clientX - box.left, event.clientY - box.top, event.shiftKey ? 0.5 : 2, 350);
  });

  // Drag with one pointer to pan, pinch with two to zoom.
  const pointers = new Map();
  const local = (event) => {
    const box = canvas.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top];
  };
  let travelled = 0;
  canvas.addEventListener("pointerdown", (event) => {
    closeSearch();
    canvas.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, local(event));
    canvas.classList.add("is-dragging");
    travelled = 0;
    tip.hidden = true;
    canvas.style.cursor = "";
  });
  canvas.addEventListener("pointermove", (event) => {
    if (!pointers.has(event.pointerId)) {
      if (event.pointerType === "mouse") {
        const found = placeAt(...local(event), 12);
        showTip(found);
        canvas.style.cursor = found ? "pointer" : "";
      }
      return;
    }
    const [px, py] = pointers.get(event.pointerId);
    const [nx, ny] = local(event);
    travelled += Math.hypot(nx - px, ny - py);
    if (travelled < 4) return;
    const before = [...pointers.values()];
    pointers.set(event.pointerId, local(event));
    const after = [...pointers.values()];
    takeOver();
    waitForGesture();
    const k = scale();
    if (after.length === 1) {
      const [[x0, y0], [x1, y1]] = [before[0], after[0]];
      view = clampY({ ...view, lon: view.lon - (x1 - x0) / k, y: view.y + (y1 - y0) / k });
    } else if (after.length === 2) {
      const middle = (points) => [(points[0][0] + points[1][0]) / 2, (points[0][1] + points[1][1]) / 2];
      const spread = (points) => Math.hypot(points[0][0] - points[1][0], points[0][1] - points[1][1]) || 1;
      const [m0, m1] = [middle(before), middle(after)];
      view = clampY({ ...view, lon: view.lon - (m1[0] - m0[0]) / k, y: view.y + (m1[1] - m0[1]) / k });
      zoomAt(m1[0], m1[1], spread(after) / spread(before));
    }
    draw();
  });
  const release = (event) => {
    pointers.delete(event.pointerId);
    if (!pointers.size) canvas.classList.remove("is-dragging");
    if (event.type !== "pointerup" || travelled >= 4 || pointers.size) return;
    const hit = placeAt(...local(event), event.pointerType === "mouse" ? 11 : 18);
    if (hit?.place && 360 / view.zoom > (hit.place.approx ? 80 : 0.5)) {
      focusPlace(hit.place);
    } else if (hit?.home) home(scale() < 6000);
    else if (hit?.city) visitCity(hit.city);
    else showTip(hit);
  };
  canvas.addEventListener("pointerleave", (event) => {
    if (event.pointerType === "mouse" && !pointers.size) tip.hidden = true;
  });
  canvas.addEventListener("pointerup", release);
  canvas.addEventListener("pointercancel", release);

  container.append(canvas, controls, hint, tip, nav, scaleLine, status);
  resize();
  new ResizeObserver(resize).observe(container);
  new IntersectionObserver((entries) => {
    onScreen = entries[entries.length - 1].isIntersecting;
    wake();
  }, { threshold: 0.25 }).observe(container);

  return {
    showVisitor(place, name = "") {
      route = greatCircle(place, lab);
      // The route starts at the reader and ends at the lab, with continuous longitudes.
      const points = route.length ? route : [[place[1], place[0]], [lab[1], lab[0]]];
      visitor = { place, name, points };
      layerKey = "";
      routeStart = Infinity;
      pending = true;
      wake();
    },
    focusCountry(code) {
      const group = places.filter((p) => p.code === code);
      if (!group.length) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.bottom < rect.height * 0.75 || rect.top > innerHeight - rect.height * 0.75) {
        canvas.scrollIntoView({block: "center", behavior: still ? "instant" : "smooth"});
      }
      const p = group[0];
      if (group.length === 1) return focusPlace(p);
      takeOver();
      const points = group.map(({lon, lat}) => [lon + 360*Math.round((p.lon-lon)/360), lat]);
      goTo(fit(points),600);
    },
    showPlaces(list) {
      tip.hidden = true;
      places = list
        .map((p) => ({
          code: p.code,
          city: p.city,
          lat: Number(p.lat),
          lon: Number(p.lon),
          visits: Math.max(1, Number(p.visits) || 1),
          approx: Boolean(p.approx),
          label: String(p.label || p.city || ""),
          last: String(p.last_seen || "")
        }))
        .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon));
      const peak = Math.max(1, ...places.map((place) => place.visits));
      for (const place of places) place.intensity = (place.visits / peak) ** 0.75;
      layerKey = "";
      pending = true;
      wake();
    }
  };
}
