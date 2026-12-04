// Source IDs identify physical neighboring points, including waypoints.
export function compassDirection(station, neighbor) {
    const radians = value => value * Math.PI / 180;
    const lat1 = radians(station.lat);
    const lat2 = radians(neighbor.lat);
    const deltaLon = radians(neighbor.lng - station.lng);
    const x = Math.sin(deltaLon) * Math.cos(lat2);
    const y = Math.cos(lat1) * Math.sin(lat2)
        - Math.sin(lat1) * Math.cos(lat2) * Math.cos(deltaLon);
    if (Math.abs(x) + Math.abs(y) < 1e-12) return null;
    const bearing = (Math.atan2(x, y) * 180 / Math.PI + 360) % 360;
    return ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(bearing / 45) % 8];
}

export function addStationEntries(line, map, stationIDtoNewID, stations, lineIDs) {
    const overrides = new Set(line.waypointOverrides ?? []);
    line.stationIds.forEach((sourceID, index) => {
        const source = map.stations[sourceID];
        const generatedID = stationIDtoNewID[sourceID];
        if (!source || source.isWaypoint || overrides.has(sourceID) || generatedID === undefined) return;
        const station = stations[generatedID];
        for (const step of [-1, 1]) {
            let neighborIndex = index + step;
            // Repeated references to the station itself do not define an entry.
            while (line.stationIds[neighborIndex] === sourceID) neighborIndex += step;
            const neighborID = line.stationIds[neighborIndex];
            const neighbor = map.stations[neighborID];
            if (!neighbor) continue;
            station.entries[neighborID] ??= [];
            for (const lineID of lineIDs) {
                if (!station.entries[neighborID].includes(lineID)) station.entries[neighborID].push(lineID);
            }
            station.entryDirections[neighborID] = compassDirection(source, neighbor);
        }
    });
}
