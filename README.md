# World Airport Route Planner

A dark, MapLibre-powered airport explorer and route planner for flight-simulator use. It is a planning aid, not a real-world dispatch, navigation, or operational flight-planning system.

## Project structure

```text
g/
├── package.json
├── server.js
├── README.md
├── public/
│   ├── airport.html
│   ├── airport-page.js
│   ├── data-client.js
│   ├── index.html
│   └── planner-core.js
└── test/
    ├── data-client.test.js
    └── planner-core.test.js
```

Express serves the app and proxies the fixed OurAirports CSV sources through `/api/airports.csv` and `/api/runways.csv`. The server caches successful responses for 15 minutes and, when an upstream refresh fails, may serve a previously fetched copy with an explicit stale-data response header. No third-party credentials or API keys are used. `planner-core.js` contains pure parsing, filtering, runway-end, and route-time functions used by the browser and Node's built-in test runner.

Run the app with `npm start` rather than a static preview/Live Server: the airport data endpoints are provided by Express. If an endpoint is missing or the provider is unavailable, the page displays the HTTP status and available server error instead of a generic download failure.

## Requirements and run

- Node.js 20 or newer and npm
- Internet access for the map style, MapLibre module, border data, and OurAirports datasets

From this directory:

```sh
npm install
npm test
npm start
```

Open [http://localhost:3000](http://localhost:3000). Set `PORT` to change the Express port. To rerun tests later, use `npm test`.

## Features

- MapLibre GL globe with a flat-map projection option, zoom controls, and viewport/zoom-limited airport and runway rendering.
- Small exact-ICAO map jump, with broader name/city/code/country search and runway filters kept in an expandable browse section.
- Dedicated airport pages with published codes, coordinates, elevation, type, runway ends, identifiers, lengths, widths, surface, heading when published, and runway lighting where available.
- Live Zulu/UTC clock on the planner page; airport details open separately from map markers or browse results.
- Explicit “Unavailable” values for missing data. Selecting a runway end centers/highlights its published coordinates where present.
- Route stop add/remove/reorder controls, individual stop layovers, cruise-speed profiles, per-leg buffers, per-leg estimates, 16-hour route warning, one-hour minimum leg warning, and candidate-stop suggestions for a single leg estimated above the total-time cap.
- Local route persistence; save/load/duplicate named routes; JSON import/export; shareable URL containing route identifiers and settings; fit-to-route, copy summary, and print controls.
- ChartFox is an external link only. No protected chart scraping or embedded-chart claims.

## Estimates and validation assumptions

- A route's 16-hour total includes estimated great-circle flying time, the configured per-leg buffer, and layovers at stops with a following leg. A destination stop has no layover added to the completed trip.
- The one-hour leg check uses distance divided by configured average cruise speed; buffers do not make a short leg meet the minimum.
- Candidate stop suggestions are ranked by direct-distance detour for a single leg estimated to exceed 16 hours. They are advisory only and do not alter the route unless selected.
- Distances are spherical great-circle estimates. Times do not model winds, routing, climb/descent, aircraft performance, fuel, airspace, procedures, or simulator-specific settings.
- The sample aircraft profiles are speed presets only; no aircraft-specific range/performance database is included.
- Route data is stored in this browser's local storage. Shared links include only airport identifiers and route settings, not personal data.

## Data sources, attribution, and limitations

- **Airports and runways:** [OurAirports data downloads](https://ourairports.com/data/), fetched from the [OurAirports CSV distribution](https://davidmegginson.github.io/ourairports-data/). The data is community-maintained and provided for reference; values can be missing or stale. The application displays attribution and does not infer unavailable fields. Consult OurAirports' [data notes](https://ourairports.com/data/) for source details and usage.
- **Map library:** [MapLibre GL JS](https://maplibre.org/maplibre-gl-js/docs/), version 6.23.1, loaded from unpkg.
- **Map style/tiles:** [CARTO Dark Matter](https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json), with data attribution for [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) and [CARTO](https://carto.com/about-carto/). The external style/tile service may change or impose usage limits; review the providers' current terms before production deployment. MapLibre's map attribution control is enabled.
- **Country borders:** [Natural Earth admin-0 countries GeoJSON](https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_110m_admin_0_countries.geojson). Natural Earth data is [public domain](https://www.naturalearthdata.com/about/terms-of-use/); the map credits it in the visible map toolbar.
- **Charts:** [ChartFox](https://chartfox.org/). The dedicated airport page opens the ChartFox website in a new tab; it does not fetch or embed charts. ChartFox login, access, availability, and terms are handled by ChartFox.

OurAirports runway records do not supply a dependable runway-end navigation-aid/procedure database in this app. ILS/localizer frequencies and idents, localizer courses, ILS categories, glideslope angles, DME, approach types, and approach lighting therefore display as **Unavailable**. A missing date is also shown as unavailable rather than guessed. Runway lighting is reported only when a value exists in the source runway record.

For real-world flying, use current official aeronautical information, charts, NOTAMs, and qualified operational systems. Do not rely on this simulator-focused tool for actual navigation, dispatch, or safety decisions.

## Troubleshooting

- **Data loading error:** verify internet access and retry with the visible button. The Express server must be running and able to reach OurAirports. If it has an older cached copy, the page marks that data as stale.
- **Blank or incomplete map:** check network access to MapLibre's pinned unpkg module and CARTO's style/tiles; verify the browser console for provider/network errors.
- **Charts:** ChartFox opens externally and may require a separate account or sign-in. No chart is embedded by this planner.
- **Saved routes:** route state is local to the current browser profile. Export a JSON file to move a route to another browser.
- **Tests:** `npm test` requires Node.js 20+; tests use Node's built-in test runner and need no additional test dependency.

## Not implemented / external data needed

- Verified navigation-aid and approach-procedure data, current official chart retrieval, authenticated/embedded ChartFox charts, and freshness timestamps require a documented provider/API and permission.
- Weather overlays, geographic regions beyond country filtering, aircraft-specific range/performance, and operational routing/fuel calculations are not included.
- The hosted CARTO style and tile service may impose availability or usage limits.
