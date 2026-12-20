// A toy example of reactive task planning, drawn on a canvas.
// Task: fetch the key, unlock the door, reach the goal. The robot knows the floor plan,
// but it learns about things left on the floor only when its laser hits them, and then replans.
// All coordinates are in floor cells; `view.cell` converts them to pixels.

const LAYOUTS = {
  wide: {
    cols: 40,
    rows: 15,
    sensor: 5.4,
    walls: [[12, 0, 12, 8.4], [21, 15, 21, 6.2], [30, 0, 30, 6], [30, 9, 30, 15]],
    door: { hinge: [30, 6], latch: [30, 9], swing: 0 },
    doorstep: [28.7, 7.5],
    start: [3, 11.4],
    keys: [[16.4, 2.4], [25.8, 12.6], [15, 12.6]],
    goals: [[36.2, 3.2], [36.2, 11.8]],
    furniture: [[1, 1, 4.6, 1.5], [8.6, 1, 2.4, 3], [17.6, 13, 2.4, 1], [25, 1, 3.8, 1.4], [35.4, 6.6, 3.2, 1.8]]
  },
  tall: {
    cols: 15,
    rows: 20,
    sensor: 4.4,
    walls: [[0, 6, 8.4, 6], [15, 11, 6.6, 11], [0, 15, 6, 15], [9, 15, 15, 15]],
    door: { hinge: [6, 15], latch: [9, 15], swing: Math.PI / 2 },
    doorstep: [7.5, 13.8],
    start: [3, 2.6],
    keys: [[12.4, 8.6], [2.6, 13]],
    goals: [[3, 17.8], [12, 17.8]],
    furniture: [[10, 1, 4, 1.3], [1, 7, 1.3, 2.6], [12.6, 12.2, 1.4, 1.6]]
  }
};

const STEP = 0.5; // planning lattice spacing
const BODY = 0.66; // clearance the robot needs
const ROOMY = 1.25; // clearance the planner prefers
const BOX = 1.5; // side of a dropped obstacle
const SPEED = 3.3; // cells per second
const RAYS = 180;
const MAX_BOXES = 12;

const STATUS = ["Fetching the key", "Going to unlock the door", "Heading for the goal", "Task complete"];

export function startPlannerDemo(root) {
  const canvas = root.querySelector("canvas");
  const ctx = canvas.getContext("2d");
  const explored = document.createElement("canvas");
  const exploredCtx = explored.getContext("2d");
  const statusTarget = root.querySelector("[data-planner-status]");
  const playButton = root.querySelector("[data-planner-play]");
  const states = Array.from(root.querySelectorAll("[data-state]"));
  const propositions = Array.from(root.querySelectorAll("[data-ap]"));
  const css = getComputedStyle(root);
  const color = Object.fromEntries(
    ["ink", "ink-3", "line-2", "accent", "beam", "rust", "floor", "unseen"].map((name) => [name, css.getPropertyValue(`--${name}`).trim()])
  );

  const tint = (hex, alpha) => `rgba(${[1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16)).join(", ")}, ${alpha})`;

  const view = { width: 0, cell: 30, dpr: 1, layout: null };
  let world;
  let playing = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let onScreen = false;
  let frame = 0;
  let last = 0;
  let hover = null;

  // --- geometry ---------------------------------------------------------

  const boxOf = ([x, y], size = BOX) => ({ x: x - size / 2, y: y - size / 2, w: size, h: size });
  const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

  function distanceToSegment([px, py], [x1, y1, x2, y2]) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - x1 - t * dx, py - y1 - t * dy);
  }

  function distanceToBox([px, py], box) {
    return Math.hypot(
      Math.max(box.x - px, 0, px - box.x - box.w),
      Math.max(box.y - py, 0, py - box.y - box.h)
    );
  }

  function wallsNow() {
    const { door } = view.layout;
    return world.doorOpen ? world.walls : [...world.walls, [...door.hinge, ...door.latch]];
  }

  function clearance(point, walls, boxes) {
    let best = Infinity;
    for (const wall of walls) best = Math.min(best, distanceToSegment(point, wall));
    for (const box of boxes) best = Math.min(best, distanceToBox(point, box));
    return best;
  }

  // --- planning: A* on a lattice, then shortcuts and rounded corners ------

  function plan(from, to, boxes) {
    const walls = wallsNow();
    const lattice = search(from, to, boxes, walls);
    return lattice && measure(round(shorten(lattice, boxes, walls), boxes, walls));
  }

  function search(from, to, boxes, walls) {
    const { cols, rows } = view.layout;
    const nx = cols / STEP + 1;
    const ny = rows / STEP + 1;
    const room = new Float32Array(nx * ny);
    for (let j = 0; j < ny; j += 1) {
      for (let i = 0; i < nx; i += 1) room[j * nx + i] = clearance([i * STEP, j * STEP], walls, boxes);
    }

    const nearestFree = (point) => {
      let best = -1;
      let bestDistance = 2.5;
      for (let n = 0; n < room.length; n += 1) {
        if (room[n] < BODY) continue;
        const d = distance(point, [(n % nx) * STEP, Math.floor(n / nx) * STEP]);
        if (d < bestDistance) {
          best = n;
          bestDistance = d;
        }
      }
      return best;
    };
    const source = nearestFree(from);
    const target = nearestFree(to);
    if (source < 0 || target < 0) return null;

    const cost = new Float32Array(nx * ny).fill(Infinity);
    const parent = new Int32Array(nx * ny).fill(-1);
    const closed = new Uint8Array(nx * ny);
    const tx = target % nx;
    const ty = Math.floor(target / nx);
    const heuristic = (n) => Math.hypot((n % nx) - tx, Math.floor(n / nx) - ty);
    const open = [[heuristic(source), source]];
    cost[source] = 0;

    while (open.length) {
      const [, n] = popSmallest(open);
      if (closed[n]) continue;
      if (n === target) break;
      closed[n] = 1;
      const i = n % nx;
      const j = Math.floor(n / nx);
      for (let dj = -1; dj <= 1; dj += 1) {
        for (let di = -1; di <= 1; di += 1) {
          const x = i + di;
          const y = j + dj;
          const m = y * nx + x;
          if ((!di && !dj) || x < 0 || y < 0 || x >= nx || y >= ny || closed[m] || room[m] < BODY) continue;
          const next = cost[n] + Math.hypot(di, dj) * (1 + 1.6 * Math.max(0, ROOMY - room[m]));
          if (next < cost[m]) {
            cost[m] = next;
            parent[m] = n;
            pushOrdered(open, [next + heuristic(m), m]);
          }
        }
      }
    }
    if (!Number.isFinite(cost[target])) return null;

    const lattice = [];
    for (let n = target; n >= 0; n = parent[n]) lattice.push([(n % nx) * STEP, Math.floor(n / nx) * STEP]);
    lattice.push(from);
    lattice.reverse();
    lattice.push(to);
    return lattice;
  }

  function shorten(lattice, boxes, walls) {
    const clearLine = (a, b) => {
      const samples = Math.ceil(distance(a, b) / 0.2);
      for (let k = 1; k < samples; k += 1) {
        const t = k / samples;
        if (clearance([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], walls, boxes) < BODY + 0.12) return false;
      }
      return true;
    };
    const route = [lattice[0]];
    for (let k = 0; k < lattice.length - 1;) {
      let far = lattice.length - 1;
      while (far > k + 1 && !clearLine(lattice[k], lattice[far])) far -= 1;
      route.push(lattice[far]);
      k = far;
    }
    return route;
  }

  // Each corner becomes the widest arc that still clears everything around it.
  function round(points, boxes, walls) {
    const path = [points[0]];
    for (let k = 1; k < points.length - 1; k += 1) {
      const [a, b, c] = [points[k - 1], points[k], points[k + 1]];
      const widest = Math.min(3, distance(a, b) / 2, distance(b, c) / 2);
      const toward = (end, reach) => b.map((value, axis) => value + ((end[axis] - value) * reach) / distance(b, end));
      const arcs = widest < 0.05 ? [] : [1, 0.75, 0.5, 0.3, 0.15].map((share) => {
        const [from, to] = [toward(a, widest * share), toward(c, widest * share)];
        return Array.from({ length: 9 }, (_, n) => {
          const t = n / 8;
          return b.map((value, axis) => (1 - t) ** 2 * from[axis] + 2 * t * (1 - t) * value + t ** 2 * to[axis]);
        });
      });
      path.push(...(arcs.find((arc) => arc.every((point) => clearance(point, walls, boxes) >= BODY)) ?? [b]));
    }
    path.push(points[points.length - 1]);
    return path;
  }

  function measure(points) {
    const lengths = [0];
    for (let k = 1; k < points.length; k += 1) lengths.push(lengths[k - 1] + distance(points[k - 1], points[k]));
    return { points, lengths, total: lengths[lengths.length - 1] };
  }

  function pointAt(path, s) {
    let k = 1;
    while (k < path.lengths.length - 1 && path.lengths[k] < s) k += 1;
    const span = path.lengths[k] - path.lengths[k - 1] || 1;
    const t = Math.max(0, Math.min(1, (s - path.lengths[k - 1]) / span));
    const [a, b] = [path.points[k - 1], path.points[k]];
    return { at: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], heading: Math.atan2(b[1] - a[1], b[0] - a[0]) };
  }

  // --- sensing ------------------------------------------------------------

  function scan([px, py] = world.robot.at) {
    const { sensor } = view.layout;
    const segments = wallsNow().map((wall) => ({ wall }));
    for (const box of [...world.furniture, ...world.boxes]) {
      const { x, y, w, h } = box;
      segments.push(
        { wall: [x, y, x + w, y], box }, { wall: [x + w, y, x + w, y + h], box },
        { wall: [x + w, y + h, x, y + h], box }, { wall: [x, y + h, x, y], box }
      );
    }
    const rays = [];
    for (let k = 0; k < RAYS; k += 1) {
      const angle = (k / RAYS) * Math.PI * 2;
      const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
      let reach = sensor;
      let hit = null;
      for (const segment of segments) {
        const [x1, y1, x2, y2] = segment.wall;
        const [ex, ey] = [x2 - x1, y2 - y1];
        const det = dx * ey - dy * ex;
        if (Math.abs(det) < 1e-9) continue;
        const t = ((x1 - px) * ey - (y1 - py) * ex) / det;
        const u = ((x1 - px) * dy - (y1 - py) * dx) / det;
        if (t > 0 && t < reach && u >= 0 && u <= 1) {
          reach = t;
          hit = segment;
        }
      }
      rays.push({ end: [px + dx * reach, py + dy * reach], hit });
    }
    return rays;
  }

  // --- mission ------------------------------------------------------------

  function newMission() {
    const { layout } = view;
    const { cols, rows } = layout;
    const pick = (list, previous) => {
      const choices = list.filter((item) => item !== previous);
      return choices[Math.floor(Math.random() * choices.length)];
    };
    world = {
      walls: [[0, 0, cols, 0], [cols, 0, cols, rows], [cols, rows, 0, rows], [0, rows, 0, 0], ...layout.walls],
      furniture: layout.furniture.map(([x, y, w, h]) => ({ x, y, w, h })),
      boxes: [],
      key: pick(layout.keys, world?.key),
      goal: pick(layout.goals, world?.goal),
      phase: 0,
      wait: 0.4,
      doorOpen: false,
      doorSwing: 0,
      robot: { at: layout.start, heading: -0.5, gait: 0 },
      path: null,
      along: 0,
      ghost: null,
      trail: [layout.start],
      rays: [],
      pulse: null,
      time: 0
    };
    exploredCtx.clearRect(0, 0, explored.width, explored.height);

    // Two surprises: one on the way to the key, one between the key and the door.
    const first = plan(layout.start, world.key, world.furniture);
    const second = plan(world.key, layout.doorstep, world.furniture);
    [first, second].forEach((path) => {
      [0.56, 0.5, 0.62, 0.44, 0.68, 0.38, 0.74].some((share) => {
        return path && path.total * share > layout.sensor && drop(pointAt(path, path.total * share).at);
      });
    });
    world.rays = scan();
    replan();
    showPhase();
  }

  const targetNow = () => [world.key, view.layout.doorstep, world.goal][world.phase];
  const known = () => [...world.furniture, ...world.boxes.filter((box) => box.known)];

  function missionPossible(boxes) {
    const stops = [world.robot.at, ...[world.key, view.layout.doorstep, world.goal].slice(world.phase)];
    return stops.slice(1).every((stop, k) => search(stops[k], stop, [...world.furniture, ...boxes], world.walls));
  }

  function canPlace(point) {
    const { cols, rows, door, doorstep } = view.layout;
    const box = boxOf(point);
    if (box.x < 0.2 || box.y < 0.2 || box.x + box.w > cols - 0.2 || box.y + box.h > rows - 0.2) return false;
    const middle = [(door.hinge[0] + door.latch[0]) / 2, (door.hinge[1] + door.latch[1]) / 2];
    const touchesWall = world.walls.slice(4).some(([x1, y1, x2, y2]) => {
      const pieces = Math.ceil(distance([x1, y1], [x2, y2]) / 0.3);
      return Array.from({ length: pieces + 1 }, (_, k) => [x1 + ((x2 - x1) * k) / pieces, y1 + ((y2 - y1) * k) / pieces])
        .some((spot) => distanceToBox(spot, box) < 0.12);
    });
    return !touchesWall && [world.robot.at, world.key, world.goal, doorstep, middle].every((spot) => distanceToBox(spot, box) > BODY + 0.15) &&
      ![...world.furniture, ...world.boxes].some((other) =>
        box.x < other.x + other.w && other.x < box.x + box.w && box.y < other.y + other.h && other.y < box.y + box.h);
  }

  function drop(point, { force = false } = {}) {
    if (!canPlace(point)) return false;
    const box = { ...boxOf(point), known: false, born: world.time };
    if (!force && !missionPossible([...world.boxes, box])) return false;
    world.boxes.push(box);
    if (world.boxes.length > MAX_BOXES) world.boxes.shift();
    return true;
  }

  function replan({ announce = false } = {}) {
    if (world.phase > 2) return;
    const before = world.path;
    const next = plan(world.robot.at, targetNow(), known());
    if (announce && before) {
      world.ghost = { path: before, from: world.along, at: world.time };
      world.pulse = world.time;
    }
    world.path = next;
    world.along = 0;
    if (!next) say("No safe path. Click an obstacle to remove it.");
    else if (announce) say("Obstacle found. New plan, same task.", 1.8);
    else say(STATUS[world.phase]);
  }

  function pathBlocked() {
    if (!world.path) return true;
    const boxes = world.boxes.filter((box) => box.known);
    for (let s = world.along; s < world.path.total; s += 0.25) {
      const { at } = pointAt(world.path, s);
      if (boxes.some((box) => distanceToBox(at, box) < BODY - 0.04)) return true;
    }
    return false;
  }

  let message = { text: "", until: 0 };
  function say(text, seconds = 0) {
    message = { text, until: seconds ? world.time + seconds : 0 };
    statusTarget.textContent = text;
  }

  function showPhase() {
    states.forEach((state, index) => {
      state.classList.toggle("is-done", index < world.phase);
      state.classList.toggle("is-current", index === world.phase);
    });
    propositions.forEach((item, index) => {
      item.classList.toggle("is-done", index < world.phase);
      item.classList.toggle("is-current", index === world.phase);
    });
    say(STATUS[world.phase]);
  }

  function advance() {
    world.phase += 1;
    world.pulse = world.time;
    if (world.phase === 2) world.doorOpen = true;
    world.wait = [0, 0.5, 1.1, 2.8][world.phase];
    world.path = null;
    showPhase();
  }

  function update(dt) {
    world.time += dt;
    if (message.until && world.time > message.until) say(STATUS[world.phase]);
    if (world.doorOpen) world.doorSwing = Math.min(1, world.doorSwing + dt * 1.3);

    if (world.wait > 0) {
      world.wait -= dt;
      if (world.wait <= 0) {
        if (world.phase === 3) {
          newMission();
          return;
        }
        replan();
      }
    } else if (world.path) {
      const { robot, path } = world;
      const remaining = path.total - world.along;
      const pace = SPEED * Math.min(1, 0.35 + remaining * 0.6);
      world.along = Math.min(path.total, world.along + pace * dt);
      const { at, heading } = pointAt(path, world.along);
      robot.at = at;
      robot.gait += pace * dt;
      const turn = Math.atan2(Math.sin(heading - robot.heading), Math.cos(heading - robot.heading));
      robot.heading += turn * Math.min(1, dt * 9);
      if (distance(at, world.trail[world.trail.length - 1]) > 0.25) world.trail.push(at);
      if (world.along >= path.total - 0.02) advance();
    }

    world.rays = scan();
    let found = false;
    world.rays.forEach(({ hit }) => {
      if (hit?.box && hit.box.known === false) {
        hit.box.known = true;
        hit.box.seen = world.time;
        found = true;
      }
    });
    if (found && world.wait <= 0 && pathBlocked()) replan({ announce: true });
  }

  // --- drawing --------------------------------------------------------------

  function reveal(rays) {
    const scale = view.cell * view.dpr;
    exploredCtx.setTransform(scale, 0, 0, scale, 0, 0);
    exploredCtx.fillStyle = color.floor;
    trace(exploredCtx, rays.map((ray) => ray.end));
    exploredCtx.fill();
  }

  const px = (value) => value / view.cell;

  function trace(target, points) {
    target.beginPath();
    points.forEach(([x, y], k) => (k ? target.lineTo(x, y) : target.moveTo(x, y)));
  }

  function roundedRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h);
  }

  function remainingPath(path, from) {
    return [pointAt(path, from).at, ...path.points.filter((_, k) => path.lengths[k] > from)];
  }

  function draw() {
    const { layout, cell, dpr } = view;
    const { cols, rows } = layout;
    const scale = cell * dpr;

    reveal(world.rays);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = color.unseen;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(explored, 0, 0);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);

    ctx.fillStyle = color["line-2"];
    for (let x = 1; x < cols; x += 1) {
      for (let y = 1; y < rows; y += 1) ctx.fillRect(x - px(0.5), y - px(0.5), px(1), px(1));
    }

    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    world.furniture.forEach(({ x, y, w, h }) => {
      ctx.fillStyle = color.floor;
      ctx.strokeStyle = color["ink-3"];
      ctx.lineWidth = px(1);
      roundedRect(x, y, w, h, px(3));
      ctx.fill();
      ctx.stroke();
    });

    ctx.strokeStyle = color.accent;
    ctx.globalAlpha = 0.28;
    ctx.lineWidth = px(2.5);
    trace(ctx, [...world.trail, world.robot.at]);
    ctx.stroke();
    ctx.globalAlpha = 1;

    if (world.ghost) {
      const fade = 1 - (world.time - world.ghost.at) / 1.4;
      if (fade > 0) {
        ctx.globalAlpha = fade * 0.7;
        ctx.strokeStyle = color["ink-3"];
        ctx.lineWidth = px(1.5);
        ctx.setLineDash([px(3), px(6)]);
        trace(ctx, remainingPath(world.ghost.path, world.ghost.from));
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }
    if (world.path) {
      ctx.strokeStyle = color.accent;
      ctx.lineWidth = px(2.2);
      ctx.setLineDash([px(8), px(7)]);
      ctx.lineDashOffset = -px((world.time * 16) % 15);
      trace(ctx, remainingPath(world.path, world.along));
      ctx.stroke();
      ctx.lineDashOffset = 0;
    }
    ctx.setLineDash([]);

    drawGoal();
    if (world.phase === 0) drawKey(world.key, 1);
    world.boxes.forEach(drawBox);
    if (hover) drawHover();
    drawScan();

    ctx.strokeStyle = color.ink;
    ctx.lineCap = "square";
    ctx.lineWidth = px(3);
    world.walls.slice(4).forEach(([x1, y1, x2, y2]) => {
      trace(ctx, [[x1, y1], [x2, y2]]);
      ctx.stroke();
    });
    ctx.lineWidth = px(6);
    ctx.strokeRect(0, 0, cols, rows);
    drawDoor();
    drawReturns();
    drawRobot();

    // Fade between missions. A paused demo must not stop behind the veil.
    const veil = world.phase === 3 ? 1 - world.wait / 0.5 : 1 - world.time / 0.6;
    if (playing && veil > 0) {
      ctx.fillStyle = tint(color.unseen, Math.min(1, veil));
      ctx.fillRect(0, 0, cols, rows);
    }
  }

  function drawScan() {
    const { sensor } = view.layout;
    const [x, y] = world.robot.at;
    const glow = ctx.createRadialGradient(x, y, 0, x, y, sensor);
    glow.addColorStop(0, tint(color.accent, 0.24));
    glow.addColorStop(1, tint(color.accent, 0.07));
    ctx.fillStyle = glow;
    trace(ctx, world.rays.map((ray) => ray.end));
    ctx.fill();

    const age = world.pulse === null ? 1 : (world.time - world.pulse) / 0.9;
    if (age < 1) {
      ctx.strokeStyle = color.accent;
      ctx.globalAlpha = (1 - age) * 0.6;
      ctx.lineWidth = px(2);
      ctx.beginPath();
      ctx.arc(x, y, 0.8 + age * (sensor - 0.8), 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  function drawReturns() {
    const [x, y] = world.robot.at;
    ctx.fillStyle = color.beam;
    world.rays.forEach(({ end, hit }) => {
      if (!hit) return;
      const reach = distance(end, [x, y]);
      const pull = px(2.6) / reach;
      ctx.beginPath();
      ctx.arc(end[0] - (end[0] - x) * pull, end[1] - (end[1] - y) * pull, px(1.7), 0, Math.PI * 2);
      ctx.fill();
    });
  }

  function drawBox(box) {
    const { x, y, w, h } = box;
    if (!box.known) {
      ctx.strokeStyle = color["ink-3"];
      ctx.lineWidth = px(1.2);
      ctx.setLineDash([px(4), px(4)]);
      roundedRect(x, y, w, h, px(4));
      ctx.stroke();
      ctx.setLineDash([]);
      return;
    }
    const age = Math.min(1, (world.time - box.seen) / 0.35);
    const grow = 1 + Math.sin(age * Math.PI) * 0.14;
    ctx.save();
    ctx.translate(x + w / 2, y + h / 2);
    ctx.scale(grow, grow);
    ctx.fillStyle = color.ink;
    roundedRect(-w / 2, -h / 2, w, h, px(4));
    ctx.fill();
    ctx.restore();
  }

  function drawHover() {
    const box = boxOf(hover.at);
    ctx.globalAlpha = 0.5;
    ctx.strokeStyle = hover.onBox ? color.rust : color.ink;
    ctx.lineWidth = px(1.4);
    const { x, y, w, h } = hover.onBox || box;
    roundedRect(x, y, w, h, px(4));
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  function drawGoal() {
    const [x, y] = world.goal;
    const done = world.phase === 3;
    const beat = done ? 1 + Math.sin(world.time * 5) * 0.06 : 1;
    ctx.strokeStyle = color.rust;
    ctx.lineWidth = px(2);
    [0.42, 0.72].forEach((radius) => {
      ctx.beginPath();
      ctx.arc(x, y, radius * beat, 0, Math.PI * 2);
      ctx.stroke();
    });
    if (!done) {
      ctx.fillStyle = color.rust;
      ctx.beginPath();
      ctx.arc(x, y, 0.12, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawKey([x, y], size) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-0.7);
    ctx.scale(size, size);
    ctx.strokeStyle = color.rust;
    ctx.lineWidth = px(2.6) / size;
    ctx.beginPath();
    ctx.arc(-0.34, 0, 0.26, 0, Math.PI * 2);
    ctx.moveTo(-0.08, 0);
    ctx.lineTo(0.62, 0);
    ctx.moveTo(0.36, 0);
    ctx.lineTo(0.36, 0.22);
    ctx.moveTo(0.58, 0);
    ctx.lineTo(0.58, 0.26);
    ctx.stroke();
    ctx.restore();
  }

  // Drawn as on a floor plan: the leaf turns on its hinge and leaves a quarter arc.
  function drawDoor() {
    const { hinge, latch, swing } = view.layout.door;
    const width = distance(hinge, latch);
    const shut = Math.atan2(latch[1] - hinge[1], latch[0] - hinge[0]);
    const eased = world.doorSwing * world.doorSwing * (3 - 2 * world.doorSwing);
    const open = shut + (swing - shut) * eased * 0.94;
    ctx.strokeStyle = color.rust;
    ctx.lineCap = "butt";
    if (eased > 0) {
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = px(1);
      ctx.beginPath();
      ctx.arc(hinge[0], hinge[1], width, Math.min(shut, open), Math.max(shut, open));
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.lineWidth = px(4);
    trace(ctx, [hinge, [hinge[0] + Math.cos(open) * width, hinge[1] + Math.sin(open) * width]]);
    ctx.stroke();
  }

  // A quadruped seen from above: trunk, four feet in a trot, a head, and the laser on its back.
  function drawRobot() {
    const { at, heading, gait } = world.robot;
    ctx.save();
    ctx.translate(at[0], at[1]);
    ctx.rotate(heading);
    ctx.scale(1.24, 1.24);
    const disc = (x, y, radius) => {
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
    };
    [[0.33, -1, 0], [0.33, 1, Math.PI], [-0.37, -1, Math.PI], [-0.37, 1, 0]].forEach(([hip, side, phase]) => {
      const foot = [hip + 0.02 + Math.sin(gait * 4 + phase) * 0.17, side * 0.4];
      ctx.strokeStyle = color["ink-3"];
      ctx.lineWidth = 0.085;
      trace(ctx, [[hip, side * 0.2], foot]);
      ctx.stroke();
      ctx.fillStyle = color["ink-3"];
      disc(foot[0], foot[1], 0.07);
      ctx.fillStyle = color.ink;
      disc(hip, side * 0.19, 0.115);
    });
    roundedRect(-0.52, -0.17, 1, 0.34, 0.09);
    ctx.fill();
    roundedRect(0.52, -0.115, 0.26, 0.23, 0.09);
    ctx.fill();
    ctx.fillStyle = color.floor;
    disc(0.12, 0, 0.125);
    ctx.fillStyle = color.beam;
    disc(0.12, 0, 0.07);
    ctx.restore();
    if (world.phase === 1) drawKey([at[0], at[1] - 1.15], 0.72);
  }

  // --- running ----------------------------------------------------------------

  function tick(now) {
    frame = 0;
    const dt = Math.min(0.05, (now - last) / 1000 || 0);
    last = now;
    if (playing) update(dt);
    draw();
    schedule();
  }

  function schedule() {
    if (!frame && onScreen && (playing || hover)) frame = requestAnimationFrame(tick);
  }

  function refresh() {
    last = performance.now();
    schedule();
    if (!frame) draw();
  }

  function setPlaying(value) {
    playing = value;
    playButton.textContent = playing ? "Pause" : "Play";
    refresh();
  }

  function resize() {
    const width = root.querySelector("[data-planner-stage]").clientWidth;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (!width || (width === view.width && dpr === view.dpr)) return;
    const layout = width < 700 ? LAYOUTS.tall : LAYOUTS.wide;
    const isNew = layout !== view.layout;
    Object.assign(view, { width, dpr, layout, cell: width / layout.cols });
    const height = view.cell * layout.rows;
    [canvas, explored].forEach((target) => {
      target.width = Math.round(width * dpr);
      target.height = Math.round(height * dpr);
    });
    canvas.style.height = `${height}px`;
    if (isNew) newMission();
    else world.trail.forEach((point) => reveal(scan(point)));
    refresh();
  }

  const toFloor = (event) => {
    const bounds = canvas.getBoundingClientRect();
    return [(event.clientX - bounds.left) / view.cell, (event.clientY - bounds.top) / view.cell];
  };
  const boxAt = (point) => world.boxes.find((box) => distanceToBox(point, box) < 0.1);

  function afterEdit({ freed = false } = {}) {
    world.rays = scan();
    if (!playing) {
      world.rays.forEach(({ hit }) => {
        if (hit?.box && hit.box.known === false) Object.assign(hit.box, { known: true, seen: world.time });
      });
    }
    if (world.wait <= 0 && world.phase < 3) {
      if (pathBlocked()) replan({ announce: Boolean(world.path) });
      else if (freed) replan(); // there may be a shorter way now
    }
    refresh();
  }

  canvas.addEventListener("pointermove", (event) => {
    if (event.pointerType !== "mouse") return;
    const at = toFloor(event);
    const onBox = boxAt(at);
    hover = onBox || canPlace(at) ? { at, onBox } : null;
    canvas.style.cursor = hover ? "pointer" : "default";
    refresh();
  });
  canvas.addEventListener("pointerleave", () => {
    hover = null;
    refresh();
  });
  canvas.addEventListener("click", (event) => {
    const at = toFloor(event);
    const existing = boxAt(at);
    if (existing) world.boxes = world.boxes.filter((box) => box !== existing);
    else drop(at, { force: true });
    hover = null;
    afterEdit({ freed: Boolean(existing) });
  });

  root.querySelector("[data-planner-block]").addEventListener("click", () => {
    if (!world.path) return;
    const left = world.path.total - world.along;
    const reach = view.layout.sensor + 0.9;
    const tries = [];
    for (let ahead = reach; ahead < left - 1.5; ahead += 0.6) tries.push(ahead);
    for (let ahead = reach - 0.6; ahead > 2.2; ahead -= 0.6) if (ahead < left - 1.5) tries.push(ahead);
    const placed = tries.some((ahead) => drop(pointAt(world.path, world.along + ahead).at));
    if (placed) afterEdit();
    else say("Too close to the next stop. Try again in a moment.", 1.8);
  });
  root.querySelector("[data-planner-clear]").addEventListener("click", () => {
    world.boxes = [];
    afterEdit({ freed: true });
  });
  playButton.addEventListener("click", () => setPlaying(!playing));

  resize();
  new ResizeObserver(resize).observe(root.querySelector("[data-planner-stage]"));
  new IntersectionObserver((entries) => {
    onScreen = entries[entries.length - 1].isIntersecting;
    if (onScreen) refresh();
  }).observe(canvas);
  setPlaying(playing);
}

function pushOrdered(heap, item) {
  let k = heap.length;
  heap.push(item);
  while (k > 0) {
    const up = (k - 1) >> 1;
    if (heap[up][0] <= item[0]) break;
    heap[k] = heap[up];
    k = up;
  }
  heap[k] = item;
}

function popSmallest(heap) {
  const top = heap[0];
  const item = heap.pop();
  if (heap.length) {
    let k = 0;
    for (;;) {
      let child = 2 * k + 1;
      if (child >= heap.length) break;
      if (child + 1 < heap.length && heap[child + 1][0] < heap[child][0]) child += 1;
      if (heap[child][0] >= item[0]) break;
      heap[k] = heap[child];
      k = child;
    }
    heap[k] = item;
  }
  return top;
}
