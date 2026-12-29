(() => {
"use strict";
const sourceURL=document.currentScript.src || document.baseURI;
// Shared mission for the WebGL demonstration and the original Canvas 2D fallback.
// Each cell is 0.42 m. The bitmap coordinate system (x, y) maps to world (x, z).
const LAYOUTS = {
  wide: {
    cols: 40,
    rows: 15,
    sensor: 6.3,
    walls: [[12, 0, 12, 8.4], [21, 15, 21, 6.2], [30, 0, 30, 6], [30, 9, 30, 15]],
    door: { hinge: [30, 6], latch: [30, 9], swing: 0 },
    doorstep: [26, 7.5],
    start: [3, 11.4],
    keys: [[16.4, 2.4], [25.8, 12.6], [15, 12.6]],
    goals: [[36.2, 3.2], [36.2, 11.8]],
    furniture: [[1, 1, 4.6, 1.5], [8.6, 1, 2.4, 3], [17.6, 13, 2.4, 1], [25, 1, 3.8, 1.4], [35.4, 6.6, 3.2, 1.8]]
  },
  tall: {
    cols: 15,
    rows: 20,
    sensor: 5.2,
    walls: [[0, 6, 8.4, 6], [15, 11, 6.6, 11], [0, 15, 6, 15], [9, 15, 15, 15]],
    door: { hinge: [6, 15], latch: [9, 15], swing: Math.PI / 2 },
    doorstep: [7.5, 11.5],
    start: [3, 2.6],
    keys: [[12.4, 8.6], [2.6, 13]],
    goals: [[3, 17.8], [12, 17.8]],
    furniture: [[10, 1, 4, 1.3], [1, 7, 1.3, 2.6], [12.6, 12.2, 1.4, 1.6]]
  }
};

const STEP = 0.5; // planning lattice spacing
const BODY = 1.02; // clearance the robot needs
const ROOMY = 1.52; // clearance the planner prefers
const BOX = 1.5; // side of a dropped obstacle
const SPEED = 2.15; // cells per second
// Ground coordinates are in plan cells, heights in metres. A virtual scanner sits above
// the trunk. Each azimuth has multiple elevations. Silhouettes, self-occlusion by nearer
// crates and the opening door are evaluated on the same prisms that size the 3D scene.
const METRES = 0.42;
const HEIGHT = { wall: 1.12, rack: .74, crate: .555, barrier: .78, door: 2.13 };
const HALF_WALL = .13;
const RAYS = 320;
const SLOPES = [-58,-50,-44,-39,-35,-31,-28,-25,-22,-19,-16,-13,-10,-7,-4,0,4,8,12,16,21,27].map(a => Math.tan(a * Math.PI / 180));
const BEARINGS = Array.from({length:RAYS},(_,i)=>[Math.cos(2*Math.PI*i/RAYS),Math.sin(2*Math.PI*i/RAYS)]);
function doorSegment(layout,amount) {
  const {hinge:a,latch:b}=layout.door;
  // Separate pocket doors. Acceleration and deceleration are the same for
  // their geometry, the moving scan boundary and the overhead map.
  const k=amount*amount*(3-2*amount), left=(1-k)*.5;
  const p=t=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
  return [[...a,...p(left)],[...b,...p(1-left)]];
}

function sense(world, layout, threeD) {
  const { robot, boxes } = world;
  const px=robot.at[0]+Math.cos(robot.heading)*.033/METRES;
  const pz=robot.at[1]+Math.sin(robot.heading)*.033/METRES;
  const py=.452 + (robot.bob || 0);
  const range=layout.sensor;
  const solids = [];
  function wall([x,z,x2,z2], height=HEIGHT.wall,half=HALF_WALL) {
    solids.push({x1:Math.min(x,x2)-half, z1:Math.min(z,z2)-half, x2:Math.max(x,x2)+half, z2:Math.max(z,z2)+half, height});
  }
  world.walls.forEach((w,i)=>wall(w,i>=6||i<4?3.12:HEIGHT.wall));
  if(world.doorSwing<.999)doorSegment(layout,world.doorSwing).forEach(s=>wall(s,HEIGHT.door,.07));
  for(const b of world.furniture.concat(boxes)) {
    if(Math.abs(px-b.x-b.w/2)>range+b.w/2 || Math.abs(pz-b.y-b.h/2)>range+b.h/2)continue;
    solids.push({x1:b.x, z1:b.y, x2:b.x+b.w, z2:b.y+b.h, height:b.known==null?HEIGHT.rack:b.type==="crate"?HEIGHT.crate:HEIGHT.barrier,box:b});
  }
  // Only the horizontal slice is used for obstacle discovery. Additional beams
  // illuminate the floor, front faces and over-the-top returns in the LiDAR view.
  const rays=[], samples=world.samples || (world.samples=new Float32Array(RAYS*SLOPES.length*4));
  let n=0;
  const surfaces=[];
  for(let i=0;i<RAYS;i++){
    const [dx,dz]=BEARINGS[i], ix=1/(dx||1e-10), iz=1/(dz||1e-10);
    let near=range, hit=null;
    surfaces.length=0;
    for(const s of solids){
      const tx=((ix>0?s.x1:s.x2)-px)*ix, tz=((iz>0?s.z1:s.z2)-pz)*iz;
      const enter=Math.max(tx,tz);
      if(enter<.015 || enter>range)continue;
      const exit=Math.min(((ix>0?s.x2:s.x1)-px)*ix,((iz>0?s.z2:s.z1)-pz)*iz);
      if(enter>exit)continue;
      if(enter<near){near=enter;hit=s;}
      if(threeD) { s.at=enter;surfaces.push(s); }
    }
    rays.push({end:[px+dx*near,pz+dz*near],hit});
    if(!threeD)continue;
    for(const slope of SLOPES) {
      let d = slope<0 ? -py/(METRES*slope) : Infinity, type=0;
      for(const s of surfaces){
        if(s.at<d && py+s.at*METRES*slope<=s.height){
          d=s.at; type=s.box?.known!=null ? 2 : 1;
        }
      }
      if(d>range)continue;
      samples[n++]=(px+dx*d)*METRES;
      samples[n++]=Math.max(0,py+slope*d*METRES);
      samples[n++]=(pz+dz*d)*METRES;
      samples[n++]=type;
    }
  }
  world.sampleLength=n;
  world.origin=[px*METRES,py,pz*METRES];
  return rays;
}

const MAX_BOXES = 12;

const STATUS = ["Fetching the key", "Going to unlock the door", "Heading for the goal", "Task complete"];

function startPlannerDemo(root) {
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
  let spatial = null;
  let expanded = false;
  let interrupted = false;
  let starting = true;
  let needsDraw = true;
  const stage = root.querySelector("[data-planner-stage]");
  const expand = root.querySelector("[data-expand]");
  const threeDControls = root.querySelectorAll("[data-3d-only]");

  // --- geometry ---------------------------------------------------------

  const type = root.querySelector("[data-obstacle]");
  const boxOf = ([x,y],kind=type.value) => {
    const [w,h] = kind==="crate" ? [BOX,BOX] : kind==="across" ? [3,.85] : [.85,3];
    return {x:x-w/2,y:y-h/2,w,h,type:kind};
  };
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

  function scan(at) {
    if (!at) return sense(world, view.layout, !!spatial);
    return sense({ ...world, robot:{ ...world.robot, at } }, view.layout, false);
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
      key: world ? pick(layout.keys, world.key) : layout.keys[0],
      goal: world ? pick(layout.goals, world.goal) : layout.goals[1],
      phase: 0,
      wait: 0.85,
      doorOpen: false,
      doorSwing: 0,
      robot: { at: layout.start, heading: layout===LAYOUTS.tall ? 0.3 : -0.1, gait: 0, speed: 0, bob: 0 },
      replans: 0,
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
        return path && path.total * share > layout.sensor && drop(pointAt(path, path.total * share).at, {kind:"crate"});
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
    return stops.slice(1).every((stop,k)=>search(stops[k],stop,[...world.furniture,...boxes],
      world.phase+k<2 ? wallsNow() : world.walls));
  }

  function canPlace(point, kind=type.value) {
    const { cols, rows, door, doorstep } = view.layout;
    const box = boxOf(point,kind);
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

  function drop(point, { force = false, kind=type.value } = {}) {
    if (!canPlace(point,kind)) return false;
    const box = { ...boxOf(point,kind), known: false, born: world.time };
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
      world.replans++;
      world.ghost = { path: before, from: world.along, at: world.time };
      world.pulse = world.time;
    }
    if (!next) world.robot.speed=0;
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
    world.robot.speed=0;world.robot.bob=0;
    world.wait = [0, 0.8, 2.85, 2.8][world.phase];
    world.path = null;
    showPhase();
    if(world.phase===2)say("Checking the key");
  }

  function update(dt) {
    world.time += dt;
    if (message.until && world.time > message.until) say(world.path || world.wait>0 ? STATUS[world.phase] : "No safe path. Remove an obstacle to continue.");
    if(world.phase===3 && world.wait<2.34) {
      world.doorOpen=false;
      world.doorSwing=Math.max(0,world.doorSwing-dt/1.93);
    }
    if (world.doorOpen && world.doorSwing<1) {
      if (world.wait < 2.1) world.doorSwing=Math.min(1,world.doorSwing+dt/1.82);
      const angle=view.layout.cols>view.layout.rows ? 0 : Math.PI*.5;
      const delta=angle-world.robot.heading;
      world.robot.heading+=Math.atan2(Math.sin(delta),Math.cos(delta))*(1-Math.exp(-dt*5));
      if (!message.until) {
        const status=world.wait>2.2 ? "Checking the key" : "Door unlocked. Opening…";
        if (message.text!==status) say(status);
      }
    }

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
      const ahead = pointAt(path, Math.min(path.total, world.along + .33)).heading;
      const turn = Math.atan2(Math.sin(ahead - robot.heading), Math.cos(ahead - robot.heading));
      const targetPace = SPEED * Math.min(1, .24 + remaining*.92) * Math.max(0, Math.cos(turn));
      const pace = Math.min(targetPace, robot.speed + dt * 7.5);
      robot.speed = pace;
      robot.heading += Math.max(-3.6*dt, Math.min(3.6*dt,turn*(1-Math.exp(-dt*12))));
      world.along = Math.min(path.total, world.along + pace * dt);
      const { at } = pointAt(path, world.along);
      robot.at = at;
      robot.gait += pace * dt;
      robot.bob = -.006 * Math.cos(robot.gait*METRES/.46*4*Math.PI)*Math.min(1,pace/2);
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
    if (found && world.path && pathBlocked()) replan({ announce: true });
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
    if (spatial) {
      try {
        spatial.render(world,view.layout,hover);
        return;
      } catch (error) {
        fallBack(error);
        return;
      }
    }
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

  function drawDoor() {
    if (world.doorSwing>=1) return;
    const panels=doorSegment(view.layout, world.doorSwing);
    ctx.strokeStyle=color.rust;
    ctx.lineWidth=px(4);
    for (const [x,y,x2,y2] of panels){trace(ctx, [[x,y],[x2,y2]]);ctx.stroke();}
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
    frame=0;
    if (starting || !onScreen || document.hidden) return;
    const dt=Math.min(.08, Math.max(0,(now-last)*.001));
    last=now;
    if (playing) update(dt);
    if (playing || needsDraw) {
      needsDraw=false;
      draw();
    }
    if (playing && !starting) schedule();
  }
  function schedule(){
    if (!frame && onScreen && !starting && !document.hidden) frame=requestAnimationFrame(tick);
  }
  function refresh(){
    needsDraw=true;
    if (!frame) last=performance.now();
    schedule();
  }
  function setPlaying(value) {
    playing=value;
    root.classList.toggle("is-paused",!playing);
    playButton.textContent=playing?"Pause":"Play";
    refresh();
  }
  function resize(){
    const width=stage.clientWidth;
    const dpr=Math.min(2,window.devicePixelRatio||1);
    if(!width) return;
    // Changing camera, zoom or fullscreen never resets the active task.
    const layout = spatial && view.layout ? view.layout : width<700 ? LAYOUTS.tall : LAYOUTS.wide;
    const changed=layout!==view.layout;
    const oldWidth=view.width;
    Object.assign(view,{width,dpr,layout,cell:width/layout.cols});
    if(!spatial) {
      const height=view.cell*layout.rows;
      [canvas,explored].forEach(target=>{
        target.width=Math.round(width*dpr);
        target.height=Math.round(height*dpr);
      });
      canvas.style.height=height+"px";
    }
    if(changed) newMission();
    else if(!spatial && oldWidth!==width)world.trail.forEach(point=>reveal(scan(point)));
    spatial?.resize();
    refresh();
  }
  let overflowBefore="", focusBefore;
  function setExpanded(on){
    if(expanded===on)return;
    expanded=on;
    root.classList.toggle("is-expanded",on);
    expand.setAttribute("aria-pressed",String(on));
    expand.title=on?"Exit expanded view":"Expand view";
    expand.setAttribute("aria-label",expand.title);
    if(on) {
      overflowBefore=document.documentElement.style.overflow;
      document.documentElement.style.overflow="hidden";
      focusBefore=document.activeElement;
      root.setAttribute("role","dialog");
      root.setAttribute("aria-modal","true");
      root.setAttribute("aria-label","Reactive planning simulation");
    } else {
      document.documentElement.style.overflow=overflowBefore;
      root.removeAttribute("role");root.removeAttribute("aria-modal");root.removeAttribute("aria-label");
      focusBefore?.focus({preventScroll:true});
    }
    resize();
  }
  expand.addEventListener("click",()=>setExpanded(!expanded));
  document.addEventListener("keydown",e=>{
    if(!expanded)return;
    if(e.key==="Escape")setExpanded(false);
    if(e.key!=="Tab")return;
    const items=[...root.querySelectorAll("button:not([disabled]), [tabindex='0']")].filter(el=>el.offsetWidth);
    const from=items.indexOf(document.activeElement);
    if((e.shiftKey&&from<=0)||(!e.shiftKey&&from===items.length-1)){
      e.preventDefault();
      items[e.shiftKey?items.length-1:0].focus();
    }
  });
  function fallBack(error){
    if(interrupted)return;
    interrupted=true;
    console.warn("Using the planar simulation.",error?.message || "WebGL unavailable");
    const former=spatial;spatial=null;starting=false;
    setExpanded(false);
    root.classList.remove("is-spatial","is-loading");
    threeDControls.forEach(el=>el.hidden=true);
    former?.dispose();
    resize();
    if(onScreen)draw();
  }

  const toFloor = (event) => {
    const bounds = canvas.getBoundingClientRect();
    return [(event.clientX - bounds.left) / view.cell, (event.clientY - bounds.top) / view.cell];
  };
  const boxAt = (point) => world.boxes.find((box) => distanceToBox(point, box) < 0.1);

  function afterEdit({ freed = false } = {}) {
    world.rays = scan();
    world.rays.forEach(({ hit }) => {
      if (hit?.box && hit.box.known === false) Object.assign(hit.box, { known: true, seen: world.time });
    });
    if (world.phase < 3 && (world.wait <= 0 || world.path)) {
      if (pathBlocked()) replan({ announce: Boolean(world.path) });
      else if (freed) replan(); // there may be a shorter way now
    }
    refresh();
  }

  function preview(at) {
    const onBox=at && boxAt(at);
    hover=at && (onBox||canPlace(at)) ? { at,onBox, footprint:onBox||boxOf(at) } : null;
    if (!spatial) canvas.style.cursor=hover?"pointer":"default";
    refresh();
    return Boolean(hover);
  }
  function edit(at) {
    if (!at || world.phase===3) return;
    const existing=boxAt(at);
    if(existing) world.boxes=world.boxes.filter(b=>b!==existing);
    else if(!drop(at,{force:true})){
      if(world.path)say("Choose open floor, away from the stops.",1.6);
      return;
    }
    hover=null;
    afterEdit({freed:Boolean(existing)});
  }
  type.addEventListener("change",()=>preview(null));
  canvas.addEventListener("pointermove",e=>{ if(e.pointerType==="mouse")preview(toFloor(e)); });
  canvas.addEventListener("pointerleave",()=>preview(null));
  canvas.addEventListener("click",e=>edit(toFloor(e)));
  root.querySelector("[data-planner-block]").addEventListener("click", () => {
    if (!world.path) {
      if(world.phase!==3)say(world.wait>0?"Waiting for the next leg.":"No safe path. Remove an obstacle.",1.4);
      return;
    }
    const left = world.path.total - world.along;
    const reach = type.value==="crate"?3.12:3.35;
    const tries = [];
    for (let ahead = reach; ahead < left - 1.5; ahead += 0.6) tries.push(ahead);
    for (let ahead = reach - 0.6; ahead > 2.2; ahead -= 0.6) if (ahead < left - 1.5) tries.push(ahead);
    const placed = tries.some((ahead) => drop(pointAt(world.path, world.along + ahead).at));
    if (placed) afterEdit();
    else say("Not enough space ahead. Try the open floor.", 1.8);
  });
  root.querySelector("[data-planner-clear]").addEventListener("click", () => {
    world.boxes = [];
    afterEdit({ freed: true });
  });
  playButton.addEventListener("click", () => setPlaying(!playing));

  resize();
  new ResizeObserver(resize).observe(stage);
  new IntersectionObserver(entries=>{
    onScreen=entries[entries.length-1].isIntersecting;
    if(onScreen)refresh();
  }).observe(stage);
  document.addEventListener("visibilitychange",()=>{
    if(!document.hidden){last=performance.now();refresh();}
  });
  setPlaying(playing);

  // Load the renderer only for readers who reach Research. Keep the flat plan
  // available while the model decodes and on devices without WebGL 2.
  draw();
  (async()=>{
    let timeout;
    const controller=new AbortController();
    try {
      if(!window.WebGL2RenderingContext)throw new Error("No WebGL 2");
      const job=async()=>{
        const createLab=await load3D(controller.signal);
        if(controller.signal.aborted)throw new Error("Timed out");
        return createLab({root,stage,refresh,preview,edit,fallBack,info:text=>{if(world.path)say(text,1.5);},signal:controller.signal,
          unit:METRES,heights:HEIGHT,halfWall:HALF_WALL,doorSegment,pointAt,boxSize:BOX,layout:view.layout});
      };
      spatial=await Promise.race([job(),new Promise((_,reject)=>{
        timeout=setTimeout(()=>{controller.abort();reject(new Error("3D asset timeout"));},14500);
      })]);
      starting=false;
      root.classList.remove("is-loading");
      root.classList.add("is-spatial");
      threeDControls.forEach(el=>el.hidden=false);
      resize();
      world.rays=scan();
      spatial.render(world,view.layout,hover);
      refresh();
    }catch(e){fallBack(e);}
    finally{clearTimeout(timeout);}
  })();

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

function load3D(signal){
  const lib=document.createElement("script");
  lib.src=new URL("assets/research/go2-runtime.js",sourceURL).href;
  return new Promise((resolve,reject)=>{
    lib.onload=()=>{
      const T=lib.go2Kit;
      lib.remove();
      if(!T||signal.aborted)reject(new Error("Renderer not available"));
      else resolve(prepare3D(T));
    };
    lib.onerror=()=>{lib.remove();reject(new Error("3D resources unavailable"));};
    signal.addEventListener("abort",()=>lib.remove(),{once:true});
    document.head.append(lib);
  });
}

// Isolate dependencies so the local folder also works without a web server.
function prepare3D(T) {
// robot.js
const makeDog = (()=>{
// FK coordinates come from the 12 motor pivots in the Go2 GLB. Stance feet stay in
// world space. Swing feet follow a smooth arc, then a two-link IK solve places the toes.

const legLength=.213, offset=.0955, TAU=2*Math.PI, clamp=T.MathUtils.clamp;
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
function makeDog(scene, gltf, unit, shadow) {
  const node=gltf.scene,body=node.getObjectByName('base');
  scene.add(node);
  node.traverse(o=>{ if(o.isMesh){o.castShadow=true;o.receiveShadow=true;o.material.side=T.FrontSide;} });
  const legs=['FL','FR','RL','RR'].map((id,i)=>({
    hip:node.getObjectByName(id+'_hip'),thigh:node.getObjectByName(id+'_thigh'),calf:node.getObjectByName(id+'_calf'),
    x:i<2?.183:-.196,z:i%2?.147:-.147,side:i%2?1:-1,phase:(i===0||i===3)?0:.5,
    foot:new T.Vector3(),start:new T.Vector3(),end:new T.Vector3(),contact:shadow(.118,.106,.75)
  }));
  const baseShadow=shadow(.9,.44,.58);
  let clock=0,lastTime=0,prevYaw=0,prior=null;
  const aim=new T.Vector3(),local=new T.Vector3();
  return w=>{
    const r=w.robot, yaw=r.heading, x=r.at[0]*unit,z=r.at[1]*unit;
    const reset=prior!==w || w.time-lastTime>.18,dt=reset?0:Math.max(0,w.time-lastTime);
    const turn=dt?clamp(wrap(yaw-prevYaw)/dt,-3.7,3.7):0;
    const speed=r.speed*unit, effort=Math.max(speed,Math.abs(turn)*.205);
    const frequency=1.48+Math.min(1,effort)*.68;
    if(reset)clock=0;
    clock+=dt*frequency;
    const strength=Math.min(1,effort*4.5);
    const wave=clock*TAU;
    body.position.set(x,.32+r.bob,z);
    body.rotation.order='YXZ';
    body.rotation.set(.02*Math.sin(wave)*strength,-yaw,.016*Math.sin(2*wave)*strength-.012*speed,'YXZ');
    body.updateMatrixWorld(true);
    baseShadow.position.set(x,.004,z); baseShadow.rotation.z=-yaw;
    function stepTarget(leg,t,point) {
      const a=yaw+turn*t,c=Math.cos(a),s=Math.sin(a);
      point.set(x+c*leg.x-s*leg.z+speed*t*Math.cos(yaw+.5*turn*t),.022,
        z+s*leg.x+c*leg.z+speed*t*Math.sin(yaw+.5*turn*t));
    }
    for(const leg of legs){
      const phase=(clock+leg.phase)%1;
      const swing=phase>.54;
      stepTarget(leg,0,aim);
      if(reset) {
        leg.foot.copy(aim);
        leg.moving=false;
      }
      if(swing && !leg.moving && (strength>.05 || leg.foot.distanceTo(aim)>.025)){
        leg.moving=true;
        leg.start.copy(leg.foot);
        leg.at=phase;leg.end.copy(aim);
      }
      if(leg.moving){
        if(!swing){
          leg.foot.copy(leg.end);
          leg.moving=false;
        } else {
          const f=clamp((phase-leg.at)/(1-leg.at),0,1);
          stepTarget(leg,(1-phase+.255)/frequency,leg.end);
          leg.foot.lerpVectors(leg.start,leg.end,f*f*(3-2*f));
          leg.foot.y+=.061*Math.sin(f*Math.PI)**2*(.55+.45*strength);
        }
      }
      // Bound transient reach on abrupt course changes.
      const stretch=leg.foot.distanceTo(aim);
      if(stretch>.206)leg.foot.lerp(aim,1-.206/stretch);
      local.copy(leg.foot);
      body.worldToLocal(local);
      local.sub(leg.hip.position);
      const lateral=leg.side*offset;
      const down=Math.sqrt(Math.max(.01,local.y*local.y+local.z*local.z-offset*offset));
      const roll=Math.atan2(lateral,down)-Math.atan2(local.z,-local.y);
      const knee=2*Math.acos(clamp(Math.hypot(local.x,down)/(2*legLength),.24,.985));
      leg.hip.rotation.x=clamp(roll,-.65,.65);
      leg.thigh.rotation.z=Math.atan2(local.x,down)-knee*.5;
      leg.calf.rotation.z=knee;
      leg.contact.position.set(leg.foot.x,.005,leg.foot.z);
      leg.contact.material.opacity=.83-7*(leg.foot.y-.022);
    }
    lastTime=w.time;prevYaw=yaw;prior=w;
  };
}
return makeDog;
})();
// facility.js
const buildLab = (()=>{
const pi=Math.PI;
const plate='#9aa6ae', steel='#848f99', ink='#24303a', rubber='#101a22', yellow='#f5b948', enamel='#d7e0e2';
const standard=(color,metalness=.28,roughness=.43)=>new T.MeshStandardMaterial({color,metalness,roughness});
const basic=(color,other={})=>new T.MeshBasicMaterial({color,toneMapped:false,...other});
function group(parent,x=0,y=0,z=0){
  const g=new T.Group();g.position.set(x,y,z);parent.add(g);return g;
}
function mesh(parent,geom,material,x=0,y=0,z=0) {
  const m=new T.Mesh(geom,material);
  m.position.set(x,y,z);
  m.castShadow=m.receiveShadow=!!material.isMeshStandardMaterial;
  parent.add(m);
  return m;
}
function block(g,x,y,z,w,h,d,mat,r=0){
  return mesh(g,r>0?new T.RoundedBoxGeometry(w,h,d,1,r):new T.BoxGeometry(w,h,d),
    typeof mat==='string'?standard(mat):mat,x,y,z);
}
// Combine fixed painted details by material so fasteners and fluting are inexpensive.
function pack(g) {
  const buckets=new Map();
  for(const m of [...g.children]){
    if(!m.isMesh||!m.material.isMeshStandardMaterial||m.material.transparent||m.material.map)continue;
    const key=[m.material.metalness,m.material.roughness].join(',');
    if(!buckets.has(key))buckets.set(key,[]);
    buckets.get(key).push(m);
  }
  for(const members of buckets.values()){
    if(members.length<2)continue;
    const geos=members.map(m=>{
      m.updateMatrix();
      const geo=m.geometry.index?m.geometry.toNonIndexed():m.geometry.clone();
      geo.applyMatrix4(m.matrix);
      const colors=new Float32Array(geo.attributes.position.count*3);
      for(let k=0;k<colors.length;k+=3)m.material.color.toArray(colors,k);
      geo.setAttribute('color',new T.BufferAttribute(colors,3));
      g.remove(m);m.geometry.dispose();m.material.dispose();return geo;
    });
    const mat=members[0].material.clone();mat.color.set(0xffffff);mat.vertexColors=true;
    mesh(g,T.mergeGeometries(geos),mat);
    for(const geo of geos)geo.dispose();
  }
  return g;
}
function texture(w,h,paint) {
  const c=document.createElement('canvas');c.width=w;c.height=h;
  paint(c.getContext('2d'),w,h);
  const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
  return map;
}
function sign(g,words,x,y,z,w,h,bg='#132531',fg='#f0f5f5',font=61) {
  const map=texture(Math.round(128*w/h),128,(c,W,H)=>{
    c.fillStyle=bg;c.fillRect(0,0,W,H);
    c.fillStyle=fg;c.font='600 '+font+'px Helvetica, Arial, sans-serif';c.textAlign='center';c.textBaseline='middle';
    c.fillText(words,W/2,H/2+4,W*.9);
  });
  return mesh(g,new T.PlaneGeometry(w,h),basic(0xffffff,{map}),x,y,z);
}
function hazard(g,x,y,z,w,h){
  const map=texture(512,64,c=>{
    c.fillStyle='#182127';c.fillRect(0,0,512,64);c.fillStyle='#ecad35';
    for(let i=-1;i<10;i++){c.beginPath();c.moveTo(i*64,64);c.lineTo(i*64+32,64);c.lineTo(i*64+64,0);c.lineTo(i*64+32,0);c.fill();}
  });
  return mesh(g,new T.PlaneGeometry(w,h),Object.assign(standard('#ffffff',.2,.4),{map}),x,y,z);
}
function floorSurface(layout,u){
  const width=layout.cols*u,depth=layout.rows*u;
  const map=texture(layout.cols*64,layout.rows*64,(c,w,h)=>{
    let seed=138;
    const rand=()=>{seed=Math.imul(1664525,seed)+1013904223|0;return (seed>>>0)/4294967296;};
    // Large anti-static tiles, soft stripes of daylight, edge wear and painted indexing.
    c.fillStyle='#304253';c.fillRect(0,0,w,h);
    for(let x=0;x<w;x+=128)for(let y=0;y<h;y+=128){
      c.fillStyle='rgba(226,228,218,'+rand()*.062+')';c.fillRect(x,y,128,128);
      c.fillStyle='#101c293d';c.fillRect(x,y,1.4,128);c.fillRect(x,y,128,1.4);
      c.fillStyle='#b6c0cc31';c.fillRect(x+1.5,y+1.6,126,.85);c.fillRect(x+1.5,y+1.6,.85,126);
      for(const [a,b] of [[7,7],[121,7],[7,121],[121,121]]){
        c.fillStyle='#111f293f';c.beginPath();c.arc(x+a,y+b,1.05,0,2*pi);c.fill();
      }
    }
    c.save();c.transform(1,0,.47,1,0,0);
    for(let x=-1024;x<w;x+=675){
      const g=c.createLinearGradient(x,0,x+350,0);
      for(const [k,a] of [[0,0],[.09,.14],[.42,.15],[.48,.03],[.54,.15],[.9,.15],[1,0]])g.addColorStop(k,'rgba(244,240,215,'+a+')');
      c.fillStyle=g;c.fillRect(x,0,350,h);
    }c.restore();
    const im=c.getImageData(0,0,w,h);
    for(let i=0;i<im.data.length;i+=4){
      const d=(rand()+rand()-1)*10;for(let k=0;k<3;k++)im.data[i+k]+=d;
    }c.putImageData(im,0,0);
    c.strokeStyle='#c1d3dc7a';c.lineWidth=2;c.strokeRect(40,40,w-80,h-80);
    c.lineWidth=1.5;c.strokeStyle='#ccdde355';
    for(let x=128;x<w-10;x+=256)for(let y=128;y<h-10;y+=256){
      c.beginPath();c.moveTo(x-8,y);c.lineTo(x+8,y);c.moveTo(x,y-8);c.lineTo(x,y+8);c.stroke();
    }
    // Occlusion at the built-in skirting and cabinets.
    c.shadowColor='rgba(3,10,17,.88)';c.shadowBlur=28;c.fillStyle='#14202b';
    for(const [x,y,xx,yy] of [[0,0,layout.cols,0],[layout.cols,0,layout.cols,layout.rows],[0,layout.rows,layout.cols,layout.rows],[0,0,0,layout.rows],...layout.walls])
      c.fillRect(Math.min(x,xx)*64-8,Math.min(y,yy)*64-8,Math.abs(xx-x)*64+16,Math.abs(yy-y)*64+16);
    for(const [x,y,a,b] of layout.furniture)c.fillRect(x*64,y*64,a*64,b*64);
    c.shadowBlur=0;
    c.fillStyle='#d3e3e76b';c.font='bold 22px Arial';c.textAlign='left';
    c.fillText('01    /    TEST  BAY',58,79);
    c.textAlign='right';c.fillText('02    /    EXIT',w-56,h-55);
    c.lineWidth=3;
    const [ax,ay]=layout.doorstep;c.setLineDash([12,7]);c.strokeStyle='#ffcb727f';c.beginPath();c.arc(ax*64,ay*64,86,0,2*pi);c.stroke();
    c.setLineDash([]);
  });
  return new T.MeshStandardMaterial({map,roughness:.51,metalness:.14});
}

function portal(parent,layout,u) {
  const [x,z]=layout.door.hinge,[x2,z2]=layout.door.latch;
  const width=Math.hypot(x2-x,z2-z)*u;
  const gate=group(parent,(x+x2)*u/2,0,(z+z2)*u/2);
  // The portal's local X is the track, +Z faces the incoming robot.
  gate.rotation.y=x===x2?-pi/2:pi;
  const fix=group(gate),panels=[],red=basic('#ff7136'), LED=basic('#ffba5c');
  const aluminum=standard('#bdc9d1',.78,.28);
  block(fix,0,2.265,0,width+.55,.305,.205,ink,.012);
  block(fix,0,2.27,.101,width+.46,.245,.025,steel,.006);
  block(fix,0,2.115,0,width+.48,.052,.245,rubber,.005);
  block(fix,0,2.082,.058,width+.09,.018,.04,basic('#ebf9ff'));
  block(fix,0,.009,0,width+.24,.018,.29,aluminum,.004);
  for(let k=-3;k<=3;k++)block(fix,0,.019,k*.032,width+.08,.005,.009,k===0?rubber:steel);
  hazard(fix,0,.003,.21,width+.17,.084).rotation.x=-pi/2;
  for(const s of [-1,1]){
    const edge=s*(width*.5+.005);
    block(fix,edge,1.065,0,.115,2.13,.222,ink,.008);
    block(fix,edge,1.055,.117,.098,2.09,.012,steel,.004);
    block(fix,edge,1.02,.127,.024,1.91,.008,LED);
    block(fix,edge,.12,.135,.138,.24,.047,rubber,.009);
    block(fix,edge,1.48,.108,.058,.218,.028,ink);
    block(fix,edge,1.48,.128,.018,.022,.01,LED);
    for(const y of [.31,.76,1.62,1.91])block(fix,edge+.031*s,y,.123,.009,.009,.005,rubber,.002);
    block(fix,s*.58,2.27,.122,.24,.034,.009,LED);
    const leaf=group(gate);
    panels.push({leaf,s});
    const w=width*.5,face=standard('#d7dedd',.45,.305);
    // Recessed inspection glass with two steel stiles, gasket, kick plate, and a meeting seal.
    block(leaf,0,.491,0,w,.968,.074,face,.008);
    block(leaf,0,1.937,0,w,.37,.074,face,.008);
    for(const a of [-1,1])block(leaf,a*(w/2-.066),1.363,0,.132,.784,.074,face,.005);
    block(leaf,0,1.364,0,w-.261,.781,.016,new T.MeshStandardMaterial({color:'#4d869b',metalness:.48,roughness:.18,transparent:true,opacity:.48,depthWrite:false}));
    for(const side of [-1,1]){
      for(const a of [-1,1]){
        block(leaf,a*(w/2-.132),1.364,.033*side,.031,.809,.026,rubber,.006);
        block(leaf,0,1.364+a*.39,.033*side,w-.244,.031,.026,rubber,.006);
      }
      block(leaf,0,.157,.039*side,w-.038,.255,.009,aluminum,.004);
      block(leaf,0,.828,.038*side,w-.02,.058,.006,ink);
      block(leaf,0,.854,.043*side,w-.02,.014,.006,yellow);
      block(leaf,0,1.27,.012*side,w-.296,.022,.004,'#cddee0');
    }
    block(leaf,-s*(w/2-.012),1.071,0,.024,2.1,.084,rubber,.004);
    for(let q=-1;q<=1;q+=2){
      const chevron=block(leaf,s*.024,.669+q*.035,.0383,.119,.018,.002,'#485966');
      chevron.rotation.z=-s*q*.655;
    }
    pack(leaf);
  }
  // Badge reader on the near wall. Its LED and the vertical light strips share the interlock.
  const sx=-width/2-.19;
  block(fix,sx,1.12,.089,.161,.301,.092,rubber,.012);
  block(fix,sx,1.135,.139,.124,.232,.011,'#253746',.005);
  block(fix,sx,1.22,.147,.096,.017,.008,red);
  sign(fix,'RFID',sx,1.169,.149,.094,.039,'#203848','#c7deec',65);
  for (const side of [-1,1]){
    const post=side*(width*.5+.34);
    block(fix,post,1.23,.06,.018,2.44,.017,'#283846');
    block(fix,post+side*.024,1.23,.064,.026,2.44,.031,steel,.003);
    block(fix,post-side*.174,2.12,.077,.28,.044,.018,ink,.002);
    for(const level of [.026,.47,1.93,2.22]){
      block(fix,post-side*.05,level,.062,.013,.013,.012,ink,.003);
    }
  }
  for(let k=-1;k<2;k++)for(let j=-1;j<2;j++)block(fix,sx+k*.027,1.086+j*.029,.148,.017,.011,.004,steel);
  sign(fix,'ACCESS    /    02',0,2.275,.122,.75,.162);
  sign(fix,'02',.804,1.68,.065,.226,.21,'#1b3544','#e6f2f7',83);
  sign(fix,'AUTOMATIC DOOR',.806,1.53,.067,.235,.049,'#e5ab40','#152230',47);
  sign(fix,'AUTHORIZED ACCESS',-.80,1.46,.068,.235,.071,'#dfe6e8','#102334',41);
  block(fix,0,2.145,.144,.158,.057,.069,ink,.012);
  block(fix,0,2.146,.181,.069,.025,.008,rubber,.004);
  block(fix,.053,2.146,.179,.006,.006,.007,red);
  pack(fix);
  return {gate, update(w){
    const k=w.doorSwing**2*(3-2*w.doorSwing);
    for(const {leaf,s} of panels)leaf.position.x=s*(width*.25+k*(width*.5+.018));
    const open=w.doorOpen&&(w.phase>2||w.wait<2.29);
    LED.color.set(open?'#38ffd1':'#ffc053');
    red.color.set(open?'#38ffd1':'#ff6534');
  }};
}

function equipment(parent,w,d,h,crate) {
  const g=group(parent),paint=crate?'#cb581c':'#536b7a';
  block(g,0,h*.51,0,w-.034,h*.88,d-.034,paint,.035);
  block(g,0,h*.09,0,w,.099,d,ink,.022);
  block(g,0,h-.08,0,w,.06,d,rubber,.012);
  block(g,0,h-.036,0,w,.07,d,crate?'#e58237':'#8195a1',.018);
  block(g,0,h-.002,0,w-.138,.013,d-.13,crate?'#b75922':'#506676',.01);
  for(const a of [-1,1]){
    for(const b of [-1,1]){
      block(g,a*(w/2-.044),.5*h,b*(d/2-.043),.08,h-.052,.078,crate?'#37424a':ink,.01);
      block(g,a*(w/2-.048),h-.046,b*(d/2-.042),.091,.09,.087,ink,.01);
      block(g,a*(w/2-.044),.048,b*(d/2-.043),.085,.087,.085,rubber,.01);
    }
    for(let i=0;i<3;i++)block(g,0,h+.005,(i-1)*d*.15,w-.189,.015,.021,paint,.005);
    for(const s of [-1,1]){
      block(g,s*w*.299,h*.71,a*(d/2-.003),.055,.109,.031,ink,.006);
      block(g,s*w*.299,h*.73,a*(d/2+.01),.031,.071,.014,steel,.004);
      block(g,a*(w/2-.009),.43*h,s*d*.25,.031,h*.46,.05,paint,.006);
    }
    block(g,0,h*.562,a*(d/2-.004),Math.min(.255,w*.44),.092,.023,rubber,.01);
    block(g,0,h*.593,a*d/2,.156,.019,.027,steel,.005);
    block(g,a*(w/2-.009),h*.676,0,.028,.086,.205,ink,.008);
    block(g,a*w/2,h*.69,0,.022,.023,.132,steel,.005);
    block(g,0,.133,a*(d/2-.012),Math.min(.161,w*.4),.044,.016,crate?yellow:plate);
  }
  return pack(g);
}

function barricade(parent,unit) {
  const model=group(parent);
  const w=unit*3,d=unit*.85;
  const orange='#f96521',reflective='#e3e9e6';
  block(model,0,.086,0,w,.17,d,orange,.024);
  block(model,0,.227,0,w-.012,.174,d*.81,orange,.034);
  block(model,0,.496,0,w-.025,.53,d*.54,orange,.027);
  for(const side of [-1,1]){
    block(model,0,.57,side*d*.271,w-.09,.193,.008,reflective,.004);
    for(let n=-3;n<=3;n++){
      const stripe=block(model,n*.153,.57,side*(d*.271+.009),.068,.179,.009,orange,.002);
      stripe.rotation.z=-.42;
    }
    for(let n=-2;n<=2;n++){
      block(model,n*.21,.382,side*d*.268,.1,.094,.013,'#b13c10',.006);
      block(model,n*.21,.393,side*d*.27,.077,.076,.014,'#df5019',.006);
    }
    block(model,side*.34,.066,0,.127,.089,d+.003,'#292a28',.006);
    block(model,side*.34,.742,0,.151,.025,d*.55,ink,.007);
    mesh(model,new T.CylinderGeometry(.039,.041,.018,16),standard(rubber),side*.45,.769,0);
  }
  return pack(model);
}

function buildLab(scene,opts){
  const {layout,unit:u,heights,halfWall}=opts;
  const W=layout.cols*u,D=layout.rows*u;
  const facility=group(scene),walls=[],solids=[];
  const floor=mesh(facility,new T.PlaneGeometry(W,D),floorSurface(layout,u),W/2,0,D/2);
  floor.rotation.x=-pi/2;floor.castShadow=false;
  block(facility,W/2,-.105,D/2,W+.17,.201,D+.17,ink,.025);
  const surface=mesh(facility,new T.PlaneGeometry(180,180),standard('#243342',.02,.98),W/2,-.213,D/2);
  surface.rotation.x=-pi/2;surface.castShadow=false;
  const tex=texture(96,96,c=>{
    const g=c.createRadialGradient(48,48,2,48,48,48);
    g.addColorStop(0,'#000e');g.addColorStop(.48,'#0009');g.addColorStop(1,'#0000');
    c.fillStyle=g;c.fillRect(0,0,96,96);
  });
  function shadow(w,d,opacity){
    const p=mesh(facility,new T.PlaneGeometry(w,d),basic('#111921',{transparent:true,map:tex,opacity,depthWrite:false}),0,.004,0);
    p.rotation.x=-pi/2;
    return p;
  }
  const softbox=basic('#d9f3ff');
  const border=[[0,0,layout.cols,0],[layout.cols,0,layout.cols,layout.rows],[0,layout.rows,layout.cols,layout.rows],[0,0,0,layout.rows]];
  for(const [i,[x,z,x2,z2]] of [...border,...layout.walls].entries()){
    const tall=i>=6,outer=i<4,len=Math.hypot(x-x2,z-z2)*u+halfWall*u*2;
    const h=tall||outer?3.12:heights.wall,d=halfWall*u*2;
    const g=group(facility,(x+x2)*.5*u,0,(z+z2)*.5*u);
    if(x===x2)g.rotation.y=pi/2;
    block(g,0,h/2,0,len,h,d-.016,plate,.006);
    block(g,0,.064,0,len,.125,d+.017,ink,.006);
    block(g,0,.154,0,len,.038,d+.003,steel);
    block(g,0,h-.028,0,len+.012,.059,d+.028,steel,.006);
    block(g,0,h-.115,0,len,.064,d-.009,'#486278');
    const count=Math.max(1,Math.round(len/1.03));
    if(tall||outer){
      for(const side of [-1,1]){
        block(g,0,2.66,side*d*.535,len,.23,.035,'#253440');
        block(g,0,2.51,side*d*.581,len,.048,.049,steel);
        for(let j=0;j<count;j++){
          const ax=(j+.5)*len/count-len/2;
          block(g,ax,2.65,side*.083,len/count-.072,.156,.021,outer?'#869bac':'#3a5061',.008);
          if(outer){
            block(g,ax,2.65,side*.098,len/count-.098,.125,.009,softbox);
            if(j%3===1){
              block(g,ax,1.32,side*.064,.11,2.42,.094,ink,.011);
              block(g,ax,1.3,side*.117,.065,2.45,.016,steel,.007);
            }
          }
        }
      }
    }
    for(let j=0;j<=count;j++){
      const pos=(j/count-.5)*(len-.036);
      block(g,pos,h/2,0,j===count||j===0?.035:.009,h-.055,d-.01,steel);
    }
    if(tall){
      for(const side of [-1,1]){
        block(g,0,2.04,side*d*.48,len,.018,.009,steel);
        for(let n=0;n<count-1;n++){
          const at=(n+.5)*len/count-len/2;
          for(let k=0;k<5;k++)block(g,at,.32+k*.022,side*d*.44,.34,.009,.011,'#41515c');
        }
      }
    }
    const minX=Math.min(x,x2)*u,maxX=Math.max(x,x2)*u,minZ=Math.min(z,z2)*u,maxZ=Math.max(z,z2)*u;
    walls.push({g:pack(g),tall,outer,minX,maxX,minZ,maxZ,h});
  }
  for(const [x,z,w,d] of layout.furniture){
    const item=equipment(facility,w*u,d*u,heights.rack,false);
    item.position.set((x+w/2)*u,0,(z+d/2)*u);
    walls.push({g:item,h:heights.rack,minX:x*u,maxX:(x+w)*u,minZ:z*u,maxZ:(z+d)*u});
  }
    const gate=portal(facility,layout,u);
  // A perimeter above the robot test partitions reads as a real indoor space
  // in the low tracking camera. Hide the ceiling from overhead views.
  const deck=group(facility);
  block(deck,W/2,3.27,D/2,W+.1,.1,D+.1,'#2e3b46').castShadow=false;
  const fixtures=basic('#e1f4fc');
  for(let j=.37;j<W;j+=1.68){
    block(deck,j,3.135,D/2,.105,.18,D,'#465561');
    for(let z=1;z<D;z+=2.75){
      block(deck,j-.28,3.12,z,.33,.096,1.61,ink,.006);
      block(deck,j-.28,3.063,z,.255,.022,1.49,fixtures);
    }
  }
  pack(deck);
  deck.traverse(o=>{o.castShadow=false;});
  const back=group(facility);
  const far=layout.cols>layout.rows;
  back.position.set(far?W-.086:W/2,1.36,far?D/2:D-.086);
  back.rotation.y=far?-pi/2:pi;
  sign(back,'02',0,0,.044,.72,.66,'#2a3a45','#ebf0ef',83);
  sign(back,'TEST  BAY',0,-.399,.046,.72,.11,'#ebf0ef','#2a3a45',62);

  const prototype=equipment(facility,opts.boxSize*u,opts.boxSize*u,heights.crate,true);
  const barrier=barricade(facility,u);
  prototype.visible=false;barrier.visible=false;
  const crates=new Map();
  const goal=group(scene),key=group(scene);
  const glow=basic('#ffc563'),terminal=basic('#ffb956');
  function marker(g,mat){
    const pad=mesh(g,new T.CylinderGeometry(.323,.346,.024,48),standard('#344753',.38,.45),0,.013,0);
    for(const rad of [.286,.346]){
      const ring=mesh(g,new T.RingGeometry(rad-.014,rad,64),mat,0,.026,0);ring.rotation.x=-pi/2;
    }
    for(let k=0;k<4;k++){
      const a=k*pi*.5;
      const notch=block(g,Math.cos(a)*.388,.009,Math.sin(a)*.388,.086,.012,.021,mat);
      notch.rotation.y=-a;
    }
  }
  marker(key,glow);marker(goal,terminal);
  const icon=group(key,0,.225,0);
  mesh(icon,new T.TorusGeometry(.066,.019,10,32),glow,-.104,0,0);
  block(icon,.04,0,0,.178,.033,.033,glow,.004);
  block(icon,.109,-.033,0,.029,.06,.032,glow);
  block(icon,.056,-.027,0,.024,.045,.032,glow);
  const inner=mesh(goal,new T.RingGeometry(.14,.16,48),terminal,0,.028,0);inner.rotation.x=-pi/2;
  mesh(goal,new T.CylinderGeometry(.046,.046,.01,32),terminal,0,.028,0);
  const crateState=basic('#ffbb55'),unknown=basic('#98a6b4');
  function update(w,camera,overview,cloud){
    const r=w.robot;
    const centerX=r.at[0]*u,centerZ=r.at[1]*u;
    const p=camera.position,dx=p.x-centerX,dz=p.z-centerZ;
    // Cut away only obstructions between the lens and the robot. Sensor geometry
    // always stays full height, including in the cutaway overview.
    const obscures=({minX,maxX,minZ,maxZ,h})=>{
      const t0=(minX-centerX-.24)/(dx||1e-8),t1=(maxX-centerX+.24)/(dx||1e-8);
      const t2=(minZ-centerZ-.24)/(dz||1e-8),t3=(maxZ-centerZ+.24)/(dz||1e-8);
      const near=Math.max(.001,Math.min(t0,t1),Math.min(t2,t3));
      return near<Math.min(1.02,Math.max(t0,t1),Math.max(t2,t3))&&near*p.y<h+.19;
    };
    facility.visible=!cloud;
    deck.visible=!overview&&p.y<3.0;
    back.visible=!overview && (far?p.x<W-.17:p.z<D-.17);
    for(const a of walls){
      const height=overview?(a.tall?.29:a.outer?.082:.38):obscures(a)?.04:1;
      a.g.scale.y=height;
    }
    gate.update(w);
    const [x,z]=layout.door.hinge,[xx,zz]=layout.door.latch;
    gate.gate.scale.y=overview?.34:obscures({minX:x*u,maxX:xx*u,minZ:z*u,maxZ:zz*u,h:2.42})&&w.doorSwing<.99?.08:1;
    const have=new Set(w.boxes);
    for(const [box,entry] of crates){
      if(!have.has(box)){
        facility.remove(entry.model,entry.ao);
        entry.ao.geometry.dispose();entry.ao.material.dispose();entry.id.geometry.dispose();crates.delete(box);
      }
    }
    solids.length=0;
    for(const b of w.boxes){
      if(!crates.has(b)){
        const model=(b.type==='crate'?prototype:barrier).clone();model.visible=true;
        if(b.type==='along')model.rotation.y=pi/2;
        const ao=shadow(b.w*u*1.75,b.h*u*1.75,.88);
        model.position.set((b.x+b.w/2)*u,0,(b.y+b.h/2)*u);
        ao.position.set(model.position.x,.004,model.position.z);
        const id=block(model,0,b.type==='crate'?heights.crate+.014:heights.barrier,0,.14,.015,.029,unknown);
        model.userData.box=b;
        facility.add(model);crates.set(b,{model,id,ao});
      }
      const c=crates.get(b);
      c.id.material=b.known?crateState:unknown;
      c.model.scale.y=!overview&&obscures({minX:b.x*u,maxX:(b.x+b.w)*u,minZ:b.y*u,maxZ:(b.y+b.h)*u,h:b.type==='crate'?heights.crate:heights.barrier})?.22:1;
      solids.push(c.model);
    }
    key.visible=w.phase===0;
    key.position.set(w.key[0]*u,0,w.key[1]*u);
    icon.quaternion.copy(camera.quaternion);
    icon.rotateZ(.55);icon.position.y=.25+.02*Math.sin(w.time*3);
    icon.scale.setScalar(overview?1.7:1);
    goal.position.set(w.goal[0]*u,0,w.goal[1]*u);
    terminal.color.set(w.phase===3?'#48ffc8':'#ffbb55');
  }
  // A bank of clerestory windows. Project lighting in world space so moving
  // objects pass through the same pools of light as the static architecture.
  function shade(parent,robot=false) {
    parent.traverse(o=>{
      const mat=o.material;
      if(!mat?.isMeshStandardMaterial) return;
      mat.customProgramCacheKey=()=>robot?'go2':'facility';
      mat.onBeforeCompile=shader=>{
        shader.vertexShader='varying vec3 roomPos;\n'+shader.vertexShader.replace('#include <project_vertex>',
          '#include <project_vertex>\nroomPos=(modelMatrix*vec4(transformed,1.)).xyz;');
        shader.fragmentShader='varying vec3 roomPos;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
          vec3 P=roomPos;
          float windowX=P.x-.47*P.z+.71*P.y;
          float band=fract(windowX/4.43+.02);
          float daylight=smoothstep(.0,.082,band)*(1.-smoothstep(.422,.531,band))*(.43+.57*smoothstep(.002,.056,abs(band-.25)));
          vec3 wash=mix(vec3(.66,.84,1.04),vec3(1.25,1.14,.98),daylight);
          float foot=1.-.46*exp(-max(0.,P.y)*6.);
          float edge=min(min(P.x,${W.toFixed(3)}-P.x),min(P.z,${D.toFixed(3)}-P.z));
          float occlusion=.6+.4*smoothstep(.01,.64,max(edge,0.));
          float ceiling=1.-.19*smoothstep(1.45,3.15,P.y);
          float grit=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00583))));
          ${robot ? 'outgoingLight*=mix(vec3(.74,.86,.98),wash,.54)*(.8+.2*foot);' :
          `vec3 facing=inverseTransformDirection(normal,viewMatrix);
          float levelPlane=smoothstep(.65,.955,abs(facing.y));
          float smoothFloor=1.-smoothstep(.012,.025,abs(P.y));
          float reflected=levelPlane*smoothFloor;
          float surface=mix(.57*foot*ceiling,.406+.082*daylight,reflected);
          float contact=mix(.86+.14*occlusion,occlusion,reflected);
          float brush=.982+.018*sin(P.y*1217.+sin(P.y*730.));
          float doorDistance=abs(${layout.cols>layout.rows?'P.x-'+(layout.door.hinge[0]*u).toFixed(3):'P.z-'+(layout.door.hinge[1]*u).toFixed(3)});
          float fixture=exp(-.67*doorDistance*doorDistance);
          float sconce=exp(-1.42*(P.y-1.73)*(P.y-1.73))*fixture;
          outgoingLight*=surface*contact*wash*brush;
          outgoingLight+=outgoingLight*vec3(.61,.78,.95)*sconce;
          float portalPos=abs(${layout.cols>layout.rows?'P.z-'+(layout.door.hinge[1]*u+1.5*u).toFixed(3):'P.x-'+(layout.door.hinge[0]*u+1.5*u).toFixed(3)});
          float passage=exp(-portalPos*portalPos*1.3-1.31*doorDistance*doorDistance);
          outgoingLight+=vec3(.047,.086,.11)*passage*reflected;
          outgoingLight*=1.+(grit-.5)*.048;`}
          #include <opaque_fragment>`);
      };
    });
  }
  shade(facility);
  return {update,shadow,solids,shade,blockers:[...walls.map(x=>x.g),gate.gate]};

}
return buildLab;
})();
// returns.js
const navigation = (()=>{
const tau=Math.PI*2;
function buffer(capacity,color=false){
  const g=new T.BufferGeometry();
  for(const name of color?['position','color']:['position']){
    g.setAttribute(name,new T.BufferAttribute(new Float32Array(capacity*3),3).setUsage(T.DynamicDrawUsage));
  }
  g.setDrawRange(0,0);
  return g;
}
function commit(g,n){
  for(const attr of Object.values(g.attributes)){
    attr.clearUpdateRanges();attr.addUpdateRange(0,Math.min(attr.array.length,n*3));attr.needsUpdate=true;
  }
  g.setDrawRange(0,n);
}
function cloud(scene,n,opacity,size){
  const g=buffer(n,true);
  const mat=new T.PointsMaterial({vertexColors:true,size,sizeAttenuation:false,transparent:true,opacity,depthWrite:false,toneMapped:false,blending:T.AdditiveBlending});
  const p=new T.Points(g,mat);p.frustumCulled=false;scene.add(p);return p;
}
function ribbon(scene,hex,alpha){
  const g=buffer(3600);
  const m=new T.MeshBasicMaterial({color:hex,transparent:true,opacity:alpha,side:T.DoubleSide,depthWrite:false,toneMapped:false});
  const obj=new T.Mesh(g,m);obj.frustumCulled=false;scene.add(obj);
  return (points,width,dash,offset,unit,fade=1)=>{
    const pos=g.attributes.position;let n=0;
    m.opacity=alpha*fade;
    for(let i=1;i<points.length;i++){
      const x=points[i-1][0]*unit,z=points[i-1][1]*unit;
      const dx=points[i][0]*unit-x,dz=points[i][1]*unit-z;
      const len=Math.hypot(dx,dz);
      if(len<1e-5)continue;
      const u=dx/len,v=dz/len,a=-v*width,b=u*width;
      const start=dash?-((offset%dash+dash)%dash):0;
      for(let j=start;j<len&&n<3594;j+=dash||len){
        const l=Math.max(0,j),r=dash?Math.min(len,j+dash*.63):len;
        if(l>=r)continue;
        const x0=x+u*l,x1=x+u*r,z0=z+v*l,z1=z+v*r;
        pos.setXYZ(n++,x0-a,.03,z0-b);pos.setXYZ(n++,x0+a,.03,z0+b);pos.setXYZ(n++,x1-a,.03,z1-b);
        pos.setXYZ(n++,x1-a,.03,z1-b);pos.setXYZ(n++,x0+a,.03,z0+b);pos.setXYZ(n++,x1+a,.03,z1+b);
      }
      offset+=len;
    }
    commit(g,n);
  };
}
function navigation(scene,opts){
  const {unit,pointAt}=opts;
  const live=cloud(scene,7750,.59,2.2),history=cloud(scene,90000,.65,1.7);
  const samples=live.geometry.attributes,old=history.geometry.attributes;
  const seg=buffer(320);
  const line=new T.LineSegments(seg,new T.LineBasicMaterial({color:0x51daff,transparent:true,opacity:.13,toneMapped:false,blending:T.AdditiveBlending,depthWrite:false}));
  line.frustumCulled=false;scene.add(line);
  const path=ribbon(scene,0x56e3ff,1),gone=ribbon(scene,0x81c7db,.45),trace=ribbon(scene,0xffb271,.8),outline=ribbon(scene,0xffffff,.95);
  const remaining=(p,s)=>[pointAt(p,s).at,...p.points.filter((_,k)=>p.lengths[k]>s)];
  let mission=null,ptr=0,count=0,last=-1,phase=0,previous=[];
  return (w,hover,mode,scan,dpr,camera,small)=>{
    const lidar=mode==='lidar',overview=mode==='overview';
    const width=overview?.031:.011;
    path(w.path?remaining(w.path,w.along):[],width,overview?.33:.204,-w.time*.29,unit);
    gone([...w.trail,w.robot.at],width*.46,0,0,unit);
    const alpha=w.ghost?1-(w.time-w.ghost.at)/1.7:0;
    trace(alpha>0?remaining(w.ghost.path,w.ghost.from):[],width*.6,.14,0,unit,Math.max(0,alpha));
    if(hover){
      const {x,y:z,w:widthX,h:depth}=hover.footprint;
      const xx=x+widthX,zz=z+depth;
      outline([[x,z],[xx,z],[xx,zz],[x,zz],[x,z]],width*.6,.12,0,unit);
    }else outline([],width,0,0,unit);
    history.visible=lidar;
    live.visible=scan||lidar;
    line.visible=live.visible&&!overview&&mode!=='onboard';
    line.material.opacity=lidar?.25:w.phase===2&&w.wait>0?.035:.112;
    live.material.opacity=lidar?.64:mode==='onboard'?.47:w.phase===2&&w.wait>0?.36:.66;
    live.material.blending=lidar?T.AdditiveBlending:T.NormalBlending;
    live.material.size=dpr*(small?(overview?.82:lidar?1.03:1.24):(overview?1.45:lidar?1.55:1.85));
    history.material.size=dpr*(small?.83:1.23);
    if(w!==mission || previous.some(b=>!w.boxes.includes(b)) || ((w.phase===2&&phase!==2)||(w.phase===3&&phase!==3))){
      mission=w;ptr=0;count=0;last=-1;history.geometry.setDrawRange(0,0);
    }
    previous=w.boxes.slice();phase=w.phase;
    // Only actual hits enter the registered cloud. The rolling display is decimated
    // in space and time, while discovery uses every horizontal beam.
    const record=w.time-last>.075;
    const samples3=w.samples;
    let n=0,lines=0;
    const [ox,oy,oz]=w.origin;
    const sweep=w.time*4.6;
    const towards=new T.Vector3(camera.position.x-ox,camera.position.y-oy,camera.position.z-oz).normalize();
    for(let i=0;i<w.sampleLength;i+=4){
      const x=samples3[i],y=samples3[i+1],z=samples3[i+2],kind=samples3[i+3];
      const az=Math.atan2(z-oz,x-ox);
      const d=((sweep-az)%tau+tau)%tau;
      const hot=d<.37;
      const f=lidar?(hot?1:.73):hot?.94:kind===0?.33:.8;
      const r=kind===2?1:.02+Math.min(1,y)*.21;
      const g=kind===2?.34:kind===0?.58:.91;
      const b=kind===2?.04:1;
      if(record&&(i/4+Math.floor(w.time*49))%6===0 && (w.doorSwing===0||w.doorSwing===1)){
        old.position.setXYZ(ptr,x,y,z);
        const p=kind===0?.34:.65;
        old.color.setXYZ(ptr,p*r,p*g,p*b);
        ptr=(ptr+1)%90000;
        count=Math.min(90000,count+1);
      }
      if(!live.visible)continue;
      const vx=x-ox,vz=z-oz,vy=y-oy+.16;
      const depth=vx*towards.x+vy*towards.y+vz*towards.z;
      if(mode==='follow'&&depth>0 && vx*vx+vy*vy+vz*vz-depth*depth < .245)continue;
      if(small&&kind===0&&(i/4)%2===1)continue;
      if(kind===0&&!lidar&&!hot&&(i/4)%5!==0)continue;
      // Offset a few millimetres toward the sensor to avoid z-fighting with the scanned surface.
      const px=x-vx*.009,pz=z-vz*.009,py=kind===0?.008:y;
      samples.position.setXYZ(n,px,py,pz);
      samples.color.setXYZ(n++,r*f,g*f,b*f);
      if(lines<318 && ((d<.096&&(i/4)%6===0) || (i/4)%353===0)){
        seg.attributes.position.setXYZ(lines++,ox,oy,oz);
        seg.attributes.position.setXYZ(lines++,px,py,pz);
      }
    }
    if(record){commit(history.geometry,count);last=w.time;}
    commit(live.geometry,n);commit(seg,lines);
  };
}
return navigation;
})();
// inset.js
const insetMap = (()=>{
function insetMap(canvas,opts) {
  const {layout:l,doorSegment,pointAt}=opts;
  const s=l.cols>l.rows ? 14:16;
  canvas.width=l.cols*s;canvas.height=l.rows*s;
  const c=canvas.getContext('2d');
  const path=(points,color,w,fill=false)=>{
    c.beginPath();for(const [x,z] of points)c.lineTo(x,z);
    c.lineWidth=w;c.strokeStyle=color;c.stroke();if(fill){c.fillStyle=color;c.fill();}
  };
  const mark=([x,y],r,fill,stroke)=>{
    c.beginPath();c.arc(x,y,r,0,Math.PI*2);
    c.fillStyle=fill;c.fill();c.strokeStyle=stroke;c.lineWidth=.2;c.stroke();
  };
  return w=>{
    c.setTransform(s,0,0,s,0,0);
    c.clearRect(0,0,l.cols,l.rows);
    c.fillStyle='#081421dd';c.fillRect(0,0,l.cols,l.rows);
    for(const [x,y,x2,y2] of w.walls)path([[x,y],[x2,y2]],'#c5d5df',.28);
    for(const [x,y,x2,y2] of doorSegment(l,w.doorSwing))path([[x,y],[x2,y2]],'#ffb05e',.48);
    for(const b of [...w.furniture,...w.boxes]){
      c.fillStyle=b.known==null?'#657683':b.known?'#ff863c':'#a58163';c.fillRect(b.x,b.y,b.w,b.h);
    }
    path(w.rays.map(r=>r.end),'#3aabc346',.07,true);
    path(w.trail,'#73b9cf',.135);
    if(w.path){
      c.setLineDash([.6,.43]);
      path([pointAt(w.path,w.along).at,...w.path.points.filter((_,i)=>w.path.lengths[i]>w.along)],'#5ae6ff',.24);
      c.setLineDash([]);
    }
    if(w.phase===0) {
      c.save();c.translate(...w.key);c.rotate(-.63);
      mark([-.48,0],.39,'#112533','#ffcd68');
      path([[-.12,0],[.75,0],[.75,.42]],'#ffcd68',.25);
      path([[.35,0],[.35,.36]],'#ffcd68',.23);c.restore();
    }
    mark(w.goal,.62,'#172636','#ffd37e');mark(w.goal,.15,'#ffd37e','#ffd37e');
    c.save();c.translate(...w.robot.at);c.rotate(w.robot.heading);
    path([[1.04,0],[-.69,-.63],[-.43,0],[-.69,.63],[1.04,0]],'#d5ffff',.15,true);c.restore();
  };
}
return insetMap;
})();
// WebGL scene for the academic homepage. No runtime CDN, network analytics or physics server.






const {clamp,smoothstep}=T.MathUtils;
const pi=Math.PI;

async function createLab(opts){
  const {root,stage,edit,preview,refresh,layout,signal,unit:u}=opts;
  const W=layout.cols*u,D=layout.rows*u,wide=W>D;
  const canvas=document.createElement('canvas');
  canvas.className='sim-canvas';
  canvas.setAttribute('role','img');
  canvas.setAttribute('aria-label','Unitree Go2 navigating a simulated laboratory. Drag to orbit or click the ground to place an obstacle.');
  const context=canvas.getContext('webgl2',{alpha:false,antialias:true,powerPreference:'low-power'});
  if(!context)throw new Error('WebGL 2 context unavailable');
  const loader=new T.GLTFLoader();
  const bytes=Uint8Array.fromBase64 ? Uint8Array.fromBase64(T.mesh) : Uint8Array.from(atob(T.mesh),c=>c.charCodeAt(0));
  const binary=bytes.buffer;
  const model=await loader.parseAsync(binary,'');
  if(signal.aborted)throw new Error('Cancelled');
  const renderer=new T.WebGLRenderer({canvas,context,antialias:true});
  renderer.debug.onShaderError=()=>{throw new Error("Shader unavailable");};renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=T.PCFSoftShadowMap;
  renderer.toneMapping=T.ACESFilmicToneMapping;
  renderer.toneMappingExposure=.92;
  const scene=new T.Scene();
  const env=new T.RoomEnvironment();
  const gen=new T.PMREMGenerator(renderer);
  const envMap=gen.fromScene(env,.035,.1,75);
  scene.environment=envMap.texture;
  scene.environmentIntensity=.49;
  env.dispose();gen.dispose();
  scene.background=new T.Color('#172634');
  const fill=new T.HemisphereLight(0xc4dfff,0x8796a5,.98);
  const sun=new T.DirectionalLight(0xffedcf,3.35);
  sun.castShadow=true;
  const shadow=sun.shadow;
  shadow.mapSize.set(stage.clientWidth>700?2048:1024,stage.clientWidth>700?2048:1024);
  shadow.bias=-.00018;shadow.normalBias=.008;
  shadow.camera.near=.1;shadow.camera.far=42;
  const rim=new T.DirectionalLight(0xb4deff,1.1);rim.position.set(-3,4,-5);
  scene.add(fill,sun,sun.target,rim);
  const lab=buildLab(scene,opts);
  const dog=makeDog(scene,model,u,lab.shadow);
  lab.shade(model.scene,true);
  const returns=navigation(scene,opts);
  const map=document.createElement('canvas');
  map.className='sim-map';map.setAttribute('role','img');
  map.setAttribute('aria-label','Room overview. Click to place or remove an obstacle.');
  const drawMap=insetMap(map,opts);
  const cameras=[...root.querySelectorAll('[data-camera]')];
  const toggle=root.querySelector('[data-scan]');
  const velocity=root.querySelector('[data-speed]'),counter=root.querySelector('[data-replans]');
  const follow=new T.PerspectiveCamera(39,1,.025,80);
  const plan=new T.OrthographicCamera(-1,1,1,-1,.1,95);
  let camera=follow,ratio=1,density=1,mode='follow',scan=true,zoom=1;
  let azimuth=0,elevation=0,drag=null,wpx=0,hpx=0;
  const focus=new T.Vector3();
  const ray=new T.Raycaster(),ground=new T.Plane(new T.Vector3(0,1,0),0);
  const result=new T.Vector3();
  const [a,b]=layout.door.hinge,[a2,b2]=layout.door.latch;
  const hx=(a+a2)*.5*u,hz=(b+b2)*.5*u;
  function resize(){
    wpx=stage.clientWidth;hpx=stage.clientHeight;
    if(!wpx||!hpx)return;
    ratio=wpx/hpx;
    density=clamp(Math.min(Math.max(1.45,devicePixelRatio||1),Math.sqrt(2050000/(wpx*hpx))),.7,2);
    renderer.setPixelRatio(density);renderer.setSize(wpx,hpx,false);
    follow.aspect=ratio;follow.updateProjectionMatrix();
    refresh();
  }
  function placeCamera(w) {
    const x=w.robot.at[0]*u,z=w.robot.at[1]*u;
    const travel=wide?hx-x:hz-z;
    const cross=wide?hz-z:hx-x;
    const doorFocus=(w.phase===1||w.phase===2)&&travel>-.9?
      (1-smoothstep(Math.hypot(travel,cross),1.7,3.85))*smoothstep(travel,-.9,.92):0;
    const overview=mode==='overview', lidar=mode==='lidar';
    const onboard=mode==='onboard';
    camera=overview?plan:follow;
    model.scene.visible=!onboard;
    follow.fov=onboard?(ratio<1?78:63):39;
    follow.zoom=onboard?zoom:1;
    if(onboard){
      const yaw=w.robot.heading;
      const pitch=clamp(-.108-elevation,-1.14,.84);
      follow.position.set(x+.331*Math.cos(yaw),.343+w.robot.bob*.38,z+.331*Math.sin(yaw));
      focus.set(follow.position.x+Math.cos(yaw+azimuth),follow.position.y+Math.tan(pitch),follow.position.z+Math.sin(yaw+azimuth));
      follow.lookAt(focus);follow.updateProjectionMatrix();
    }else if(overview) {
      const pitch=clamp(1.03+elevation,.5,1.56);
      const sin=Math.abs(Math.sin(azimuth)),cos=Math.abs(Math.cos(azimuth));
      const horizontal=(W*cos+D*sin+.65)/ratio;
      const vertical=(D*cos+W*sin)*Math.sin(pitch)+.7;
      const half=Math.max(horizontal*1.055,vertical*(wpx<700?1.39:1.235))*.5/zoom;
      plan.left=-half*ratio;plan.right=half*ratio;plan.top=half;plan.bottom=-half;
      focus.set(W/2,.16,D/2);
      plan.position.set(focus.x+27*Math.cos(pitch)*Math.sin(azimuth),focus.y+27*Math.sin(pitch),focus.z+27*Math.cos(pitch)*Math.cos(azimuth));
      plan.lookAt(focus);plan.updateProjectionMatrix();
    }else{
      const k=lidar?0:doorFocus;
      const wideAngle=wide?.68:-.78;
      const crossing=lidar||w.phase<2?0:
        (1-smoothstep(travel,.41,1.56))*smoothstep(travel,-2.48,-1.28);
      const closedAngle=T.MathUtils.lerp(wideAngle,wide?-1.20:-2.965,k);
      const theta=azimuth+T.MathUtils.lerp(closedAngle,wide?-pi*.5:-pi,crossing);
      const pitch=clamp((lidar?.66:.345)+elevation-.14*k,.105,1.495);
      const scale=Math.max(1,Math.min(1.65,.94/ratio));
      const distance=(lidar?5.78:T.MathUtils.lerp(2.18,ratio<1.25?5.87:5.20,k))*scale/zoom;
      focus.set(x+(wide?.21:-.01),lidar?.2:.238,z+(wide?-.08:.08));
      focus.x+=((hx-x)*.55-(wide?.21:-.01))*k;
      focus.z+=((hz-z)*.55-(wide?-.08:.08))*k;
      focus.y+=(ratio<1.25?.61:.767)*k;
      if(crossing>0){
        if(wide)focus.z=T.MathUtils.lerp(focus.z,hz,crossing*.8);
        else focus.x=T.MathUtils.lerp(focus.x,hx,crossing*.8);
      }
      follow.position.set(focus.x+distance*Math.cos(pitch)*Math.sin(theta),focus.y+distance*Math.sin(pitch),focus.z+distance*Math.cos(pitch)*Math.cos(theta));
      follow.lookAt(focus);
      follow.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();
    if(wpx<765)root.classList.toggle('at-door',mode==='overview'||doorFocus>.46);
    const half=overview?Math.max(W,D)*.71:4.5;
    const cx=overview?W/2:Math.round(x*12)/12,cz=overview?D/2:Math.round(z*12)/12;
    sun.position.set(cx+4.8,11,cz-6.2);sun.target.position.set(cx,0,cz);
    if(shadow.camera.right!==half){
      Object.assign(shadow.camera,{left:-half,right:half,top:half,bottom:-half});
      shadow.camera.updateProjectionMatrix();
    }
  }
  function pointer(e){
    const bounds=canvas.getBoundingClientRect();
    ray.setFromCamera({x:2*(e.clientX-bounds.left)/bounds.width-1,y:1-2*(e.clientY-bounds.top)/bounds.height},camera);
    if(mode!=='lidar'){
      const hit=ray.intersectObjects(lab.solids,true)[0];
      if(hit){
        let entry=hit.object;
        while(entry&&!entry.userData.box)entry=entry.parent;
        if(entry){const b=entry.userData.box;return [b.x+b.w/2,b.y+b.h/2];}
      }
    }
    if(!ray.ray.intersectPlane(ground,result))return null;
    if(mode!=='lidar'){
      const nearest=ray.intersectObjects(lab.blockers,true)[0];
      if(nearest && nearest.distance+.018<ray.ray.origin.distanceTo(result))return null;
    }
    return [result.x/u,result.z/u];
  }
  const events=new AbortController();
  const listen=(el,type,handler)=>el.addEventListener(type,handler,{signal:events.signal});
  listen(canvas,'pointerdown',e=>{
    if(e.button!==0||e.isPrimary===false)return;
    drag={x:e.clientX,y:e.clientY,id:e.pointerId,azimuth,elevation,moved:false};
    canvas.setPointerCapture(e.pointerId);
  });
  listen(canvas,'pointermove',e=>{
    if(drag?.id===e.pointerId){
      const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
      if(Math.hypot(dx,dy)>5)drag.moved=true;
      if(drag.moved){
        azimuth=drag.azimuth-dx*.007;
        elevation=clamp(drag.elevation+dy*.006,-.6,1.19);
        canvas.style.cursor='grabbing';preview(null);
      }
    }else if(e.pointerType==='mouse'&&!drag){
      canvas.style.cursor=preview(pointer(e))?'crosshair':'grab';
    }
  });
  listen(canvas,'pointerup',e=>{
    if(!drag||drag.id!==e.pointerId)return;
    const moved=drag.moved;drag=null;
    canvas.style.cursor='crosshair';
    if(!moved){
      const point=pointer(e);
      if(point)edit(point);
      else if(root.querySelector('[data-planner-status]'))opts.info('Choose a clear patch of floor.');
    }
  });
  listen(canvas,'pointercancel',()=>{drag=null;preview(null);});
  listen(canvas,'pointerleave',()=>preview(null));
  listen(map,'click',e=>{
    const r=map.getBoundingClientRect();
    edit([(e.clientX-r.left)/r.width*layout.cols,(e.clientY-r.top)/r.height*layout.rows]);
  });
  for(const el of cameras)listen(el,'click',()=>{
    mode=el.dataset.camera;azimuth=0;elevation=0;zoom=1;drag=null;
    for(const other of cameras)other.setAttribute('aria-pressed',String(el===other));
    map.hidden=mode==='overview';
    toggle.hidden=mode==='lidar';
    scene.background.set(mode==='lidar'?'#071420':'#172634');
    preview(null);
  });
  listen(toggle,'click',()=>{
    scan=!scan;toggle.setAttribute('aria-pressed',String(scan));refresh();
  });
  for(const btn of root.querySelectorAll('[data-zoom]'))listen(btn,'click',()=>{
    zoom=clamp(zoom*(btn.dataset.zoom==='in'?1.2:1/1.2),.57,2.25);refresh();
  });
  listen(canvas,'webglcontextlost',e=>{e.preventDefault();opts.fallBack(new Error('3D context lost'));});
  stage.append(canvas,map);
  return {
    resize,
    render(w,layout,hover){
      if(!wpx||!hpx)return;

      placeCamera(w);
      lab.update(w,camera,mode==='overview',mode==='lidar');
      dog(w);returns(w,hover,mode,scan,density,camera,wpx<700);
      if(!map.hidden)drawMap(w);
      const speed=root.classList.contains('is-paused')?'Paused':(w.robot.speed*u).toFixed(2)+' m/s',count=w.replans+(w.replans===1?' replan':' replans');
      if(velocity.textContent!==speed)velocity.textContent=speed;
      if(counter.textContent!==count)counter.textContent=count;
      renderer.render(scene,camera);
    },
    dispose(){
      events.abort();canvas.remove();map.remove();
      scene.traverse(o=>{o.geometry?.dispose();o.material?.map?.dispose();o.material?.dispose?.();});
      envMap.dispose();renderer.dispose();
    }
  };
}
return createLab;
}

document.currentScript.startPlannerDemo=startPlannerDemo;
})();
