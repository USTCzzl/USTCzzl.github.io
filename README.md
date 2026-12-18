# Zhangli Zhou Academic Homepage

This is a static GitHub Pages homepage draft for `https://ustczzl.github.io/`.
It replaces the current AcademicPages template front page with a single-page research profile focused on papers, videos, code, CV, and contact links.

## Files

- `index.html` - homepage content and SEO metadata
- `styles.css` - responsive layout and visual system
- `script.js` - mobile menu, publication search/filter/year controls, BibTeX copy, and visitor map logic
- `feed.xml` - RSS feed for research news
- `assets/data/publications.json` - generated publication data
- `assets/data/publications.bib` - generated BibTeX export
- `assets/data/news.json` - editable news source
- `assets/data/publication-links.json` - one entry per paper, keyed by lowercase DOI: cover image, alt text, figure number, and arXiv/project/code/video links preserved during publication sync
- `assets/publications/pub-*.jpg` - paper covers, each cropped from a figure in that paper (960 x 640, 3:2)
- `assets/data/homepage-config.json` - research topics, verified corresponding-author DOIs, and featured GitHub repositories
- `assets/data/projects.json` - generated GitHub project metadata
- `assets/data/profile.json` - generated public ORCID employment and education records
- `assets/data/sync-status.json` - generated daily source status and research-record metrics
- `scripts/sync-homepage.mjs` - refreshes publications, projects, research metrics, BibTeX, RSS, homepage statistics, and news
- `scripts/add-news.mjs` - adds an immediate acceptance/news item before DBLP has indexed the paper
- `.github/workflows/sync-homepage.yml` - GitHub Actions workflow that refreshes verified homepage data every day or on manual dispatch
- `assets/hero-local-observation.jpg` - robot experiment image used for link previews (Open Graph)
- `assets/video-*.jpg` - local YouTube cover images for the video cards
- `robots.txt` and `sitemap.xml` - search engine helpers

## Deploy

Place these files at the root of the `USTCzzl.github.io` repository and push to GitHub Pages. No build command is required.

The included GitHub Actions workflow runs `node scripts/sync-homepage.mjs` every day at 00:17 UTC (08:17 Asia/Singapore) and commits the generated page only when data changed. You can also run it manually from the Actions tab.

## Homepage sync workflow

Initialize or refresh all source-backed homepage records:

```bash
node scripts/sync-homepage.mjs
```

Add immediate acceptance news before DBLP has indexed the paper:

```bash
node scripts/add-news.mjs \
  --person "Student Name" \
  --role "first author" \
  --title "Paper Title" \
  --venue "ICRA 2026" \
  --date "2026-06-13" \
  --link "https://doi.org/..."
```

DBLP remains the primary bibliography. ORCID and the ORCID-linked OpenAlex author record discover newer DOI records before DBLP indexes them, and Crossref supplies the canonical metadata. GitHub supplies current metadata for the configured featured repositories. The generated homepage groups journal articles, conference papers, and preprints separately, updates the recent-paper spotlight and the five latest news items, rebuilds the Research record metrics, refreshes project activity, and records the daily source-check date.

### Research topics

Edit the three topics and their paper links under `research` in `assets/data/homepage-config.json`. Each link uses a DOI and a short label. The sync checks the publication's author list and shows a link only if Zhangli Zhou is listed first or the DOI is on the verified `correspondingAuthorDois` list. Add a DOI to that list only after confirming the corresponding author. These choices do not filter the full Publications section. Run `node scripts/sync-homepage.mjs --local-only` to regenerate the page.

### Adding a cover for a new paper

A paper found by the daily sync has no cover yet. It appears with a plain venue placeholder, the spotlight keeps showing the newest paper that does have a cover, and the Actions log prints a `No cover figure yet` warning with the DOI. To add one:

1. Crop a representative figure (or one panel of it) from the paper to 3:2, export it at 960 x 640, and save it as `assets/publications/<id>.jpg`. The `<id>` is the paper's `id` in `assets/data/publications.json`. Fill the frame; do not letterbox.
2. Add an entry to `assets/data/publication-links.json`:

```json
"doi:10.1109/xxxx.2027.1234567": {
  "id": "pub-the-paper-title",
  "project": "https://...",
  "image": "assets/publications/pub-the-paper-title.jpg",
  "imageAlt": "What the figure shows",
  "imageSource": "Figure 1"
}
```

3. Run `node scripts/sync-homepage.mjs --local-only` to rebuild the page without any network requests.

The script never borrows an image from another paper. Edit paper cards through these files and the templates in `scripts/sync-homepage.mjs`, because the daily sync regenerates that part of `index.html`. The Selected papers section is plain HTML and can be edited directly.

Experience and education are refreshed from public ORCID records when those lists contain entries. ORCID currently returns no public employment or education entries, so the existing verified CV text is preserved. Research themes, contact details, and selected demo videos remain manually maintained because no current public source can update them reliably without risking false profile information.

## Suggested next edits

- Add PDF files under `assets/papers/` and link them from `assets/data/publication-links.json`.
- Add `assets/Zhangli_Zhou_CV.pdf` and change the CV text link into a download link.
- Replace or reorder demo video cover images once the final YouTube list is chosen.
- Keep the appointment title and education entries current if they change; automated sources do not currently provide these verified fields.

## Visitor analytics

On `https://ustczzl.github.io/`, each page load makes one asynchronous request to [Vercount](https://www.vercount.one/) for site views and estimated unique visitors. The request sends the canonical homepage URL and a new-visitor flag. It omits query strings, fragments and credentials. Like any request, it exposes the client's IP address to the provider.

The browser stores a one-year expiry for the new-visitor flag after a successful request. Clearing or disabling local storage, blocking the request or switching devices can affect the estimates. The separate browser view count continues to use `zzl-homepage-local-visits`. Local previews skip the public counter. If the service is unavailable, the site displays “Unavailable” and the local count and map work independently. The old Glitch badge has no history stored in this repository.

The map shows the lab and the current visitor's estimated location.

- Primary IP lookup: `https://ipwho.is/`
- Fallback IP lookup: `https://ipapi.co/json/`
- Interactive map library: Leaflet 1.9.4 with OpenStreetMap tiles

The map library and IP lookup load only when the visitor scrolls near the `Visitors` section. The daily publication sync leaves this section intact.

## Data sources used for this draft

- Existing homepage: `https://ustczzl.github.io/`
- ICR group people page: `https://ustc-icr.github.io/people.html`
- DBLP author page: `https://dblp.org/pid/314/6823`
- Google Scholar profile link from the old homepage: `https://scholar.google.com/citations?user=cluMJl4AAAAJ&hl=en`
- GitHub public profile and repository names: `https://github.com/USTCzzl`
- Academic website inspiration and visitor-map options: The Academic Designer, Rice Graduate and Postdoctoral Studies, AcademicPages visitor-map discussion, ClustrMaps tutorials, MapMyVisitors.
