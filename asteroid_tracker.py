"""Near-Earth asteroid tracker: NASA NeoWs weekly feed -> JSON + static HTML dashboard.

Usage: NASA_API_KEY=xxx python asteroid_tracker.py [--start YYYY-MM-DD] [--days 7] [--out docs]
DEMO_KEY works but is rate limited.
"""
import argparse, datetime as dt, html, json, os
from pathlib import Path

import requests

FEED = "https://api.nasa.gov/neo/rest/v1/feed"
LUNAR_KM = 384_400


def fetch_feed(start: dt.date, days: int, key: str) -> dict:
    end = start + dt.timedelta(days=days - 1)
    r = requests.get(FEED, timeout=60, params=dict(start_date=start, end_date=end, api_key=key))
    r.raise_for_status()
    return r.json()


def parse_feed(payload: dict) -> list[dict]:
    """Flatten the NeoWs payload into one row per asteroid close approach, closest first."""
    rows = []
    for objs in payload["near_earth_objects"].values():
        for o in objs:
            ca = o["close_approach_data"][0]
            d = o["estimated_diameter"]["meters"]
            rows.append(dict(
                name=o["name"].replace("(", "").replace(")", "").strip(),
                date=ca["close_approach_date_full"],
                diam_m=round((d["estimated_diameter_min"] + d["estimated_diameter_max"]) / 2),
                speed_kms=round(float(ca["relative_velocity"]["kilometers_per_second"]), 2),
                miss_lunar=round(float(ca["miss_distance"]["lunar"]), 2),
                miss_km=round(float(ca["miss_distance"]["kilometers"])),
                hazardous=bool(o["is_potentially_hazardous_asteroid"]),
                url=o["nasa_jpl_url"],
            ))
    return sorted(rows, key=lambda x: x["miss_km"])


def summarize(rows: list[dict]) -> dict:
    if not rows:
        return dict(count=0, hazardous=0)
    biggest = max(rows, key=lambda x: x["diam_m"])
    fastest = max(rows, key=lambda x: x["speed_kms"])
    return dict(
        count=len(rows),
        hazardous=sum(r["hazardous"] for r in rows),
        closest=dict(name=rows[0]["name"], miss_lunar=rows[0]["miss_lunar"]),
        biggest=dict(name=biggest["name"], diam_m=biggest["diam_m"]),
        fastest=dict(name=fastest["name"], speed_kms=fastest["speed_kms"]),
        inside_moon_orbit=sum(r["miss_lunar"] < 1 for r in rows),
    )


def render_html(rows: list[dict], summary: dict, label: str) -> str:
    esc = html.escape
    tr = "".join(
        f"<tr class='{'haz' if x['hazardous'] else ''}'><td><a href='{esc(x['url'])}'>{esc(x['name'])}</a></td>"
        f"<td>{esc(x['date'])}</td><td>{x['diam_m']}</td><td>{x['speed_kms']}</td><td>{x['miss_lunar']}</td>"
        f"<td>{'HAZARDOUS' if x['hazardous'] else ''}</td></tr>" for x in rows)
    bars = "".join(
        f"<div class='b'><span>{esc(x['name'])}</span><i style='width:{min(100, x['miss_lunar'] * 2)}%'></i></div>"
        for x in rows[:15])
    return f"""<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1">
<title>NEO tracker</title><style>
body{{background:#0b0f1a;color:#dde;font:14px system-ui;margin:2em;max-width:1000px}}table{{border-collapse:collapse;width:100%}}
td,th{{padding:6px 10px;border-bottom:1px solid #223;text-align:left}}tr.haz td{{color:#ff7b72;font-weight:600}}a{{color:#79c0ff}}
.b{{display:flex;align-items:center;gap:8px;margin:2px 0}}.b span{{width:140px}}.b i{{display:block;height:10px;background:#58a6ff}}</style>
<h1>Near-Earth asteroids {esc(label)}</h1>
<p>{summary['count']} objects, {summary['hazardous']} flagged potentially hazardous by NASA,
{summary.get('inside_moon_orbit', 0)} passing inside the Moon's orbit. Source: NASA NeoWs.</p>
<h3>Closest 15 (miss distance in lunar distances, bar scale 50 LD)</h3>{bars}
<h3>All objects</h3><table><tr><th>Name<th>Approach (UTC)<th>Diameter m<th>Speed km/s<th>Miss (LD)<th>Flag</tr>{tr}</table>"""


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--start", type=dt.date.fromisoformat, default=dt.date.today())
    ap.add_argument("--days", type=int, default=7, help="1-7 (NeoWs limit)")
    ap.add_argument("--out", default="docs")
    ap.add_argument("--from-file", help="use a saved NeoWs JSON payload instead of the API")
    a = ap.parse_args(argv)
    if not 1 <= a.days <= 7:
        ap.error("--days must be 1-7")
    payload = json.load(open(a.from_file)) if a.from_file else fetch_feed(a.start, a.days, os.environ.get("NASA_API_KEY", "DEMO_KEY"))
    rows = parse_feed(payload)
    summary = summarize(rows)
    out = Path(a.out); out.mkdir(exist_ok=True)
    label = f"{a.start} + {a.days} days"
    (out / "neo_week.json").write_text(json.dumps(dict(rows=rows, summary=summary), indent=1))
    (out / "index.html").write_text(render_html(rows, summary, label))
    print(json.dumps(summary)); return rows


if __name__ == "__main__":
    main()
