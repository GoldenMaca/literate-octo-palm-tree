export function parseCSV(text) {
  const rows = [];
  let row = [];
  let value = "";
  let quoted = false;

  for (let i = 0; i < text.length; i++) {
    const character = text[i];
    const next = text[i + 1];

    if (character === '"' && quoted && next === '"') {
      value += '"';
      i++;
    } else if (character === '"') {
      quoted = !quoted;
    } else if (character === "," && !quoted) {
      row.push(value);
      value = "";
    } else if ((character === "\n" || character === "\r") && !quoted) {
      if (character === "\r" && next === "\n") i++;
      row.push(value);
      if (row.some(cell => cell !== "")) rows.push(row);
      row = [];
      value = "";
    } else {
      value += character;
    }
  }

  if (value || row.length) {
    row.push(value);
    if (row.some(cell => cell !== "")) rows.push(row);
  }

  const headers = rows.shift() || [];
  return rows
    .filter(cells => cells.length > 1)
    .map(cells => Object.fromEntries(
      headers.map((header, index) => [header, cells[index] ?? ""])
    ));
}

export function runwayEnds(runway) {
  const fields = [
    ["le", runway.le_ident, runway.le_latitude_deg, runway.le_longitude_deg, runway.le_heading_degT],
    ["he", runway.he_ident, runway.he_latitude_deg, runway.he_longitude_deg, runway.he_heading_degT]
  ];

  return fields
    .filter(([, identifier]) => Boolean(identifier))
    .map(([end, identifier, latitude, longitude, heading]) => ({
      end,
      identifier,
      lengthFt: positiveNumber(runway.length_ft),
      widthFt: positiveNumber(runway.width_ft),
      surface: runway.surface || "",
      latitude: coordinate(latitude),
      longitude: coordinate(longitude),
      heading: nonNegativeNumber(heading)
    }));
}

export function filterAirports(airports, runways, filters = {}) {
  const runwayIndex = new Map();
  for (const runway of runways) {
    const airportId = String(runway.airport_ref || "");
    if (!runwayIndex.has(airportId)) runwayIndex.set(airportId, []);
    runwayIndex.get(airportId).push(runway);
  }

  return airports.filter(airport => {
    if (filters.country && airport.iso_country !== filters.country) return false;
    if (filters.type && airport.type !== filters.type) return false;
    if (filters.scheduled && airport.scheduled_service !== "yes") return false;

    const matchingRunways = (runwayIndex.get(String(airport.id)) || [])
      .filter(runway => runway.closed !== "1");

    if (filters.minRunwayFt) {
      const longest = Math.max(0, ...matchingRunways.map(r => positiveNumber(r.length_ft)));
      if (longest < filters.minRunwayFt) return false;
    }
    if (filters.surface) {
      const knownSurfaces = ["ASP", "CON", "GRASS", "GRVL", "WATER"];
      const hasSurface = filters.surface === "OTHER"
        ? matchingRunways.some(r => r.surface && !knownSurfaces.includes(r.surface))
        : matchingRunways.some(r => r.surface === filters.surface);
      if (!hasSurface) return false;
    }
    if (filters.approachAid && !airportHasApproachData(matchingRunways)) return false;

    const query = String(filters.query || "").trim().toLowerCase();
    if (query) {
      const searchable = [
        airport.name, airport.municipality, airport.iata_code, airport.icao_code,
        airport.gps_code, airport.ident, airport.iso_country, airport.country_name
      ].join(" ").toLowerCase();
      if (!searchable.includes(query)) return false;
    }
    return true;
  });
}

export function airportHasApproachData(runways) {
  return runways.some(runway =>
    Boolean(runway.ils_frequency || runway.localizer_frequency || runway.approach_type)
  );
}

export function greatCircleKm(a, b) {
  const radians = value => Number(value) * Math.PI / 180;
  const latitude1 = radians(a.latitude_deg);
  const latitude2 = radians(b.latitude_deg);
  const deltaLatitude = latitude2 - latitude1;
  const deltaLongitude = radians(b.longitude_deg) - radians(a.longitude_deg);
  const haversine = Math.min(1, Math.max(0,
    Math.sin(deltaLatitude / 2) ** 2 +
    Math.cos(latitude1) * Math.cos(latitude2) * Math.sin(deltaLongitude / 2) ** 2
  ));
  return 6371 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

export function calculateRoute(stops, speedKmh, bufferMinutes, maximumMinutes = 960) {
  const speed = Number(speedKmh);
  const buffer = Number(bufferMinutes);
  const validSettings = Number.isFinite(speed) && speed >= 100 && speed <= 1200 &&
    Number.isFinite(buffer) && buffer >= 0 && buffer <= 240;
  const legs = [];
  let flyingMinutes = 0;
  let bufferTotal = 0;
  let layoverMinutes = 0;
  const warnings = [];

  if (!validSettings) warnings.push("Set a cruise speed from 100–1,200 km/h and a buffer from 0–240 minutes.");

  for (let index = 0; index < stops.length - 1; index++) {
    const from = stops[index];
    const to = stops[index + 1];
    const distanceKm = greatCircleKm(from, to);
    const flightMinutes = validSettings ? distanceKm / speed * 60 : 0;
    const legBuffer = validSettings ? buffer : 0;
    const layover = Math.max(0, Number(from.layoverAfter) || 0);

    legs.push({ from, to, distanceKm, flightMinutes, bufferMinutes: legBuffer, layoverMinutes: layover });
    flyingMinutes += flightMinutes;
    bufferTotal += legBuffer;
    layoverMinutes += layover;

    if (flightMinutes < 60) {
      warnings.push(`${from.name} → ${to.name} is under the one-hour minimum flight estimate.`);
    }
  }

  const totalMinutes = flyingMinutes + bufferTotal + layoverMinutes;
  if (totalMinutes > maximumMinutes) {
    warnings.push(`Route exceeds the ${Math.floor(maximumMinutes / 60)}-hour total limit.`);
  }
  if (new Set(stops.map(stop => String(stop.id))).size !== stops.length) {
    warnings.push("Duplicate airports are not allowed in a route.");
  }

  return {
    legs, flyingMinutes, bufferMinutes: bufferTotal, layoverMinutes, totalMinutes,
    validSettings, withinLimit: totalMinutes <= maximumMinutes,
    legsMeetMinimum: legs.every(leg => leg.flightMinutes >= 60),
    hasDuplicates: new Set(stops.map(stop => String(stop.id))).size !== stops.length,
    warnings
  };
}

export function reorderStops(stops, fromIndex, toIndex) {
  if (!Number.isInteger(fromIndex) || !Number.isInteger(toIndex) ||
      fromIndex < 0 || fromIndex >= stops.length || toIndex < 0 || toIndex >= stops.length) {
    return [...stops];
  }
  const reordered = [...stops];
  const [stop] = reordered.splice(fromIndex, 1);
  reordered.splice(toIndex, 0, stop);
  return reordered;
}

export function positiveNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

function nonNegativeNumber(value) {
  if (value == null || String(value).trim() === "") return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

function coordinate(value) {
  if (value == null || String(value).trim() === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}
