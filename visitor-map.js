// A map of the world on a cylindrical (Miller) projection: land and coastlines, the reader and
// the lab with their names, and the shortest route between them with a light running along it.
// The view moves so that both places and the whole route are in sight.
// Land outline: Natural Earth (public domain). No country borders are drawn.

import LAND from "./assets/data/world-land.js";

const RADIANS = Math.PI / 180;
const NORTH = 80; // latitudes shown
const SOUTH = -58;
const MAX_ZOOM = 4; // at most a quarter of the world across
const LAB_NAME = "Hefei";

// Miller projection, in degrees: x is longitude, y grows northwards.
const millerY = (latitude) => (1.25 * Math.log(Math.tan(Math.PI / 4 + 0.4 * latitude * RADIANS))) / RADIANS;
const TOP = millerY(NORTH);
const BOTTOM = millerY(SOUTH);

function landPaths() {
  const fill = new Path2D();
  const coast = new Path2D();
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
    points.forEach(([x, y], k) => (k ? fill.lineTo(x, y) : fill.moveTo(x, y)));
    fill.closePath();
    // The data cuts Russia along the 180th meridian. The cut is not a coast, so it is not stroked.
    points.forEach(([x, y], k) => {
      const [px] = points[(k || points.length) - 1];
      const cut = Math.abs(x) > 179.9 && Math.abs(px) > 179.9;
      if (k === 0 || cut) coast.moveTo(x, y);
      else coast.lineTo(x, y);
    });
  }
  return { fill, coast };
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
  const ctx = canvas.getContext("2d");
  const layer = document.createElement("canvas");
  const layerCtx = layer.getContext("2d");
  const css = getComputedStyle(container);
  const color = Object.fromEntries(
    ["ocean", "land", "coast", "grid", "you", "lab"].map((name) => [name, css.getPropertyValue(`--map-${name}`).trim()])
  );
  const font = css.fontFamily;
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const paths = landPaths();

  let size = { width: 0, height: 0, dpr: 1 };
  let view = { lon: lab[1], y: (TOP + BOTTOM) / 2, zoom: 1 };
  let move = null; // { from, to, start }
  let visitor = null; // { place, name }
  let route = []; // [[lon, lat], ...]
  let routeStart = Infinity;
  let pending = false;
  let onScreen = false;
  let frame = 0;
  let layerView = "";

  const minZoom = () => Math.max(1, (360 * size.height) / (size.width * (TOP - BOTTOM)));
  const scale = (v = view) => (v.zoom * size.width) / 360;
  const clampY = (v) => {
    const half = size.height / 2 / scale(v);
    return { ...v, y: Math.min(TOP - half, Math.max(BOTTOM + half, v.y)) };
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
    const zoom = Math.min(MAX_ZOOM, Math.max(minZoom(), Math.min(360 / spanX, (360 * size.height) / (size.width * spanY))));
    return clampY({ lon: center, y: (Math.max(...ys) + Math.min(...ys)) / 2, zoom });
  }

  function resize() {
    const width = container.clientWidth;
    const height = container.clientHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    size = { width, height, dpr };
    [canvas, layer].forEach((target) => {
      target.width = Math.round(width * dpr);
      target.height = Math.round(height * dpr);
    });
    if (visitor && !move) view = fit(visitor.points);
    else view = clampY({ ...view, zoom: Math.max(view.zoom, minZoom()) });
    layerView = "";
    draw();
  }

  function paintLayer() {
    const key = `${view.lon.toFixed(3)} ${view.y.toFixed(3)} ${view.zoom.toFixed(4)} ${size.width}x${size.height}`;
    if (key === layerView) return;
    layerView = key;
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

    // Land, drawn three times so that the world wraps around at the edges.
    for (const shift of [-360, 0, 360]) {
      g.setTransform(k * dpr, 0, 0, -k * dpr, (width / 2 + (shift - view.lon) * k) * dpr, (height / 2 + view.y * k) * dpr);
      g.fillStyle = color.land;
      g.fill(paths.fill);
      g.strokeStyle = color.coast;
      g.lineWidth = 0.9 / k;
      g.stroke(paths.coast);
    }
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
    if (left + width > size.width - 8) left = x - 14 - width;
    if (left < 8) left = x + 14;
    ctx.lineJoin = "round";
    ctx.lineWidth = 4;
    ctx.strokeStyle = color.ocean;
    ctx.fillStyle = fill;
    ctx.textBaseline = "middle";
    ctx.strokeText(text, left, y);
    ctx.fillText(text, left, y);
  }

  function drawRoute(now) {
    const grown = still ? 1 : Math.min(1, Math.max(0, (now - routeStart) / 1500));
    const shown = route.slice(0, Math.ceil(route.length * grown)).map((point) => toScreen(point));
    if (shown.length < 2) return;
    const [first, last] = [toScreen(route[0]), toScreen(route[route.length - 1])];
    const paint = ctx.createLinearGradient(...first, ...last);
    paint.addColorStop(0, color.you);
    paint.addColorStop(1, color.lab);
    ctx.strokeStyle = paint;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    shown.forEach(([x, y], k) => {
      const offMap = route[k][1] > NORTH;
      if (k === 0 || offMap || route[k - 1][1] > NORTH) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    // A light runs from the reader to the lab every few seconds.
    if (still || grown < 1) return;
    const travel = ((now - routeStart - 1500) % 4200) / 2800;
    if (travel > 1) return;
    const head = Math.floor(travel * (route.length - 1));
    ctx.save();
    ctx.lineCap = "round";
    ctx.strokeStyle = "#ffffff";
    ctx.shadowColor = color.lab;
    ctx.shadowBlur = 8;
    // A short comet tail that fades towards the reader.
    for (let k = 0; k < 18 && head - k > 0; k += 1) {
      if (route[head - k][1] > NORTH) break;
      ctx.globalAlpha = (1 - k / 18) ** 1.6;
      ctx.lineWidth = 2.6 - k * 0.1;
      ctx.beginPath();
      ctx.moveTo(...toScreen(route[head - k]));
      ctx.lineTo(...toScreen(route[head - k - 1]));
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(...toScreen(route[head]), 2.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function draw(now = performance.now()) {
    if (!size.width) return;
    if (move) {
      const t = Math.min(1, (now - move.start) / 1500);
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
        routeStart = now;
      }
    }
    paintLayer();
    const { width, dpr } = size;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(layer, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const dot = width < 600 ? 0.8 : 1;
    const labSpot = toScreen([lab[1], lab[0]]);
    const youSpot = visitor && !move && !pending ? toScreen([visitor.place[1], visitor.place[0]]) : null;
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
    if (pending) {
      pending = false;
      if (still) {
        view = fit(visitor.points);
        routeStart = -Infinity;
      } else {
        move = { from: view, to: fit(visitor.points), start: now };
      }
    }
    draw(now);
    if (onScreen && !still) frame = requestAnimationFrame(tick);
  }

  function wake() {
    if (!frame && onScreen) frame = requestAnimationFrame(tick);
  }

  container.append(canvas);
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
      pending = true;
      wake();
    }
  };
}
