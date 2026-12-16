"use strict";

// colour follows the model everywhere on the page
const MODELS = {
  chronos2_wx: { label: "Chronos-2", color: "--chronos2" },
  chronos3_wx: { label: "Chronos-3", color: "--chronos3" },
  timestral_wx: { label: "Timestral", color: "--timestral" },
  NYISO: { label: "NYISO", color: "--nyiso" },
};
const ORDER = Object.keys(MODELS);
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const $ = (id) => document.getElementById(id);
const present = (obj) => ORDER.filter((m) => m in obj);
const fmt = (v, d = 0) => (v === null || v === undefined ? "–" : v.toLocaleString("en-US",
  { minimumFractionDigits: d, maximumFractionDigits: d }));
const swatch = (m) => `<span class="swatch" style="background:var(${MODELS[m].color})"></span>${MODELS[m].label}`;
const table = (head, rows) => `<table><thead><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr></thead>
  <tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`;

let latest, scores, history;

// phones: no drag or zoom (so the page still scrolls under a finger), the unit in the corner
// instead of a rotated axis title, and room under the chart for a legend that wraps
const phone = () => matchMedia("(max-width: 640px)").matches;
const PLOT = { responsive: true, displayModeBar: false, scrollZoom: false };

function layout(yTitle) {
  const small = phone();
  return {
    paper_bgcolor: css("--surface"), plot_bgcolor: css("--surface"),
    font: { color: css("--text"), family: "system-ui, sans-serif", size: small ? 12 : 13 },
    margin: small ? { l: 8, r: 8, t: 22, b: 80 } : { l: 56, r: 12, t: 8, b: 36 },
    hovermode: "x unified", dragmode: small ? false : "zoom",
    hoverlabel: { bgcolor: css("--surface") },
    legend: small ? { orientation: "h", x: 0, y: -0.14, yanchor: "top" } : { orientation: "h", y: -0.12 },
    xaxis: { gridcolor: css("--grid"), fixedrange: small, ...(small ? { nticks: 4 } : {}) },
    yaxis: { gridcolor: css("--grid"), fixedrange: small, automargin: true,
      ...(small ? {} : { title: { text: yTitle } }) },
    annotations: small ? [{ text: yTitle, xref: "paper", yref: "paper", x: 0, y: 1.02, yanchor: "bottom",
      showarrow: false, font: { color: css("--muted"), size: 12 } }] : [],
  };
}

function drawForecast() {
  const z = latest.zones[$("zone").value];
  const names = present(z.models);
  const traces = [];
  if ($("bands").checked) {
    for (const m of names.filter((m) => z.models[m].q10)) {
      const g = z.models[m], color = css(MODELS[m].color);
      traces.push({ x: g.ts, y: g.q10, mode: "lines", line: { width: 0 }, hoverinfo: "skip", showlegend: false, legendgroup: m });
      traces.push({ x: g.ts, y: g.q90, mode: "lines", line: { width: 0 }, fill: "tonexty",
        fillcolor: color + "26", hoverinfo: "skip", showlegend: false, legendgroup: m });
    }
  }
  traces.push({ x: z.actual.ts, y: z.actual.mw, name: "Actual", mode: "lines", line: { color: css("--text"), width: 2.5 } });
  for (const m of names) {
    traces.push({ x: z.models[m].ts, y: z.models[m].q50, name: MODELS[m].label, legendgroup: m, mode: "lines",
      line: { color: css(MODELS[m].color), width: 2, dash: MODELS[m].dash } });
  }
  const l = layout("MW");
  const issue = latest.issue_time.slice(0, 16);
  l.shapes = [{ type: "line", x0: issue, x1: issue, yref: "paper", y0: 0, y1: 1, line: { color: css("--muted"), width: 1, dash: "dot" } }];
  l.annotations = [...l.annotations, { x: issue, y: 1, yref: "paper", text: "issued", showarrow: false,
    xanchor: "left", font: { color: css("--muted") } }];
  Plotly.react("forecast-chart", traces, l, PLOT);

  const peaks = {};
  for (const m of present(z.models)) {
    z.models[m].ts.forEach((t, i) => {
      const day = t.slice(0, 10);
      peaks[day] ??= {};
      peaks[day][m] = Math.max(peaks[day][m] ?? 0, z.models[m].q50[i] ?? 0);
    });
  }
  const cols = present(z.models);
  $("forecast-table").innerHTML = table(["Day (ET)", ...cols.map(swatch)],
    Object.keys(peaks).sort().map((d) => [d, ...cols.map((m) => fmt(peaks[d][m]))]));
}

// the date of the first day-ahead forecast target, before anything is scored
const nextDay = (d) => new Date(Date.parse(d) + 86400000).toISOString().slice(0, 10);
const waiting = () => `No live day has been scored yet. The first is ${nextDay(latest.first_live)}; ` +
  "it is scored by the next daily run after all of its actual load is published.";

// days on which a model's day-ahead MAPE was lower than NYISO's
function wins(zone, model) {
  const mape = history[zone]?.mape;
  if (!mape?.[model] || !mape.NYISO) return "–";
  const pairs = mape[model].map((v, i) => [v, mape.NYISO[i]]).filter(([a, b]) => a !== null && b !== null);
  return `${pairs.filter(([a, b]) => a < b).length} of ${pairs.length}`;
}

const rowsFor = (bucket, zone) => scores.rows
  .filter((r) => r.window === "all" && r.bucket === bucket && r.zone === zone && r.model in MODELS);
const pValue = (v) => (v === null || v === undefined ? "–" : v < 0.001 ? "<0.001" : fmt(v, 3));

function drawLeaderboard() {
  const bucket = $("bucket").value, zone = $("zone").value;
  const rows = rowsFor(bucket, zone).sort((a, b) => a.mape - b.mape);
  if (!rows.length) {
    $("leaderboard").innerHTML = `<p>${bucket === "D1" ? waiting() : "No two-day-ahead forecast has been scored yet."}</p>`;
    return;
  }
  const d1 = bucket === "D1";
  $("leaderboard").innerHTML = table(
    ["Model", "Days", "MAPE", "MAE (MW)", "Peak error (MW)", ...(d1 ? ["Days better than NYISO", "p"] : [])],
    rows.map((r) => [swatch(r.model), r.n_days, fmt(r.mape, 2) + "%", fmt(r.mae), fmt(r.peak_abs_err),
      ...(d1 ? (r.model === "NYISO" ? ["–", "–"] : [wins(zone, r.model), pValue(r.dm_p)]) : [])]));
}

function drawActuals() {
  const h = history[$("zone").value];
  if (!h) { $("actual-chart").textContent = "No day-ahead forecast yet."; $("recent").innerHTML = ""; return; }
  const t = h.hourly;
  const traces = [{ x: t.ts, y: t.actual, name: "Actual", mode: "lines", line: { color: css("--text"), width: 2.5 } },
    ...present(t.models).map((m) => ({ x: t.ts, y: t.models[m], name: MODELS[m].label, mode: "lines",
      line: { color: css(MODELS[m].color), width: 2 } }))];
  const l = layout("MW");
  l.xaxis.rangeselector = { bgcolor: css("--surface"), activecolor: css("--grid"), buttons: [
    { count: 7, label: "7 days", step: "day", stepmode: "backward" },
    { count: 30, label: "30 days", step: "day", stepmode: "backward" },
    { step: "all", label: "all" }] };
  // open on the last two weeks once there is more than that
  if (t.ts.length > 14 * 24) l.xaxis.range = [t.ts[t.ts.length - 14 * 24], t.ts[t.ts.length - 1]];
  l.margin.t = phone() ? 58 : 32;
  if (phone()) l.xaxis.rangeselector.y = 1.12;  // above the unit label, not on top of it
  Plotly.react("actual-chart", traces, l, PLOT);

  const cols = present(h.mape);
  $("recent").innerHTML = !h.days.length ? `<p>${waiting()}</p>`
    : table(["Date", "Actual peak (MW)", ...cols.map(swatch)],
      h.days.slice(-30).reverse().map((d) => [d.date, fmt(d.actual_peak), ...cols.map((m) => {
        const p = d.peaks[m];
        if (p === undefined) return "–";
        const e = p - d.actual_peak;
        return `${fmt(p)} <span class="muted">(${e > 0 ? "+" : ""}${fmt(e)})</span>`;
      })]));
}

function drawErrors() {
  const h = history[$("zone").value];
  $("mape-chart").classList.toggle("none", !h?.dates.length);  // no blank box
  if (!h?.dates.length) { Plotly.purge("mape-chart"); $("mape-chart").textContent = waiting(); return; }
  const l = layout("MAPE %");
  l.xaxis.type = "date";
  l.xaxis.tickformat = "%b %d";
  if (h.dates.length <= 7) { l.xaxis.dtick = 86400000; delete l.xaxis.nticks; }  // one tick a day, no repeats
  l.yaxis.rangemode = "tozero";
  Plotly.react("mape-chart", present(h.mape).map((m) => ({
    x: h.dates, y: h.mape[m], name: MODELS[m].label, mode: "lines+markers", marker: { size: 8 },
    line: { color: css(MODELS[m].color), width: 2 }, hovertemplate: "%{y:.2f}%",
  })), l, PLOT);
}

function drawZones() {
  const cols = ORDER.filter((m) => scores.rows.some((r) => r.model === m));
  const body = latest.zone_order.map((zone) => {
    const by = Object.fromEntries(rowsFor("D1", zone).map((r) => [r.model, r.mape]));
    const best = Math.min(...Object.values(by));
    return Object.keys(by).length ? [zone, ...cols.map((m) => (by[m] === undefined ? "–"
      : by[m] === best ? `<strong>${fmt(by[m], 2)}%</strong>` : fmt(by[m], 2) + "%"))] : null;
  }).filter(Boolean);
  $("zones").innerHTML = body.length ? table(["Zone", ...cols.map(swatch)], body) : `<p>${waiting()}</p>`;
}

const INPUT_NAMES = {
  temp_c: "temperature", heat_index_c: "heat index", wind_chill_c: "wind chill",
  radiation_wm2: "solar radiation", holiday: "a holiday flag",
};

function drawMethods() {
  const runs = latest.run_counts;
  $("methods-body").innerHTML = `<ul>
    <li><b>Issue time:</b> ${latest.issue_time_local} US Eastern. Only data available by then is used.
      An hour of actual load counts as available ${latest.actuals_lag_hours} h after it ends.</li>
    <li><b>Models:</b> Chronos-2, Chronos-3 and Timestral, zero-shot with no fine-tuning. Each reads the last
      ${latest.context_hours / 168} weeks of hourly load.</li>
    <li><b>NYISO forecast:</b> for each hour, the latest <code>isolf</code> file already posted at the issue time.
      The rest of the issue day therefore comes from the previous morning's file.</li>
    <li><b>Inputs:</b> besides load, every model gets, hourly,
      ${(latest.weather_inputs ?? ["temp_c"]).map((v) => INPUT_NAMES[v] ?? v).join(", ")}
      (weather at one point per zone). Weather is from the NWS National Blend, radiation from NOAA's GFS, both via
      <a href="https://open-meteo.com/">Open-Meteo.com</a> (CC BY 4.0).</li>
    <li><b>No weather look-ahead:</b> each hour uses a model run old enough to have been published by the issue
      time (assuming a 6 h delay), so the weather can be up to a day staler than what was really available.
      NYISO's own weather inputs differ and are not published here.</li>
    <li><b>Live forecasts only:</b> every forecast here was produced by the daily job on its issue date,
      before the next day began. Nothing is replayed after the fact. ${latest.live_days} issue dates so far,
      starting ${latest.first_live}.</li>
    <li><b>Scoring:</b> all models are scored on the same hours and the same actuals (palIntegrated).
      NYCA is the sum of the 11 zones: actuals, NYISO and every model are summed the same way.
      Summing zonal 10-90% limits makes the statewide band wider than needed. Holidays and extreme days are included.</li>
  </ul><div class="scroll">` + table(["Model", "Version used in the latest run"],
    present(latest.versions).map((m) => [swatch(m), latest.versions[m]])) + "</div>";
}

function drawAll() { drawLeaderboard(); drawActuals(); drawErrors(); drawZones(); drawForecast(); }

async function load(name) {
  const r = await fetch(`data/${name}.json`, { cache: "no-store" });
  if (!r.ok) throw new Error(`${name}.json: HTTP ${r.status}`);
  return r.json();
}

(async () => {
  try {
    [latest, scores, history] = await Promise.all(["latest", "scores", "history"].map(load));
  } catch (e) {
    $("updated").textContent = `Could not load data (${e.message}). Serve this folder over HTTP.`;
    return;
  }
  const when = (s) => (s ? s.slice(0, 16).replace("T", " ") + " ET" : "unknown");
  $("updated").textContent = `Forecast issued ${when(latest.issue_time)}; NYISO file posted ${when(latest.nyiso_posted)}; page built ${when(latest.built_at)}.`;
  $("zone").innerHTML = latest.zone_order.map((z) => `<option>${z}</option>`).join("");
  $("zone").addEventListener("change", drawAll);
  $("bands").addEventListener("change", drawForecast);
  $("bucket").addEventListener("change", drawLeaderboard);
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", drawAll);
  // redraw when a phone is turned, since the chart layout differs by width
  let wasPhone = phone();
  addEventListener("resize", () => { if (phone() !== wasPhone) { wasPhone = phone(); drawAll(); } });
  drawMethods();
  drawAll();
})();
