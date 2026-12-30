"use strict";

// colour follows the model everywhere on the page
const MODELS = {
  chronos2_wx: { label: "Chronos-2", color: "--chronos2" },
  chronos3_wx: { label: "Chronos-3", color: "--chronos3" },
  chronos3_wx_year: { label: "Chronos-3, 53 weeks", color: "--chronos3year", dash: "dash" },
  timestral_wx: { label: "Timestral", color: "--timestral" },
  NYISO: { label: "NYISO", color: "--nyiso" },
};
const ORDER = Object.keys(MODELS);
// started later than the others, so it is left out of the all-day averages and compared on shared days only
const LONG = "chronos3_wx_year";
const INPUT_NAMES = {
  temp_c: "temperature", heat_index_c: "heat index", wind_chill_c: "wind chill",
  radiation_wm2: "solar radiation", holiday: "a holiday flag",
};
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const $ = (id) => document.getElementById(id);
const present = (obj) => ORDER.filter((m) => m in obj);
const fmt = (v, d = 0) => (v === null || v === undefined ? "–" : v.toLocaleString("en-US",
  { minimumFractionDigits: d, maximumFractionDigits: d }));
const swatch = (m) => `<span class="swatch" style="background:var(${MODELS[m].color})"></span>${MODELS[m].label}`;
const table = (head, rows) => `<table><thead><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr></thead>
  <tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`;

let latest, scores, history;

// phones: no drag or zoom (so the page still scrolls under a finger), the unit in the corner instead of
// a rotated axis title, and room under the chart for a legend that wraps
const phone = () => matchMedia("(max-width: 640px)").matches;
const PLOT = { responsive: true, displayModeBar: false, scrollZoom: false };

function layout(yTitle) {
  const small = phone();
  return {
    paper_bgcolor: css("--surface"), plot_bgcolor: css("--surface"),
    font: { color: css("--text"), family: "-apple-system, Segoe UI, Helvetica, Arial, sans-serif", size: small ? 12 : 13 },
    margin: small ? { l: 8, r: 8, t: 22, b: 80 } : { l: 56, r: 12, t: 8, b: 36 },
    hovermode: "x unified", dragmode: small ? false : "zoom",
    hoverlabel: { bgcolor: css("--surface") },
    legend: small ? { orientation: "h", x: 0, y: -0.14, yanchor: "top" } : { orientation: "h", y: -0.12 },
    xaxis: { gridcolor: css("--grid"), fixedrange: small, ...(small ? { nticks: 4 } : {}) },
    yaxis: { gridcolor: css("--grid"), fixedrange: small, automargin: true, ...(small ? {} : { title: { text: yTitle } }) },
    annotations: small ? [{ text: yTitle, xref: "paper", yref: "paper", x: 0, y: 1.02, yanchor: "bottom",
      showarrow: false, font: { color: css("--muted"), size: 12 } }] : [],
  };
}

// before anything is scored, say when the first score will come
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

const rowsFor = (zone) => scores.rows
  .filter((r) => r.window === "all" && r.bucket === "D1" && r.zone === zone && r.model in MODELS && r.model !== LONG);

function drawLeaderboard() {
  const zone = $("zone").value;
  const rows = rowsFor(zone).sort((a, b) => a.mape - b.mape);
  if (!rows.length) { $("leaderboard").innerHTML = `<p>${waiting()}</p>`; return; }
  $("leaderboard").innerHTML = table(["Model", "MAPE", "Peak miss (MW)", `Better than NYISO (${rows[0].n_days} days)`],
    rows.map((r) => [swatch(r.model), fmt(r.mape, 2) + "%", fmt(r.peak_abs_err),
      r.model === "NYISO" ? "–" : wins(zone, r.model)]));
}

// 48 and 53 weeks of history: scores on the days both have, then the newest day-ahead peaks
function drawLonger() {
  const h = history[$("zone").value];
  const cols = ["chronos3_wx", LONG, "NYISO"];
  const name = (m) => (m === "chronos3_wx" ? swatch(m).replace("Chronos-3", "Chronos-3, 48 weeks") : swatch(m));
  if (!h?.hourly.models[LONG]) { $("longer").innerHTML = "<p>No forecast yet.</p>"; return; }
  const mean = (v) => v.reduce((a, b) => a + b, 0) / v.length;
  const shared = h.dates.map((date, i) => i).filter((i) => cols.every((m) => (h.mape[m]?.[i] ?? null) !== null));
  const days = shared.map((i) => h.days.find((d) => d.date === h.dates[i]));
  let out = !shared.length ? "<p>No day has been scored for both versions yet.</p>"
    : table(["Same days only", "MAPE", "Peak miss (MW)"], cols.map((m) => [name(m),
      fmt(mean(shared.map((i) => h.mape[m][i])), 2) + "%",
      fmt(mean(days.map((d) => Math.abs(d.peaks[m] - d.actual_peak))))])) +
      `<p class="muted">${shared.length} scored day${shared.length > 1 ? "s" : ""}, from ${days[0].date}. ` +
      "Far too few to say which is better until there are many more.</p>";
  const t = h.hourly;
  const target = t.ts[t.ts.length - 1].slice(0, 10);
  const peak = (m) => Math.max(...t.models[m].filter((v, i) => t.ts[i].startsWith(target) && v !== null));
  out += table([`Newest forecast, ${target}`, "Peak (MW)"],
    cols.filter((m) => t.models[m]).map((m) => [name(m), Number.isFinite(peak(m)) ? fmt(peak(m)) : "–"]));
  $("longer").innerHTML = out;
}

function drawActuals() {
  const h = history[$("zone").value];
  if (!h) { $("actual-chart").textContent = "No day-ahead forecast yet."; $("recent").innerHTML = ""; return; }
  const t = h.hourly;
  const traces = [{ x: t.ts, y: t.actual, name: "Actual", mode: "lines", line: { color: css("--text"), width: 2.5 } },
    ...present(t.models).map((m) => ({ x: t.ts, y: t.models[m], name: MODELS[m].label, mode: "lines",
      line: { color: css(MODELS[m].color), width: 2, dash: MODELS[m].dash } }))];
  const l = layout("MW");
  l.xaxis.rangeselector = { bgcolor: css("--surface"), activecolor: css("--grid"), buttons: [
    { count: 7, label: "7 days", step: "day", stepmode: "backward" },
    { count: 30, label: "30 days", step: "day", stepmode: "backward" },
    { step: "all", label: "all" }] };
  if (phone()) l.xaxis.rangeselector.y = 1.12;  // above the unit label, not on top of it
  l.margin.t = phone() ? 58 : 32;
  // open on the last two weeks once there is more than that
  if (t.ts.length > 14 * 24) l.xaxis.range = [t.ts[t.ts.length - 14 * 24], t.ts[t.ts.length - 1]];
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
    line: { color: css(MODELS[m].color), width: 2, dash: MODELS[m].dash }, hovertemplate: "%{y:.2f}%",
  })), l, PLOT);
}

function drawZones() {
  const cols = ORDER.filter((m) => m !== LONG && scores.rows.some((r) => r.model === m));
  const body = latest.zone_order.map((zone) => {
    const by = Object.fromEntries(rowsFor(zone).map((r) => [r.model, r.mape]));
    const best = Math.min(...Object.values(by));
    return Object.keys(by).length ? [zone, ...cols.map((m) => (by[m] === undefined ? "–"
      : by[m] === best ? `<strong>${fmt(by[m], 2)}%</strong>` : fmt(by[m], 2) + "%"))] : null;
  }).filter(Boolean);
  $("zones").innerHTML = body.length ? table(["Zone", ...cols.map(swatch)], body) : `<p>${waiting()}</p>`;
}

function drawMethods() {
  const inputs = (latest.weather_inputs ?? ["temp_c"]).map((v) => INPUT_NAMES[v] ?? v).join(", ");
  $("methods-body").innerHTML = `<ul>
    <li><b>Live only.</b> Every forecast is made by a daily job at ${latest.issue_time_local} US Eastern, using only
      data available then, and is never redone. ${latest.live_days} issue dates so far, starting ${latest.first_live}.</li>
    <li><b>Models.</b> Chronos-2, Chronos-3 and Timestral, used as they come, with no training on this data. Each reads
      the last ${latest.context_hours / 168} weeks of hourly load for a zone, plus ${inputs} as inputs. A second copy of Chronos-3, shown with a dashed
      line, reads 53 weeks, so the same week a year earlier is in view.</li>
    <li><b>Weather.</b> NWS National Blend (radiation from NOAA's GFS) via
      <a href="https://open-meteo.com/">Open-Meteo.com</a> (CC BY 4.0), one point per zone. Each hour uses a weather run
      old enough to have been published by the issue time.</li>
    <li><b>NYISO.</b> The latest NYISO forecast file posted before the issue time. NYISO's own inputs are not public.</li>
    <li><b>Scoring.</b> All forecasts are scored on the same hours against NYISO's published load. Statewide (NYCA) is
      the sum of the 11 zones for every forecaster. Holidays and extreme days are included.</li>
  </ul><details><summary>Model versions</summary><div class="scroll">` +
    table(["Model", "Version used in the latest run"], present(latest.versions).map((m) => [swatch(m), latest.versions[m]])) +
    "</div></details>";
}

function drawAll() { drawLeaderboard(); drawLonger(); drawActuals(); drawErrors(); drawZones(); }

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
  const built = latest.built_at ? latest.built_at.slice(0, 16).replace("T", " ") + " ET" : "unknown";
  $("updated").textContent = `Updated ${built}.`;
  $("zone").innerHTML = latest.zone_order.map((z) => `<option>${z}</option>`).join("");
  $("zone").addEventListener("change", drawAll);
  // redraw when a phone is turned, since the chart layout differs by width
  let wasPhone = phone();
  addEventListener("resize", () => { if (phone() !== wasPhone) { wasPhone = phone(); drawAll(); } });
  drawMethods();
  drawAll();
})();
