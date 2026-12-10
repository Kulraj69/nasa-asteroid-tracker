/* Close-approach briefing. Measurements come only from NeoWs payloads.
   Missing fields stay empty. Familiar-object comparisons are labeled scales. */
(function () {
  "use strict";

  const LUNAR_KM = 384400;
  const FEED_URL = "https://api.nasa.gov/neo/rest/v1/feed";
  const LOOKUP_URL = "https://api.nasa.gov/neo/rest/v1/neo/";
  const SNAPSHOT_FEED_URL = "snapshot_feed.json";
  const SNAPSHOT_ROWS_URL = "neo_week.json";
  const DEMO_KEY_NAME = "DEMO_KEY";
  const STORAGE_KEY = "neokey";
  const DAYS_MIN = 1;
  const DAYS_MAX = 7;
  const DEFAULT_DAYS = 7;
  const FETCH_TIMEOUT_MS = 20000;
  const DAY_MS = 86400000;
  const CHART_HEIGHT = 420;
  const CHART_HEIGHT_COMPACT = 360;
  const COMPACT_WIDTH = 640;
  const LOG_BAR_RATIO = 15;
  const SIZE_REFERENCES = [
    { label: "an adult", meters: 1.7, detail: "about 1.7 m tall" },
    { label: "a city bus", meters: 12, detail: "about 12 m long" },
    { label: "a Boeing 747", meters: 76, detail: "about 76 m long" },
    { label: "a football pitch", meters: 105, detail: "about 105 m long" },
    { label: "the Washington Monument", meters: 169, detail: "169 m" },
    { label: "the Eiffel Tower", meters: 330, detail: "330 m with the antenna" },
    { label: "the Empire State Building", meters: 443, detail: "443 m to the tip" },
    { label: "One World Trade Center", meters: 541, detail: "541 m" },
    { label: "the Burj Khalifa", meters: 828, detail: "828 m" },
  ];
  const SPEED_REFERENCES = [
    { label: "a jet airliner at cruise", kms: 0.25, detail: "about 0.25 km/s" },
    { label: "the speed of sound", kms: 0.343, detail: "about 0.34 km/s" },
    { label: "the International Space Station", kms: 7.66, detail: "about 7.66 km/s" },
    { label: "escape speed from Earth's surface", kms: 11.2, detail: "11.2 km/s" },
  ];
  const MONTH_INDEX = {
    Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5,
    Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11,
  };
  const SORT_DIRECTION = { miss: "ascending", speed: "descending", size: "descending", date: "ascending" };

  const $ = (id) => document.getElementById(id);
  const startInput = $("start");
  const daysInput = $("days");
  const keyInput = $("key");
  const liveBtn = $("live");
  const snapBtn = $("snap");
  const banner = $("banner");
  const lede = $("lede");
  const kpis = $("kpis");
  const chartHost = $("chart");
  const scaleTitle = $("scale-title");
  const scaleSummary = $("scale-summary");
  const scales = $("scales");
  const countEl = $("count");
  const rowsEl = $("rows");
  const emptyEl = $("empty");
  const qInput = $("q");
  const dayInput = $("day");
  const sizeInput = $("size");
  const distInput = $("dist");
  const hazInput = $("haz");
  const csvBtn = $("csv");
  const drawer = $("drawer");
  const drawerTitle = $("drawer-title");
  const drawerBody = $("drawer-body");
  const main = $("main");

  const state = {
    rows: [],
    source: "loading",
    fetchedAt: null,
    windowStart: null,
    windowEnd: null,
    notice: null,
    loading: false,
    ready: false,
    selectedKey: null,
    sort: "miss",
    orbits: {},
    loadToken: 0,
  };

  let daySignature = "";
  let chartWidth = 0;
  let returnIndex = null;
  let returnWhere = "row";
  let drawerKey = null;

  function readStoredKey() {
    try {
      return localStorage.getItem(STORAGE_KEY) || "";
    } catch (err) {
      return "";
    }
  }

  function storeKey(value) {
    try {
      localStorage.setItem(STORAGE_KEY, value);
    } catch (err) {
      /* private mode can reject storage; the field still works for this load */
    }
  }

  function activeKey() {
    const typed = keyInput.value.trim();
    return typed || DEMO_KEY_NAME;
  }

  function esc(value) {
    return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    }[ch]));
  }

  function finite(value) {
    const number = typeof value === "number" ? value : Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function trimNumber(value, digits) {
    const number = finite(value);
    if (number == null) return null;
    return number.toLocaleString("en-US", { maximumFractionDigits: digits });
  }

  function fixedNumber(value, digits) {
    const number = finite(value);
    if (number == null) return "—";
    return number.toLocaleString("en-US", {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
  }

  function metersText(value) {
    const number = finite(value);
    if (number == null) return null;
    const digits = Math.abs(number) >= 100 ? 0 : 1;
    return trimNumber(number, digits) + " m";
  }

  function formatDay(iso) {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || "—";
    const [year, month, day] = iso.split("-").map(Number);
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: "UTC",
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(new Date(Date.UTC(year, month - 1, day)));
  }

  function formatUtcStamp(date) {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: "UTC",
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(date) + " UTC";
  }

  function formatEpoch(epoch, withYear) {
    if (epoch == null) return null;
    const options = {
      timeZone: "UTC",
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    };
    if (withYear) options.year = "numeric";
    return new Intl.DateTimeFormat("en-GB", options).format(new Date(epoch));
  }

  function parseNeoDate(value) {
    if (typeof value !== "string") return null;
    const match = /^(\d{4})-([A-Za-z]{3})-(\d{1,2})(?:[ T](\d{2}):(\d{2}))?/.exec(value.trim());
    if (!match || MONTH_INDEX[match[2]] == null) return null;
    const epoch = Date.UTC(+match[1], MONTH_INDEX[match[2]], +match[3], +(match[4] || 0), +(match[5] || 0));
    return Number.isFinite(epoch) ? epoch : null;
  }

  function isoFromEpoch(epoch) {
    if (epoch == null) return null;
    return new Date(epoch).toISOString().slice(0, 10);
  }

  function rowKey(row) {
    return row.id || [row.name, row.date, row.miss_km].join("|");
  }

  function safeHttpUrl(url) {
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
      return parsed.href;
    } catch (err) {
      return null;
    }
  }

  function roundHalfAway(value, digits) {
    const number = finite(value);
    if (number == null) return null;
    const factor = 10 ** digits;
    return Math.round(number * factor) / factor;
  }

  function parseApproachObject(object) {
    const approach = object && object.close_approach_data && object.close_approach_data[0];
    if (!approach || !approach.miss_distance || !approach.relative_velocity) return null;
    const meters = object.estimated_diameter && object.estimated_diameter.meters;
    const minM = meters ? finite(meters.estimated_diameter_min) : null;
    const maxM = meters ? finite(meters.estimated_diameter_max) : null;
    const epochField = finite(approach.epoch_date_close_approach);
    const epoch = epochField != null
      ? epochField
      : parseNeoDate(approach.close_approach_date_full || approach.close_approach_date);
    const dateIso = typeof approach.close_approach_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(approach.close_approach_date)
      ? approach.close_approach_date
      : isoFromEpoch(epoch);
    const rawName = typeof object.name === "string" ? object.name.trim() : "Unnamed";
    return {
      id: object.id ? String(object.id) : null,
      name: rawName,
      date: approach.close_approach_date_full || approach.close_approach_date || "",
      date_iso: dateIso,
      epoch,
      diam_min_m: minM,
      diam_max_m: maxM,
      diam_m: minM != null && maxM != null ? Math.round((minM + maxM) / 2) : null,
      speed_kms: roundHalfAway(approach.relative_velocity.kilometers_per_second, 2),
      speed_kmh: finite(approach.relative_velocity.kilometers_per_hour),
      speed_mph: finite(approach.relative_velocity.miles_per_hour),
      miss_lunar: roundHalfAway(approach.miss_distance.lunar, 2),
      miss_km: roundHalfAway(approach.miss_distance.kilometers, 0),
      miss_au: finite(approach.miss_distance.astronomical),
      miss_mi: finite(approach.miss_distance.miles),
      hazardous: Boolean(object.is_potentially_hazardous_asteroid),
      sentry: typeof object.is_sentry_object === "boolean" ? object.is_sentry_object : null,
      abs_mag: finite(object.absolute_magnitude_h),
      orbiting_body: approach.orbiting_body || null,
      url: object.nasa_jpl_url || null,
    };
  }

  function parseFeed(payload) {
    const days = payload && payload.near_earth_objects;
    if (!days || typeof days !== "object") {
      throw new Error("The NeoWs payload did not include close approaches");
    }
    const rows = [];
    for (const objects of Object.values(days)) {
      if (!Array.isArray(objects)) continue;
      for (const object of objects) {
        const row = parseApproachObject(object);
        if (row && row.miss_km != null && row.miss_lunar != null) rows.push(row);
      }
    }
    return rows;
  }

  function parseSummaryFile(payload) {
    const source = Array.isArray(payload && payload.rows) ? payload.rows : [];
    return source.map((row, index) => {
      const epoch = parseNeoDate(row.date);
      return {
        id: row.id ? String(row.id) : null,
        name: row.name || "Unnamed",
        date: row.date || "",
        date_iso: isoFromEpoch(epoch),
        epoch,
        diam_min_m: null,
        diam_max_m: null,
        diam_m: finite(row.diam_m),
        speed_kms: finite(row.speed_kms),
        speed_kmh: null,
        speed_mph: null,
        miss_lunar: finite(row.miss_lunar),
        miss_km: finite(row.miss_km),
        miss_au: null,
        miss_mi: null,
        hazardous: Boolean(row.hazardous),
        sentry: null,
        abs_mag: null,
        orbiting_body: null,
        url: row.url || null,
        fallbackIndex: index,
      };
    }).filter((row) => row.miss_km != null);
  }

  function windowFromPayload(payload) {
    const self = payload && payload.links && payload.links.self;
    if (typeof self === "string") {
      try {
        const parsed = new URL(self);
        const start = parsed.searchParams.get("start_date");
        const end = parsed.searchParams.get("end_date");
        if (start && end) return { start, end };
      } catch (err) {
        /* fall through to the day keys */
      }
    }
    const days = Object.keys((payload && payload.near_earth_objects) || {}).sort();
    if (days.length) return { start: days[0], end: days[days.length - 1] };
    return null;
  }

  function windowFromRows(rows) {
    const days = rows.map((row) => row.date_iso).filter(Boolean).sort();
    if (!days.length) return null;
    return { start: days[0], end: days[days.length - 1] };
  }

  function explainStatus(status) {
    if (status === 429) return "NASA rate limit reached for this key";
    if (status === 403 || status === 401) return "NASA rejected the API key";
    return "NASA returned status " + status;
  }

  function selectedWindow() {
    const start = startInput.value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) {
      throw new Error("Choose a start date.");
    }
    const days = Number(daysInput.value);
    if (!Number.isInteger(days) || days < DAYS_MIN || days > DAYS_MAX) {
      throw new Error("Days must be from 1 to 7.");
    }
    const startMs = Date.parse(start + "T00:00:00Z");
    const end = new Date(startMs + (days - 1) * DAY_MS).toISOString().slice(0, 10);
    return { start, end, days };
  }

  function spanDays(start, end) {
    const ms = Date.parse(end + "T00:00:00Z") - Date.parse(start + "T00:00:00Z");
    if (!Number.isFinite(ms) || ms < 0) return DEFAULT_DAYS;
    return Math.min(DAYS_MAX, Math.max(DAYS_MIN, Math.round(ms / DAY_MS) + 1));
  }

  async function fetchJson(url, options) {
    const response = await fetch(url, options);
    if (!response.ok) {
      const error = new Error(explainStatus(response.status));
      error.status = response.status;
      throw error;
    }
    return response.json();
  }

  function setBusy(isBusy) {
    state.loading = isBusy;
    document.body.classList.toggle("is-busy", isBusy);
    main.setAttribute("aria-busy", isBusy ? "true" : "false");
    liveBtn.disabled = isBusy;
    snapBtn.disabled = isBusy;
    liveBtn.textContent = isBusy ? "Loading…" : "Load live";
  }

  function applyData(rows, meta) {
    state.rows = rows;
    state.ready = true;
    state.source = meta.source;
    state.fetchedAt = meta.fetchedAt;
    state.windowStart = meta.window ? meta.window.start : null;
    state.windowEnd = meta.window ? meta.window.end : null;
    state.notice = meta.notice;
    state.selectedKey = rows.length ? rowKey(closestRow(rows)) : null;
    drawerKey = null;
    if (drawer.open) {
      returnIndex = null;
      drawer.close();
    }
    if (meta.syncControls && meta.window) {
      startInput.value = meta.window.start;
      const span = String(spanDays(meta.window.start, meta.window.end));
      if ([...daysInput.options].some((option) => option.value === span)) daysInput.value = span;
    }
    fillDays(rows);
    render();
  }

  async function loadLive() {
    const token = ++state.loadToken;
    storeKey(keyInput.value.trim());
    let requested;
    try {
      requested = selectedWindow();
    } catch (err) {
      state.notice = { tone: "error", text: err.message };
      renderBanner();
      return;
    }
    setBusy(true);
    state.notice = null;
    renderBanner();
    $("fresh-value").textContent = "Requesting NeoWs…";
    $("fresh-window").textContent = formatDay(requested.start) + " – " + formatDay(requested.end);
    try {
      const url = FEED_URL
        + "?start_date=" + encodeURIComponent(requested.start)
        + "&end_date=" + encodeURIComponent(requested.end)
        + "&api_key=" + encodeURIComponent(activeKey());
      const payload = await fetchJson(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
      if (token !== state.loadToken) return;
      const rows = parseFeed(payload);
      const reported = windowFromPayload(payload) || { start: requested.start, end: requested.end };
      applyData(rows, {
        source: "live",
        fetchedAt: new Date(),
        window: reported,
        notice: null,
        syncControls: false,
      });
    } catch (err) {
      if (token !== state.loadToken) return;
      const reason = err.name === "TimeoutError" ? "the NeoWs request timed out" : (err.message || "the NeoWs feed could not be reached");
      await loadSnapshot({
        intentional: false,
        reason,
        token,
      });
    } finally {
      if (token === state.loadToken) setBusy(false);
    }
  }

  async function loadSnapshot(options) {
    const token = options.token || ++state.loadToken;
    const intentional = Boolean(options.intentional);
    if (intentional) setBusy(true);
    try {
      let loaded = false;
      try {
        const payload = await fetchJson(SNAPSHOT_FEED_URL, { cache: "no-cache" });
        if (token !== state.loadToken) return;
        const rows = parseFeed(payload);
        const window = windowFromPayload(payload) || windowFromRows(rows);
        const reason = options.reason;
        applyData(rows, {
          source: "snapshot",
          fetchedAt: null,
          window,
          syncControls: intentional,
          notice: intentional
            ? { tone: "info", text: "Showing the saved NeoWs snapshot shipped with this page. It is the real feed stored in the repository, not a new request." }
            : { tone: "warn", text: "Showing the saved NeoWs snapshot because the live feed failed: " + reason + ". Add your own free key above if the shared demo key is rate limited." },
        });
        loaded = true;
      } catch (err) {
        if (token !== state.loadToken) return;
      }
      if (loaded || token !== state.loadToken) return;
      try {
        const payload = await fetchJson(SNAPSHOT_ROWS_URL, { cache: "no-cache" });
        if (token !== state.loadToken) return;
        const rows = parseSummaryFile(payload);
        applyData(rows, {
          source: "rows",
          fetchedAt: null,
          window: windowFromRows(rows),
          syncControls: intentional,
          notice: {
            tone: "warn",
            text: "Showing the saved summary (neo_week.json). Diameter ranges, absolute magnitude, and Sentry status are not in that summary. " + (options.reason ? "Live feed: " + options.reason + "." : ""),
          },
        });
      } catch (err) {
        if (token !== state.loadToken) return;
        applyData([], {
          source: "error",
          fetchedAt: null,
          window: null,
          notice: {
            tone: "error",
            text: "The live NeoWs feed and the saved snapshot could not be loaded. " + (options.reason ? options.reason + ". " : "") + "Check the connection and try again.",
          },
        });
      }
    } finally {
      if (intentional && token === state.loadToken) setBusy(false);
    }
  }

  function fillDays(rows) {
    const counts = new Map();
    for (const row of rows) {
      if (!row.date_iso) continue;
      counts.set(row.date_iso, (counts.get(row.date_iso) || 0) + 1);
    }
    const days = [...counts.keys()].sort();
    const signature = days.map((day) => day + ":" + counts.get(day)).join("|");
    if (signature === daySignature) return;
    const current = dayInput.value;
    const options = ['<option value="">All days</option>'].concat(days.map((day) => {
      return '<option value="' + esc(day) + '">' + esc(formatDay(day)) + " (" + counts.get(day) + ")</option>";
    }));
    dayInput.innerHTML = options.join("");
    if (days.includes(current)) dayInput.value = current;
    daySignature = signature;
  }

  function readFilters() {
    return {
      q: qInput.value.trim().toLowerCase(),
      day: dayInput.value,
      minSize: Number(sizeInput.value) || 0,
      maxLd: Number(distInput.value) || 0,
      haz: hazInput.checked,
      sort: state.sort,
    };
  }

  function applyFilters(rows, filters) {
    const view = rows.filter((row) => {
      if (filters.haz && !row.hazardous) return false;
      if (filters.day && row.date_iso !== filters.day) return false;
      if (filters.minSize && (row.diam_m == null || row.diam_m < filters.minSize)) return false;
      if (filters.maxLd && (row.miss_lunar == null || row.miss_lunar > filters.maxLd)) return false;
      if (filters.q) {
        const haystack = (row.name + " " + (row.id || "")).toLowerCase();
        if (!haystack.includes(filters.q)) return false;
      }
      return true;
    });
    const direction = {
      miss: (a, b) => a.miss_km - b.miss_km,
      speed: (a, b) => (b.speed_kms ?? -1) - (a.speed_kms ?? -1),
      size: (a, b) => (b.diam_m ?? -1) - (a.diam_m ?? -1),
      date: (a, b) => (a.epoch ?? Number.MAX_SAFE_INTEGER) - (b.epoch ?? Number.MAX_SAFE_INTEGER) || a.name.localeCompare(b.name),
    };
    return view.sort(direction[filters.sort] || direction.miss);
  }

  function closestRow(rows) {
    return rows.reduce((best, row) => (row.miss_km < best.miss_km ? row : best));
  }

  function maxBy(rows, read) {
    let best = null;
    for (const row of rows) {
      const value = read(row);
      if (value == null) continue;
      if (!best || value > read(best)) best = row;
    }
    return best;
  }

  function renderBanner() {
    if (!state.notice) {
      banner.hidden = true;
      banner.textContent = "";
      banner.className = "banner";
      return;
    }
    banner.hidden = false;
    banner.className = "banner is-" + (state.notice.tone === "error" ? "error" : state.notice.tone === "info" ? "info" : "warn");
    banner.textContent = state.notice.text;
  }

  function renderFreshness() {
    const value = $("fresh-value");
    const windowText = $("fresh-window");
    if (!state.ready) {
      value.textContent = state.loading ? "Requesting NeoWs…" : "Loading…";
      windowText.textContent = "The live feed is requested first. If NASA is unavailable, the saved snapshot is used.";
      return;
    }
    if (state.source === "live" && state.fetchedAt) {
      value.textContent = "Live · " + formatUtcStamp(state.fetchedAt);
    } else if (state.source === "error") {
      value.textContent = "Unavailable";
    } else if (state.source === "rows") {
      value.textContent = "Saved summary";
    } else {
      value.textContent = "Saved snapshot";
    }
    if (state.windowStart && state.windowEnd) {
      const stamp = state.source === "live" ? "" : " No live fetch time on this file.";
      windowText.textContent = formatDay(state.windowStart) + " – " + formatDay(state.windowEnd) + "." + stamp;
    } else if (state.source === "error") {
      windowText.textContent = "Neither the live feed nor the saved files loaded.";
    } else {
      windowText.textContent = "No approach dates in this response.";
    }
  }

  function renderLede(rows) {
    if (!state.ready) {
      lede.textContent = "Loading close approaches…";
      return;
    }
    if (!rows.length) {
      lede.textContent = state.source === "error"
        ? "No close-approach data is available."
        : "NASA returned no close approaches for this window.";
      return;
    }
    const hazardous = rows.filter((row) => row.hazardous).length;
    const inside = rows.filter((row) => row.miss_lunar < 1).length;
    const nearest = closestRow(rows);
    const noun = rows.length === 1 ? "known near-Earth asteroid has" : "known near-Earth asteroids have";
    const haz = hazardous === 1 ? "1 is flagged potentially hazardous by NASA." : hazardous + " are flagged potentially hazardous by NASA.";
    const moon = inside === 0
      ? "None passes inside the Moon's orbit."
      : inside === 1
        ? "1 passes inside the Moon's orbit."
        : inside + " pass inside the Moon's orbit.";
    const when = state.windowStart && state.windowEnd
      ? "Between " + formatDay(state.windowStart) + " and " + formatDay(state.windowEnd) + ", "
      : "";
    lede.textContent = when + rows.length + " " + noun + " a close approach in this window. "
      + haz + " " + moon + " The closest, " + nearest.name + ", misses by "
      + fixedNumber(nearest.miss_lunar, 2) + " lunar distances.";
  }

  function kpi(value, unit, label, note, extraClass) {
    return '<article class="kpi' + (extraClass ? " " + extraClass : "") + '">'
      + '<b class="kpi-value">' + esc(value) + (unit ? '<span class="unit">' + esc(unit) + "</span>" : "") + "</b>"
      + '<span class="kpi-label">' + esc(label) + "</span>"
      + '<p class="kpi-note">' + esc(note) + "</p>"
      + "</article>";
  }

  function renderKpis(rows) {
    if (!state.ready) {
      kpis.innerHTML = [
        kpi("—", "", "Close approaches", "Waiting for NeoWs", ""),
        kpi("—", "", "Potentially hazardous", "NASA flag", ""),
        kpi("—", "", "Closest miss", "Lunar distances", ""),
        kpi("—", "", "Largest estimate", "Midpoint diameter", ""),
        kpi("—", "", "Fastest", "Relative speed", ""),
        kpi("—", "", "Inside the Moon's orbit", "Miss under 1 lunar distance", ""),
      ].join("");
      return;
    }
    if (!rows.length) {
      kpis.innerHTML = [
        kpi("0", "", "Close approaches", "In this window", ""),
        kpi("0", "", "Potentially hazardous", "NASA flag", ""),
        kpi("—", "", "Closest miss", "No approaches", ""),
        kpi("—", "", "Largest estimate", "Midpoint diameter", ""),
        kpi("—", "", "Fastest", "Relative speed", ""),
        kpi("0", "", "Inside the Moon's orbit", "Miss under 1 lunar distance", ""),
      ].join("");
      return;
    }
    const nearest = closestRow(rows);
    const largest = maxBy(rows, (row) => row.diam_m);
    const fastest = maxBy(rows, (row) => row.speed_kms);
    const hazardous = rows.filter((row) => row.hazardous).length;
    const inside = rows.filter((row) => row.miss_lunar < 1).length;
    kpis.innerHTML = [
      kpi(String(rows.length), "", "Close approaches", "In this window", ""),
      kpi(String(hazardous), "", "Potentially hazardous", "NASA flag", hazardous ? "is-hazard" : ""),
      kpi(fixedNumber(nearest.miss_lunar, 2), "LD", "Closest miss", nearest.name + " · " + trimNumber(nearest.miss_km, 0) + " km", ""),
      kpi(largest ? trimNumber(largest.diam_m, 0) : "—", largest ? "m" : "", "Largest estimate", largest ? largest.name + " · midpoint" : "No diameter", ""),
      kpi(fastest ? trimNumber(fastest.speed_kms, 2) : "—", fastest ? "km/s" : "", "Fastest", fastest ? fastest.name : "No speed", ""),
      kpi(String(inside), "", "Inside the Moon's orbit", "Miss under 1 lunar distance", inside ? "is-hazard" : ""),
    ].join("");
  }

  function bracket(value, references, read) {
    const below = references.filter((item) => read(item) <= value);
    const above = references.filter((item) => read(item) > value);
    const low = below.length ? below[below.length - 1] : null;
    const high = above.length ? above[0] : null;
    return { low, high };
  }

  function sizeAnalogy(meters) {
    const pair = bracket(meters, SIZE_REFERENCES, (item) => item.meters);
    if (pair.low && pair.high) {
      if (meters / pair.low.meters < 1.15) {
        return "For scale, that midpoint is about " + pair.low.label + " (" + pair.low.detail + "), and smaller than " + pair.high.label + " (" + pair.high.detail + ").";
      }
      return "For scale, that midpoint sits between " + pair.low.label + " (" + pair.low.detail + ") and " + pair.high.label + " (" + pair.high.detail + ").";
    }
    if (pair.low) return "For scale, that midpoint is larger than " + pair.low.label + " (" + pair.low.detail + ").";
    if (pair.high) return "For scale, that midpoint is smaller than " + pair.high.label + " (" + pair.high.detail + ").";
    return "";
  }

  function speedAnalogy(kms) {
    const pair = bracket(kms, SPEED_REFERENCES, (item) => item.kms);
    if (pair.low && pair.high) {
      const times = kms / pair.low.kms;
      return "About " + trimNumber(times, times >= 20 ? 0 : 1) + " times " + pair.low.label + " (" + pair.low.detail + "), and slower than " + pair.high.label + " (" + pair.high.detail + ").";
    }
    if (pair.low) {
      const times = kms / pair.low.kms;
      return "About " + trimNumber(times, times >= 20 ? 0 : 1) + " times " + pair.low.label + " (" + pair.low.detail + ").";
    }
    if (pair.high) return "Slower than " + pair.high.label + " (" + pair.high.detail + ").";
    return "";
  }

  function hazardSentence(row) {
    if (row.hazardous) {
      return "NASA flags it as potentially hazardous: a size and orbit category, not a prediction of impact.";
    }
    return "NASA does not flag it as potentially hazardous. That flag is a size and orbit category, not a prediction of impact.";
  }

  function sentrySentence(row) {
    if (row.sentry === true) return "NASA lists it in the Sentry impact-monitoring system. This feed does not include an impact probability.";
    if (row.sentry === false) return "It is not listed as a Sentry object in this feed.";
    return "Sentry status is not included in this saved summary.";
  }

  function objectSummary(row) {
    const when = row.epoch != null ? formatEpoch(row.epoch, true) + " UTC" : row.date;
    const parts = [row.name + " at " + when + "."];
    parts.push("Miss " + fixedNumber(row.miss_lunar, 2) + " lunar distances (" + trimNumber(row.miss_km, 0) + " km).");
    if (row.diam_m != null) {
      let size = "Diameter midpoint " + trimNumber(row.diam_m, 0) + " m";
      if (row.diam_min_m != null && row.diam_max_m != null) {
        size += ", NASA estimate " + metersText(row.diam_min_m) + "–" + metersText(row.diam_max_m);
      }
      parts.push(size + ".");
    }
    if (row.speed_kms != null) parts.push("Relative speed " + trimNumber(row.speed_kms, 2) + " km/s.");
    parts.push(hazardSentence(row));
    return parts.join(" ");
  }

  function barWidth(value, min, max) {
    if (!(value > 0) || !(max > 0)) return 0;
    if (max === min) return 100;
    if (min > 0 && max / min >= LOG_BAR_RATIO) {
      const floor = 0.12;
      const span = Math.log(max) - Math.log(min);
      const t = span === 0 ? 1 : (Math.log(value) - Math.log(min)) / span;
      return (floor + (1 - floor) * t) * 100;
    }
    return (value / max) * 100;
  }

  function barList(items, valueOf, format, asteroidClass) {
    const values = items.map(valueOf).filter((value) => value > 0);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const log = max / Math.max(min, 1e-9) >= LOG_BAR_RATIO;
    const rows = items.map((item) => {
      const value = valueOf(item);
      const width = Math.max(0, Math.min(100, barWidth(value, min, max)));
      const cls = item.asteroid ? "is-asteroid" + (asteroidClass ? " " + asteroidClass : "") : "";
      return '<li class="' + cls + '"><span class="bar-name">' + esc(item.label) + '</span><span class="bar-track"><span class="bar-fill" style="width:' + width.toFixed(2) + '%"></span></span><span class="bar-value">' + esc(format(item)) + "</span></li>";
    }).join("");
    const note = log ? '<p>Bar lengths are logarithmic so the smaller scales stay visible.</p>' : "";
    return '<ul class="bars">' + rows + "</ul>" + note;
  }

  function missFigure(row) {
    const domain = Math.max(row.miss_lunar, 1);
    const moon = (1 / domain) * 100;
    const object = (row.miss_lunar / domain) * 100;
    const showMoonLabel = moon > 9 && Math.abs(moon - object) > 12;
    const relation = row.miss_lunar < 1
      ? "This pass comes inside the Moon's orbit."
      : "This pass stays outside the Moon's orbit.";
    const label = "Miss distance " + fixedNumber(row.miss_lunar, 2) + " lunar distances, " + trimNumber(row.miss_km, 0) + " kilometers. " + relation;
    return '<figure class="scale"><figcaption>Miss distance</figcaption>'
      + '<div class="ruler" role="img" aria-label="' + esc(label) + '">'
      + '<div class="ruler-track"></div>'
      + '<span class="tick moon" style="left:' + moon.toFixed(2) + '%"></span>'
      + '<span class="tick obj' + (row.hazardous ? " is-haz" : "") + '" style="left:' + object.toFixed(2) + '%"></span>'
      + '<span class="tick-label" style="left:0">Earth</span>'
      + (showMoonLabel ? '<span class="tick-label moon" style="left:' + moon.toFixed(2) + '%">Moon</span>' : "")
      + '<span class="tick-label" style="right:0;left:auto">This pass</span>'
      + "</div>"
      + "<p>NASA reports " + esc(fixedNumber(row.miss_lunar, 2)) + " lunar distances, " + esc(trimNumber(row.miss_km, 0)) + " km. "
      + (showMoonLabel ? "" : "The gold tick is the Moon, at 1 lunar distance. ")
      + esc(relation) + " One lunar distance is about " + LUNAR_KM.toLocaleString("en-US") + " km.</p></figure>";
  }

  function sizeFigure(row) {
    if (row.diam_m == null) {
      return '<figure class="scale"><figcaption>Estimated diameter</figcaption><p>NASA did not include a diameter estimate in this record.</p></figure>';
    }
    const pair = bracket(row.diam_m, SIZE_REFERENCES, (item) => item.meters);
    const items = [];
    if (pair.low) items.push({ label: pair.low.label, meters: pair.low.meters, text: pair.low.detail });
    items.push({ label: row.name, meters: row.diam_m, text: trimNumber(row.diam_m, 0) + " m", asteroid: true });
    if (pair.high) items.push({ label: pair.high.label, meters: pair.high.meters, text: pair.high.detail });
    const range = row.diam_min_m != null && row.diam_max_m != null
      ? " NASA’s estimate spans " + metersText(row.diam_min_m) + "–" + metersText(row.diam_max_m) + "; " + trimNumber(row.diam_m, 0) + " m is the midpoint."
      : " Only a midpoint is available in this record.";
    return '<figure class="scale"><figcaption>Estimated diameter</figcaption>'
      + barList(items, (item) => item.meters, (item) => item.text, row.hazardous ? "is-haz" : "")
      + "<p>" + esc(sizeAnalogy(row.diam_m) + range) + "</p></figure>";
  }

  function speedFigure(row) {
    if (row.speed_kms == null) {
      return '<figure class="scale"><figcaption>Relative velocity</figcaption><p>NASA did not include a relative velocity in this record.</p></figure>';
    }
    const pair = bracket(row.speed_kms, SPEED_REFERENCES, (item) => item.kms);
    const items = [];
    if (pair.low) items.push({ label: pair.low.label, kms: pair.low.kms, text: pair.low.detail });
    items.push({ label: row.name, kms: row.speed_kms, text: trimNumber(row.speed_kms, 2) + " km/s", asteroid: true });
    if (pair.high) items.push({ label: pair.high.label, kms: pair.high.kms, text: pair.high.detail });
    const extras = [];
    if (row.speed_kmh != null) extras.push(trimNumber(row.speed_kmh, 0) + " km/h");
    if (row.speed_mph != null) extras.push(trimNumber(row.speed_mph, 0) + " mph");
    const also = extras.length ? " Also " + extras.join(", ") + ", as reported by NeoWs." : "";
    return '<figure class="scale"><figcaption>Relative velocity</figcaption>'
      + barList(items, (item) => item.kms, (item) => item.text, row.hazardous ? "is-haz" : "")
      + "<p>" + esc(speedAnalogy(row.speed_kms) + also) + "</p></figure>";
  }

  function renderScales(row) {
    if (!state.ready) {
      scaleTitle.textContent = "Selected approach";
      scaleSummary.textContent = "Scale comparisons appear once a NeoWs window has loaded.";
      scales.innerHTML = "";
      return;
    }
    if (!row) {
      scaleTitle.textContent = "Selected approach";
      scaleSummary.textContent = "Select a mark on the timeline or a name in the catalog.";
      scales.innerHTML = "";
      return;
    }
    scaleTitle.textContent = row.name;
    scaleSummary.textContent = objectSummary(row) + " " + sentrySentence(row);
    scales.innerHTML = missFigure(row) + sizeFigure(row) + speedFigure(row);
  }

  function niceCeil(value) {
    if (value <= 1) return 1;
    const pow = 10 ** Math.floor(Math.log10(value));
    const n = value / pow;
    const nice = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
    return nice * pow;
  }

  function logTicks(min, max) {
    const ticks = [];
    for (let exp = -2; exp <= 4; exp += 1) {
      for (const base of [1, 2, 5]) {
        const value = base * 10 ** exp;
        if (value >= min * 0.999 && value <= max * 1.001) ticks.push(value);
      }
    }
    return ticks;
  }

  function renderChart(view) {
    const width = Math.max(320, Math.round(chartHost.clientWidth || chartWidth || 720));
    chartWidth = width;
    if (!state.ready) {
      chartHost.innerHTML = '<p class="chart-message">Loading close approaches…</p>';
      return;
    }
    if (!view.length) {
      chartHost.innerHTML = '<p class="chart-message">' + (state.rows.length ? "No close approaches match these filters." : "No close approaches in this window.") + "</p>";
      return;
    }
    const compact = width < COMPACT_WIDTH;
    const height = compact ? CHART_HEIGHT_COMPACT : CHART_HEIGHT;
    const pad = { left: compact ? 48 : 58, right: 16, top: 28, bottom: compact ? 36 : 42 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;
    let t0 = state.windowStart ? Date.parse(state.windowStart + "T00:00:00Z") : null;
    let t1 = state.windowEnd ? Date.parse(state.windowEnd + "T00:00:00Z") + DAY_MS : null;
    for (const row of view) {
      if (row.epoch == null) continue;
      if (t0 == null || row.epoch < t0) t0 = row.epoch;
      if (t1 == null || row.epoch > t1) t1 = row.epoch;
    }
    if (t0 == null || t1 == null || t1 <= t0) {
      chartHost.innerHTML = '<p class="chart-message">These records have no approach time to plot.</p>';
      return;
    }
    const lunar = view.map((row) => row.miss_lunar).filter((value) => value > 0);
    const dataMax = Math.max(1, ...lunar);
    const dataMin = Math.min(1, ...lunar);
    const yMin = dataMin < 1 ? Math.max(dataMin * 0.7, 0.01) : 0.7;
    const yMax = Math.max(niceCeil(dataMax * 1.08), yMin * 1.8);
    const logMin = Math.log(yMin);
    const logMax = Math.log(yMax);
    const xOf = (epoch) => pad.left + ((epoch - t0) / (t1 - t0)) * plotW;
    const yOf = (ld) => pad.top + (1 - (Math.log(ld) - logMin) / (logMax - logMin)) * plotH;
    const maxDiam = Math.max(1, ...view.map((row) => row.diam_m || 0));
    const radius = (diam) => {
      if (diam == null) return 5;
      return 4 + Math.sqrt(diam / maxDiam) * 12;
    };

    const parts = [];
    parts.push('<svg viewBox="0 0 ' + width + " " + height + '" role="img" aria-labelledby="timeline-title chart-desc">');
    const dayCount = Math.round((t1 - t0) / DAY_MS);
    if (dayCount > 0 && dayCount <= 10) {
      for (let i = 0; i < dayCount; i += 1) {
        const x = xOf(t0 + i * DAY_MS);
        const next = xOf(t0 + (i + 1) * DAY_MS);
        if (i % 2 === 0) {
          parts.push('<rect x="' + x.toFixed(1) + '" y="' + pad.top + '" width="' + Math.max(0, next - x).toFixed(1) + '" height="' + plotH + '" fill="rgba(244,239,230,0.03)"></rect>');
        }
        const stamp = t0 + i * DAY_MS + DAY_MS / 2;
        const date = new Date(t0 + i * DAY_MS);
        const dayLabel = compact
          ? String(date.getUTCDate())
          : date.getUTCDate() + " " + date.toLocaleString("en-GB", { month: "short", timeZone: "UTC" });
        parts.push('<text x="' + xOf(stamp).toFixed(1) + '" y="' + (height - 12) + '" text-anchor="middle" fill="#c4beb2" font-size="11" font-family="IBM Plex Mono, ui-monospace, monospace">' + esc(dayLabel) + "</text>");
      }
    }
    for (const tick of logTicks(yMin, yMax)) {
      const y = yOf(tick);
      parts.push('<line x1="' + pad.left + '" x2="' + (width - pad.right) + '" y1="' + y.toFixed(1) + '" y2="' + y.toFixed(1) + '" stroke="rgba(244,239,230,0.12)"></line>');
      const tickLabel = tick === 1 ? "1 LD" : trimNumber(tick, tick < 10 ? 1 : 0);
      parts.push('<text x="' + (pad.left - 8) + '" y="' + (y + 4).toFixed(1) + '" text-anchor="end" fill="#c4beb2" font-size="11" font-family="IBM Plex Mono, ui-monospace, monospace">' + esc(tickLabel) + "</text>");
    }
    const moonY = yOf(1);
    if (moonY >= pad.top && moonY <= pad.top + plotH) {
      parts.push('<line x1="' + pad.left + '" x2="' + (width - pad.right) + '" y1="' + moonY.toFixed(1) + '" y2="' + moonY.toFixed(1) + '" stroke="#e0b15a" stroke-dasharray="4 4"></line>');
      parts.push('<text x="' + (pad.left + 6) + '" y="' + (moonY - 6).toFixed(1) + '" fill="#e0b15a" font-size="11" font-family="IBM Plex Mono, ui-monospace, monospace">Moon’s orbit</text>');
    }
    const now = Date.now();
    let nowX = null;
    if (now >= t0 && now <= t1) {
      nowX = xOf(now);
      parts.push('<line x1="' + nowX.toFixed(1) + '" x2="' + nowX.toFixed(1) + '" y1="' + pad.top + '" y2="' + (pad.top + plotH) + '" stroke="#b7ddd4" stroke-dasharray="3 4"></line>');
    }

    const plotted = view
      .map((row, index) => ({ row, index, epoch: row.epoch }))
      .filter((item) => item.epoch != null && item.row.miss_lunar > 0)
      .sort((a, b) => Number(a.row.hazardous) - Number(b.row.hazardous));
    for (const item of plotted) {
      const cx = xOf(item.epoch);
      const cy = yOf(item.row.miss_lunar);
      const r = radius(item.row.diam_m);
      const selected = rowKey(item.row) === state.selectedKey;
      const index = state.rows.indexOf(item.row);
      if (item.row.hazardous) {
        const d = r + 1;
        parts.push('<rect data-index="' + index + '" x="' + (cx - d).toFixed(1) + '" y="' + (cy - d).toFixed(1) + '" width="' + (d * 2).toFixed(1) + '" height="' + (d * 2).toFixed(1) + '" transform="rotate(45 ' + cx.toFixed(1) + " " + cy.toFixed(1) + ')" fill="#ff5a36"></rect>');
      } else {
        parts.push('<circle data-index="' + index + '" cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="' + r.toFixed(1) + '" fill="#f4efe6"></circle>');
      }
      if (selected) {
        parts.push('<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="' + (r + 6).toFixed(1) + '" fill="none" stroke="#e0b15a" stroke-width="1.5"></circle>');
      }
    }
    const labelRow = view.find((row) => rowKey(row) === state.selectedKey) || closestRow(view);
    if (labelRow && labelRow.epoch != null && labelRow.miss_lunar > 0) {
      const cx = xOf(labelRow.epoch);
      const cy = yOf(labelRow.miss_lunar);
      const anchorEnd = cx > pad.left + plotW * 0.62;
      const r = radius(labelRow.diam_m);
      parts.push('<text x="' + (cx + (anchorEnd ? -(r + 8) : r + 8)).toFixed(1) + '" y="' + (cy - 8).toFixed(1) + '" text-anchor="' + (anchorEnd ? "end" : "start") + '" fill="#f4efe6" font-size="13" font-family="Fraunces, Georgia, serif">' + esc(labelRow.name) + "</text>");
    }
    if (nowX != null) {
      const anchorEnd = nowX > pad.left + plotW * 0.8;
      const textX = anchorEnd ? nowX - 8 : nowX + 8;
      const labelY = Math.min(pad.top + plotH - 18, Math.max(pad.top + 18, yOf(1.8)));
      const boxX = anchorEnd ? textX - 34 : textX - 4;
      parts.push('<rect x="' + boxX.toFixed(1) + '" y="' + (labelY - 12).toFixed(1) + '" width="38" height="16" fill="#141310"></rect>');
      parts.push('<text x="' + textX.toFixed(1) + '" y="' + labelY.toFixed(1) + '" text-anchor="' + (anchorEnd ? "end" : "start") + '" fill="#b7ddd4" font-size="11" font-family="IBM Plex Mono, ui-monospace, monospace">Now</text>');
    }
    parts.push("</svg>");

    const hits = [];
    const used = [];
    for (const item of plotted) {
      let cx = xOf(item.epoch);
      let cy = yOf(item.row.miss_lunar);
      for (const prior of used) {
        if (Math.hypot(prior.x - cx, prior.y - cy) < 14) cy += prior.nudge > 0 ? -16 : 16;
      }
      used.push({ x: cx, y: cy, nudge: cy - yOf(item.row.miss_lunar) });
      const index = state.rows.indexOf(item.row);
      const label = item.row.name + ", " + (formatEpoch(item.row.epoch, true) || item.row.date)
        + " UTC, miss " + fixedNumber(item.row.miss_lunar, 2) + " lunar distances, "
        + (item.row.diam_m == null ? "diameter not reported" : "diameter midpoint " + trimNumber(item.row.diam_m, 0) + " meters")
        + (item.row.speed_kms == null ? "" : ", " + trimNumber(item.row.speed_kms, 2) + " kilometers per second")
        + (item.row.hazardous ? ", NASA potentially hazardous" : ", not flagged potentially hazardous");
      hits.push('<button type="button" class="hit" data-index="' + index + '" style="left:' + cx.toFixed(1) + "px;top:" + cy.toFixed(1) + 'px" aria-label="' + esc(label) + '"></button>');
    }
    chartHost.innerHTML = parts.join("") + '<div class="hits">' + hits.join("") + '</div><div id="tip" class="tip" hidden></div>';
  }

  function renderCatalog(view) {
    const maxDiam = Math.max(0, ...state.rows.map((row) => row.diam_m || 0));
    const sortName = { miss: "sort-miss", speed: "sort-speed", size: "sort-size", date: "sort-date" };
    for (const id of Object.values(sortName)) {
      const th = $(id);
      if (th) th.setAttribute("aria-sort", "none");
    }
    const active = $(sortName[state.sort]);
    if (active) active.setAttribute("aria-sort", SORT_DIRECTION[state.sort] || "none");
    document.querySelectorAll(".segment button").forEach((button) => {
      button.setAttribute("aria-pressed", button.dataset.sort === state.sort ? "true" : "false");
    });

    if (!state.ready) {
      countEl.textContent = "Loading close approaches…";
      emptyEl.hidden = true;
      rowsEl.innerHTML = "";
      csvBtn.disabled = true;
      return;
    }
    if (!state.rows.length) {
      countEl.textContent = state.source === "error" ? "No data loaded." : "No close approaches in this window.";
    } else if (view.length === state.rows.length) {
      countEl.textContent = "Showing all " + state.rows.length + " close approaches.";
    } else {
      countEl.textContent = "Showing " + view.length + " of " + state.rows.length + " close approaches.";
    }
    emptyEl.hidden = view.length !== 0 || state.loading;
    csvBtn.disabled = view.length === 0;
    if (!view.length) {
      rowsEl.innerHTML = "";
      return;
    }
    rowsEl.innerHTML = view.map((row) => {
      const index = state.rows.indexOf(row);
      const selected = rowKey(row) === state.selectedKey;
      const url = safeHttpUrl(row.url);
      const spark = row.diam_m != null && maxDiam > 0
        ? '<span class="spark" aria-hidden="true"><span style="width:' + Math.max(2, (row.diam_m / maxDiam) * 100).toFixed(1) + '%"></span></span>'
        : "";
      const flags = [
        '<span class="flag' + (row.hazardous ? " is-haz" : "") + '">' + (row.hazardous ? "Potentially hazardous" : "Not flagged") + "</span>",
        row.sentry ? '<span class="flag is-sentry">Sentry</span>' : "",
      ].join("");
      return '<tr class="' + (selected ? "is-selected " : "") + (row.hazardous ? "is-haz" : "") + '" data-index="' + index + '">'
        + '<td data-label="Asteroid"><button type="button" class="name-btn" data-index="' + index + '">' + esc(row.name) + "</button>"
        + (row.id ? '<span class="id-line">id ' + esc(row.id) + "</span>" : "")
        + (url ? ' <a class="jpl" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">JPL</a>' : "")
        + "</td>"
        + '<td class="num" data-label="Approach (UTC)">' + esc(row.epoch != null ? formatEpoch(row.epoch, false) : row.date) + "</td>"
        + '<td class="num" data-label="Diameter">' + (row.diam_m == null ? "—" : esc(trimNumber(row.diam_m, 0)) + " m") + spark + "</td>"
        + '<td class="num" data-label="Speed">' + (row.speed_kms == null ? "—" : esc(trimNumber(row.speed_kms, 2)) + " km/s") + "</td>"
        + '<td data-label="Miss"><span class="miss-ld">' + esc(fixedNumber(row.miss_lunar, 2)) + ' <span class="unit">LD</span></span><span class="mini-miss">' + esc(trimNumber(row.miss_km, 0)) + " km</span></td>"
        + '<td data-label="NASA flag">' + flags + "</td>"
        + "</tr>";
    }).join("");
  }

  function render() {
    const filters = readFilters();
    const view = applyFilters(state.rows.slice(), filters);
    if (state.selectedKey && !view.some((row) => rowKey(row) === state.selectedKey) && view.length) {
      state.selectedKey = rowKey(closestRow(view));
    }
    const selected = state.rows.find((row) => rowKey(row) === state.selectedKey) || null;
    renderBanner();
    renderFreshness();
    renderLede(state.rows);
    renderKpis(state.rows);
    renderChart(view);
    renderScales(selected && view.some((row) => rowKey(row) === state.selectedKey) ? selected : (view[0] ? closestRow(view) : null));
    renderCatalog(view);
  }

  function metric(label, value) {
    if (value == null || value === "") return "";
    return '<div><span class="metric-label">' + esc(label) + '</span><span class="metric-value">' + esc(value) + "</span></div>";
  }

  function readOrbit(body) {
    const orbit = body && body.orbital_data;
    if (!orbit || typeof orbit !== "object") return { fields: [], note: "The NeoWs lookup returned no orbital elements.", approaches: null };
    const orbitClass = orbit.orbit_class || {};
    const fields = [
      ["Orbit class", orbitClass.orbit_class_type],
      ["Class description", orbitClass.orbit_class_description],
      ["Class range", orbitClass.orbit_class_range],
      ["Semi-major axis (AU)", orbit.semi_major_axis],
      ["Eccentricity", orbit.eccentricity],
      ["Inclination (deg)", orbit.inclination],
      ["Perihelion (AU)", orbit.perihelion_distance],
      ["Aphelion (AU)", orbit.aphelion_distance],
      ["Period (days)", orbit.orbital_period],
      ["MOID (AU)", orbit.minimum_orbit_intersection],
      ["Orbit uncertainty", orbit.orbit_uncertainty],
      ["Observations used", orbit.observations_used],
      ["Data arc (days)", orbit.data_arc_in_days],
      ["First observation", orbit.first_observation_date],
      ["Last observation", orbit.last_observation_date],
      ["Orbit determined", orbit.orbit_determination_date],
      ["Equinox", orbit.equinox],
    ].filter((pair) => pair[1] != null && String(pair[1]).trim() !== "");
    const approaches = Array.isArray(body.close_approach_data) ? body.close_approach_data.length : null;
    return { fields, approaches, note: null };
  }

  function renderOrbitSlot(row) {
    const slot = $("orbit-slot");
    if (!slot) return;
    const cached = state.orbits[row.id];
    if (!cached) {
      slot.innerHTML = '<p class="prose">Orbital elements are a separate NeoWs object lookup. The weekly feed above is the approach itself. Minimum orbit intersection distance, when the lookup succeeds, is how close the orbits get — not this week’s flyby distance.</p>'
        + '<button class="ghost" type="button" data-orbit="' + state.rows.indexOf(row) + '">Load orbital elements</button>';
      return;
    }
    if (cached.status === "loading") {
      slot.innerHTML = '<p class="prose">Loading orbital elements from NeoWs…</p>';
      return;
    }
    if (cached.status === "error") {
      slot.innerHTML = '<p class="prose">' + esc(cached.message) + '</p><button class="ghost" type="button" data-orbit="' + state.rows.indexOf(row) + '">Try orbital elements again</button>';
      return;
    }
    const orbit = cached.data;
    const fields = orbit.fields.map((pair) => metric(pair[0], String(pair[1]))).join("");
    const count = orbit.approaches == null
      ? ""
      : '<p class="prose">The object record lists ' + orbit.approaches + " close-approach entries. This briefing shows the one in the current feed. The JPL page has the full set.</p>";
    slot.innerHTML = (orbit.note ? '<p class="prose">' + esc(orbit.note) + "</p>" : "")
      + (fields ? '<div class="metrics">' + fields + "</div>" : "")
      + count;
  }

  async function requestOrbit(row) {
    if (!row || !row.id) return;
    const existing = state.orbits[row.id];
    if (existing && (existing.status === "loading" || existing.status === "ready")) return;
    state.orbits[row.id] = { status: "loading" };
    if (drawer.open && drawerKey === rowKey(row)) renderOrbitSlot(row);
    try {
      const payload = await fetchJson(LOOKUP_URL + encodeURIComponent(row.id) + "?api_key=" + encodeURIComponent(activeKey()), {
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      state.orbits[row.id] = { status: "ready", data: readOrbit(payload) };
    } catch (err) {
      const message = err.name === "TimeoutError"
        ? "The orbit lookup timed out. The approach figures above are still from the feed."
        : (err.message || "The orbit lookup failed.") + " The approach figures above are still from the feed.";
      state.orbits[row.id] = { status: "error", message };
    }
    if (drawer.open && drawerKey === rowKey(row)) renderOrbitSlot(row);
  }

  function fillDrawer(row) {
    drawerTitle.textContent = row.name;
    const url = safeHttpUrl(row.url);
    const range = row.diam_min_m != null && row.diam_max_m != null
      ? metersText(row.diam_min_m) + " – " + metersText(row.diam_max_m)
      : null;
    const missBits = [fixedNumber(row.miss_lunar, 2) + " LD", trimNumber(row.miss_km, 0) + " km"];
    if (row.miss_au != null) missBits.push(trimNumber(row.miss_au, 4) + " AU");
    if (row.miss_mi != null) missBits.push(trimNumber(row.miss_mi, 0) + " mi");
    const speedBits = row.speed_kms == null ? null : [trimNumber(row.speed_kms, 2) + " km/s"];
    if (speedBits && row.speed_kmh != null) speedBits.push(trimNumber(row.speed_kmh, 0) + " km/h");
    if (speedBits && row.speed_mph != null) speedBits.push(trimNumber(row.speed_mph, 0) + " mph");
    drawerBody.innerHTML = '<p class="summary">' + esc(objectSummary(row)) + "</p>"
      + '<p class="prose">' + esc(sentrySentence(row)) + "</p>"
      + '<div class="metrics">'
      + metric("NeoWs id", row.id)
      + metric("Approach (UTC)", row.epoch != null ? formatEpoch(row.epoch, true) + " UTC" : row.date)
      + metric("Orbiting body", row.orbiting_body)
      + metric("Miss distance", missBits.join(" · "))
      + metric("Relative velocity", speedBits ? speedBits.join(" · ") : null)
      + metric("Diameter midpoint", row.diam_m == null ? null : trimNumber(row.diam_m, 0) + " m")
      + metric("Diameter range", range)
      + metric("Absolute magnitude H", row.abs_mag == null ? null : trimNumber(row.abs_mag, 2))
      + metric("Potentially hazardous", row.hazardous ? "Yes — NASA flag" : "No")
      + metric("Sentry object", row.sentry == null ? "Not in this file" : row.sentry ? "Yes" : "No")
      + "</div>"
      + '<div class="scales">' + missFigure(row) + sizeFigure(row) + speedFigure(row) + "</div>"
      + '<div class="drawer-actions">'
      + (url ? '<a class="ghost" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">Open JPL record</a>' : "")
      + "</div>"
      + '<div class="orbit-slot" id="orbit-slot"></div>';
    renderOrbitSlot(row);
  }

  function openRecord(index, where) {
    const row = state.rows[index];
    if (!row) return;
    returnIndex = index;
    returnWhere = where;
    state.selectedKey = rowKey(row);
    drawerKey = state.selectedKey;
    render();
    fillDrawer(row);
    if (!drawer.open) drawer.showModal();
    $("drawer-close").focus();
  }

  function focusReturn() {
    if (returnIndex == null) return;
    const selector = returnWhere === "chart"
      ? '.hit[data-index="' + returnIndex + '"]'
      : '#rows button[data-index="' + returnIndex + '"]';
    const node = document.querySelector(selector);
    if (node) node.focus();
  }

  function showTip(index, clientX, clientY) {
    const tip = $("tip");
    const row = state.rows[index];
    if (!tip || !row) return;
    tip.hidden = false;
    tip.innerHTML = "<strong>" + esc(row.name) + "</strong>"
      + esc(row.epoch != null ? formatEpoch(row.epoch, true) + " UTC" : row.date)
      + "<br>" + esc(fixedNumber(row.miss_lunar, 2)) + " LD · " + esc(trimNumber(row.miss_km, 0)) + " km"
      + "<br>" + (row.diam_m == null ? "Diameter not in record" : esc(trimNumber(row.diam_m, 0)) + " m midpoint")
      + (row.speed_kms == null ? "" : " · " + esc(trimNumber(row.speed_kms, 2)) + " km/s");
    const host = chartHost.getBoundingClientRect();
    const tipBox = tip.getBoundingClientRect();
    let left = clientX - host.left + 14;
    let top = clientY - host.top + 14;
    if (left + tipBox.width > host.width - 8) left = Math.max(8, clientX - host.left - tipBox.width - 14);
    if (top + tipBox.height > host.height - 8) top = Math.max(8, clientY - host.top - tipBox.height - 14);
    tip.style.left = left + "px";
    tip.style.top = top + "px";
  }

  function setSort(sort) {
    if (!SORT_DIRECTION[sort]) return;
    state.sort = sort;
    render();
  }

  function clearFilters() {
    qInput.value = "";
    hazInput.checked = false;
    dayInput.value = "";
    sizeInput.value = "0";
    distInput.value = "0";
    state.sort = "miss";
    render();
  }

  function downloadCsv() {
    const view = applyFilters(state.rows.slice(), readFilters());
    const header = ["name", "neo_id", "approach_utc", "diameter_midpoint_m", "diameter_min_m", "diameter_max_m", "speed_kms", "miss_lunar", "miss_km", "miss_au", "potentially_hazardous", "sentry"];
    const cell = (value) => '"' + String(value ?? "").replace(/"/g, '""') + '"';
    const lines = [header.join(",")].concat(view.map((row) => [
      cell(row.name),
      cell(row.id),
      cell(row.date),
      row.diam_m ?? "",
      row.diam_min_m ?? "",
      row.diam_max_m ?? "",
      row.speed_kms ?? "",
      row.miss_lunar ?? "",
      row.miss_km ?? "",
      row.miss_au ?? "",
      row.hazardous ? "true" : "false",
      row.sentry == null ? "" : String(row.sentry),
    ].join(",")));
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    link.download = "neo-close-approaches.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1500);
  }

  function bind() {
    liveBtn.addEventListener("click", loadLive);
    snapBtn.addEventListener("click", () => loadSnapshot({ intentional: true }));
    keyInput.addEventListener("change", () => storeKey(keyInput.value.trim()));
    $("clear").addEventListener("click", clearFilters);
    csvBtn.addEventListener("click", downloadCsv);
    [qInput, dayInput, sizeInput, distInput, hazInput].forEach((node) => {
      node.addEventListener("input", render);
      node.addEventListener("change", render);
    });
    document.querySelectorAll("[data-sort]").forEach((button) => {
      button.addEventListener("click", () => setSort(button.dataset.sort));
    });
    rowsEl.addEventListener("click", (event) => {
      if (event.target.closest("a")) return;
      const control = event.target.closest("[data-index]");
      if (!control) return;
      openRecord(Number(control.dataset.index), "row");
    });
    chartHost.addEventListener("click", (event) => {
      const control = event.target.closest(".hit");
      if (!control) return;
      openRecord(Number(control.dataset.index), "chart");
    });
    chartHost.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      const control = event.target.closest(".hit");
      if (!control) return;
      event.preventDefault();
      openRecord(Number(control.dataset.index), "chart");
    });
    chartHost.addEventListener("pointerover", (event) => {
      const control = event.target.closest(".hit");
      if (!control) return;
      showTip(Number(control.dataset.index), event.clientX, event.clientY);
    });
    chartHost.addEventListener("pointermove", (event) => {
      const control = event.target.closest(".hit");
      if (!control) return;
      showTip(Number(control.dataset.index), event.clientX, event.clientY);
    });
    chartHost.addEventListener("pointerleave", () => {
      const tip = $("tip");
      if (tip) tip.hidden = true;
    });
    chartHost.addEventListener("focusin", (event) => {
      const control = event.target.closest(".hit");
      if (!control) return;
      const rect = control.getBoundingClientRect();
      showTip(Number(control.dataset.index), rect.left + rect.width / 2, rect.top + rect.height / 2);
    });
    chartHost.addEventListener("focusout", () => {
      const tip = $("tip");
      if (tip) tip.hidden = true;
    });
    drawerBody.addEventListener("click", (event) => {
      const button = event.target.closest("[data-orbit]");
      if (!button) return;
      requestOrbit(state.rows[Number(button.dataset.orbit)]);
    });
    $("drawer-close").addEventListener("click", () => drawer.close());
    drawer.addEventListener("click", (event) => {
      if (event.target === drawer) drawer.close();
    });
    drawer.addEventListener("close", () => {
      drawerKey = null;
      focusReturn();
    });
    document.addEventListener("keydown", (event) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      const tag = document.activeElement && document.activeElement.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      event.preventDefault();
      qInput.focus();
    });
    if (typeof ResizeObserver === "function") {
      const observer = new ResizeObserver(() => {
        const width = Math.round(chartHost.clientWidth);
        if (Math.abs(width - chartWidth) > 2) render();
      });
      observer.observe(chartHost);
    }
  }

  function init() {
    startInput.value = new Date().toISOString().slice(0, 10);
    for (let day = DAYS_MIN; day <= DAYS_MAX; day += 1) {
      const option = document.createElement("option");
      option.value = String(day);
      option.textContent = String(day);
      if (day === DEFAULT_DAYS) option.selected = true;
      daysInput.appendChild(option);
    }
    keyInput.value = readStoredKey();
    kpis.innerHTML = kpi("—", "", "Close approaches", "Waiting for NeoWs", "");
    bind();
    const params = new URLSearchParams(location.search);
    if (params.get("source") === "snapshot") loadSnapshot({ intentional: true });
    else loadLive();
  }

  init();
})();
