import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";

const app = express();
const port = process.env.PORT || 3000;
const here = path.dirname(fileURLToPath(import.meta.url));
const cacheDurationMs = 15 * 60 * 1000;
const datasets = {
  airports: {
    url: "https://davidmegginson.github.io/ourairports-data/airports.csv",
    label: "airport"
  },
  runways: {
    url: "https://davidmegginson.github.io/ourairports-data/runways.csv",
    label: "runway"
  }
};
const datasetCache = new Map();

async function loadDataset(name) {
  const definition = datasets[name];
  if (!definition) throw new Error("Unknown airport dataset.");

  const cached = datasetCache.get(name);
  if (cached && Date.now() - cached.fetchedAt < cacheDurationMs) {
    return { ...cached, stale: false };
  }

  try {
    const response = await fetch(definition.url, {
      signal: AbortSignal.timeout(20_000)
    });
    if (!response.ok) {
      throw new Error(`OurAirports responded with HTTP ${response.status}.`);
    }

    const content = await response.text();
    if (!content.trim()) throw new Error("OurAirports returned an empty dataset.");

    const refreshed = { content, fetchedAt: Date.now() };
    datasetCache.set(name, refreshed);
    return { ...refreshed, stale: false };
  } catch (error) {
    if (cached) return { ...cached, stale: true };
    throw error;
  }
}

async function serveDataset(name, response) {
  try {
    const dataset = await loadDataset(name);
    response
      .type("text/csv")
      .set("Cache-Control", `public, max-age=${Math.floor(cacheDurationMs / 1000)}`)
      .set("X-Data-Source", "OurAirports")
      .set("X-Data-Stale", String(dataset.stale))
      .send(dataset.content);
  } catch (error) {
    console.error(`Unable to load OurAirports ${datasets[name].label} data:`, error);
    response.status(502).json({
      error: `OurAirports ${datasets[name].label} data is unavailable. Retry when the provider is reachable.`
    });
  }
}

app.get("/api/airports.csv", (_request, response) => serveDataset("airports", response));
app.get("/api/runways.csv", (_request, response) => serveDataset("runways", response));

app.use(express.static(path.join(here, "public")));

app.listen(port, () => {
  console.log(`Airport planner running at http://localhost:${port}`);
});
