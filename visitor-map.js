// A world map made of dots, with the reader and the lab joined by a great circle.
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
  const css = getComputedStyle(container);
  const color = Object.fromEntries(["dot", "accent", "rust"].map((name) => [name, css.getPropertyValue(`--${name}`).trim()]));
  const bits = Uint8Array.from(atob(LAND), (character) => character.charCodeAt(0));
  let visitor = null;
  let route = [];
  let drawn = 1;

  function marker([x, y], fill, size, ring = 10.5) {
    ctx.beginPath();
    ctx.arc(x, y, 5.5 * size, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y, ring * size, 0, Math.PI * 2);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = fill;
    ctx.stroke();
  }

  function drawRoute(scale) {
    let left = Math.ceil(route.flat().length * drawn);
    route.forEach((line, index) => {
      const points = line.slice(0, Math.max(0, left)).map((point) => point.map((value) => value * scale));
      left -= line.length;
      ctx.strokeStyle = color.accent;
      if (route.length > 1) {
        // Fade the end that leaves the map.
        const inward = index === 0 ? line.slice(-16).reverse() : line.slice(0, 16);
        const [end, inside] = [inward[0], inward.at(-1)].map((point) => point.map((value) => value * scale));
        const fade = ctx.createLinearGradient(...end, ...inside);
        fade.addColorStop(0, `${color.accent}00`);
        fade.addColorStop(1, color.accent);
        ctx.strokeStyle = fade;
      }
      ctx.beginPath();
      points.forEach(([x, y]) => ctx.lineTo(x, y));
      ctx.lineWidth = 1.6;
      ctx.stroke();
    });
  }

  function draw() {
    const width = container.clientWidth;
    const scale = width / VIEW_WIDTH;
    const height = VIEW_HEIGHT * scale;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.fillStyle = color.dot;
    ctx.beginPath();
    const radius = Math.max(0.75, STEP * scale * 0.3);
    for (let cell = 0; cell < COLS * ROWS; cell += 1) {
      if (bits[cell >> 3] & (128 >> (cell & 7))) {
        const row = Math.floor(cell / COLS);
        const x = (((cell % COLS) + (row % 2 ? 0.75 : 0.25)) * STEP - SIDE) * scale;
        const y = ((row + 0.5) * ROW_STEP + HEADROOM) * scale;
        ctx.moveTo(x + radius, y);
        ctx.arc(x, y, radius, 0, Math.PI * 2);
      }
    }
    ctx.fill();

    const toPixels = (place) => project(place).map((value) => value * scale);
    const size = width < 600 ? 0.75 : 1;
    const labSpot = toPixels(lab);
    const visitorSpot = visitor && toPixels(visitor);
    if (visitorSpot && Math.hypot(visitorSpot[0] - labSpot[0], visitorSpot[1] - labSpot[1]) < 21 * size) {
      // A reader close to the lab shares its spot: one dot with both rings.
      marker(labSpot, color.accent, size, 16);
      marker(labSpot, color.rust, size);
      return;
    }
    drawRoute(scale);
    marker(labSpot, color.accent, size);
    if (visitorSpot) {
      marker(visitorSpot, color.rust, size);
    }
  }

  container.append(canvas);
  draw();
  new ResizeObserver(draw).observe(container);

  // The route grows from the reader to the lab once the map is on screen.
  function growRoute() {
    const start = performance.now();
    const step = (now) => {
      drawn = Math.min(1, Math.max(0, (now - start) / 1400));
      draw();
      if (drawn < 1) {
        requestAnimationFrame(step);
      }
    };
    requestAnimationFrame(step);
  }

  return {
    showVisitor(place) {
      visitor = place;
      route = greatCircle(place, lab);
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        draw();
        return;
      }
      drawn = 0;
      draw();
      const arrival = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          arrival.disconnect();
          growRoute();
        }
      }, { threshold: 0.4 });
      arrival.observe(container);
    }
  };
}
