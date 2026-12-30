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

// The page can grow while it scrolls to a section, as resources are loaded.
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

// Paper counts are for the site owner. They appear only in a browser that has once opened the
// page with #owner=<key>. This file holds the key's SHA-256 digest, not the key.
const OWNER_DIGEST = "b3621758013e946e2ed223eb2e45993c8c7d6dbc49a39e18d2c46ea634abc9db";
const OWNER_STORAGE = "zzl-homepage-owner";
const OWN_VISITS = "zzl-homepage-own-visits"; // stays set after "Hide", so the owner is never counted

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
  note.textContent = "Only you can see these publication counts. ";
  hide.type = "button";
  hide.textContent = "Hide on this device";
  hide.addEventListener("click", () => {
    window.localStorage.removeItem(OWNER_STORAGE);
    added.forEach((total) => total.remove());
    yearOptions.forEach((option) => {
      option.textContent = option.value;
    });
    note.remove();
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
      showOwnerCounts();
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

// Only the public homepage records visits. No browser or network identifier is sent.
const HOME = "https://ustczzl.github.io/";
const COUNTERS = ["https://ustczzl-visits.pages.dev", "https://homepage-visits.ustczzl.workers.dev"];
const TOTAL_MARK = "zzl-homepage-vercount-until";
const TODAY_MARK = "zzl-homepage-counted-day";

function displayVisitors(selector, value) {
  const output = document.querySelector(selector);
  if (output) output.textContent = Number.isSafeInteger(value) && value >= 0
    ? value.toLocaleString("en-US") : "—";
}

async function readCount(url, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);
  try {
    const response = await fetch(url, {
      credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer",
      signal: controller.signal, ...options
    });
    if (!response.ok) throw new Error("Counter unavailable");
    return await response.json();
  } finally {
    clearTimeout(timeout);
  }
}

function mayCount() {
  try {
    return !navigator.webdriver && !localStorage.getItem(OWN_VISITS);
  } catch {
    return false;
  }
}

// Keep the existing Vercount total and the site's existing one-year browser marker.
async function totalVisitors() {
  if (navigator.webdriver) return;
  const now = Date.now();
  const isNewUv = mayCount() && !(Number(localStorage.getItem(TOTAL_MARK)) > now);
  const result = await readCount("https://events.vercount.one/api/v2/log", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url: HOME, isNewUv })
  });
  const total = Number((result?.data ?? result)?.site_uv ?? NaN);
  if (result?.status === "error" || !Number.isSafeInteger(total) || total < 0) return;
  displayVisitors("[data-site-visitors]", total);
  if (isNewUv) localStorage.setItem(TOTAL_MARK, String(now + 365 * 86400000));
}

let refreshDay;
async function visitorsToday(record) {
  // Both read endpoints share a single counter. Send at most one increment.
  const { endpoint, day, today } = await Promise.any(COUNTERS.map(async address => {
    const endpoint = `${address}/today`;
    const result = await readCount(endpoint);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(result?.day) ||
        !Number.isSafeInteger(result.today) || result.today < 0) throw new Error("Invalid count");
    return { endpoint, day: result.day, today: result.today };
  }));
  displayVisitors("[data-today-visitors]", today);
  const midnight = Date.parse(`${day}T00:00:00+08:00`) + 86400000;
  clearTimeout(refreshDay);
  refreshDay = setTimeout(() => {
    displayVisitors("[data-today-visitors]", null);
    visitorsToday(false).catch(() => {});
  }, Math.max(60000, Math.min(86400000, midnight - Date.now() + 1000)));
  if (!record || !mayCount() || localStorage.getItem(TODAY_MARK) === day) return;

  // The only payload is the public reporting date. Do not retry an uncertain write.
  const reply = await readCount(endpoint, {
    method: "POST", headers: { "Content-Type": "text/plain" }, body: day, keepalive: true
  });
  if (!Number.isSafeInteger(reply?.today) || reply.today < 0 || reply.day !== day) return;
  displayVisitors("[data-today-visitors]", reply.today);
  localStorage.setItem(TODAY_MARK, reply.day);
}

function startVisitorCounts() {
  if (location.origin !== new URL(HOME).origin || !document.querySelector("#visitors")) return;
  // Serialize the storage check and the increment across tabs, where supported.
  const once = (name, update) => {
    const run = () => Promise.resolve().then(update);
    const done = navigator.locks?.request ? navigator.locks.request(name, run) : run();
    done.catch(() => {}); // Each unavailable figure stays a dash.
  };
  once(TOTAL_MARK, totalVisitors);
  once(TODAY_MARK, () => visitorsToday(true));
}

ownerReady.then(startVisitorCounts);

// A link from another page lands at once. Only moves within the page are animated.
window.addEventListener("load", () => {
  window.setTimeout(() => document.documentElement.classList.add("is-loaded"), 100);
});
