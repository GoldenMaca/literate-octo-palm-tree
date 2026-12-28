const DATA_ENDPOINTS = [
  { url: "/api/airports.csv", label: "Airport data" },
  { url: "/api/runways.csv", label: "Runway data" }
];

async function responseFailure(response, label) {
  if (response.status === 404) {
    return `${label} endpoint returned 404. This app needs its Express API; run \`npm start\` from the project folder instead of opening it with a static preview or Live Server.`;
  }

  let detail = "";
  if ((response.headers.get("content-type") || "").includes("application/json")) {
    const body = await response.text();
    try {
      const payload = JSON.parse(body);
      if (typeof payload.error === "string") detail = ` ${payload.error}`;
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      detail = " The server returned invalid JSON.";
    }
  }

  return `${label} request failed (HTTP ${response.status}).${detail}`;
}

export async function fetchAirportDatasets(fetcher = fetch) {
  let responses;
  try {
    responses = await Promise.all(
      DATA_ENDPOINTS.map(endpoint => fetcher(endpoint.url))
    );
  } catch (error) {
    if (error instanceof TypeError) {
      throw new Error(
        "Could not reach the airport data API. Start the app with `npm start` from the project folder and open the URL shown by Express.",
        { cause: error }
      );
    }
    throw error;
  }

  const failures = [];
  for (const [index, response] of responses.entries()) {
    const endpoint = DATA_ENDPOINTS[index];
    if (!response.ok) {
      failures.push(await responseFailure(response, endpoint.label));
      continue;
    }
    if (!(response.headers.get("content-type") || "").includes("text/csv")) {
      failures.push(`${endpoint.label} endpoint did not return CSV. Start the app with \`npm start\` from the project folder.`);
    }
  }
  if (failures.length) throw new Error(failures.join(" "));

  const [airportCsv, runwayCsv] = await Promise.all(
    responses.map(response => response.text())
  );
  if (!airportCsv.trim() || !runwayCsv.trim()) {
    throw new Error("The airport data API returned an empty CSV. Retry when OurAirports is reachable.");
  }

  return {
    airportCsv,
    runwayCsv,
    stale: responses.some(response =>
      response.headers.get("X-Data-Stale") === "true"
    )
  };
}
