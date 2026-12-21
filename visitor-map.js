// A world map made of dots, with the reader and the lab joined by a great circle and a light
// travelling along it.
// It needs no tile server or map library. Land outline derived from OpenStreetMap data.

const COLS = 150;
const ROWS = 74;
const MERIDIAN = 11; // keeps the Bering Strait at the edge of the map
const LAND =
  "AAAAAAAD///4AAGAIAAAAAAAAAAAAAAF33//AHAAADAAAAAAAAAAAAAA5kC//AAAAwD8AAAAAAAAAAAADBQA/+AAACAf4AAAAAAA" +
  "AAAAAD9vwf+AAACH//88AAAAAAAAP977vw/8AB8A/////9wAAAAAAf///94/gAD/n+/////+AAAAAD////zo8DgHe///////9gAA" +
  "AAB////QwcAAPf///////+IAAAAH//34GA4AAe///////98AAAAADg//4HQAAAfP//////2wAAAAADA//4PwAAMH///////BwAAA" +
  "AAIA//+PwAAGMf//////A4AAAAAAB////4AAaf///////wwAAAAAAAf///4AAHf///////4AAAAAAAA///9IAAB////////wAAAA" +
  "AAAAf/3+cAAD////////4AAAAAAAA////AAAD/9e/////wAAAAAAAA//36AAAB98O/////zAAAAAAAB//vwAAAfF4O/////CAAAA" +
  "AAAB///gAAAOJ//f////gAAAAAAAB///AAAAeA3+f///1CAAAAAAAB//+AAAAMaX/v///+jAAAAAAAB//+AAAAL4B/////4vAAAA" +
  "AAAA//8AAAAP4Af////+MAAAAAAAA//wAAAA/+4/////+IAAAAAAAAP/QAAAAf////////AAAAAAAAAvwQAAAB////f///+AAAAA" +
  "AAAAXwIAAAB////n///+AAAAAAAAAfgAAAAD////of//9AAAAAAAAADgYAAAD///v+H//8AAAAAAAAAHiIAAAH///v+H8/QAAAAA" +
  "AAAAD2BgAAD///38B8fQAAAAAAAAAD8AAAAD///34DwfAAAAAAAAAAAPAAAAD///7wBwHggAAAAAAAAAHAAAAH////ABgHggAAAA" +
  "AAAAABAAAAD///+AAwFwYAAAAAAAAABH4AAD////gAgBgQAAAAAAAAAA/8AAB////wAIEAIAAAAAAAAAAP8AAB////gAQAAIAAAA" +
  "AAAAAAP/gAAQf//gAAJDAAAAAAAAAAAP/gAAAP//AAAOGAAAAAAAAAAAP/wAAAH/+AAADPAAAAAAAAAAAf/4AAAP/8AAAHOBAAAA" +
  "AAAAAAf/+AAAH/8AAABmw4AAAAAAAAA///AAAH/4AAABAg+AAAAAAAAAf//wAAD/4AAAAgAPQAAAAAAAAf//wAAD/4AAAAcAPEAA" +
  "AAAAAAP//wAAD/4AAAAAoAhAAAAAAAAP//gAAD/4AAAAAAAAAAAAAAAAH//gAAD/8AAAAADkAAAAAAAAAH//AAAH/4gAAAAPMAAA" +
  "AAAAAAB//gAAH/5gAAAAf2AAAAAAAAAB//AAAH/jgAAAA/8AAAAAAAAAA//AAAD/hgAAAB//AAAAAAAAAA//AAAD/jAAAAH/+AAA" +
  "AAAAAAA/+AAAB/jAAAAH//AAAAAAAAAA/4AAAD/AAAAAP//AAAAAAAAAA/4AAAB/AAAAAH//gAAAAAAAAA/4AAAB+AAAAAP//AAA" +
  "AAAAAAA/4AAAA+AAAAAH//AAAAAAAAAA/wAAAB8AAAAAPH+AAAAAAAAAAfwAAAAgAAAAAMD8AAAAAAAAAA/AAAAAAAAAAAAB4AgA" +
  "AAAAAAA/gAAAAAAAAAAABwAQAAAAAAAA+AAAAAAAAAAAAAAAgAAAAAAAAcAAAAAAAAAAAAAwDAAAAAAAAAcAAAAAAAAAAAAAAEAA" +
  "AAAAAAAcAAAAAAAAAAAAAAIAAAAAAAAAcAAAAAAAAAAAAAAAAAAAAAAAAeAAAAAAAAAAAAAAAAAAAAAAAAcAAAAAAAAAAAAAAAAA" +
  "AAAAAAAGAAAAAAAAAAAAAAAAAAAAAAAAHAAAAAAAAAAAAAAAAAA=";

// Natural Earth projection
const RADIANS = Math.PI / 180;
const widthAt = (p) => 0.8707 - 0.131979 * p ** 2 - 0.013791 * p ** 4 + 0.003971 * p ** 10 - 0.001529 * p ** 12;
const heightAt = (p) => p * (1.007226 + 0.015085 * p ** 2 - 0.044475 * p ** 6 + 0.028874 * p ** 8 - 0.005916 * p ** 10);
const WIDTH = 0.8707 * 2 * Math.PI;
const STEP = WIDTH / COLS;
const ROW_STEP = STEP * 0.866;
const TOP = heightAt(81 * RADIANS);
// The drawing leaves out open ocean at both sides and keeps room above for Arctic routes.
const SIDE = WIDTH * 0.03;
const HEADROOM = ROW_STEP * 2;
const VIEW_WIDTH = WIDTH - SIDE * 2;
const VIEW_HEIGHT = ROWS * ROW_STEP + HEADROOM;

function project([latitude, longitude]) {
  const shifted = (longitude - MERIDIAN) * RADIANS;
  const lambda = Math.atan2(Math.sin(shifted), Math.cos(shifted));
  const phi = latitude * RADIANS;
  return [lambda * widthAt(phi) + WIDTH / 2 - SIDE, TOP - heightAt(phi) + ROW_STEP / 2 + HEADROOM];
}

// The shortest route as one line, or as two when it leaves the map over the Pacific or the Arctic.
function greatCircle(from, to, pieces = 120) {
  const toVector = ([latitude, longitude]) => {
    const [phi, lambda] = [latitude * RADIANS, longitude * RADIANS];
    return [Math.cos(phi) * Math.cos(lambda), Math.cos(phi) * Math.sin(lambda), Math.sin(phi)];
  };
  const [a, b] = [toVector(from), toVector(to)];
  const angle = Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
  const lines = [[]];
  for (let k = 0; k <= pieces && angle > 0.01; k += 1) {
    const [s, t] = [Math.sin((1 - k / pieces) * angle), Math.sin((k / pieces) * angle)];
    const [x, y, z] = a.map((value, axis) => (value * s + b[axis] * t) / Math.sin(angle));
    const latitude = Math.atan2(z, Math.hypot(x, y)) / RADIANS;
    const point = project([latitude, Math.atan2(y, x) / RADIANS]);
    const previous = lines.at(-1).at(-1);
    const offMap = latitude > 78;
    if (previous && (offMap || Math.abs(point[0] - previous[0]) > WIDTH / 2)) {
      lines.push([]);
    }
    if (!offMap) {
      lines.at(-1).push(point);
    }
  }
  return lines.filter((line) => line.length > 1);
}

export function createVisitorMap(container, lab) {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  const land = document.createElement("canvas");
  const css = getComputedStyle(container);
  const color = Object.fromEntries(["land", "you", "lab"].map((name) => [name, css.getPropertyValue(`--map-${name}`).trim()]));
  const bits = Uint8Array.from(atob(LAND), (character) => character.charCodeAt(0));
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let view = { width: 0, height: 0, scale: 1, dpr: 1 };
  let visitor = null;
  let route = [];
  let glow = []; // how visible the travelling light is at each point of the route
  let start = 0;
  let waiting = false;
  let onScreen = false;
  let frame = 0;

  function paintLand() {
    const width = container.clientWidth;
    const scale = width / VIEW_WIDTH;
    const height = VIEW_HEIGHT * scale;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    view = { width, height, scale, dpr };
    [canvas, land].forEach((target) => {
      target.width = Math.round(width * dpr);
      target.height = Math.round(height * dpr);
    });
    canvas.style.height = `${height}px`;

    const g = land.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = color.land;
    const radius = Math.max(0.7, STEP * scale * 0.25);
    // Four shades, fixed per dot, give the land a fine grain.
    [0.09, 0.13, 0.17, 0.22].forEach((alpha, shade) => {
      g.globalAlpha = alpha;
      g.beginPath();
      for (let cell = 0; cell < COLS * ROWS; cell += 1) {
        if (!(bits[cell >> 3] & (128 >> (cell & 7))) || ((Math.imul(cell + 7, 2654435761) >>> 13) & 3) !== shade) {
          continue;
        }
        const row = Math.floor(cell / COLS);
        const x = (((cell % COLS) + (row % 2 ? 0.75 : 0.25)) * STEP - SIDE) * scale;
        const y = ((row + 0.5) * ROW_STEP + HEADROOM) * scale;
        g.moveTo(x + radius, y);
        g.arc(x, y, radius, 0, Math.PI * 2);
      }
      g.fill();
    });
  }

  const toPixels = (place) => project(place).map((value) => value * view.scale);

  function marker([x, y], fill, size, now, phase) {
    ctx.save();
    ctx.fillStyle = fill;
    ctx.shadowColor = fill;
    ctx.shadowBlur = 16;
    ctx.beginPath();
    ctx.arc(x, y, 4.5 * size, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = fill;
    ctx.lineWidth = 1.2;
    ctx.globalAlpha = 0.5;
    ctx.beginPath();
    ctx.arc(x, y, 9.5 * size, 0, Math.PI * 2);
    ctx.stroke();
    if (!still) {
      const t = ((now / 1000 + phase) % 2.6) / 2.6;
      ctx.globalAlpha = 0.45 * (1 - t);
      ctx.beginPath();
      ctx.arc(x, y, (9.5 + 20 * t) * size, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function drawRoute(now) {
    const grown = still ? 1 : Math.min(1, Math.max(0, (now - start) / 1600));
    let left = Math.ceil(glow.length * grown);
    route.forEach((line, index) => {
      const points = line.slice(0, Math.max(0, left)).map((point) => point.map((value) => value * view.scale));
      left -= line.length;
      if (points.length < 2) {
        return;
      }
      const [first, last] = [line[0], line[line.length - 1]].map((point) => point.map((value) => value * view.scale));
      const paint = ctx.createLinearGradient(...first, ...last);
      if (route.length === 1) {
        paint.addColorStop(0, color.you);
        paint.addColorStop(1, color.lab);
      } else if (index === 0) {
        // A route over the Pacific or the Arctic fades out at one edge and returns at the other.
        paint.addColorStop(0, color.you);
        paint.addColorStop(0.7, color.you);
        paint.addColorStop(1, `${color.you}00`);
      } else {
        paint.addColorStop(0, `${color.lab}00`);
        paint.addColorStop(0.3, color.lab);
        paint.addColorStop(1, color.lab);
      }
      ctx.strokeStyle = paint;
      ctx.lineWidth = 1.4;
      ctx.globalAlpha = 0.8;
      ctx.beginPath();
      points.forEach(([x, y]) => ctx.lineTo(x, y));
      ctx.stroke();
      ctx.globalAlpha = 1;
    });

    // Once the line is drawn, a light runs from the reader to the lab every few seconds.
    if (still || grown < 1) {
      return;
    }
    const travel = ((now - start - 1600) % 4200) / 2800;
    if (travel > 1) {
      return;
    }
    const flat = route.flat();
    const head = travel * (flat.length - 1);
    ctx.save();
    ctx.fillStyle = "#ffffff";
    ctx.shadowColor = color.lab;
    ctx.shadowBlur = 10;
    for (let k = 0; k < 16; k += 1) {
      const n = Math.floor(head) - k;
      if (n < 0 || (k > 0 && Math.abs(flat[n + 1][0] - flat[n][0]) > WIDTH / 2)) {
        break;
      }
      const [x, y] = flat[n].map((value) => value * view.scale);
      ctx.globalAlpha = glow[n] * (1 - k / 16) * 0.9;
      ctx.beginPath();
      ctx.arc(x, y, Math.max(0.6, 2.2 - k * 0.1), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function draw(now = performance.now()) {
    const { dpr, width } = view;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(land, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const size = width < 600 ? 0.75 : 1;
    const labSpot = toPixels(lab);
    const visitorSpot = visitor && toPixels(visitor);
    if (visitorSpot && Math.hypot(visitorSpot[0] - labSpot[0], visitorSpot[1] - labSpot[1]) < 22 * size) {
      // A reader close to the lab shares its spot.
      marker(labSpot, color.lab, size, now, 0);
      ctx.strokeStyle = color.you;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(...labSpot, 15 * size, 0, Math.PI * 2);
      ctx.stroke();
      return;
    }
    if (route.length && !waiting) {
      drawRoute(now);
    }
    marker(labSpot, color.lab, size, now, 0);
    if (visitorSpot && !waiting) {
      marker(visitorSpot, color.you, size, now, 1.3);
    }
  }

  function tick(now) {
    frame = 0;
    if (waiting) {
      waiting = false;
      start = now;
    }
    draw(now);
    if (onScreen && !still) {
      frame = requestAnimationFrame(tick);
    }
  }

  function wake() {
    if (!frame && onScreen) {
      frame = requestAnimationFrame(tick);
    }
  }

  container.append(canvas);
  paintLand();
  draw();
  new ResizeObserver(() => {
    paintLand();
    draw();
  }).observe(container);
  new IntersectionObserver((entries) => {
    onScreen = entries[entries.length - 1].isIntersecting;
    wake();
  }, { threshold: 0.25 }).observe(container);

  return {
    showVisitor(place) {
      visitor = place;
      route = greatCircle(place, lab);
      glow = route.flatMap((line, index) => line.map((_, k) => {
        const t = k / Math.max(1, line.length - 1);
        if (route.length === 1) {
          return 1;
        }
        return index === 0 ? Math.min(1, (1 - t) / 0.3) : Math.min(1, t / 0.3);
      }));
      waiting = !still;
      if (still) {
        draw();
      }
      wake();
    }
  };
}
