# NASA near-Earth asteroid tracker

**Live demo: https://kulraj69.github.io/nasa-asteroid-tracker/**

The live page fetches NASA NeoWs in your browser (date range, filters, CSV export, your own API key), and falls back to a saved snapshot if the shared DEMO_KEY is rate limited. Note: `asteroid_tracker.py` writes a static `docs/index.html`; the live app in that file replaces it, so regenerate only into another folder.

Pulls the weekly close-approach feed from NASA's NeoWs API and builds a static dashboard
(`docs/index.html`) plus machine-readable `docs/neo_week.json`.

## Run

```bash
pip install -r requirements.txt
NASA_API_KEY=your_key python asteroid_tracker.py            # DEMO_KEY is used if unset (rate limited)
python asteroid_tracker.py --from-file data/sample_feed.json --start 2026-12-09   # offline, saved real payload
```

Free API key: https://api.nasa.gov. Open `docs/index.html` in a browser (works on GitHub Pages from `/docs`).

## Real-data result (NeoWs, 2026-12-09 to 2026-12-15, fetched 2026-12-09)

- 35 close approaches, 5 flagged "potentially hazardous" by NASA
- Closest: 2010 VQ at 4.56 lunar distances (about 1.75M km), ~12 m wide
- Biggest: 2007 WB5, ~648 m (NeoWs mean of its min/max diameter estimate)
- Fastest: 2011 YL63, 36.3 km/s
- None passes inside the Moon's orbit this week

The saved payload is `data/sample_feed.json`; the tests run on it, so they do not need network.

## Tests

```bash
pip install -r requirements-dev.txt && pytest
```

6 tests: parsing/sorting, summary stats, empty feed, HTML escaping, parsing the real saved payload, offline CLI run.

## Caveats

- Diameters are NASA's estimate range averaged; they are estimates, not measurements.
- "Hazardous" is NASA's flag (size and orbit-based), not a statement about an impact risk.
- Data is one week, one fetch. This is a viewer, not a risk model.
