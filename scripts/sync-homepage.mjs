#!/usr/bin/env node
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(SCRIPT_DIR, "..");
const INDEX_PATH = path.join(ROOT_DIR, "index.html");
const DATA_DIR = path.join(ROOT_DIR, "assets", "data");
const PUBLICATIONS_PATH = path.join(DATA_DIR, "publications.json");
const BIB_PATH = path.join(DATA_DIR, "publications.bib");
const NEWS_PATH = path.join(DATA_DIR, "news.json");
const LINKS_PATH = path.join(DATA_DIR, "publication-links.json");
const PROJECT_CONFIG_PATH = path.join(DATA_DIR, "homepage-config.json");
const PROFILE_PATH = path.join(DATA_DIR, "profile.json");
const SYNC_STATUS_PATH = path.join(DATA_DIR, "sync-status.json");
const FEED_PATH = path.join(ROOT_DIR, "feed.xml");
const SITEMAP_PATH = path.join(ROOT_DIR, "sitemap.xml");
const SCRIPT_PATH = path.join(ROOT_DIR, "script.js");
const VISITOR_PLACES_PATH = path.join(DATA_DIR, "visitor-places.json");

const DBLP_URL = "https://dblp.org/pid/314/6823.xml";
const ORCID_URL = "https://pub.orcid.org/v3.0/0000-0002-4995-4732/works";
const ORCID_EMPLOYMENTS_URL = "https://pub.orcid.org/v3.0/0000-0002-4995-4732/employments";
const ORCID_EDUCATIONS_URL = "https://pub.orcid.org/v3.0/0000-0002-4995-4732/educations";
const OPENALEX_URL = "https://api.openalex.org/works?filter=author.id:A5015310258&sort=publication_date:desc&per-page=100";
const CROSSREF_WORKS_URL = "https://api.crossref.org/works";
const SITE_URL = "https://ustczzl.github.io/";
const OWNER_NAME = "Zhangli Zhou";
const CLIENT_NAME = "homepage-sync/1.0";
// Optional. Crossref and OpenAlex give faster service to clients that name a contact address.
const CONTACT = process.env.SYNC_CONTACT || "";
const NEWS_ON_PAGE = 5;
const args = new Set(process.argv.slice(2));
const initMode = args.has("--init");
const localOnly = args.has("--local-only");

function normalizeSpace(value = "") {
  return value.replace(/\s+/g, " ").trim();
}

function normalizeTitle(value = "") {
  return normalizeSpace(value)
    .replace(/[.。]+$/u, "")
    .toLowerCase();
}

function slugify(value = "") {
  return normalizeTitle(value)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 72) || "publication";
}

function decodeXml(value = "") {
  const named = {
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
    nbsp: " ",
    ndash: "-",
    mdash: "-",
    hellip: "...",
    auml: "a",
    Auml: "A",
    ouml: "o",
    Ouml: "O",
    uuml: "u",
    Uuml: "U",
    szlig: "ss",
    eacute: "e",
    Eacute: "E",
    eeacute: "e",
    agrave: "a",
    ccedil: "c"
  };

  return value.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]+);/g, (match, entity) => {
    if (entity.startsWith("#x")) {
      return String.fromCodePoint(Number.parseInt(entity.slice(2), 16));
    }
    if (entity.startsWith("#")) {
      return String.fromCodePoint(Number.parseInt(entity.slice(1), 10));
    }
    return named[entity] || match;
  });
}

function stripTags(value = "") {
  return value.replace(/<[^>]+>/g, "");
}

function cleanText(value = "") {
  return normalizeSpace(decodeXml(stripTags(value))).replace(/[.。]$/u, "");
}

function cleanAuthorName(value = "") {
  return cleanText(value).replace(/\s+\d{4}$/u, "");
}

function expandVenue(value = "") {
  const venues = {
    "IEEE Robotics Autom. Lett": "IEEE Robotics and Automation Letters",
    "IEEE Trans Autom. Sci. Eng": "IEEE Transactions on Automation Science and Engineering",
    "IEEE Trans. Artif. Intell": "IEEE Transactions on Artificial Intelligence",
    "IEEE Trans. Ind. Electron": "IEEE Transactions on Industrial Electronics",
    ICRA: "IEEE International Conference on Robotics and Automation",
    IROS: "IEEE/RSJ International Conference on Intelligent Robots and Systems",
    ICARM: "IEEE International Conference on Advanced Robotics and Mechatronics",
    ICDL: "IEEE International Conference on Development and Learning"
  };
  return venues[value] || value;
}

function escapeHtml(value = "") {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function escapeAttribute(value = "") {
  return escapeHtml(value).replaceAll("\n", "&#10;");
}

function singaporeDate(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en", {
    day: "2-digit",
    month: "2-digit",
    timeZone: "Asia/Singapore",
    year: "numeric"
  }).formatToParts(date);
  const values = Object.fromEntries(
    parts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value])
  );
  return `${values.year}-${values.month}-${values.day}`;
}

function formatHumanDate(value) {
  if (!value) {
    return "Unknown";
  }
  return new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
    year: "numeric"
  }).format(new Date(`${value.slice(0, 10)}T12:00:00Z`));
}

// "Nov 2026". A date without a month stays as it is.
function formatMonth(value = "") {
  if (!/^\d{4}-\d{2}/.test(value)) {
    return value;
  }
  return new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC", year: "numeric" })
    .format(new Date(`${value.slice(0, 7)}-15T12:00:00Z`));
}

// "A", "A and B", "A, B, and C"
function joinNames(names) {
  return names.length < 3 ? names.join(" and ") : `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
}

function parseAttributes(value = "") {
  const attrs = {};
  const pattern = /([\w:-]+)="([^"]*)"/g;
  let match;
  while ((match = pattern.exec(value))) {
    attrs[match[1]] = decodeXml(match[2]);
  }
  return attrs;
}

function getFields(block, fieldName) {
  const fields = [];
  const pattern = new RegExp(`<${fieldName}\\b[^>]*>([\\s\\S]*?)<\\/${fieldName}>`, "gi");
  let match;
  while ((match = pattern.exec(block))) {
    fields.push(cleanText(match[1]));
  }
  return fields.filter(Boolean);
}

function firstField(block, fieldName) {
  return getFields(block, fieldName)[0] || "";
}

function typeLabel(type) {
  return {
    journal: "Journal",
    conference: "Conference",
    preprint: "Preprint"
  }[type] || "Publication";
}

function bibType(type) {
  if (type === "conference") {
    return "inproceedings";
  }
  if (type === "preprint") {
    return "misc";
  }
  return "article";
}

function extractDoi(value = "") {
  const match = value.match(/10\.\d{4,9}\/[^\s"'<>]+/i);
  return match ? match[0].replace(/[).,;]+$/g, "") : "";
}

function urlForDoi(doi = "") {
  return doi ? `https://doi.org/${doi}` : "";
}

function normalizeDoi(value = "") {
  return extractDoi(value).toLowerCase();
}

function datePartsToIso(dateParts = []) {
  if (!dateParts.length || !dateParts[0]) {
    return "";
  }
  const [year, month = 1, day = 1] = dateParts[0];
  if (!year) {
    return "";
  }
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function parseDblpXml(xml) {
  const records = [];
  const pattern = /<(article|inproceedings)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
  let match;

  while ((match = pattern.exec(xml))) {
    const tag = match[1].toLowerCase();
    const attrs = parseAttributes(match[2]);
    const block = match[3];
    const authors = getFields(block, "author").map(cleanAuthorName);
    const title = cleanText(firstField(block, "title"));
    const year = Number.parseInt(firstField(block, "year"), 10) || null;
    const journal = firstField(block, "journal");
    const booktitle = firstField(block, "booktitle");
    const venue = expandVenue(tag === "inproceedings" ? booktitle : journal);
    const ee = getFields(block, "ee");
    const eeBlob = ee.join(" ");
    const doi = extractDoi(eeBlob);
    const arxiv = ee.find((url) => /arxiv\.org|10\.48550\/arxiv/i.test(url)) || "";
    const isPreprint =
      attrs.publtype === "informal" ||
      journal === "CoRR" ||
      (attrs.key || "").startsWith("journals/corr/");
    const type = isPreprint ? "preprint" : tag === "inproceedings" ? "conference" : "journal";

    if (!title || !year || !authors.length) {
      continue;
    }

    records.push({
      key: attrs.key || `dblp:${slugify(`${authors[0]} ${year} ${title}`)}`,
      type,
      year,
      title,
      authors,
      venue,
      journal: expandVenue(journal),
      booktitle: expandVenue(booktitle),
      volume: firstField(block, "volume"),
      number: firstField(block, "number"),
      pages: firstField(block, "pages"),
      doi,
      doiUrl: urlForDoi(doi),
      arxiv,
      dblpUrl: attrs.key ? `https://dblp.org/rec/${attrs.key}` : ""
    });
  }

  return records;
}

function parseOrcidWorks(payload) {
  const works = [];
  const seen = new Set();

  for (const group of payload.group || []) {
    for (const summary of group["work-summary"] || []) {
      const externalIds = summary["external-ids"]?.["external-id"] || [];
      const doiEntry = externalIds.find((entry) => entry["external-id-type"]?.toLowerCase() === "doi");
      const doi = normalizeDoi(doiEntry?.["external-id-value"] || "");
      if (!doi || seen.has(doi)) {
        continue;
      }
      seen.add(doi);
      const publicationDate = summary["publication-date"] || {};
      const year = Number.parseInt(publicationDate.year?.value, 10) || null;
      const month = Number.parseInt(publicationDate.month?.value, 10) || 1;
      const day = Number.parseInt(publicationDate.day?.value, 10) || 1;
      works.push({
        doi,
        title: cleanText(summary.title?.title?.value || ""),
        venue: cleanText(summary["journal-title"]?.value || ""),
        year,
        publishedDate: year
          ? `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
          : ""
      });
    }
  }

  return works;
}

function parseOrcidAffiliations(payload, summaryKey) {
  const records = [];
  for (const group of payload["affiliation-group"] || []) {
    for (const item of group.summaries || []) {
      const summary = item[summaryKey];
      if (!summary?.organization?.name) {
        continue;
      }
      const parseDate = (date) => {
        const year = date?.year?.value || "";
        const month = date?.month?.value || "";
        const day = date?.day?.value || "";
        return [year, month, day].filter(Boolean).join("-");
      };
      records.push({
        // "Ph.D." keeps its last point, so this does not go through cleanText.
        role: normalizeSpace(summary["role-title"] || summary["department-name"] || ""),
        department: cleanText(summary["department-name"] || ""),
        organization: cleanText(summary.organization.name),
        city: cleanText(summary.organization.address?.city || ""),
        country: cleanText(summary.organization.address?.country || ""),
        startDate: parseDate(summary["start-date"]),
        endDate: parseDate(summary["end-date"])
      });
    }
  }
  return records.sort((a, b) => (b.startDate || "").localeCompare(a.startDate || ""));
}

function parseOpenAlexWorks(payload) {
  const works = [];
  const seen = new Set();

  for (const item of payload.results || []) {
    const doi = normalizeDoi(item.doi || "");
    const ownerIsAuthor = (item.authorships || [])
      .some((authorship) => normalizeSpace(authorship.author?.display_name || "") === OWNER_NAME);
    if (!doi || !ownerIsAuthor || seen.has(doi)) {
      continue;
    }
    seen.add(doi);
    works.push({
      doi,
      title: cleanText(item.display_name || ""),
      venue: cleanText(item.primary_location?.source?.display_name || ""),
      year: Number.parseInt(item.publication_year, 10) || null,
      publishedDate: item.publication_date || ""
    });
  }

  return works;
}

function mergeWorkSummaries(...sources) {
  const works = [];
  const seen = new Set();
  for (const source of sources) {
    for (const work of source || []) {
      if (!work.doi || seen.has(work.doi)) {
        continue;
      }
      seen.add(work.doi);
      works.push(work);
    }
  }
  return works;
}

function parseCrossrefWork(item, orcidWork) {
  const doi = normalizeDoi(item.DOI || orcidWork.doi);
  const authors = (item.author || [])
    .map((author) => normalizeSpace([author.given, author.family].filter(Boolean).join(" ")))
    .filter(Boolean);
  const title = cleanText(item.title?.[0] || orcidWork.title);
  const publishedParts = item.published?.["date-parts"] || item.issued?.["date-parts"] || [];
  const year = Number.parseInt(publishedParts[0]?.[0], 10) || orcidWork.year;
  const venue = cleanText(item["container-title"]?.[0] || orcidWork.venue);
  const crossrefType = item.type || "";
  const type = crossrefType === "proceedings-article"
    ? "conference"
    : crossrefType === "posted-content"
      ? "preprint"
      : "journal";
  const publishedDate = item.created?.["date-time"]?.slice(0, 10)
    || datePartsToIso(publishedParts)
    || orcidWork.publishedDate;

  if (!doi || !title || !year || !authors.length) {
    throw new Error(`Crossref metadata is incomplete for ${doi || orcidWork.title}`);
  }

  return {
    key: `doi:${doi}`,
    type,
    year,
    publishedDate,
    title,
    authors,
    venue,
    journal: type === "journal" || type === "preprint" ? venue : "",
    booktitle: type === "conference" ? venue : "",
    volume: item.volume || "",
    number: item.issue || "",
    pages: item.page || "",
    doi,
    doiUrl: urlForDoi(doi),
    arxiv: "",
    dblpUrl: ""
  };
}

function mergePublicationSources(...sources) {
  const publications = [];
  const indexesByDoi = new Map();
  const indexesByTitle = new Map();

  function fillMissing(primary, fallback) {
    if (primary.type !== fallback.type) {
      return primary;
    }
    const merged = { ...primary };
    for (const [key, value] of Object.entries(fallback)) {
      const current = merged[key];
      const isMissing =
        current === undefined ||
        current === null ||
        current === "" ||
        (Array.isArray(current) && current.length === 0);
      if (isMissing && value !== undefined && value !== null && value !== "") {
        merged[key] = value;
      }
    }
    return merged;
  }

  for (const source of sources) {
    for (const publication of source || []) {
      const doi = normalizeDoi(publication.doi || publication.doiUrl || "");
      const title = normalizeTitle(publication.title);
      const existingIndex = doi && indexesByDoi.has(doi)
        ? indexesByDoi.get(doi)
        : title && indexesByTitle.has(title)
          ? indexesByTitle.get(title)
          : undefined;
      if (existingIndex !== undefined) {
        publications[existingIndex] = fillMissing(publications[existingIndex], publication);
        continue;
      }
      const nextIndex = publications.length;
      if (doi) {
        indexesByDoi.set(doi, nextIndex);
      }
      if (title) {
        indexesByTitle.set(title, nextIndex);
      }
      publications.push(publication);
    }
  }

  return publications;
}

function enrichPublicationDates(publications, workSummaries) {
  const byDoi = new Map(workSummaries.filter((work) => work.doi).map((work) => [work.doi, work]));
  const byTitle = new Map(workSummaries.filter((work) => work.title).map((work) => [normalizeTitle(work.title), work]));

  return publications.map((publication) => {
    if (publication.publishedDate) {
      return publication;
    }
    const doi = normalizeDoi(publication.doi || publication.doiUrl || "");
    const match = byDoi.get(doi) || byTitle.get(normalizeTitle(publication.title));
    return match?.publishedDate
      ? { ...publication, publishedDate: match.publishedDate }
      : publication;
  });
}

function parseLinksFromHtml(block) {
  const links = {};
  const pattern = /<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let match;
  while ((match = pattern.exec(block))) {
    const label = cleanText(match[2]).toLowerCase();
    const url = decodeXml(match[1]);
    if (label === "doi") {
      links.doiUrl = url;
      links.doi = extractDoi(url);
    } else if (label === "arxiv") {
      links.arxiv = url;
    } else if (label === "code") {
      links.code = url;
    } else if (label === "video") {
      links.video = url;
    } else if (label === "pdf") {
      links.pdf = url;
    }
  }
  return links;
}

function parsePublicationsFromHtml(html) {
  const publications = [];
  const pattern = /<article\s+class="publication-card"([^>]*)>([\s\S]*?)<\/article>/gi;
  let match;

  while ((match = pattern.exec(html))) {
    const attrs = parseAttributes(match[1]);
    const block = match[2];
    const title = cleanText((block.match(/<h[34]>([\s\S]*?)<\/h[34]>/i) || [])[1] || "");
    const authorsText = cleanText((block.match(/<p class="authors">([\s\S]*?)<\/p>/i) || [])[1] || "");
    const authors = authorsText.split(/\s*,\s*/).map(cleanAuthorName).filter(Boolean);
    const venueText = cleanText((block.match(/<p class="venue">([\s\S]*?)<\/p>/i) || [])[1] || "");
    const image = ((block.match(/<img[^>]+src="([^"]+)"/i) || [])[1] || "").trim();
    const year = Number.parseInt(attrs["data-year"], 10) || Number.parseInt(venueText.match(/\b(20\d{2}|19\d{2})\b/)?.[1], 10);
    const dataType = attrs["data-type"] || "";
    const type = dataType.includes("conference") ? "conference" : dataType.includes("preprint") ? "preprint" : "journal";
    const links = parseLinksFromHtml(block);
    const venue = venueText.replace(new RegExp(`,?\\s*${year}\\.?$`), "").replace(/\.$/, "");

    if (!title || !year) {
      continue;
    }

    publications.push({
      key: `legacy:${slugify(title)}`,
      id: attrs.id || "",
      type,
      year,
      title,
      authors,
      venue,
      journal: type === "journal" || type === "preprint" ? venue : "",
      booktitle: type === "conference" ? venue : "",
      volume: "",
      number: "",
      pages: "",
      doi: links.doi || "",
      doiUrl: links.doiUrl || "",
      arxiv: links.arxiv || "",
      dblpUrl: "",
      code: links.code || "",
      video: links.video || "",
      pdf: links.pdf || "",
      image
    });
  }

  return publications;
}

function dedupePreprints(publications) {
  const publishedTitles = new Set(
    publications
      .filter((publication) => publication.type !== "preprint")
      .map((publication) => normalizeTitle(publication.title))
  );

  return publications.filter((publication) => {
    return publication.type !== "preprint" || !publishedTitles.has(normalizeTitle(publication.title));
  });
}

// A local refresh can reuse old JSON. Keep only public citation and display fields.
const PUBLICATION_FIELDS = new Set([
  "key", "type", "year", "publishedDate", "title", "authors", "venue", "journal",
  "booktitle", "volume", "number", "pages", "doi", "doiUrl", "arxiv", "dblpUrl",
  "id", "citationKey", "code", "video", "videos", "pdf", "image", "imageAlt", "imageSource", "project"
]);

function mergeExtras(publications, extrasByKey) {
  return publications.map((publication) => {
    const extras = {
      ...(extrasByKey[publication.key] || {}),
      ...(extrasByKey[publication.title] || {}),
      ...(extrasByKey[normalizeTitle(publication.title)] || {}),
      ...(extrasByKey[`doi:${normalizeDoi(publication.doi || publication.doiUrl || "")}`] || {})
    };
    const record = {
      ...publication,
      ...extras,
      doi: extras.doi || publication.doi || "",
      doiUrl: extras.doiUrl || publication.doiUrl || (extras.doi ? urlForDoi(extras.doi) : ""),
      arxiv: extras.arxiv || publication.arxiv || "",
      code: extras.code || publication.code || "",
      video: extras.video || publication.video || "",
      pdf: extras.pdf || publication.pdf || "",
      image: extras.image || publication.image || "",
      id: extras.id || publication.id || `pub-${slugify(publication.title)}`
    };
    return Object.fromEntries(Object.entries(record).filter(([key]) => PUBLICATION_FIELDS.has(key)));
  });
}

function sortPublications(publications) {
  const order = { journal: 0, conference: 1, preprint: 2 };
  return [...publications].sort((a, b) => {
    if (b.year !== a.year) {
      return b.year - a.year;
    }
    const dateA = a.publishedDate || `${a.year}-01-01`;
    const dateB = b.publishedDate || `${b.year}-01-01`;
    if (dateB !== dateA) {
      return dateB.localeCompare(dateA);
    }
    if ((order[a.type] ?? 9) !== (order[b.type] ?? 9)) {
      return (order[a.type] ?? 9) - (order[b.type] ?? 9);
    }
    return a.title.localeCompare(b.title);
  });
}

function ensureCitationKeys(publications) {
  const used = new Set();
  return publications.map((publication) => {
    let base = publication.citationKey;
    if (!base && publication.key && !publication.key.startsWith("legacy:")) {
      base = publication.key.split("/").pop();
    }
    if (!base) {
      const firstSurname = (publication.authors[0] || "Zhou").split(/\s+/).pop();
      base = `${firstSurname}${publication.year}${slugify(publication.title).split("-")[0]}`;
    }
    base = base.replace(/[^A-Za-z0-9:_-]/g, "");
    let citationKey = base;
    let suffix = 2;
    while (used.has(citationKey)) {
      citationKey = `${base}_${suffix}`;
      suffix += 1;
    }
    used.add(citationKey);
    return { ...publication, citationKey };
  });
}

const VENUE_BADGES = [
  [/Transactions on Robotics$/i, "T-RO"],
  [/Robotics and Automation Letters/i, "RA-L"],
  [/Neural Networks and Learning Systems/i, "TNNLS"],
  [/Transactions on Industrial Electronics/i, "TIE"],
  [/Transactions on Cybernetics/i, "TCYB"],
  [/Automation Science and Engineering/i, "T-ASE"],
  [/Transactions on Artificial Intelligence/i, "TAI"],
  [/Journal of Automation and Intelligence/i, "JAI"],
  [/^Robotica$/i, "Robotica"],
  [/Intelligent Robots and Systems/i, "IROS"],
  [/Conference on Robotics and Automation/i, "ICRA"],
  [/Advanced Robotics and Mechatronics/i, "ICARM"],
  [/Development and Learning/i, "ICDL"],
  [/^CoRR$|arXiv/i, "arXiv"]
];

function venueBadge(publication) {
  const venue = publication.venue || "";
  const known = VENUE_BADGES.find(([pattern]) => pattern.test(venue));
  const acronym = venue.match(/\(([A-Za-z][A-Za-z0-9-]{1,11})\)\s*$/)?.[1];
  return known?.[1] || acronym || typeLabel(publication.type);
}

function formatVenue(publication) {
  const arxivId = publication.venue === "CoRR" && (publication.volume || "").match(/^abs\/(.+)$/)?.[1];
  if (arxivId) {
    return `arXiv:${arxivId}, ${publication.year}`;
  }

  const bits = [];
  if (publication.venue) {
    bits.push(publication.venue.replace(/^\d{4}\s+/, ""));
  }

  let issue = "";
  if (publication.volume) {
    issue += publication.volume;
  }
  if (publication.number) {
    issue += `(${publication.number})`;
  }
  if (publication.pages) {
    const pages = publication.pages.replace(/(\d)-(\d)/g, "$1\u2013$2");
    issue += issue ? `:${pages}` : pages;
  }
  if (issue) {
    bits.push(issue);
  }
  if (publication.year) {
    bits.push(String(publication.year));
  }

  return bits.join(", ");
}

function keywordsFor(publication) {
  return normalizeSpace(
    [
      publication.title,
      publication.venue,
      publication.authors.join(" "),
      publication.type
    ].join(" ")
  );
}

function isUsefulLink(value = "") {
  return Boolean(value) && !value.startsWith("#");
}

function videoPlatform(url) {
  if (/^https:\/\/(?:www\.)?bilibili\.com\//.test(url)) return "Bilibili";
  if (/^https:\/\/(?:www\.)?(?:youtube\.com|youtu\.be)\//.test(url)) return "YouTube";
  return "Video";
}

function publicationVideos(paper) {
  const videos = paper.videos?.length ? paper.videos : [{ url: paper.video }];
  return videos.filter(({ url }) => isUsefulLink(url)).map((clip) => ({
    ...clip,
    label: clip.label || videoPlatform(clip.url)
  }));
}

// Each cover plays the paper's full clip list. Source links lead straight to the video sites.
function renderVideoSources(clips) {
  const firstBili = clips.find(({ url }) => videoPlatform(url) === "Bilibili");
  const youtube = clips.filter(({ url }) => videoPlatform(url) === "YouTube");
  const sources = [];
  if (firstBili) sources.push([firstBili, "Bilibili"]);
  if (youtube.length) {
    if (!firstBili && youtube.length > 1) {
      // Keep both of the TAI experiments one click away.
      youtube.forEach((clip, i) => {
        const name = clip.label.replace(/^YouTube · /, "").replace(/ objects?$/i, "");
        sources.push([clip, i ? name : "YouTube · " + name, i > 0]);
      });
    } else {
      sources.push([youtube[0], "YouTube"]);
    }
  }
  return sources.map(([clip, text, alternative]) => {
    const platform = videoPlatform(clip.url);
    const icon = platform === "YouTube"
      ? '<svg viewBox="0 0 20 16" aria-hidden="true" width="17" height="16" fill="currentColor"><path fill-rule="evenodd" d="M4 1h12c2 0 3.3 1.1 3.6 3a33 33 0 0 1 0 8c-.3 1.9-1.6 3-3.6 3H4c-2 0-3.3-1.1-3.6-3a33 33 0 0 1 0-8C.7 2.1 2 1 4 1zm4 3.8v6.4l5.6-3.2Z"/></svg>'
      : '<svg viewBox="0 0 24 24" aria-hidden="true" width="18" height="18" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none"><path d="m7 3 3 3m7-3-3 3"/><rect x="2" y="6" width="20" height="15" rx="4"/><path d="M8 12v3m8-3v3"/></svg>';
    return `<a class="film-source${alternative ? " film-alt" : ""}" href="${escapeAttribute(clip.url)}" aria-label="${escapeAttribute(clip.label)}" title="${escapeAttribute(clip.label)}" target="_blank" rel="noopener">${alternative ? "" : icon}${escapeHtml(text)}</a>`;
  }).join("\n                  ");
}

function renderSelectedPapers(selection, publications) {
  const byDoi = new Map(publications.map((paper) => [normalizeDoi(paper.doi), paper]));
  const cards = selection.map((entry, index) => {
    const paper = byDoi.get(normalizeDoi(entry.doi));
    if (!paper || paper.type !== "journal" || paper.authors[0] !== OWNER_NAME) {
      throw new Error(`Check the selected first-author journal paper ${entry.doi}`);
    }
    const clips = publicationVideos(paper);
    const primary = clips[0];
    if (!primary) throw new Error(`No video for the selected paper ${entry.doi}`);
    const poster = escapeAttribute(entry.poster || paper.image);
    const alt = escapeAttribute(entry.posterAlt || paper.imageAlt);
    const id = escapeAttribute(paper.id);
    const venue = escapeHtml(venueBadge(paper));
    const year = escapeHtml(paper.year);
    const title = escapeHtml(paper.title);
    const topic = escapeAttribute(entry.topic);
    const resources = [["DOI", paper.doiUrl], ["Project", paper.project], ["Code", paper.code]]
      .filter(([, url]) => isUsefulLink(url))
      .map(([label, url]) => `<a href="${escapeAttribute(url)}" target="_blank" rel="noopener">${label}</a>`);
    const imageClass = entry.poster ? " film-photo-detail" : "";
    return `            <article class="film" data-paper="${id}" data-topic="${topic}" aria-label="${venue} ${year}, ${index + 1} of ${selection.length}">
              <a class="film-play" href="${escapeAttribute(primary.url)}" target="_blank" rel="noopener" data-clips="${escapeAttribute(JSON.stringify(clips))}" aria-label="Play ${venue} ${year} video, ${topic}">
                <span class="film-photo${imageClass}"><img src="${poster}" alt="${alt}" loading="lazy" decoding="async" draggable="false"></span>
                <span class="film-venue">${venue} &nbsp;·&nbsp; ${year}</span>
                <span class="film-button" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 16 16" fill="currentColor"><path d="M3 2.5a1 1 0 0 1 1.5-.87L14 7.14a1 1 0 0 1 0 1.72L4.5 14.37A1 1 0 0 1 3 13.5Z"/></svg></span>
                ${primary.duration ? `<span class="film-time">${escapeHtml(primary.duration)}</span>` : ""}
              </a>
              <h3><a href="#${id}">${title}</a></h3>
              <div class="film-actions">
                <div class="film-sources">
                  ${renderVideoSources(clips)}
                </div>
                <div class="film-resources">${resources.join(" ")}</div>
              </div>
            </article>`;
  });
  return `        <div class="reel-window" tabindex="0" role="group" aria-label="Journal paper videos. Scroll sideways or use the arrow keys.">
          <div class="reel-track">
${cards.join("\n")}
          </div>
        </div>`;
}

function renderPublicationActions(publication, bibtex) {
  const links = [];
  if (publication.doiUrl) {
    links.push(`<a href="${escapeAttribute(publication.doiUrl)}" rel="noopener">DOI</a>`);
  }
  if (publication.arxiv) {
    links.push(`<a href="${escapeAttribute(publication.arxiv)}" rel="noopener">arXiv</a>`);
  }
  if (isUsefulLink(publication.pdf)) {
    links.push(`<a href="${escapeAttribute(publication.pdf)}" rel="noopener">PDF</a>`);
  }
  if (isUsefulLink(publication.project)) {
    links.push(`<a href="${escapeAttribute(publication.project)}" rel="noopener">Project page</a>`);
  }
  if (isUsefulLink(publication.code)) {
    links.push(`<a href="${escapeAttribute(publication.code)}" rel="noopener">Code</a>`);
  }
  for (const video of publicationVideos(publication)) {
    links.push(`<a href="${escapeAttribute(video.url)}" target="_blank" rel="noopener">${escapeHtml(video.label)}</a>`);
  }
  links.push(`<button class="copy-bibtex" type="button" data-bibtex="${escapeAttribute(bibtex)}">BibTeX</button>`);
  return links.join("\n                  ");
}

function publicationTarget(publication) {
  return publication.doiUrl || publication.arxiv || publication.video || publication.code || `#${publication.id}`;
}

function renderCover(publication) {
  if (!publication.image) {
    return `<span class="cover-missing">${escapeHtml(venueBadge(publication))}</span>`;
  }
  const alt = publication.imageAlt || `Figure from ${publication.title}`;
  // The list shows covers at up to 246 px. A lighter copy next to the original serves that.
  const light = publication.image.replace(/\.\w+$/, "-560.webp");
  const [src, width, height] = existsSync(path.join(ROOT_DIR, light)) ? [light, 560, 373] : [publication.image, 960, 640];
  return `<img src="${escapeAttribute(src)}" alt="${escapeAttribute(alt)}" width="${width}" height="${height}" loading="lazy" decoding="async">`;
}

function renderPublicationCard(publication) {
  const authors = publication.authors
    .map((author) => author === OWNER_NAME ? `<strong>${escapeHtml(author)}</strong>` : escapeHtml(author))
    .join(", ");
  const bibtex = toBibTeX(publication);
  const target = escapeAttribute(publicationTarget(publication));

  return `            <article class="publication-card" data-type="${escapeAttribute(publication.type)}" data-year="${escapeAttribute(publication.year)}" data-keywords="${escapeAttribute(keywordsFor(publication))}" id="${escapeAttribute(publication.id)}">
              <a class="cover" href="${target}" rel="noopener" tabindex="-1">
                ${renderCover(publication)}
              </a>
              <div class="pub-body">
                <p class="pub-meta">
                  <span class="venue-badge">${escapeHtml(venueBadge(publication))} ${escapeHtml(publication.year)}</span>
                </p>
                <h4><a href="${target}" rel="noopener">${escapeHtml(publication.title)}</a></h4>
                <p class="authors">${authors}</p>
                <p class="venue">${escapeHtml(formatVenue(publication))}</p>
                <div class="pub-actions">
                  ${renderPublicationActions(publication, bibtex)}
                </div>
              </div>
            </article>`;
}

function renderPublicationGroups(publications) {
  const groups = [
    { type: "journal", title: "Journal articles" },
    { type: "conference", title: "Conference papers" },
    { type: "preprint", title: "Preprints" }
  ];

  return groups.map((group) => {
    const items = publications.filter((publication) => publication.type === group.type);
    if (!items.length) {
      return "";
    }
    return `            <section class="publication-group" data-publication-group="${group.type}" aria-labelledby="publication-group-${group.type}">
              <h3 class="publication-group-heading" id="publication-group-${group.type}">${group.title}</h3>
              <div class="publication-group-list">
${items.map(renderPublicationCard).join("\n\n")}
              </div>
            </section>`;
  }).filter(Boolean).join("\n\n");
}

function renderResearchTopics(research, publications) {
  const byDoi = new Map(publications.map((paper) => [normalizeDoi(paper.doi || paper.doiUrl), paper]));

  return research.topics.map((topic) => {
    const links = topic.papers.map(({ doi, label }) => {
      const key = normalizeDoi(doi);
      const paper = byDoi.get(key);
      // Only manually selected DOIs can appear here. Never auto-fill with new papers.
      if (!key || !paper?.authors?.includes(OWNER_NAME)) {
        console.warn(`Omitting unverified Research link: ${doi}`);
        return "";
      }
      return `                <li>
                  <a href="#${escapeAttribute(paper.id)}">${escapeHtml(label)}</a>
                  <small>${escapeHtml(venueBadge(paper))} ${escapeHtml(paper.year)}</small>
                </li>`;
    }).filter(Boolean);

    if (!links.length) return "";
    return `            <article class="research-item">
              <h3>${escapeHtml(topic.title)}</h3>
              <p>${escapeHtml(topic.description)}</p>
              <ul>
${links.join("\n")}
              </ul>
            </article>`;
  }).filter(Boolean).join("\n");
}

// The CV is one line from the first degree to the present position.
function renderCareer({ employments = [], educations = [] }) {
  const degrees = educations.map((record) => ({ ...record, format: (date = "") => date.slice(0, 4) }));
  const positions = employments.map((record) => ({ ...record, format: formatMonth }));
  const items = [...degrees, ...positions].sort((a, b) => (a.startDate || "").localeCompare(b.startDate || ""));
  return `          <ol class="career">
${items.map((record) => {
    const range = [record.format(record.startDate), record.format(record.endDate) || "present"].filter(Boolean).join("\u2013");
    const place = [record.department, record.organization]
      .filter((value, index, values) => value && value !== record.role && values.indexOf(value) === index)
      .join(", ");
    return `            <li>
              <span>${escapeHtml(range)}</span>
              <strong>${escapeHtml(record.role || record.organization)}</strong>
              <p>${escapeHtml(place)}</p>
            </li>`;
  }).join("\n")}
          </ol>`;
}

function cleanBibValue(value = "") {
  return String(value).replace(/[{}]/g, "").replace(/\s+/g, " ").trim();
}

function bibField(name, value) {
  if (!value) {
    return "";
  }
  return `  ${name.padEnd(10)} = {${cleanBibValue(value)}}`;
}

function toBibTeX(publication) {
  const fields = [
    bibField("title", publication.title),
    bibField("author", publication.authors.join(" and ")),
    publication.type === "conference"
      ? bibField("booktitle", publication.venue)
      : bibField("journal", publication.venue),
    bibField("year", publication.year),
    bibField("volume", publication.volume),
    bibField("number", publication.number),
    bibField("pages", publication.pages),
    bibField("doi", publication.doi),
    bibField("url", publication.doiUrl || publication.arxiv || publication.dblpUrl)
  ].filter(Boolean);

  return `@${bibType(publication.type)}{${publication.citationKey},\n${fields.join(",\n")}\n}`;
}

// The stored sentence quotes the paper title. On the page the title becomes the headline,
// so the sentence below it leaves the title out.
function renderNewsItem(item) {
  const link = item.links?.[0]?.url;
  const paper = item.title.match(/"([^"]+)"/)?.[1];
  const emoji = item.emoji || (paper ? "📄" : "📢");
  const date = `<span class="news-date">
                <span class="news-emoji" aria-hidden="true">${escapeHtml(emoji)}</span>
                <time datetime="${escapeAttribute(item.date.slice(0, 7))}">${escapeHtml(formatMonth(item.date))}</time>
              </span>`;
  if (!link || !paper) {
    return `            <li>
              ${date}
              <div><h3>${escapeHtml(item.title)}</h3></div>
            </li>`;
  }
  const sentence = item.title.replace(/\s*"[^"]+"/, "").replace(/ in \d{4} (?=[A-Z])/, " in ");
  return `            <li>
              ${date}
              <div><h3><a href="${escapeAttribute(link)}" rel="noopener">${escapeHtml(paper)}</a></h3><p>${escapeHtml(sentence)}</p></div>
            </li>`;
}

function renderNewsLayout(items) {
  return `          <ul class="news-list" aria-label="Latest research news">
${items.slice(0, NEWS_ON_PAGE).map(renderNewsItem).join("\n")}
          </ul>`;
}

function replaceLatestPaper(html, publication) {
  const target = escapeAttribute(publicationTarget(publication));
  return replaceBetween(
    html,
    "<!-- LATEST_PAPER_START -->",
    "<!-- LATEST_PAPER_END -->",
    `            <p class="hero-latest"><span>Latest paper</span> <a href="${target}" rel="noopener">${escapeHtml(publication.title)}</a></p>`
  );
}

function replaceBetween(html, startMarker, endMarker, replacement) {
  const startIndex = html.indexOf(startMarker);
  const endIndex = html.indexOf(endMarker);
  if (startIndex === -1 || endIndex === -1 || endIndex <= startIndex) {
    throw new Error(`Could not find markers ${startMarker} and ${endMarker}`);
  }
  return `${html.slice(0, startIndex + startMarker.length)}\n${replacement}\n              ${html.slice(endIndex)}`;
}

function replaceNewsLayout(html, items) {
  return html.replace(/          <ul class="news-list"[\s\S]*?          <\/ul>/, () => renderNewsLayout(items));
}

function replaceVerifiedProfile(html, profile) {
  // Both lists have to be public on ORCID, otherwise the line would lose half of its states.
  if (!profile.employments?.length || !profile.educations?.length) {
    return html;
  }
  return replaceBetween(html, "<!-- CAREER_START -->", "<!-- CAREER_END -->", renderCareer(profile));
}

function replaceSyncLabels(html, syncDate) {
  const label = formatHumanDate(syncDate);
  return html.replace(
    /(<span data-site-updated>)[^<]*(<\/span>)/,
    `$1Data refreshed ${label}.$2`
  );
}

function dateToRss(dateValue) {
  const date = /^\d{4}$/.test(dateValue)
    ? new Date(`${dateValue}-01-01T00:00:00Z`)
    : new Date(`${dateValue}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) {
    return new Date().toUTCString();
  }
  return date.toUTCString();
}

function renderFeed(newsItems) {
  const items = newsItems.map((item) => {
    const url = item.links?.[0]?.url || `${SITE_URL}#news`;
    return `    <item>
      <title>${escapeHtml(item.title)}</title>
      <link>${escapeHtml(url)}</link>
      <guid isPermaLink="false">${SITE_URL}${escapeHtml(item.id)}</guid>
      <pubDate>${dateToRss(item.date)}</pubDate>
      <description>${escapeHtml(item.summary)}</description>
    </item>`;
  }).join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>Zhangli Zhou research news</title>
    <link>${SITE_URL}</link>
    <description>Research updates, accepted papers, code, and demo news from Zhangli Zhou.</description>
${items}
  </channel>
</rss>
`;
}

function renderSitemap(syncDate) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${SITE_URL}</loc>
    <lastmod>${syncDate}</lastmod>
    <changefreq>daily</changefreq>
    <priority>1.0</priority>
  </url>
</urlset>
`;
}

function publicationNews(publication) {
  const person = publication.authors[0] || OWNER_NAME;
  const venue = (publication.venue || "a new venue").replace(/^\d{4} /, "");
  const others = joinNames(publication.authors.filter((author) => author !== OWNER_NAME));
  // On one's own page one does not congratulate oneself.
  const title = person === OWNER_NAME
    ? `Our paper "${publication.title}" is out in ${venue}${others ? `, with ${others}` : ""}.`
    : `Congratulations to ${person} and collaborators on publishing "${publication.title}" in ${venue}.`;
  const links = [
    publication.doiUrl ? { label: "DOI", url: publication.doiUrl } : null,
    publication.code ? { label: "Code", url: publication.code } : null,
    publication.video ? { label: "Video", url: publication.video } : null
  ].filter(Boolean);

  return {
    id: `news-${publication.publishedDate || new Date().toISOString().slice(0, 10)}-${slugify(publication.title)}`,
    date: publication.publishedDate || new Date().toISOString().slice(0, 10),
    title,
    summary: `${publication.title} has been published in ${venue}.`,
    links
  };
}

async function readJson(filePath, fallback) {
  if (!existsSync(filePath)) {
    return fallback;
  }
  return JSON.parse(await fs.readFile(filePath, "utf8"));
}

async function fetchDblpXml() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(DBLP_URL, {
      signal: controller.signal,
      headers: {
        "user-agent": CLIENT_NAME
      }
    });
    if (!response.ok) {
      throw new Error(`DBLP returned HTTP ${response.status}`);
    }
    return await response.text();
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchJson(url, headers = {}) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);
    try {
      const response = await fetch(url, {
        signal: controller.signal,
        headers: {
          "user-agent": CONTACT ? `${CLIENT_NAME} (mailto:${CONTACT})` : CLIENT_NAME,
          ...headers
        }
      });
      if (response.ok) {
        return await response.json();
      }
      const retryable = response.status === 429 || response.status >= 500;
      if (!retryable || attempt === 2) {
        throw new Error(`${new URL(url).hostname} returned HTTP ${response.status}`);
      }
    } catch (error) {
      if (attempt === 2 || error.name === "AbortError") {
        throw error;
      }
    } finally {
      clearTimeout(timeout);
    }
    await new Promise((resolve) => setTimeout(resolve, (attempt + 1) * 1000));
  }
  throw new Error(`${new URL(url).hostname} did not return JSON`);
}

async function fetchCrossrefPublication(orcidWork) {
  const payload = await fetchJson(`${CROSSREF_WORKS_URL}/${encodeURIComponent(orcidWork.doi)}`);
  return parseCrossrefWork(payload.message || {}, orcidWork);
}

// Keep a daily copy of the visit map. The page carries it, so past visits show at once and also
// when the counter is unreachable.
async function saveVisitorPlaces() {
  const script = await fs.readFile(SCRIPT_PATH, "utf8");
  const counter = script.match(/const VISIT_COUNTERS = \["([^"]*)"/)?.[1];
  if (!counter) {
    return;
  }
  try {
    const { places = [], totals = {} } = await fetchJson(`${counter}/places`);
    await writeText(VISITOR_PLACES_PATH, `${JSON.stringify({ places, totals }, null, 2)}\n`);
    console.log(`Saved ${places.length} visitor places.`);
  } catch (error) {
    console.warn(`Visit counter unavailable: ${error.message}`);
  }
}

const PLACES_IN_PAGE = 150; // the busiest; the counter sends the rest

function replaceVisitorPlaces(html, { places = [], totals = {} }) {
  const data = JSON.stringify({ places: places.slice(0, PLACES_IN_PAGE), totals }).replaceAll("<", "\\u003c");
  return replaceBetween(
    html,
    "<!-- VISITOR_PLACES_START -->",
    "<!-- VISITOR_PLACES_END -->",
    `          <script type="application/json" data-visitor-saved>${data}</script>`
  );
}

async function writeText(filePath, value) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, value, "utf8");
}

async function main() {
  const [
    previousPublications,
    extrasByKey,
    existingNews,
    projectConfig,
    previousProfile,
    previousSyncStatus,
    indexHtml
  ] = await Promise.all([
    readJson(PUBLICATIONS_PATH, []),
    readJson(LINKS_PATH, {}),
    readJson(NEWS_PATH, []),
    readJson(PROJECT_CONFIG_PATH, {}),
    readJson(PROFILE_PATH, { employments: [], educations: [] }),
    readJson(SYNC_STATUS_PATH, {}),
    fs.readFile(INDEX_PATH, "utf8")
  ]);

  let publications = previousPublications.length ? previousPublications : parsePublicationsFromHtml(indexHtml);
  let profile = previousProfile;
  const sourceParts = [];
  const sourceStatus = {
    DBLP: false,
    ORCID: false,
    ORCIDProfile: false,
    OpenAlex: false,
    Crossref: false
  };
  const syncDate = localOnly
    ? previousSyncStatus.lastCheckedDate || singaporeDate()
    : singaporeDate();

  if (!localOnly) {
    try {
      const xml = await fetchDblpXml();
      publications = parseDblpXml(xml);
      sourceParts.push("DBLP");
      sourceStatus.DBLP = true;
    } catch (error) {
      console.warn(`DBLP sync failed: ${error.message}`);
    }

    const workSummarySources = [];
    const dateSummarySources = [];
    try {
      const orcidPayload = await fetchJson(ORCID_URL, { accept: "application/json" });
      const orcidWorks = parseOrcidWorks(orcidPayload);
      workSummarySources.push(orcidWorks);
      dateSummarySources.push(orcidWorks);
      sourceParts.push("ORCID");
      sourceStatus.ORCID = true;
    } catch (error) {
      console.warn(`ORCID sync failed: ${error.message}`);
    }

    try {
      const [employmentPayload, educationPayload] = await Promise.all([
        fetchJson(ORCID_EMPLOYMENTS_URL, { accept: "application/vnd.orcid+json" }),
        fetchJson(ORCID_EDUCATIONS_URL, { accept: "application/vnd.orcid+json" })
      ]);
      profile = {
        employments: parseOrcidAffiliations(employmentPayload, "employment-summary"),
        educations: parseOrcidAffiliations(educationPayload, "education-summary")
      };
      sourceStatus.ORCIDProfile = true;
    } catch (error) {
      console.warn(`ORCID profile sync failed: ${error.message}`);
    }

    try {
      const openAlexPayload = await fetchJson(OPENALEX_URL);
      const openAlexWorks = parseOpenAlexWorks(openAlexPayload);
      workSummarySources.push(openAlexWorks.filter((work) => work.year >= 2024));
      dateSummarySources.push(openAlexWorks);
      sourceParts.push("OpenAlex");
      sourceStatus.OpenAlex = true;
    } catch (error) {
      console.warn(`OpenAlex sync failed: ${error.message}`);
    }

    const knownDois = new Set(publications.map((publication) => normalizeDoi(publication.doi || publication.doiUrl || "")).filter(Boolean));
    const knownTitles = new Set(publications.map((publication) => normalizeTitle(publication.title)).filter(Boolean));
    const missingWorks = mergeWorkSummaries(...workSummarySources).filter((work) => {
      return !knownDois.has(work.doi) && !knownTitles.has(normalizeTitle(work.title));
    });
    const crossrefResults = await Promise.allSettled(missingWorks.map(fetchCrossrefPublication));
    const crossrefPublications = [];
    crossrefResults.forEach((result, index) => {
      if (result.status === "fulfilled") {
        crossrefPublications.push(result.value);
      } else {
        console.warn(`Crossref sync failed for ${missingWorks[index].doi}: ${result.reason.message}`);
      }
    });
    if (crossrefPublications.length) {
      sourceParts.push("Crossref");
    }
    sourceStatus.Crossref = crossrefResults.every((result) => result.status === "fulfilled");
    publications = mergePublicationSources(publications, crossrefPublications, previousPublications);
    publications = enrichPublicationDates(publications, mergeWorkSummaries(...dateSummarySources));
  }

  publications = ensureCitationKeys(
    sortPublications(
      mergeExtras(
        dedupePreprints(publications),
        extrasByKey
      )
    )
  );

  const previousTitles = new Set(previousPublications.map((publication) => normalizeTitle(publication.title)));
  const previousKeys = new Set(previousPublications.map((publication) => publication.key));
  const generatedNews = initMode
    ? []
    : publications
        .filter((publication) => !previousKeys.has(publication.key) && !previousTitles.has(normalizeTitle(publication.title)))
        .map(publicationNews);
  const newsIds = new Set();
  const news = [...generatedNews, ...existingNews].filter((item) => {
    if (newsIds.has(item.id)) {
      return false;
    }
    newsIds.add(item.id);
    return true;
  });

  let nextHtml = replaceBetween(
    indexHtml,
    "<!-- SELECTED_PAPERS_START -->",
    "<!-- SELECTED_PAPERS_END -->",
    renderSelectedPapers(projectConfig.selectedPapers, publications)
  );
  nextHtml = replaceBetween(
    nextHtml,
    "<!-- PUBLICATIONS_START -->",
    "<!-- PUBLICATIONS_END -->",
    renderPublicationGroups(publications)
  );
  if (projectConfig.research) {
    nextHtml = replaceBetween(
      nextHtml,
      "<!-- RESEARCH_TOPICS_START -->",
      "<!-- RESEARCH_TOPICS_END -->",
      renderResearchTopics(projectConfig.research, publications)
    );
  }
  nextHtml = replaceVerifiedProfile(nextHtml, profile);
  nextHtml = replaceSyncLabels(nextHtml, syncDate);
  if (publications.length) {
    nextHtml = replaceLatestPaper(nextHtml, publications[0]);
  }

  if (news.length) {
    nextHtml = replaceNewsLayout(nextHtml, news);
  }
  if (!localOnly) {
    await saveVisitorPlaces();
  }
  nextHtml = replaceVisitorPlaces(nextHtml, await readJson(VISITOR_PLACES_PATH, {}));

  await Promise.all([
    writeText(INDEX_PATH, nextHtml),
    writeText(PUBLICATIONS_PATH, `${JSON.stringify(publications, null, 2)}\n`),
    writeText(BIB_PATH, `${publications.map(toBibTeX).join("\n\n")}\n`),
    writeText(NEWS_PATH, `${JSON.stringify(news, null, 2)}\n`),
    writeText(PROFILE_PATH, `${JSON.stringify({
      source: "ORCID",
      lastCheckedDate: syncDate,
      employments: profile.employments || [],
      educations: profile.educations || []
    }, null, 2)}\n`),
    writeText(SYNC_STATUS_PATH, `${JSON.stringify({
      lastCheckedDate: syncDate,
      timezone: "Asia/Singapore",
      sources: localOnly ? previousSyncStatus.sources || sourceStatus : sourceStatus,
      orcidProfileRecords: {
        employments: profile.employments?.length || 0,
        educations: profile.educations?.length || 0
      }
    }, null, 2)}\n`),
    writeText(FEED_PATH, renderFeed(news)),
    writeText(SITEMAP_PATH, renderSitemap(syncDate))
  ]);

  console.log(`Synced ${publications.length} publications from ${sourceParts.join(" + ") || "local data"}.`);
  if (generatedNews.length) {
    console.log(`Added ${generatedNews.length} generated news item(s).`);
  }
  const withoutCover = publications.filter((publication) => !publication.image);
  if (withoutCover.length) {
    const prefix = process.env.GITHUB_ACTIONS ? "::warning::" : "";
    withoutCover.forEach((publication) => {
      console.warn(`${prefix}No cover figure yet: ${publication.title} (doi:${normalizeDoi(publication.doi)})`);
    });
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
