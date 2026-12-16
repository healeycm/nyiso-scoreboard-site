# NYISO load forecast scoreboard

A static page comparing day-ahead load forecasts for New York State and its 11 zones from three
time-series foundation models (Chronos-2, Chronos-3, Timestral) against NYISO's own forecast.
Only live forecasts, made each morning before the target day, are shown.

- `index.html`, `app.js`, `style.css`: the page (Plotly.js from a CDN, no build step).
- `data/`: JSON written once a day by the forecasting job, which lives in a separate private repository.

Actual load and NYISO's forecasts come from NYISO's public data (mis.nyiso.com). Weather inputs come from
Open-Meteo. Nothing here is investment, trading or operating advice.
