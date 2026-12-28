import * as maplibregl from
  "https://unpkg.com/maplibre-gl@6.23.1/dist/maplibre-gl.mjs";
import { parseCSV, runwayEnds } from "./planner-core.js";
import { fetchAirportDatasets } from "./data-client.js";

const $ = selector => document.querySelector(selector);
const countryNames = new Intl.DisplayNames(["en"], { type: "region" });
const query = new URLSearchParams(location.search);
const requestedIcao = (query.get("icao") || "").trim().toUpperCase();
const requestedId = query.get("id") || "";

let airport;
let runways = [];
let ends = [];
let map;
let mapReady = false;
let selectedEndIndex = null;

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;",
    '"': "&quot;", "'": "&#39;"
  })[character]);
}

function valueOrUnavailable(value) {
  return value === null || value === undefined || value === ""
    ? '<span class="unavailable">Unavailable</span>'
    : escapeHTML(value);
}

function countryName(code) {
  try {
    return countryNames.of(code) || code || "Unavailable";
  } catch {
    return code || "Unavailable";
  }
}

function airportCoordinates() {
  const latitudeValue = String(airport?.latitude_deg ?? "").trim();
  const longitudeValue = String(airport?.longitude_deg ?? "").trim();
  if (!latitudeValue || !longitudeValue) return null;
  const latitude = Number(latitudeValue);
  const longitude = Number(longitudeValue);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return [longitude, latitude];
}

function initializeMap() {
  map = new maplibregl.Map({
    container: "map",
    style: "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json",
    center: [15, 25],
    zoom: 2,
    minZoom: 1,
    maxZoom: 17,
    attributionControl: true
  });
  map.addControl(new maplibregl.NavigationControl(), "top-right");
  map.on("style.load", () => map.setProjection({ type: "globe" }));
  map.on("load", () => {
    map.addSource("airport-position", {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] }
    });
    map.addSource("airport-runways", {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] }
    });
    map.addSource("runway-ends", {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] }
    });
    map.addSource("selected-end", {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] }
    });
    map.addLayer({
      id: "airport-position-dot",
      type: "circle",
      source: "airport-position",
      paint: {
        "circle-radius": 7,
        "circle-color": "#58c7ff",
        "circle-stroke-color": "#07111d",
        "circle-stroke-width": 2
      }
    });
    map.addLayer({
      id: "airport-runway-lines",
      type: "line",
      source: "airport-runways",
      paint: {
        "line-color": "#ffbf47",
        "line-width": ["interpolate", ["linear"], ["zoom"], 8, 2, 14, 5]
      }
    });
    map.addLayer({
      id: "runway-end-dots",
      type: "circle",
      source: "runway-ends",
      paint: {
        "circle-radius": 5,
        "circle-color": "#e9f2fb",
        "circle-stroke-color": "#07111d",
        "circle-stroke-width": 1.5
      }
    });
    map.addLayer({
      id: "selected-end-dot",
      type: "circle",
      source: "selected-end",
      paint: {
        "circle-radius": 9,
        "circle-color": "#ffbf47",
        "circle-stroke-color": "#ffffff",
        "circle-stroke-width": 2
      }
    });
    map.on("click", "runway-end-dots", event => {
      const feature = event.features?.[0];
      if (feature) selectRunwayEnd(Number(feature.properties.index));
    });
    map.on("mouseenter", "runway-end-dots", () => {
      map.getCanvas().style.cursor = "pointer";
    });
    map.on("mouseleave", "runway-end-dots", () => {
      map.getCanvas().style.cursor = "";
    });
    mapReady = true;
    updateMapSources();
  });
}

function updateMapSources() {
  if (!mapReady || !airport) return;
  const position = airportCoordinates();
  map.getSource("airport-position").setData({
    type: "FeatureCollection",
    features: position ? [{
      type: "Feature",
      geometry: { type: "Point", coordinates: position },
      properties: {}
    }] : []
  });

  const runwayFeatures = [];
  const endFeatures = [];
  runways.forEach((runway, runwayIndex) => {
    if (String(runway.airport_ref) !== String(airport.id) || runway.closed === "1") return;
    const coordinates = [
      [runway.le_longitude_deg, runway.le_latitude_deg],
      [runway.he_longitude_deg, runway.he_latitude_deg]
    ];
    if (coordinates.every(point => point.every(value =>
      String(value ?? "").trim() !== "" && Number.isFinite(Number(value))
    ))) {
      runwayFeatures.push({
        type: "Feature",
        geometry: {
          type: "LineString",
          coordinates: coordinates.map(point => point.map(Number))
        },
        properties: { runwayIndex }
      });
    }
  });
  ends.forEach((end, index) => {
    if (end.latitude === null || end.longitude === null) return;
    endFeatures.push({
      type: "Feature",
      geometry: { type: "Point", coordinates: [end.longitude, end.latitude] },
      properties: { index, identifier: end.identifier }
    });
  });
  map.getSource("airport-runways").setData({
    type: "FeatureCollection", features: runwayFeatures
  });
  map.getSource("runway-ends").setData({
    type: "FeatureCollection", features: endFeatures
  });

  const selected = selectedEndIndex === null ? null : ends[selectedEndIndex];
  const selectedCoordinates = selected &&
    selected.latitude !== null && selected.longitude !== null
    ? [selected.longitude, selected.latitude] : null;
  map.getSource("selected-end").setData({
    type: "FeatureCollection",
    features: selectedCoordinates ? [{
      type: "Feature",
      geometry: { type: "Point", coordinates: selectedCoordinates },
      properties: {}
    }] : []
  });
}

function renderAirport() {
  document.title = `${airport.name} · Airport details`;
  $("#airportName").textContent = airport.name;
  $("#airportSubtitle").textContent =
    `${airport.icao_code || "ICAO unavailable"} · ${countryName(airport.iso_country)}`;
  const show = valueOrUnavailable;
  const position = airportCoordinates();
  const coordinates = position
    ? `${position[1].toFixed(5)}, ${position[0].toFixed(5)}` : null;
  $("#airportFacts").innerHTML = `
    <dt>ICAO</dt><dd>${show(airport.icao_code)}</dd>
    <dt>IATA</dt><dd>${show(airport.iata_code)}</dd>
    <dt>City / country</dt><dd>${show(airport.municipality)} / ${show(countryName(airport.iso_country))}</dd>
    <dt>Coordinates</dt><dd>${show(coordinates)}</dd>
    <dt>Elevation</dt><dd>${show(airport.elevation_ft ? `${airport.elevation_ft} ft` : null)}</dd>
    <dt>Airport type</dt><dd>${show(airport.type)}</dd>
    <dt>Scheduled service</dt><dd>${show(airport.scheduled_service)}</dd>
    <dt>Data source</dt><dd>OurAirports dataset fetched through the planner server</dd>
    <dt>Last updated</dt><dd>Unavailable (no per-record update date)</dd>
  `;
  const airportRunways = runways.filter(runway =>
    String(runway.airport_ref) === String(airport.id) && runway.closed !== "1"
  );
  ends = airportRunways.flatMap((runway, runwayIndex) =>
    runwayEnds(runway).map(end => ({ ...end, runway, runwayIndex }))
  );
  renderRunwayEnds();
  $("#addAirportToPlan").disabled = false;
  if (position) map.flyTo({ center: position, zoom: 10, essential: true });
  updateMapSources();
}

function renderRunwayEnds() {
  const container = $("#runwayEnds");
  if (!ends.length) {
    container.innerHTML = '<p class="small">No runway-end records are available in OurAirports for this airport.</p>';
    return;
  }
  container.innerHTML = ends.map((end, index) => {
    const runwayLight = end.runway.lighted === "1" ? "Yes"
      : end.runway.lighted === "0" ? "No" : null;
    return `
      <article class="runway-end" data-end-card="${index}" aria-current="false">
        <h3>Runway ${valueOrUnavailable(end.identifier)} · ${end.end === "le" ? "lower-numbered end" : "higher-numbered end"}</h3>
        <dl class="end-facts">
          <dt>Runway length</dt><dd>${valueOrUnavailable(end.lengthFt ? `${end.lengthFt.toLocaleString()} ft` : null)}</dd>
          <dt>Width</dt><dd>${valueOrUnavailable(end.widthFt ? `${end.widthFt.toLocaleString()} ft` : null)}</dd>
          <dt>Surface</dt><dd>${valueOrUnavailable(end.surface)}</dd>
          <dt>Published heading</dt><dd>${valueOrUnavailable(end.heading === null ? null : `${end.heading}°T`)}</dd>
          <dt>ILS / localizer frequency</dt><dd>${valueOrUnavailable(null)}</dd>
          <dt>Localizer ident / course</dt><dd>${valueOrUnavailable(null)}</dd>
          <dt>ILS category / glideslope</dt><dd>${valueOrUnavailable(null)}</dd>
          <dt>DME / approach type</dt><dd>${valueOrUnavailable(null)}</dd>
          <dt>Runway / approach lighting</dt><dd>${valueOrUnavailable(runwayLight)} / ${valueOrUnavailable(null)}</dd>
          <dt>Data source</dt><dd>OurAirports runway record</dd>
          <dt>Last updated</dt><dd>${valueOrUnavailable(null)}</dd>
        </dl>
        <button class="subtle" type="button" data-select-end="${index}" aria-pressed="false">
          Show runway end on map
        </button>
      </article>
    `;
  }).join("");
  container.querySelectorAll("[data-select-end]").forEach(button => {
    button.addEventListener("click", () => selectRunwayEnd(Number(button.dataset.selectEnd)));
  });
}

function selectRunwayEnd(index) {
  const end = ends[index];
  if (!end) return;
  selectedEndIndex = index;
  document.querySelectorAll("[data-end-card]").forEach(card => {
    const selected = Number(card.dataset.endCard) === index;
    card.setAttribute("aria-current", String(selected));
    card.querySelector("[data-select-end]")?.setAttribute("aria-pressed", String(selected));
  });
  const hasCoordinates = end.latitude !== null && end.longitude !== null;
  const center = hasCoordinates ? [end.longitude, end.latitude] : airportCoordinates();
  if (center) map.flyTo({ center, zoom: Math.max(12, map.getZoom()), essential: true });
  $("#selectedEndMessage").textContent = hasCoordinates
    ? `Runway end ${end.identifier} selected and highlighted.`
    : center
      ? `Coordinates for runway end ${end.identifier} are unavailable; showing the airport location.`
      : `Coordinates for runway end ${end.identifier} and the airport are unavailable.`;
  updateMapSources();
}

function addAirportToPlan() {
  try {
    const saved = JSON.parse(localStorage.getItem("wapr-current-route") || "null") || {};
    const stops = Array.isArray(saved.stopIds) ? saved.stopIds : [];
    if (stops.some(stop => String(stop.id) === String(airport.id))) {
      $("#selectedEndMessage").textContent = "This airport is already in your trip plan.";
      return;
    }
    const next = {
      name: saved.name || "My route",
      stopIds: [...stops, {
        id: airport.id,
        layoverAfter: saved.defaultLayover === undefined
          ? 25 : Math.max(0, Math.min(1440, Number(saved.defaultLayover) || 0))
      }],
      speed: Number(saved.speed) || 850,
      buffer: saved.buffer === undefined ? 30 : Math.max(0, Number(saved.buffer) || 0),
      defaultLayover: saved.defaultLayover === undefined
        ? 25 : Math.max(0, Math.min(1440, Number(saved.defaultLayover) || 0))
    };
    localStorage.setItem("wapr-current-route", JSON.stringify(next));
    $("#selectedEndMessage").textContent =
      `${airport.icao_code || airport.name} added. Open the planner to see the updated estimate.`;
  } catch (error) {
    $("#selectedEndMessage").textContent = `Could not add airport to this browser's trip plan: ${error.message}`;
  }
}

async function loadAirportData() {
  $("#pageStatus").textContent = "Loading airport and runway data…";
  $("#retryAirportData").hidden = true;
  try {
    const { airportCsv, runwayCsv, stale } = await fetchAirportDatasets();
    const allAirports = parseCSV(airportCsv);
    runways = parseCSV(runwayCsv);
    airport = requestedIcao
      ? allAirports.find(row => String(row.icao_code || "").toUpperCase() === requestedIcao)
      : allAirports.find(row => String(row.id) === requestedId);
    if (!airport) throw new Error("No airport matched this page link. Return to the map and search a valid ICAO.");
    renderAirport();
    $("#pageStatus").textContent = stale
      ? "Showing stale server-cached OurAirports data. Check again later for an update."
      : "Reference data from OurAirports. Per-record update date unavailable.";
  } catch (error) {
    $("#pageStatus").textContent = error.message;
    $("#retryAirportData").hidden = false;
  }
}

$("#addAirportToPlan").addEventListener("click", addAirportToPlan);
$("#retryAirportData").addEventListener("click", loadAirportData);

function updateZuluTime() {
  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC", hour: "2-digit", minute: "2-digit", second: "2-digit",
    hourCycle: "h23"
  }).format(new Date());
  $("#zuluTime").textContent = `Zulu ${time}Z`;
}

updateZuluTime();
setInterval(updateZuluTime, 1000);
initializeMap();
loadAirportData();
