const siteHeader = document.querySelector("[data-header]");
const navToggle = document.querySelector(".nav-toggle");
const navLinks = document.querySelector(".nav-links");

function setMenuOpen(isOpen) {
  navLinks.classList.toggle("is-open", isOpen);
  siteHeader.classList.toggle("is-open", isOpen);
  navToggle.setAttribute("aria-expanded", String(isOpen));
}

if (navToggle && navLinks) {
  navToggle.addEventListener("click", () => setMenuOpen(!navLinks.classList.contains("is-open")));
  navLinks.addEventListener("click", (event) => {
    if (event.target.matches("a")) {
      setMenuOpen(false);
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      setMenuOpen(false);
    }
  });
}

// The page can grow while it scrolls to a section, for example when the reader's place arrives.
// Once the scroll is over, go the rest of the way, unless the reader has taken over.
let destination = null;
document.addEventListener("click", (event) => {
  const link = event.target.closest('a[href^="#"]');
  destination = link && document.getElementById(link.hash.slice(1));
});
["wheel", "touchstart", "keydown"].forEach((type) => {
  window.addEventListener(type, () => {
    destination = null;
  }, { passive: true });
});
window.addEventListener("scrollend", () => {
  destination?.scrollIntoView();
  destination = null;
});

// Clear over the top of the photograph, dark over the black bands, light elsewhere. The hero stays
// in place while the page rises over it, so the last band to reach the header is the one on top.
const hero = document.querySelector(".hero");
const bands = Array.from(document.querySelectorAll("main > section, .site-footer"));

function updateHeaderTone() {
  const middle = siteHeader.offsetHeight / 2;
  const band = bands.filter((item) => item.getBoundingClientRect().top <= middle).pop() || bands[0];
  const dark = band.matches(".hero, .section-night, .site-footer");
  siteHeader.dataset.tone = !dark ? "light" : window.scrollY > 12 ? "dark" : "top";
  hero.classList.toggle("is-covered", bands[1].getBoundingClientRect().top <= 0);
}

// Pointing at a state in the caption holds its photograph; a tap holds it until the next tap.
hero.querySelectorAll("[data-hero-state]").forEach((step) => {
  const state = step.dataset.heroState;
  const hold = () => {
    hero.dataset.hold = state;
  };
  const release = () => {
    delete hero.dataset.hold;
  };
  step.addEventListener("pointerenter", (event) => event.pointerType === "mouse" && hold());
  step.addEventListener("pointerleave", (event) => event.pointerType === "mouse" && release());
  step.addEventListener("focus", () => step.matches(":focus-visible") && hold());
  step.addEventListener("blur", release);
  step.addEventListener("click", () => (hero.dataset.hold === state && !step.matches(":hover") ? release() : hold()));
});

// The hero is still there under the page. If the keyboard reaches it, bring it back into view.
hero.addEventListener("focusin", () => {
  if (hero.classList.contains("is-covered")) {
    window.scrollTo({ top: 0 });
  }
});

// Mark the section being read. The last one is too short to reach the reading line, so the
// end of the page counts as reading it.
const navTargets = Array.from(navLinks?.querySelectorAll('a[href^="#"]') ?? [], (link) => {
  return { link, section: document.querySelector(link.getAttribute("href")) };
}).filter(({ section }) => section);
let currentLink = null;

function updateCurrentLink() {
  const atEnd = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
  const line = window.innerHeight * 0.4;
  const reached = navTargets.filter(({ section }) => section.getBoundingClientRect().top <= line);
  const link = (atEnd ? navTargets : reached).at(-1)?.link ?? null;
  if (link !== currentLink) {
    currentLink?.removeAttribute("aria-current");
    link?.setAttribute("aria-current", "true");
    currentLink = link;
  }
}

function updateHeader() {
  updateHeaderTone();
  updateCurrentLink();
}

if (siteHeader) {
  updateHeader();
  window.addEventListener("scroll", updateHeader, { passive: true });
  window.addEventListener("resize", updateHeader);
}

// Load only the selected air–ground, tower or drink scene. A click bypasses the near-viewport trigger.
function startResearch(init) {
  const shell=document.querySelector('[data-research-studio]');
  if(!shell||!window.IntersectionObserver||!window.ResizeObserver)return;
  const buttons=[...shell.querySelectorAll('[data-lab-tab]')];
  const panels=buttons.map(b=>document.getElementById(b.getAttribute('aria-controls')));
  const started=new Set();
  let selected=0,lib;
  const indexForHash=()=>buttons.findIndex(b=>location.hash==='#'+b.dataset.anchor);
  function load(){
    if(!lib)lib=init().catch(err=>{
      lib=null;
      const error=shell.querySelector('[data-load-fault]');error.hidden=false;
      console.warn('Experiment loader unavailable',err.message);
      return null
    });
    lib.then(factory=>{
      if(!factory||started.has(selected))return;
      const panel=panels[selected];
      if(panel.clientWidth===0)return;
      started.add(selected);
      try{
        if(selected===0)factory.startPlannerDemo(panel);
        else factory.startExperiment(panel,panel.dataset.experiment);
      }catch(e){panel.classList.remove('is-loading');shell.querySelector('[data-load-fault]').hidden=false;console.warn(e)}
    })
  }
  function choose(i,interact=false){
    selected=i;
    panels.forEach((panel,j)=>{
      panel.hidden=i!==j;
      buttons[j].tabIndex=i===j?0:-1;
      buttons[j].setAttribute('aria-selected',String(i===j));
    });
    panels[i].dispatchEvent(new Event('experiment-show'));
    if(interact){
      try{history.replaceState(null,'','#'+buttons[i].dataset.anchor)}catch{}
      load();
      const space=shell.getBoundingClientRect();
      if(space.top>Math.max(140,innerHeight*.22)||space.top<68)
        shell.scrollIntoView({block:'start',behavior:'instant'})
    }
  }
  shell.hidden=false;
  choose(Math.max(0,indexForHash()));
  const nearby=new IntersectionObserver(entries=>{
    if(entries.some(e=>e.isIntersecting)){nearby.disconnect();load()}
  },{rootMargin:'135px 0px'});
  nearby.observe(shell);
  buttons.forEach((btn,i)=>{
    btn.addEventListener('click',()=>choose(i,true));
    btn.addEventListener('keydown',e=>{
      const n=buttons.length;
      const k={ArrowLeft:(i+n-1)%n,ArrowRight:(i+1)%n,Home:0,End:n-1}[e.key];
      if(k==null)return;
      e.preventDefault();choose(k,true);buttons[k].focus({preventScroll:true})
    });
  });
  shell.querySelector('[data-load-fault] button').addEventListener('click',()=>{
    shell.querySelector('[data-load-fault]').hidden=true;started.delete(selected);load()
  });
  function go(){
    const i=indexForHash();if(i<0)return;
    choose(i);load();shell.scrollIntoView({block:'start',behavior:'instant'})
  }
  window.addEventListener('hashchange',go);
  if(indexForHash()>=0)requestAnimationFrame(go)
}
startResearch(()=>new Promise((resolve,reject)=>{
  const demo=document.createElement('script');
  demo.src='planner-demo.js';
  demo.onload=()=>resolve(demo);
  demo.onerror=()=>{demo.remove();reject(new Error('Unable to load the experiments'))};
  document.head.append(demo);
}));
const yearTarget = document.querySelector("[data-current-year]");
if (yearTarget) {
  yearTarget.textContent = String(new Date().getFullYear());
}

const searchInput = document.querySelector("#publication-search");
const yearSelect = document.querySelector("[data-year-filter]");
const filterButtons = Array.from(document.querySelectorAll("[data-filter]"));
const publicationCards = Array.from(document.querySelectorAll(".publication-card"));
const publicationGroups = Array.from(document.querySelectorAll("[data-publication-group]"));
const emptyMessage = document.querySelector("[data-publication-empty]");
const clearFiltersButton = document.querySelector("[data-clear-filters]");
let activeFilter = "all";

function normalize(value) {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}

function cardHasType(card, type) {
  return type === "all" || card.dataset.type.split(" ").includes(type);
}

function cardMatchesFilter(card) {
  return cardHasType(card, activeFilter);
}

function setActiveFilter(type) {
  activeFilter = type;
  filterButtons.forEach((button) => {
    const isActive = button.dataset.filter === type;
    button.classList.toggle("is-active", isActive);
    button.setAttribute("aria-pressed", String(isActive));
  });
  updatePublications();
}

function cardMatchesSearch(card, query) {
  if (!query) {
    return true;
  }
  const searchable = normalize(
    [
      card.textContent,
      card.dataset.year,
      card.dataset.type,
      card.dataset.keywords
    ].join(" ")
  );
  return searchable.includes(query);
}

function cardMatchesYear(card) {
  if (!yearSelect || yearSelect.value === "all") {
    return true;
  }
  return card.dataset.year === yearSelect.value;
}

function populateYearFilter() {
  if (!yearSelect) {
    return;
  }

  const years = Array.from(new Set(publicationCards.map((card) => card.dataset.year).filter(Boolean)))
    .sort((a, b) => Number(b) - Number(a));

  years.forEach((year) => {
    const option = document.createElement("option");
    option.value = year;
    option.textContent = year;
    yearSelect.append(option);
  });
}

// On a phone the list opens with the first papers and a button for the rest. Anything that looks
// for a paper opens the whole list.
const FIRST_PAPERS = 8;
const publicationList = document.querySelector("[data-publications]");
const moreButton = document.querySelector("[data-publication-more]");

function foldPublications() {
  publicationCards.forEach((card, index) => card.classList.toggle("is-extra", index >= FIRST_PAPERS));
  publicationGroups.forEach((group) => group.classList.toggle("is-extra", !group.querySelector(".publication-card:not(.is-extra)")));
  publicationList?.classList.toggle("is-folded", publicationCards.length > FIRST_PAPERS + 2);
}

function unfoldPublications() {
  publicationList?.classList.remove("is-folded");
}

moreButton?.addEventListener("click", () => {
  unfoldPublications();
  publicationCards[FIRST_PAPERS]?.querySelector("h4 a")?.focus({ preventScroll: true });
});

function updatePublications() {
  const query = normalize(searchInput ? searchInput.value : "");
  let shown = 0;

  publicationCards.forEach((card) => {
    const visible = cardMatchesFilter(card) && cardMatchesYear(card) && cardMatchesSearch(card, query);
    card.classList.toggle("is-hidden", !visible);
    if (visible) {
      shown += 1;
    }
  });

  publicationGroups.forEach((group) => {
    const hasVisibleCard = Array.from(group.querySelectorAll(".publication-card"))
      .some((card) => !card.classList.contains("is-hidden"));
    group.classList.toggle("is-hidden", !hasVisibleCard);
  });

  if (emptyMessage) {
    emptyMessage.hidden = shown > 0;
  }
}

filterButtons.forEach((button) => {
  button.addEventListener("click", () => {
    unfoldPublications();
    setActiveFilter(button.dataset.filter);
  });
});

function clearFilters() {
  if (searchInput) {
    searchInput.value = "";
  }
  if (yearSelect) {
    yearSelect.value = "all";
  }
  setActiveFilter("all");
}

if (clearFiltersButton) {
  clearFiltersButton.addEventListener("click", clearFilters);
}

// A link to a paper must work even when the current filters or the short list hide it.
function revealTargetPaper() {
  const target = publicationCards.find((card) => `#${card.id}` === window.location.hash);
  if (!target) {
    return;
  }
  if (target.classList.contains("is-hidden")) {
    clearFilters();
  }
  unfoldPublications();
  target.scrollIntoView();
}

window.addEventListener("hashchange", revealTargetPaper);

if (searchInput) {
  searchInput.addEventListener("input", () => {
    unfoldPublications();
    updatePublications();
  });
}

if (yearSelect) {
  yearSelect.addEventListener("change", () => {
    unfoldPublications();
    updatePublications();
  });
}

populateYearFilter();
foldPublications();
if (publicationCards.some((card) => `#${card.id}` === window.location.hash)) {
  unfoldPublications();
}
updatePublications();

// Keep the five actual articles. Empty snap points extend the native scroll range in
// both directions, so trackpad momentum and touch scrolling stay with the browser.
function startPaperReel(section) {
  const viewport = section.querySelector(".reel-window");
  const track = section.querySelector(".reel-track");
  const papers = [...track.children];
  const count = papers.length;
  if (count < 5 || !window.ResizeObserver) return;
  const stops = document.createElement("div");
  stops.className = "reel-stops";
  stops.setAttribute("aria-hidden", "true");
  const center = count * 4;
  for (let i = 0; i < center * 2 + count; i++) stops.append(document.createElement("i"));
  track.append(stops);
  section.classList.add("has-reel");

  const modulo = (n) => ((n % count) + count) % count;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const status = section.querySelector("[data-reel-status]");
  let step = 0;
  let columns = 0;
  let first = -1;
  let target = null;
  let drag = null;
  let settleTimer;

  function place(index) {
    if (first === index) return;
    first = index;
    const left = index - Math.floor((count - columns) / 2);
    papers.forEach((paper, i) => {
      // The only card that changes position during a swipe is outside the viewport.
      const slot = left + modulo(i - left);
      paper.style.setProperty("--slot", slot);
      paper.classList.toggle("is-edge", slot < index || slot >= index + columns);
    });
  }

  function settle() {
    if (drag || !step) return;
    const index = Math.round(viewport.scrollLeft / step);
    // Move back to the middle only after momentum and any snap animation have ended.
    if (Math.abs(index * step - viewport.scrollLeft) > 1.5) return;
    target = null;
    const home = center + modulo(index);
    place(home);
    if (index !== home) viewport.scrollLeft = home * step;
    status.textContent = Array.from({ length: columns }, (_, offset) =>
      papers[modulo(home + offset)].querySelector(".film-venue").textContent
    ).join(", ");
  }

  function measure() {
    const a = stops.children[0].getBoundingClientRect();
    const b = stops.children[1].getBoundingClientRect();
    if (b.left <= a.left) return;
    const index = first < 0 ? center : center + modulo(first);
    columns = Number(getComputedStyle(section).getPropertyValue("--columns"));
    step = b.left - a.left;
    first = -1;
    place(index);
    viewport.scrollLeft = index * step;
    settle();
  }
  measure();
  new ResizeObserver(measure).observe(track);
  viewport.addEventListener("scroll", () => {
    if (!step) return;
    let index = Math.round(viewport.scrollLeft / step);
    // Leave room in either direction even during an unusually long continuous scroll.
    if (!drag && (index < count || index >= center * 2)) {
      const home = center + modulo(index);
      viewport.scrollLeft += (home - index) * step;
      index = home;
      target = null;
    }
    place(index);
    clearTimeout(settleTimer);
    settleTimer = setTimeout(settle, 180);
  }, { passive: true });
  viewport.addEventListener("scrollend", settle);
  viewport.addEventListener("wheel", () => { target = null; }, { passive: true });

  function go(index) {
    if (!step) return;
    if (index <= 1 || index >= stops.children.length - columns - 1) index = center + modulo(index);
    target = index;
    viewport.scrollTo({ left: index * step, behavior: reduced.matches ? "instant" : "smooth" });
  }
  function advance(n) {
    go((target ?? first) + n);
  }
  section.querySelectorAll("[data-step]").forEach((button) => {
    button.addEventListener("click", () => advance(Number(button.dataset.step)));
  });
  section.addEventListener("keydown", (event) => {
    if (event.altKey || event.metaKey || event.ctrlKey) return;
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    if (event.target.closest(".film")) viewport.focus({ preventScroll: true });
    if (event.key === "Home") go(first - modulo(first));
    else if (event.key === "End") go(first + count - 1 - modulo(first));
    else advance(event.key === "ArrowLeft" ? -1 : 1);
  });
  viewport.addEventListener("focusin", (event) => {
    const paper = event.target.closest(".film");
    if (!paper || !paper.matches(":focus-within") || !event.target.matches(":focus-visible")) return;
    const slot = Number(paper.style.getPropertyValue("--slot"));
    if (slot < first || slot >= first + columns) go(slot);
  });

  // Mouse dragging supplements native trackpad, touch and keyboard scrolling.
  let cancelClick = false;
  viewport.addEventListener("dragstart", (event) => event.preventDefault());
  viewport.addEventListener("pointerdown", (event) => {
    cancelClick = false;
    target = null;
    if (event.pointerType !== "mouse" || event.button !== 0) return;
    drag = { id: event.pointerId, x: event.clientX, start: viewport.scrollLeft };
  });
  viewport.addEventListener("pointermove", (event) => {
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    if (!cancelClick) {
      if (Math.abs(dx) < 5 || !(event.buttons & 1)) return;
      cancelClick = true;
      viewport.setPointerCapture(drag.id);
      viewport.classList.add("is-dragging");
    }
    viewport.scrollLeft = drag.start - dx;
  });
  function finishDrag(event) {
    if (!drag || event.pointerId !== drag.id) return;
    const start = drag.start;
    drag = null;
    if (!cancelClick) return;
    const distance = (viewport.scrollLeft - start) / step;
    const shift = Math.round(distance) || (Math.abs(distance) > .16 ? Math.sign(distance) : 0);
    viewport.classList.remove("is-dragging");
    go(Math.round(start / step) + shift);
  }
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    viewport.addEventListener(type, finishDrag);
  }
  viewport.addEventListener("click", (event) => {
    if (cancelClick && event.detail) {
      event.preventDefault();
      event.stopPropagation();
      cancelClick = false;
    }
  }, true);
}

// A normal link works without JavaScript. Only a play click loads an external player.
function startPaperPlayer(player) {
  const frame = player.querySelector("[data-player-frame]");
  const list = player.querySelector("[data-player-list]");
  const link = player.querySelector("[data-player-link]");
  const title = player.querySelector("#player-title");
  function videoSource(href) {
    const url = new URL(href);
    const bv = url.hostname === "www.bilibili.com" && url.pathname.match(/^\/video\/(BV\w+)\/?$/);
    if (bv) return "https://player.bilibili.com/player.html?bvid=" + bv[1] + "&page=1&danmaku=0&autoplay=1";
    const id = url.hostname === "www.youtube.com" && url.searchParams.get("v");
    if (id && /^[\w-]{11}$/.test(id)) return "https://www.youtube-nocookie.com/embed/" + id + "?autoplay=1&rel=0&playsinline=1";
    return "";
  }
  function play(clip, button) {
    const film = document.createElement("iframe");
    film.title = title.textContent + " — " + clip.label;
    film.allow = "autoplay; encrypted-media; fullscreen; picture-in-picture";
    film.referrerPolicy = "strict-origin-when-cross-origin";
    film.src = videoSource(clip.url);
    frame.replaceChildren(film);
    link.href = clip.url;
    link.textContent = "Open on " + clip.label.split(" · ")[0] + " ↗";
    for (const item of list.children) item.setAttribute("aria-pressed", String(item === button));
  }
  document.querySelectorAll("[data-clips]").forEach((trigger) => {
    const clips = JSON.parse(trigger.dataset.clips);
    trigger.addEventListener("click", (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !videoSource(trigger.href)) return;
      event.preventDefault();
      const slide = trigger.closest(".film");
      title.textContent = slide.querySelector(".film-venue").textContent + "  /  " + slide.dataset.topic;
      list.replaceChildren();
      for (const clip of clips) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = clip.label;
        button.addEventListener("click", () => play(clip, button));
        list.append(button);
      }
      list.hidden = clips.length === 1;
      player.showModal();
      play(clips[0], list.firstChild);
    });
  });
  player.querySelector("[data-player-close]").addEventListener("click", () => player.close());
  player.addEventListener("click", (event) => event.target === player && player.close());
  player.addEventListener("close", () => frame.replaceChildren());
}

const selectedPapers = document.querySelector("#selected");
if (selectedPapers) startPaperReel(selectedPapers);
const paperPlayer = document.querySelector("[data-player]");
if (paperPlayer?.showModal) startPaperPlayer(paperPlayer);

// Paper counts and the visit log are for the site owner. They appear only in a browser that has once
// opened the page with #owner=<key>. This file holds the key's SHA-256 digest, not the key. The counter
// checks the key again before it sends the log. scripts/new-owner-key.mjs makes a new key.
const OWNER_DIGEST = "655c70f405b258bc879b23182a453bbed261980b51b4552418e0e2b29a50eafe";
const OWNER_STORAGE = "zzl-homepage-owner";
const OWN_VISITS = "zzl-homepage-own-visits"; // stays set after "Hide", so the owner is never counted
let ownerKey = "";

async function sha256(text) {
  const bytes = await window.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function showOwnerCounts() {
  const tools = document.querySelector("[data-publication-tools]");
  if (!tools || tools.querySelector(".owner-note")) {
    return;
  }

  const addCount = (element, cards) => {
    const total = document.createElement("small");
    total.textContent = ` ${cards.length}`;
    element.append(total);
    return total;
  };
  const added = filterButtons.map((button) => {
    return addCount(button, publicationCards.filter((card) => cardHasType(card, button.dataset.filter)));
  });
  const yearOptions = Array.from(yearSelect.options).slice(1);
  yearOptions.forEach((option) => {
    option.textContent = `${option.value} (${publicationCards.filter((card) => card.dataset.year === option.value).length})`;
  });

  const note = document.createElement("p");
  const hide = document.createElement("button");
  note.className = "owner-note";
  note.append("Only you can see these counts and the ",
    Object.assign(document.createElement("a"), { href: "#visit-log", textContent: "visit log" }),
    ". Your own visits are not counted. ");
  hide.type = "button";
  hide.textContent = "Hide on this device";
  hide.addEventListener("click", () => {
    window.localStorage.removeItem(OWNER_STORAGE);
    added.forEach((total) => total.remove());
    yearOptions.forEach((option) => {
      option.textContent = option.value;
    });
    note.remove();
    ownerKey = "";
    document.querySelector("[data-visit-log]").hidden = true;
  });
  note.append(hide);
  tools.querySelector(".filter-group").after(note);
}

async function checkOwner() {
  const linkKey = new URLSearchParams(window.location.hash.slice(1)).get("owner");
  if (linkKey !== null) {
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
  }
  try {
    const key = linkKey ?? window.localStorage.getItem(OWNER_STORAGE);
    if (key && (await sha256(key)) === OWNER_DIGEST) {
      window.localStorage.setItem(OWNER_STORAGE, key);
      window.localStorage.setItem(OWN_VISITS, "1");
      ownerKey = key;
      showOwnerCounts();
      showVisitLog();
      if (linkKey !== null) {
        document.querySelector("#publications").scrollIntoView();
      }
    }
  } catch {
    // Without storage or Web Crypto the page simply stays in its public form.
  }
}

const ownerReady = checkOwner();
window.addEventListener("hashchange", checkOwner);

function fallbackCopy(text) {
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.left = "-9999px";
  document.body.append(textarea);
  textarea.select();
  document.execCommand("copy");
  textarea.remove();
}

function copyToClipboard(text) {
  if (navigator.clipboard && window.isSecureContext) {
    return navigator.clipboard.writeText(text);
  }
  fallbackCopy(text);
  return Promise.resolve();
}

document.querySelectorAll("[data-bibtex]").forEach((button) => {
  button.addEventListener("click", async () => {
    const originalLabel = button.dataset.originalLabel || button.textContent;
    button.dataset.originalLabel = originalLabel;

    try {
      await copyToClipboard(button.dataset.bibtex || "");
      button.textContent = "Copied";
    } catch {
      button.textContent = "Copy failed";
    }

    window.setTimeout(() => {
      button.textContent = originalLabel;
    }, 1600);
  });
});

// Two aggregate estimates, deduplicated in this browser without assigning it an ID.
const HOME = "https://ustczzl.github.io/";
const COUNTERS = ["https://ustczzl-visits.pages.dev", "https://homepage-visits.ustczzl.workers.dev"];
const TOTAL_MARK = "zzl-homepage-vercount-until"; // Reuse the existing expiry for returning readers.
const TODAY_MARK = "zzl-homepage-counted-day";

async function readCount(endpoint, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(endpoint, {
      credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer",
      signal: controller.signal, ...options
    });
    if (!response.ok) throw new Error("Counter unavailable");
    const data = await response.json();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data?.day) ||
        ![data.today, data.total].every(n => Number.isSafeInteger(n) && n >= 0)) {
      throw new Error("Invalid counts");
    }
    return { endpoint, ...data };
  } finally {
    clearTimeout(timeout);
  }
}

let refreshDay;
function showVisitors({ day, total, today }) {
  document.querySelector("[data-site-visitors]").textContent = total.toLocaleString("en-US");
  const daily = document.querySelector("[data-today-visitors]");
  daily.textContent = today.toLocaleString("en-US");
  const midnight = Date.parse(`${day}T00:00:00+08:00`) + 86400000;
  clearTimeout(refreshDay);
  refreshDay = setTimeout(() => {
    daily.textContent = "—";
    updateVisitors(false).catch(() => {});
  }, Math.max(60000, Math.min(86400000, midnight - Date.now() + 1000)));
}

async function updateVisitors(record) {
  // Race reads only. A failed write might have succeeded, so do not replay it.
  const current = await Promise.any(COUNTERS.map(address => readCount(`${address}/counts`)));
  showVisitors(current);
  if (!record || navigator.webdriver) return;
  const { day, endpoint } = current;
  try {
    if (localStorage.getItem(OWN_VISITS) || localStorage.getItem(TODAY_MARK) === day) return;
    const now = Date.now();
    const first = !(Number(localStorage.getItem(TOTAL_MARK)) > now);
    const reply = await readCount(endpoint, {
      method: "POST", headers: { "Content-Type": "text/plain" },
      body: JSON.stringify({ day, first }), keepalive: true
    });
    if (reply.day !== day) return;
    showVisitors(reply);
    localStorage.setItem(TODAY_MARK, day);
    if (first) localStorage.setItem(TOTAL_MARK, String(now + 365 * 86400000));
  } catch {
    // Blocked storage or a failed increment leaves the read-only counts intact.
  }
}

async function startVisitorCounts() {
  if (location.origin !== new URL(HOME).origin || !document.querySelector("#visitors")) return;
  if (navigator.locks?.request) {
    await navigator.locks.request(TODAY_MARK, () => updateVisitors(true));
  } else {
    await updateVisitors(true);
  }
}

ownerReady.then(startVisitorCounts).catch(() => {});

function incrementLocalVisits() {
  const key = "zzl-homepage-local-visits";
  try {
    const previous = Number(window.localStorage.getItem(key));
    const visits = Number.isSafeInteger(previous) && previous >= 0 ? previous + 1 : 1;
    window.localStorage.setItem(key, String(visits));
    document.querySelector("[data-local-visits]").textContent = visits.toLocaleString("en-US");
  } catch {
    // Without storage the count stays a dash.
  }
}

// Public university landmark for the route and distance, not a lab address.
const LAB_LOCATION = [31.839071, 117.264209];

// The same two hosts also count visits by city, never by IP, and return every place for the map.
const VISIT_MARK = "zzl-homepage-visit-counted-until";

// Country names as visitors in China expect them.
function countryName(code = "", name = "") {
  const named = { TW: "Taiwan, China", HK: "Hong Kong, China", MO: "Macao, China" }[code.toUpperCase()];
  if (named) return named;
  try {
    return name || (code ? new Intl.DisplayNames(["en"], { type: "region" }).of(code.toUpperCase()) : "");
  } catch {
    return name;
  }
}

// Crawlers load pages too. A reader moves, scrolls, taps or types, or at least keeps the page in
// view for a quarter of a minute.
const readerIsHere = new Promise((resolve) => {
  const signs = ["pointermove", "pointerdown", "wheel", "touchstart", "keydown"];
  let seconds = 0;
  const timer = window.setInterval(() => {
    seconds += document.visibilityState === "visible" ? 1 : 0;
    if (seconds >= 15) {
      found();
    }
  }, 1000);
  function found(event) {
    if (event && !event.isTrusted) {
      return;
    }
    window.clearInterval(timer);
    signs.forEach((sign) => window.removeEventListener(sign, found, true));
    resolve();
  }
  signs.forEach((sign) => window.addEventListener(sign, found, { capture: true, passive: true }));
});

function fastestCounter() {
  return Promise.any(COUNTERS.map(async (address) => {
    const answer = await fetch(`${address}/ping`, { cache: "no-store", credentials: "omit", signal: AbortSignal.timeout(12000) });
    if (!answer.ok) {
      throw new Error(`HTTP ${answer.status}`);
    }
    return address;
  }));
}

// One request per page load. A browser counts at most once every six hours, and the owner's
// browsers never count.
async function contactCounter() {
  await ownerReady;
  if (!COUNTERS.length || navigator.webdriver) {
    return null;
  }
  await readerIsHere;
  let count = false;
  try {
    count = window.location.origin === "https://ustczzl.github.io" &&
      !window.localStorage.getItem(OWN_VISITS) &&
      !(Number(window.localStorage.getItem(VISIT_MARK)) > Date.now());
  } catch {
    // Without storage the visit is not counted, but the map still loads.
  }
  const reply = await fetchJson(`${await fastestCounter()}/visit`, {
    method: "POST",
    credentials: "omit",
    keepalive: true, // the visit still counts if the reader leaves before the reply
    headers: { "Content-Type": "text/plain" },
    body: JSON.stringify({ count, tz: ownTimeZone() })
  }, 15000);
  if (count) {
    window.localStorage.setItem(VISIT_MARK, String(Date.now() + 6 * 3600 * 1000));
  }
  return reply;
}

const ownTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "";

const counterReply = contactCounter().catch(() => null);

// The copy of past visits that the daily sync writes into the page. It is there from the start,
// and it is all there is when the counter cannot be reached.
function savedPlaces() {
  try {
    return JSON.parse(document.querySelector("[data-visitor-saved]").textContent);
  } catch {
    return { places: [] };
  }
}

// What a time zone says about the reader's country, for when the counter cannot be reached.
function countryFromClock() {
  return {
    "Asia/Shanghai": "CN", "Asia/Urumqi": "CN", "Asia/Hong_Kong": "HK", "Asia/Macau": "MO", "Asia/Taipei": "TW",
    "Asia/Singapore": "SG", "Asia/Tokyo": "JP", "Asia/Seoul": "KR", "Europe/London": "GB", "Europe/Berlin": "DE",
    "Europe/Paris": "FR", "America/New_York": "US", "America/Chicago": "US", "America/Los_Angeles": "US"
  }[ownTimeZone()] || "";
}

async function fetchJson(url, options = {}, wait = 6500) {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), wait);

  try {
    const response = await fetch(url, {
      ...options,
      cache: "no-store",
      signal: controller.signal
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    return await response.json();
  } finally {
    window.clearTimeout(timeout);
  }
}

// "You are reading this in Singapore. Our lab is in Hefei."
function describeVisitor(country, fromClock) {
  const span = (className, text) => Object.assign(document.createElement("span"), { className, textContent: text });
  document.querySelector("[data-visitor-lead]")
    .replaceChildren("You are reading this in ", span("is-you", country), ". Our lab is in ", span("is-lab", "Hefei"), ".");
  document.querySelector("[data-visitor-status]").textContent =
    `Country estimated from your ${fromClock ? "browser’s time zone" : "IP address"}.`;
}

// Taiwan, Hong Kong and Macao count under China in the list by country.
const countryOf = (code = "") => (["TW", "HK", "MO"].includes(code.toUpperCase()) ? "CN" : code.toUpperCase());

// The visitor section sits above the contact details. When its text grows, a reader who is
// already looking at the contact details keeps them where they were.
function changeAboveContact(change) {
  const contact = document.querySelector("#contact");
  const before = contact.getBoundingClientRect().top;
  change();
  const moved = contact.getBoundingClientRect().top - before;
  if (moved && before < window.innerHeight * 0.65) {
    window.scrollBy({ top: moved, behavior: "instant" });
  }
}

function describePlaces({ places = [], totals } = {}, map) {
  const target = document.querySelector("[data-visitor-places]");
  const tables = document.querySelector("[data-visitor-tables]");
  if (!target || !tables) return;
  target.hidden = tables.hidden = places.length === 0;
  if (target.hidden) return;

  const visits = totals?.visits || places.reduce((sum, place) => sum + place.visits, 0);
  const countries = new Map();
  places.forEach((place) => {
    const code = countryOf(place.country);
    countries.set(code, (countries.get(code) || 0) + place.visits);
  });
  const some = (number, one, many) => `${number.toLocaleString("en-US")} ${number === 1 ? one : many}`;
  target.textContent = some(visits, "mapped visit", "mapped visits");
  if (!totals?.places || totals.places === places.length) {
    target.textContent += ` across ${some(countries.size, "country", "countries")}`;
  }

  const entry = (name, figure) => {
    const item = document.createElement("span");
    item.append(name, Object.assign(document.createElement("small"), { textContent: figure }));
    return item;
  };
  const byCountry = [...countries]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([code, total]) => {
      const name = countryName(code) || "Unknown";
      const text = entry(name, total.toLocaleString("en-US"));
      if (!map) return text;
      const button = document.createElement("button");
      button.type = "button";
      button.title = `Zoom to ${name}`;
      button.setAttribute("aria-label", `${button.title}, ${some(total, "visit", "visits")}`);
      button.append(text);
      button.addEventListener("click", () => map.focusCountry(code));
      return button;
    });
  document.querySelector("[data-visitor-countries]")?.replaceChildren(...byCountry);
}

async function updateVisitorPanel() {
  const container = document.querySelector("[data-visitor-map]");
  const drawing = import("./visitor-map.js")
    .then(({ createVisitorMap }) => createVisitorMap(container, LAB_LOCATION))
    .catch(() => {
      container.hidden = true;
      return null;
    });

  // Draw the saved heat map immediately, independently of the reader's location lookup.
  drawing.then((map) => {
    const update = (data) => {
      if (!Array.isArray(data?.places)) return;
      map?.showPlaces(data.places.map((p) => ({ ...p, code: countryOf(p.country), label: countryName(p.country) })));
      changeAboveContact(() => describePlaces(data, map));
    };
    update(savedPlaces());
    counterReply.then(update);
  });

  // The counter answers with the reader's country too. Until it does, the clock has to do.
  const reply = await Promise.race([counterReply, new Promise((resolve) => setTimeout(resolve, 2500))]);
  if (!reply?.you && countryFromClock()) {
    changeAboveContact(() => describeVisitor(countryName(countryFromClock()), true));
  }
  const you = (await counterReply)?.you;
  if (!you) return;
  const country = countryName(you.country);
  changeAboveContact(() => describeVisitor(country, you.clock));
  (await drawing)?.showVisitor([you.lat, you.lon], country);
}

// The map is large, so it waits until the section is close.
function startVisitorPanelWhenNear() {
  const section = document.querySelector("#visitors");
  incrementLocalVisits();
  if (!section) {
    return;
  }
  if (!("IntersectionObserver" in window)) {
    updateVisitorPanel();
    return;
  }
  const observer = new IntersectionObserver((entries) => {
    if (entries.some((entry) => entry.isIntersecting)) {
      observer.disconnect();
      updateVisitorPanel();
    }
  }, { rootMargin: "600px 0px" });
  observer.observe(section);
}

// The owner's log of single visits: when, from which address, where that is and whose network.
async function showVisitLog() {
  const section = document.querySelector("[data-visit-log]");
  const key = ownerKey;
  const note = section.querySelector("[data-log-note]");
  const element = (tag, text, className = "") => Object.assign(document.createElement(tag), { textContent: text, className });
  section.hidden = false;
  note.textContent = "Loading…";
  let data;
  try {
    data = await fetchJson(`${await fastestCounter()}/log`, { credentials: "omit", headers: { Authorization: `Bearer ${key}` } }, 15000);
  } catch {
    note.textContent = "The visit log could not be loaded. Reload the page to try again.";
    return;
  }
  if (ownerKey !== key) return;

  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Shanghai", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit"
  });
  const place = (parts) => parts.filter((part, k) => part && parts.indexOf(part) === k).join(", ") || "Unknown";
  const rows = data.visits.map((visit) => {
    const row = document.createElement("tr");
    const where = element("td", place([visit.city, visit.region, countryName(visit.country)]));
    if (visit.clock) where.append(element("small", `Possible VPN. Browser clock: ${countryName(visit.clock)}`));
    row.append(element("td", time.format(new Date(visit.at))), element("td", visit.ip, "log-ip"), where, element("td", visit.network || "Unknown"));
    return row;
  });
  section.querySelector("tbody").replaceChildren(...rows);
  section.querySelector("[data-log-table]").hidden = !rows.length;
  note.textContent = rows.length
    ? `Beijing time, newest first. Entries are deleted after ${data.days} days.`
    : `No visits logged yet. Entries are deleted after ${data.days} days.`;
  section.querySelector("[data-log-cities]").replaceChildren(...data.cities.map((entry) => {
    const item = element("span", entry.city ? place([entry.city, countryName(entry.country)]) : `${countryName(entry.country)}, city unknown`);
    item.append(element("small", entry.visits.toLocaleString("en-US")));
    return item;
  }));
}

// Past visits are written at once, so the page has its full height before anyone scrolls down.
changeAboveContact(() => describePlaces(savedPlaces()));

startVisitorPanelWhenNear();

// A link from another page lands at once. Only moves within the page are animated.
window.addEventListener("load", () => {
  window.setTimeout(() => document.documentElement.classList.add("is-loaded"), 100);
});
