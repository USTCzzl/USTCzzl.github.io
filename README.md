# Zhangli Zhou Academic Homepage

This is the source of `https://ustczzl.github.io/`, one static page on GitHub Pages: research, selected papers with videos, news, publications, CV, visitors, and contact.

## Files

- `index.html` - homepage content and SEO metadata
- `styles.css` - responsive layout and visual system
- `script.js` - navigation, the two states of the hero, the video player, publication search/filter/year controls, BibTeX copy, private paper counts, and visitor statistics
- `planner-demo.js` - the interactive planning demo in Research: a robot that replans around obstacles while it fetches a key, unlocks a door, and reaches a goal
- `visitor-map.js` draws the route, estimated visits, cities, water and map controls. Choose World, Hefei or USTC, click a city, or search locally by English or Chinese name.
- `map-detail.js` reads the local vector extracts and loads additional OpenFreeMap tiles as needed. See `assets/data/map/NOTICE.txt` for source credits, licenses and the format of the extracts.
- `cloudflare/visit-counter/` - the Cloudflare Worker that counts visitors, sums visits by country for the map, and keeps the owner's visit log
- `assets/data/visitor-places.json` - a daily copy of the recorded places, used when the counter cannot be reached
- `assets/data/world-land.js` - the land outline for that map: Natural Earth 1:50m land (public domain), simplified to about 0.08 degrees
- `feed.xml` - RSS feed for research news
- `assets/data/publications.json` - generated publication data
- `assets/data/publications.bib` - generated BibTeX export
- `assets/data/news.json` - editable news source.
- `assets/data/publication-links.json` - one entry per paper, keyed by lowercase DOI: cover image, alt text, figure number, and arXiv/project/code/video links preserved during publication sync
- `assets/publications/pub-*.jpg` - paper covers, each cropped from a figure in that paper (960 x 640, 3:2)
- `assets/publications/pub-*-560.webp` - lighter copies of the same covers for the publication list
- `assets/publications/lead-*.webp` - the source figure for the first selected paper
- `assets/hero/` - the photograph at the top of the page, in two states, and the link preview image (Open Graph). Both states come from Figure 2 of the RCAR 2026 keypoint paper, aligned so that only the arm moves
- `assets/fonts/` - the Latin subsets of Source Serif 4 (headings, paper titles, journal names) and Source Sans 3 (everything else) from Google Fonts, and a subset of STIX Two Text for the formulas, each with its licence (SIL Open Font License 1.1)
- `assets/data/homepage-config.json` - curated research topics
- `assets/data/profile.json` - generated public ORCID employment and education records
- `assets/data/sync-status.json` - generated daily source status
- `scripts/sync-homepage.mjs` - refreshes publications, BibTeX, RSS, and news
- `scripts/new-owner-key.mjs` - makes a new owner key and prints the private link once
- `scripts/add-news.mjs` - adds an immediate acceptance/news item before DBLP has indexed the paper
- `.github/workflows/sync-homepage.yml` - GitHub Actions workflow that refreshes verified homepage data every day or on manual dispatch
- `assets/hero-local-observation.jpg` - robot experiment image named in the structured data for search engines
- `assets/video-*.jpg` - the earlier YouTube covers. The page now shows photographs from the papers instead
- `favicon.svg`, `favicon.ico`, `apple-touch-icon.png` - the ZZ seal as browser and phone icons
- `robots.txt` and `sitemap.xml` - search engine helpers

## Deploy

Place these files at the root of the `USTCzzl.github.io` repository and push to GitHub Pages. No build command is required.

To preview the site locally, run `python3 -m http.server 4173` in this folder and open `http://localhost:4173/`. Opening `index.html` directly also works, but browsers then refuse to load the planning demo and the map.

The included GitHub Actions workflow runs `node scripts/sync-homepage.mjs` every day at 00:17 UTC (08:17 Asia/Singapore) and commits the generated page only when data changed. You can also run it manually from the Actions tab.

## How the page is composed

The page opens dark, turns light for reading, turns dark for the selected papers, and closes on the dark visitor map and the contact links.

- **Opening.** On the first visit in a browser tab, only the blue status light on the robot is on. Then the lights come up. `html.is-opened`, set in the head of `index.html`, skips this on later loads. To see it again, open a new tab.
- **Hero.** The two photographs are two states of one task, "Reach the debris" and "Sweep it up". They alternate. Pointing at a state in the caption, or tapping it, holds its photograph. On wide screens the hero stays in place and the page rises over it like a curtain.
- **Chinese name.** The three characters are outlines in `index.html`, taken from Noto Serif SC Medium (Source Han Serif, SIL Open Font License 1.1), so no Chinese font has to load.
- **Selected papers.** The single horizontal row shows the first-author journal papers in the order set by the DOI entries in `selectedPapers` in `assets/data/homepage-config.json`. Swipe, drag, scroll horizontally or use the arrows. Each cover opens its videos. The title goes to the full citation. Keep a short topic for the player and use an optional poster override when a paper figure has several panels.

- **Paper videos.** Maintain the links in `assets/data/publication-links.json`. For papers with multiple clips, put the main video first. Both the carousel and the publication list use these records. The player loads Bilibili or YouTube only on request. Direct links also work without the player.
- **CV.** Five states on one line, from the first degree to the present position, between the `CAREER_START` and `CAREER_END` comments.
- **Publications on phones.** The list starts with the first eight papers and a "Show all papers" button. Search, filters and links to a paper reach all of them.
- **Reduced motion.** Readers who ask their system for less motion get the finished page without any of these movements.

## Homepage sync workflow

Initialize or refresh all source-backed homepage records:

```bash
node scripts/sync-homepage.mjs
```

Add immediate acceptance news before DBLP has indexed the paper:

```bash
node scripts/add-news.mjs \
  --person "Student Name" \
  --title "Paper Title" \
  --venue "ICRA 2026" \
  --date "2026-06-13" \
  --link "https://doi.org/..."
```

DBLP remains the primary bibliography. ORCID and the ORCID-linked OpenAlex author record discover newer DOI records before DBLP indexes them, and Crossref supplies the canonical metadata. The generated homepage groups journal articles, conference papers, and preprints separately, updates the latest-paper line under the photograph and the five latest news items, and records the daily source-check date.

Requests to these services carry no contact address. Crossref and OpenAlex answer faster when a client names one. To opt in, set the environment variable `SYNC_CONTACT` to an email address for the sync step.

### Research topics

The curated list under `research.topics` in `assets/data/homepage-config.json` controls the six featured links. Verify eligibility before adding a DOI and label. The sync checks that the paper exists and credits Zhangli Zhou. New publications never enter Research automatically.

Keep personal authorship annotations and breakdowns outside this public repository. The site publishes citations in their original order and groups them by type without totals. Run `node scripts/sync-homepage.mjs --local-only` to regenerate the page.

### Private paper counts and visit log

Visitors see no paper counts and no single visits. The owner sees both after opening `https://ustczzl.github.io/#owner=<key>` once in a browser: the totals by type and year in Publications, and the visit log under the visitor map. The page then removes the key from the address bar and remembers it in that browser. "Hide on this device" forgets it.

`script.js` and `cloudflare/visit-counter/worker.js` hold only the SHA-256 digest of the key, in `OWNER_DIGEST`. Both digests must match. The digest is public and the key protects IP addresses, so the key has to be long and random. Make a new one with this command, then publish the page and both counter deployments:

```bash
node scripts/new-owner-key.mjs
```

The command prints the private link once. For the paper counts alone: the page hides the numbers, but anyone can count the public list.

### Adding a cover for a new paper

A paper found by the daily sync has no cover yet. It appears with a plain venue placeholder, and the Actions log prints a `No cover figure yet` warning with the DOI. To add one:

1. Crop a representative figure (or one panel of it) from the paper to 3:2, export it at 960 x 640, and save it as `assets/publications/<id>.jpg`. The `<id>` is the paper's `id` in `assets/data/publications.json`. Fill the frame; do not letterbox.
2. Add an entry to `assets/data/publication-links.json`:

```json
"doi:10.1109/xxxx.2027.1234567": {
  "id": "pub-the-paper-title",
  "project": "https://...",
  "image": "assets/publications/pub-the-paper-title.jpg",
  "imageAlt": "What the figure shows",
  "imageSource": "Figure 1",
  "video": "https://..."
}
```

For several videos, include all clips in `"videos": [{ "label": "Bilibili · Experiment", "url": "https://...", "duration": "1:54" }]` and set `video` to the first URL. Duration is optional. Labels distinguish the platform and experiment.

3. For a lighter page, save a 560 x 373 WebP copy next to it as `assets/publications/pub-the-paper-title-560.webp`. The list uses it if it is there, and the JPG otherwise.
4. Run `node scripts/sync-homepage.mjs --local-only` to rebuild the page without any network requests.

The script never borrows an image from another paper. Edit paper cards through these files and the templates in `scripts/sync-homepage.mjs`, because the daily sync regenerates that part of `index.html`. This also rebuilds the five selected papers between the `SELECTED_PAPERS` comments.

The CV line is rebuilt from ORCID once both the employment and the education list there are public. ORCID currently returns no public entries, so the CV text in `index.html` stays as it is and can be edited directly. Research themes, contact details, and selected demo videos remain manually maintained because no current public source can update them reliably without risking false profile information.

## Suggested next edits

- Add PDF files under `assets/papers/` and link them from `assets/data/publication-links.json`.
- Add `assets/Zhangli_Zhou_CV.pdf` and change the CV text link into a download link.
- Put the original video files on the site itself, so that the videos also play where YouTube is blocked.
- Keep the appointment title and education entries current if they change; automated sources do not currently provide these verified fields.

## Visitors

The homepage shows total visitors and visitors today. Both estimate browsers. Clearing storage, changing devices, browser restrictions and traffic filtering can affect these counts. Local previews never send a visit.

The shared Cloudflare database keeps one cumulative integer and one daily integer per reporting date. On 2026-12-30, the cumulative total started from the verified previous Vercount `site_uv` value of 31. The old browser expiry is reused so existing readers can return without immediately counting as new. The homepage no longer sends requests to Vercount.

Both hosts serve the same data. Browsers read the public totals, then send at most one increment to a single host per reporting day. The only fields are the current reporting date and the browser’s first-visit flag. The one-year expiry and last counted date stay in local storage. A tab open at midnight refreshes the displayed day without recording another visit.

From `cloudflare/visit-counter`, apply the additive schema before updating both deployments. `zones.js` lists which country each time zone belongs to, from the public-domain IANA database.

```sh
npx wrangler d1 execute homepage-visits --remote --file schema.sql
npx wrangler deploy
cd pages
npx wrangler pages deploy --branch main
```

A read-only `GET /counts` returns the reporting date and the two counts. The homepage origin can submit `POST /counts` with the day and a Boolean `first` flag. The prior `/today` route remains available to cached daily-only clients.

The Visitors band names the visitor's country and draws a line from it to USTC on a map that pans and zooms. The country comes from the counter, or from the browser's time zone when the counter cannot be reached. No lookup service is asked.

- The overview uses Natural Earth land, water and a search index of 7,300 cities and towns. The blue point is the public USTC East Campus landmark in Hefei. Grey names provide geographic context. Orange markers and their counts are the recorded visits, one marker in the middle of each country. They disappear at regional zoom. The map does not infer individual addresses or show national borders.
- Preset views of Hefei, the USTC campus area, Tokyo and Singapore use local OpenStreetMap vector extracts loaded when the reader explores the area. Other detailed views can request public map data from https://tiles.openfreemap.org/planet. The service receives normal network metadata and tile addresses for the area in view. Requests omit credentials and referrers. No search text, counts or visitor records are sent there. Availability and detail depend on the provider and local data coverage.
- Street and building labels refer to the base map. These are separate from the aggregate counts stored in the Cloudflare database. The site uses a local Canvas renderer and a small bundled PBF decoder. No map token or build command is needed for deployment.

The map loads only when the visitor scrolls near the `Visitors` section.

### Visit map and visit log

The Worker keeps two records of each counted visit in its D1 database:

- `places` adds it to the total of its city. Readers only ever get the sums per country, from `GET /places`.
- `visit_log` keeps the time, the IP address, the city, region and country of that address, the network it belongs to, and the country of the browser's clock where that is another one. `GET /log` sends it to the owner only. A daily cron trigger and every new visit delete entries older than 30 days. The note under the map tells readers about this log; change both together.

It tries to count readers only:

- A visit counts once the reader moves the pointer, scrolls, taps or types, or keeps the page in view for 15 seconds. A browser counts at most once every six hours, and only on `https://ustczzl.github.io/`.
- Crawlers and server-room networks are left out.
- A reader behind a proxy has the proxy's address but keeps their own clock. When the time zone and the address disagree, the time zone decides: the visit is filed under that country, with `approx = 1` and no city. The log shows the address of the proxy and marks the visit as a possible VPN. The address behind the proxy is not visible to a website.
- A browser that has opened the owner link (see "Private paper counts and visit log") is never counted.

To take a city out of the totals without deleting it, run `npx wrangler d1 execute homepage-visits --remote --command "UPDATE places SET hidden = 1 WHERE city = '...'"`. The next real visit from that city brings it back, counting from one.

The program runs at two addresses that share the database, because some networks in mainland China block one or both: `https://homepage-visits.ustczzl.workers.dev` and `https://ustczzl-visits.pages.dev`. `COUNTERS` in `script.js` lists them, and the page uses whichever answers first. A domain of your own would be more dependable: add it to the Worker in the Cloudflare dashboard and put its address first in the list.

The daily sync copies the sums per country to `assets/data/visitor-places.json` and into `index.html`. The page shows that copy until the counter answers, or when it cannot be reached. Use the country buttons to zoom to a country.

## Data sources used for this draft

- Existing homepage: `https://ustczzl.github.io/`
- ICR group people page: `https://ustc-icr.github.io/people.html`
- DBLP author page: `https://dblp.org/pid/314/6823`
- Google Scholar profile link from the old homepage: `https://scholar.google.com/citations?user=cluMJl4AAAAJ&hl=en`
- GitHub public profile and repository names: `https://github.com/USTCzzl`
- Academic website inspiration and visitor-map options: The Academic Designer, Rice Graduate and Postdoctoral Studies, AcademicPages visitor-map discussion, ClustrMaps tutorials, MapMyVisitors.
