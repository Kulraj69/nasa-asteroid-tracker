import json, pathlib, sys
sys.path.insert(0, str(pathlib.Path(__file__).parent.parent))
import asteroid_tracker as t

FIX = pathlib.Path(__file__).parent.parent / "data" / "sample_feed.json"


def mini():
    def obj(name, miss, haz, dmin, dmax, v):
        return {"name": name, "is_potentially_hazardous_asteroid": haz, "nasa_jpl_url": "http://x/" + name,
                "estimated_diameter": {"meters": {"estimated_diameter_min": dmin, "estimated_diameter_max": dmax}},
                "close_approach_data": [{"close_approach_date_full": "2026-Dec-09 10:00",
                    "relative_velocity": {"kilometers_per_second": str(v)},
                    "miss_distance": {"lunar": str(miss / 384400), "kilometers": str(miss)}}]}
    return {"near_earth_objects": {"2026-12-09": [obj("(A)", 900000, True, 100, 300, 20.5), obj("(B)", 100000, False, 10, 20, 5.1)]}}


def test_parse_sorts_closest_first_and_flattens():
    rows = t.parse_feed(mini())
    assert [r["name"] for r in rows] == ["B", "A"]
    assert rows[1]["diam_m"] == 200 and rows[1]["hazardous"] is True
    assert rows[0]["miss_lunar"] == 0.26


def test_summary():
    s = t.summarize(t.parse_feed(mini()))
    assert s["count"] == 2 and s["hazardous"] == 1 and s["inside_moon_orbit"] == 1
    assert s["biggest"]["name"] == "A" and s["fastest"]["speed_kms"] == 20.5


def test_empty_summary():
    assert t.summarize([]) == dict(count=0, hazardous=0)


def test_html_escapes_names():
    rows = t.parse_feed(mini()); rows[0]["name"] = "<script>"
    assert "<script>" not in t.render_html(rows, t.summarize(rows), "x")


def test_real_nasa_sample_parses():
    rows = t.parse_feed(json.load(open(FIX)))
    assert len(rows) > 5 and all(r["miss_km"] > 0 and r["diam_m"] > 0 for r in rows)
    assert rows == sorted(rows, key=lambda r: r["miss_km"])


def test_cli_offline(tmp_path):
    rows = t.main(["--from-file", str(FIX), "--out", str(tmp_path)])
    assert (tmp_path / "index.html").exists() and (tmp_path / "neo_week.json").exists() and rows
