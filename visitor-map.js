// A map of the world on a cylindrical (Miller) projection: land and coastlines, a heat map of all
// recorded visits, the reader and the lab with their names, and the shortest route between them
// with a light running along it. Readers can zoom and pan; until they do, the view follows the data.
// Land outline: Natural Earth (public domain). No country borders are drawn.

import LAND from "./assets/data/world-land.js";

const RADIANS = Math.PI / 180;
const NORTH = 80; // latitudes shown
const SOUTH = -58;
const MAX_ZOOM = 12; // readers can zoom in to about a province
const LAB_NAME = "Hefei";
const HAZE = 11; // degrees: how wide the glow is for a reader known only by country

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
  canvas.setAttribute("aria-label", "World map. The places are also listed below it.");
  const ctx = canvas.getContext("2d");
  const layer = document.createElement("canvas");
  const layerCtx = layer.getContext("2d");
  const controls = document.createElement("div");
  controls.className = "map-controls";
  const heat = document.createElement("canvas"); // a quarter of the resolution, then smoothed up
  const heatCtx = heat.getContext("2d", { willReadFrequently: true });
  const css = getComputedStyle(container);
  const color = Object.fromEntries(
    ["ocean", "land", "coast", "grid", "you", "lab"].map((name) => [name, css.getPropertyValue(`--map-${name}`).trim()])
  );
  const font = css.fontFamily;
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const paths = landPaths();
  const ramp = heatRamp();

  let size = { width: 0, height: 0, dpr: 1 };
  let view = { lon: lab[1], y: (TOP + BOTTOM) / 2, zoom: 1 };
  let move = null; // { from, to, start, duration }
  let auto = true; // the view follows the data until the reader moves the map
  let visitor = null; // { place, name, points }
  let route = []; // [[lon, lat], ...]
  let places = []; // all recorded visits: [{ lat, lon, visits }]
  let routeStart = Infinity;
  let pending = false;
  let onScreen = false;
  let frame = 0;
  let layerKey = "";
  let heatKey = "";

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
    const ys = points.filter(([, lat]) => lat < NORTH).map(([, lat]) => millerY(lat));
    const spanX = Math.max(...xs) - Math.min(...xs) + 70;
    const spanY = Math.max(...ys) - Math.min(...ys) + 34;
    const zoom = Math.min(4, Math.max(minZoom(), Math.min(360 / spanX, (360 * size.height) / (size.width * spanY))));
    return clampY({ lon: center, y: (Math.max(...ys) + Math.min(...ys)) / 2, zoom });
  }

  // With many visits the map zooms out as far as it can. Where the whole world fits, the widest
  // empty ocean becomes the seam; on a narrow screen the view turns to where most readers are.
  function autoView() {
    // The closing scene shows the whole world, turned to a fixed longitude: the layout names the
    // one at the left edge, so that the text lies over the empty Pacific.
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
            return sum + (offset < span / 2 - 30 ? weight : 0);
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

  function goTo(target, duration = 1500) {
    if (still || !onScreen) {
      view = target;
      routeStart = performance.now();
      draw();
      return;
    }
    move = { from: view, to: target, start: performance.now(), duration };
    wake();
  }

  function resize() {
    const width = container.clientWidth;
    const height = container.clientHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1, 3200 / Math.max(1, width));
    size = { width, height, dpr };
    [canvas, layer].forEach((target) => {
      target.width = Math.round(width * dpr);
      target.height = Math.round(height * dpr);
    });
    heat.width = Math.ceil(width / 4);
    heat.height = Math.ceil(height / 4);
    view = auto && !pending ? autoView() : clampY({ ...view, zoom: Math.max(view.zoom, minZoom()) });
    layerKey = heatKey = "";
    draw();
  }

  const viewKey = () => `${view.lon.toFixed(4)} ${view.y.toFixed(4)} ${view.zoom.toFixed(5)} ${size.width}x${size.height}`;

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
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    paintNames(g);
  }

  // Continent names at world scale, country names closer in; a name that would overlap is left out.
  const buttonArea = () => [
    controls.offsetLeft - 10,
    controls.offsetTop - 10,
    controls.offsetLeft + controls.offsetWidth + 10,
    controls.offsetTop + controls.offsetHeight + 10
  ];

  function paintNames(g) {
    const taken = [buttonArea()]; // no name goes behind the zoom buttons
    const world = view.zoom < 2;
    const names = world ? CONTINENTS : COUNTRIES;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = world ? `600 11px ${font}` : `500 ${view.zoom > 5 ? 13 : 11}px ${font}`;
    if ("letterSpacing" in g) g.letterSpacing = world ? "3px" : "0.5px";
    g.fillStyle = world ? "rgba(225, 233, 240, 0.34)" : "rgba(225, 233, 240, 0.5)";
    for (const [name, lat, lon] of names) {
      const text = world ? name.toUpperCase() : name;
      const [x, y] = toScreen([lon, lat]);
      const half = g.measureText(text).width / 2 + 4;
      const box = [x - half, y - 9, x + half, y + 9];
      if (box[0] < 0 || box[2] > size.width || box[1] < 0 || box[3] > size.height) continue; // whole names only
      if (taken.some((t) => box[0] < t[2] && t[0] < box[2] && box[1] < t[3] && t[1] < box[3])) continue;
      taken.push(box);
      g.fillText(text, x, y);
    }
    if ("letterSpacing" in g) g.letterSpacing = "0px";
    g.textAlign = "start";
  }

  // Every recorded place adds a soft spot; where spots overlap the map glows brighter.
  function paintHeat() {
    const key = `${viewKey()} ${places.length}`;
    if (key === heatKey) return;
    heatKey = key;
    const w = heat.width;
    const h = heat.height;
    heatCtx.setTransform(1, 0, 0, 1, 0, 0);
    heatCtx.globalCompositeOperation = "source-over";
    heatCtx.clearRect(0, 0, w, h);
    if (!places.length) return;
    heatCtx.globalCompositeOperation = "lighter";
    const most = Math.log1p(Math.max(...places.map((p) => p.visits)));
    const radius = Math.min(16, 4.5 * Math.min(1, Math.sqrt(size.width / 1000)) + 2 * Math.log2(view.zoom / minZoom()));
    for (const place of places) {
      const [sx, sy] = toScreen([place.lon, place.lat]);
      const [x, y] = [sx / 4, sy / 4];
      const reach = place.approx ? Math.max(radius * 2, (HAZE * scale()) / 4) : radius;
      if (x < -reach || y < -reach || x > w + reach || y > h + reach) continue;
      const share = Math.log1p(place.visits) / most;
      const weight = place.approx ? 0.14 + 0.24 * share : 0.25 + 0.55 * share;
      const spot = heatCtx.createRadialGradient(x, y, 0, x, y, reach);
      spot.addColorStop(0, `rgba(255, 255, 255, ${weight})`);
      if (place.approx) spot.addColorStop(0.55, `rgba(255, 255, 255, ${weight * 0.6})`);
      spot.addColorStop(1, "rgba(255, 255, 255, 0)");
      heatCtx.fillStyle = spot;
      heatCtx.fillRect(x - reach, y - reach, reach * 2, reach * 2);
    }
    const image = heatCtx.getImageData(0, 0, w, h);
    const data = image.data;
    for (let i = 0; i < data.length; i += 4) {
      const n = data[i + 3] * 4;
      data[i] = ramp[n];
      data[i + 1] = ramp[n + 1];
      data[i + 2] = ramp[n + 2];
      data[i + 3] = ramp[n + 3];
    }
    heatCtx.putImageData(image, 0, 0);
  }

  function marker([x, y], fill, dot, now, phase) {
    ctx.save();
    ctx.fillStyle = fill;
    ctx.shadowColor = fill;
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.arc(x, y, 4.5 * dot, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = fill;
    ctx.lineWidth = 1.2;
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    ctx.arc(x, y, 9.5 * dot, 0, Math.PI * 2);
    ctx.stroke();
    if (!still) {
      const t = ((now / 1000 + phase) % 2.6) / 2.6;
      ctx.globalAlpha = 0.45 * (1 - t);
      ctx.beginPath();
      ctx.arc(x, y, (9.5 + 18 * t) * dot, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function label(text, [x, y], side, fill) {
    ctx.font = `600 ${size.width < 600 ? 12 : 13}px ${font}`;
    const width = ctx.measureText(text).width;
    let left = side === "right" ? x + 14 : x - 14 - width;
    const [buttons, above, , below] = buttonArea();
    const right = y > above && y < below ? buttons : size.width - 8;
    if (left + width > right) left = x - 14 - width;
    if (left < 8) left = x + 14;
    ctx.lineJoin = "round";
    ctx.lineWidth = 4;
    ctx.strokeStyle = color.ocean;
    ctx.fillStyle = fill;
    ctx.textBaseline = "middle";
    ctx.strokeText(text, left, y);
    ctx.fillText(text, left, y);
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
    ctx.lineWidth = 1.6;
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
    if (!size.width) return;
    if (move) {
      const t = Math.min(1, (now - move.start) / move.duration);
      const e = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
      const { from, to } = move;
      const turn = to.lon - from.lon - 360 * Math.round((to.lon - from.lon) / 360);
      view = clampY({
        lon: from.lon + turn * e,
        y: from.y + (to.y - from.y) * e,
        zoom: from.zoom * (to.zoom / from.zoom) ** e
      });
      if (t >= 1) {
        view = to;
        move = null;
        if (routeStart === Infinity) routeStart = now;
      }
    }
    paintLayer();
    paintHeat();
    const { width, dpr } = size;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(layer, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (places.length) {
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(heat, 0, 0, heat.width * 4, heat.height * 4);
      // Each known city also gets a small point of light.
      ctx.fillStyle = "rgba(255, 236, 214, 0.9)";
      ctx.beginPath();
      for (const place of places) {
        if (place.approx) continue;
        const [x, y] = toScreen([place.lon, place.lat]);
        if (x < -4 || y < -4 || x > width + 4 || y > size.height + 4) continue;
        ctx.moveTo(x + 1.3, y);
        ctx.arc(x, y, 1.3, 0, Math.PI * 2);
      }
      ctx.fill();
    }

    const dot = width < 600 ? 0.8 : 1;
    const labSpot = toScreen([lab[1], lab[0]]);
    const ready = visitor && !pending && routeStart !== Infinity;
    const youSpot = ready ? toScreen([visitor.place[1], visitor.place[0]]) : null;
    if (youSpot && Math.hypot(youSpot[0] - labSpot[0], youSpot[1] - labSpot[1]) < 20) {
      // A reader in or near Hefei shares the lab's spot: one dot with both rings.
      marker(labSpot, color.lab, dot, now, 0);
      ctx.strokeStyle = color.you;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(...labSpot, 15 * dot, 0, Math.PI * 2);
      ctx.stroke();
      label(visitor.name && visitor.name !== LAB_NAME ? `${visitor.name} · ${LAB_NAME}` : LAB_NAME, labSpot, "right", "#ffffff");
      return;
    }
    if (youSpot && route.length) drawRoute(now);
    marker(labSpot, color.lab, dot, now, 0);
    const youLeft = youSpot && youSpot[0] < labSpot[0];
    label(LAB_NAME, labSpot, youLeft ? "right" : "left", "#ffffff");
    if (youSpot) {
      marker(youSpot, color.you, dot, now, 1.3);
      if (visitor.name) label(visitor.name, youSpot, youLeft ? "left" : "right", "#ffffff");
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
    if (onScreen && (!still || move)) frame = requestAnimationFrame(tick);
  }

  function wake() {
    if (!frame && onScreen) frame = requestAnimationFrame(tick);
  }

  // --- zoom and pan -------------------------------------------------------

  function takeOver() {
    auto = false;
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
      draw();
    }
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
  button("", "Show everything", () => {
    auto = true;
    goTo(autoView(), 700);
  });

  // A note for the place under the pointer: where, how many visits, and when the last one was.
  const tip = document.createElement("div");
  tip.className = "map-tip";
  tip.hidden = true;
  const day = (value) => {
    const date = new Date(`${value}T12:00:00Z`);
    return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  };
  function placeAt(px, py, reach) {
    let found = null;
    let best = 2;
    for (const place of places) {
      const [x, y] = toScreen([place.lon, place.lat]);
      const near = Math.hypot(x - px, y - py) / (place.approx ? Math.max(reach, (HAZE / 2) * scale()) : reach);
      const rank = place.approx ? near + 1 : near; // a city wins over the glow around it
      if (near < 1 && rank < best) {
        best = rank;
        found = { place, x, y };
      }
    }
    return found;
  }
  function showTip(found) {
    if (!found) {
      tip.hidden = true;
      return;
    }
    const { place, x, y } = found;
    const title = Object.assign(document.createElement("strong"), { textContent: place.label || "Unknown place" });
    const visits = `${place.visits.toLocaleString("en-US")} ${place.visits === 1 ? "visit" : "visits"}`;
    const detail = Object.assign(document.createElement("span"), { textContent: place.last ? `${visits} · last on ${day(place.last)}` : visits });
    tip.replaceChildren(title, detail);
    tip.hidden = false;
    const top = y - tip.offsetHeight - 14 < 8 ? y + 14 : y - tip.offsetHeight - 14;
    const [buttons, above, , below] = buttonArea();
    const right = top + tip.offsetHeight > above && top < below ? buttons : size.width - 8;
    const left = Math.min(right - tip.offsetWidth, Math.max(8, x - tip.offsetWidth / 2));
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
    // A tap, not a drag, opens the note for the place under the finger.
    if (event.type === "pointerup" && travelled < 4) showTip(placeAt(...local(event), event.pointerType === "mouse" ? 12 : 22));
  };
  canvas.addEventListener("pointerleave", (event) => {
    if (event.pointerType === "mouse" && !pointers.size) tip.hidden = true;
  });
  canvas.addEventListener("pointerup", release);
  canvas.addEventListener("pointercancel", release);

  container.append(canvas, controls, hint, tip);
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
      routeStart = Infinity;
      pending = true;
      wake();
    },
    showPlaces(list) {
      places = list
        .map((p) => ({
          lat: Number(p.lat),
          lon: Number(p.lon),
          visits: Math.max(1, Number(p.visits) || 1),
          approx: Boolean(p.approx),
          label: String(p.label || p.city || ""),
          last: String(p.last_seen || "")
        }))
        .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon));
      heatKey = "";
      pending = true;
      wake();
    }
  };
}

// The colours of the glow, from faint to brightest, as 256 RGBA entries.
function heatRamp() {
  const strip = document.createElement("canvas");
  strip.width = 256;
  strip.height = 1;
  const g = strip.getContext("2d", { willReadFrequently: true });
  const paint = g.createLinearGradient(0, 0, 256, 0);
  paint.addColorStop(0, "rgba(160, 60, 30, 0)");
  paint.addColorStop(0.18, "rgba(200, 84, 42, 0.32)");
  paint.addColorStop(0.45, "rgba(236, 154, 94, 0.62)");
  paint.addColorStop(0.75, "rgba(255, 210, 150, 0.85)");
  paint.addColorStop(1, "rgba(255, 248, 232, 0.95)");
  g.fillStyle = paint;
  g.fillRect(0, 0, 256, 1);
  return g.getImageData(0, 0, 256, 1).data;
}
