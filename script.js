const navToggle = document.querySelector(".nav-toggle");
const navLinks = document.querySelector(".nav-links");

if (navToggle && navLinks) {
  navToggle.addEventListener("click", () => {
    const isOpen = navLinks.classList.toggle("is-open");
    navToggle.setAttribute("aria-expanded", String(isOpen));
  });

  navLinks.addEventListener("click", (event) => {
    if (event.target.matches("a")) {
      navLinks.classList.remove("is-open");
      navToggle.setAttribute("aria-expanded", "false");
    }
  });
}

const yearTarget = document.querySelector("[data-current-year]");
if (yearTarget) {
  yearTarget.textContent = String(new Date().getFullYear());
}

const searchInput = document.querySelector("#publication-search");
const yearSelect = document.querySelector("[data-year-filter]");
const filterButtons = Array.from(document.querySelectorAll("[data-filter]"));
const publicationCards = Array.from(document.querySelectorAll(".publication-card"));
const publicationGroups = Array.from(document.querySelectorAll("[data-publication-group]"));
const countTarget = document.querySelector("[data-publication-count]");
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

function labelFilterCounts() {
  filterButtons.forEach((button) => {
    const total = document.createElement("small");
    total.textContent = String(publicationCards.filter((card) => cardHasType(card, button.dataset.filter)).length);
    button.append(" ", total);
  });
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

  if (countTarget) {
    countTarget.textContent = String(shown);
  }
  if (emptyMessage) {
    emptyMessage.hidden = shown > 0;
  }
}

filterButtons.forEach((button) => {
  button.addEventListener("click", () => setActiveFilter(button.dataset.filter));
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

// A link to a paper must work even when the current filters hide it.
function revealTargetPaper() {
  const target = publicationCards.find((card) => `#${card.id}` === window.location.hash);
  if (target && target.classList.contains("is-hidden")) {
    clearFilters();
    target.scrollIntoView();
  }
}

window.addEventListener("hashchange", revealTargetPaper);

if (searchInput) {
  searchInput.addEventListener("input", updatePublications);
}

if (yearSelect) {
  yearSelect.addEventListener("change", updatePublications);
}

populateYearFilter();
labelFilterCounts();
updatePublications();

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

function setText(selector, value) {
  const target = document.querySelector(selector);
  if (target) {
    target.textContent = value;
  }
}

function incrementLocalVisits() {
  const key = "zzl-homepage-local-visits";
  try {
    const previous = Number(window.localStorage.getItem(key));
    const visits = Number.isSafeInteger(previous) && previous >= 0 ? previous + 1 : 1;
    window.localStorage.setItem(key, String(visits));
    setText("[data-local-visits]", visits.toLocaleString("en-US"));
  } catch {
    setText("[data-local-visits]", "Unavailable");
  }
}

// Count the public homepage once per load, independently of the lazy map.
async function loadSiteTotals() {
  const homepage = "https://ustczzl.github.io/";
  if (!document.querySelector("[data-site-views]") || window.location.origin !== new URL(homepage).origin) {
    return;
  }

  setText("[data-site-views]", "Loading");
  setText("[data-site-visitors]", "Loading");
  const marker = "zzl-homepage-vercount-until";
  const now = Date.now();
  let isNewUv = true;
  try {
    isNewUv = !(Number(window.localStorage.getItem(marker)) > now);
  } catch {
    // Storage may be disabled. The page view can still be counted.
  }

  try {
    const result = await fetchJson("https://events.vercount.one/api/v2/log", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "omit",
      referrerPolicy: "origin",
      body: JSON.stringify({ url: homepage, isNewUv })
    });
    const counts = result?.data ?? result;
    const views = Number(counts?.site_pv);
    const visitors = Number(counts?.site_uv ?? NaN);
    if (result?.status === "error" || !Number.isSafeInteger(views) || views < 1 ||
        !Number.isSafeInteger(visitors) || visitors < 0) {
      throw new Error("Invalid visitor totals");
    }
    setText("[data-site-views]", views.toLocaleString("en-US"));
    setText("[data-site-visitors]", visitors.toLocaleString("en-US"));
  } catch {
    setText("[data-site-views]", "Unavailable");
    setText("[data-site-visitors]", "Unavailable");
    return;
  }

  if (isNewUv) {
    try {
      window.localStorage.setItem(marker, String(now + 365 * 86_400_000));
    } catch {
      // A storage restriction must not hide valid site totals.
    }
  }
}

const LEAFLET = {
  css: {
    href: "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css",
    integrity: "sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY="
  },
  js: {
    src: "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js",
    integrity: "sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo="
  }
};

function loadLeaflet() {
  const load = (element) => new Promise((resolve, reject) => {
    element.crossOrigin = "";
    element.addEventListener("load", resolve);
    element.addEventListener("error", () => reject(new Error("Leaflet did not load")));
    document.head.append(element);
  });
  return Promise.all([
    load(Object.assign(document.createElement("link"), { rel: "stylesheet", ...LEAFLET.css })),
    load(Object.assign(document.createElement("script"), LEAFLET.js))
  ]);
}

const LAB_LOCATION = [31.8206, 117.2272];
let visitorMap;
let visitorMarker;

function addCircleMarker(map, point) {
  const marker = L.circleMarker([point.latitude, point.longitude], {
    radius: point.radius,
    color: point.color,
    fillColor: point.color,
    fillOpacity: point.fillOpacity,
    weight: 2,
    opacity: 0.92
  }).addTo(map);

  marker.bindPopup(`<strong>${point.title}</strong><br>${point.description}`);
  return marker;
}

function initializeVisitorMap() {
  const container = document.querySelector("[data-visitor-map]");
  if (!container || !window.L) {
    return null;
  }

  if (visitorMap) {
    return visitorMap;
  }

  visitorMap = L.map(container, {
    center: [26, 35],
    zoom: 2,
    minZoom: 0,
    zoomSnap: 0.25,
    maxZoom: 18,
    worldCopyJump: true,
    scrollWheelZoom: false
  });

  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  }).addTo(visitorMap);

  addCircleMarker(visitorMap, {
    title: "USTC ICR",
    description: "Intelligent Control and Robotics group, Hefei, China",
    latitude: LAB_LOCATION[0],
    longitude: LAB_LOCATION[1],
    color: "#0b5394",
    fillOpacity: 0.85,
    radius: 8
  });

  return visitorMap;
}

function lightCurrentVisitor(visitor) {
  const map = initializeVisitorMap();
  if (!map || !Number.isFinite(Number(visitor.latitude)) || !Number.isFinite(Number(visitor.longitude))) {
    return;
  }

  if (visitorMarker) {
    visitorMarker.remove();
  }

  const label = [visitor.city, visitor.country].filter(Boolean).join(", ") || "Current visitor";
  visitorMarker = L.circleMarker([visitor.latitude, visitor.longitude], {
    radius: 8,
    color: "#a34a20",
    fillColor: "#a34a20",
    fillOpacity: 0.85,
    weight: 2,
    opacity: 0.92
  }).addTo(map);

  visitorMarker.bindPopup(`<strong>Current visitor</strong><br>${label}<br><span>${visitor.provider}</span>`);

  map.fitBounds([LAB_LOCATION, [visitor.latitude, visitor.longitude]], { padding: [36, 36], maxZoom: 4 });
}

function guessVisitorFromTimezone() {
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  const knownZones = {
    "Asia/Shanghai": { city: "Shanghai", country: "China", latitude: 31.2304, longitude: 121.4737 },
    "Asia/Tokyo": { city: "Tokyo", country: "Japan", latitude: 35.6762, longitude: 139.6503 },
    "Asia/Hong_Kong": { city: "Hong Kong", country: "China", latitude: 22.3193, longitude: 114.1694 },
    "Asia/Singapore": { city: "Singapore", country: "Singapore", latitude: 1.3521, longitude: 103.8198 },
    "Europe/London": { city: "London", country: "United Kingdom", latitude: 51.5072, longitude: -0.1276 },
    "Europe/Berlin": { city: "Berlin", country: "Germany", latitude: 52.52, longitude: 13.405 },
    "America/New_York": { city: "New York", country: "United States", latitude: 40.7128, longitude: -74.006 },
    "America/Los_Angeles": { city: "Los Angeles", country: "United States", latitude: 34.0522, longitude: -118.2437 }
  };

  const fallback = knownZones[timezone] || { city: "Hefei", country: "China", latitude: 31.8206, longitude: 117.2272 };
  return {
    ...fallback,
    ip: "",
    provider: timezone ? `browser timezone (${timezone})` : "fallback estimate"
  };
}

async function fetchJson(url, options = {}) {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 6500);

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

async function loadVisitorInfo() {
  const statusTarget = document.querySelector("[data-visitor-status]");

  try {
    const primary = await fetchJson("https://ipwho.is/");
    if (!primary || primary.success === false) {
      throw new Error("Primary IP lookup failed");
    }

    return {
      ip: primary.ip,
      city: primary.city,
      region: primary.region,
      country: primary.country,
      latitude: primary.latitude,
      longitude: primary.longitude,
      provider: "ipwho.is"
    };
  } catch {
    try {
      const fallback = await fetchJson("https://ipapi.co/json/");
      return {
        ip: fallback.ip,
        city: fallback.city,
        region: fallback.region,
        country: fallback.country_name,
        latitude: fallback.latitude,
        longitude: fallback.longitude,
        provider: "ipapi.co"
      };
    } catch {
      if (statusTarget) {
        statusTarget.textContent = "IP lookup is unavailable right now, so your location is estimated from the browser timezone.";
      }
      return guessVisitorFromTimezone();
    }
  }
}

async function updateVisitorPanel() {
  const [visitor] = await Promise.all([
    loadVisitorInfo(),
    loadLeaflet().then(initializeVisitorMap).catch(() => {
      const container = document.querySelector("[data-visitor-map]");
      if (container) {
        container.hidden = true;
      }
    })
  ]);

  const location = [visitor.city, visitor.country].filter(Boolean).join(", ");
  setText("[data-visitor-ip]", visitor.ip || "Unavailable");
  setText("[data-visitor-location]", location || "Unknown");
  lightCurrentVisitor(visitor);
}

// The map and the IP lookup are third-party requests, so they wait until the section is close.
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

loadSiteTotals();
startVisitorPanelWhenNear();
