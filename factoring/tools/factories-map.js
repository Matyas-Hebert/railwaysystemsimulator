import * as districtData from "../generated/district-borders.js";
import * as factoryData from "../generated/factories.js";
import * as itemData from "../generated/items.js";
import * as timetableData from "../generated/timetable.js";

const WIDTH = 1200;
const HEIGHT = 800;
const PADDING = 24;

const districtLayer = document.querySelector("#_districtlayer");
const factoryLayer = document.querySelector("#_factorylayer");
const itemFilters = document.querySelector("#_itemfilters");
const legend = document.querySelector("#_legend");
const factoryDetails = document.querySelector("#_factorydetails");
const stationByLonLat = new Map(
    timetableData.timetable.stations.map(station => [String(station.lonlat), station])
);
const itemById = new Map(itemData.items.map(item => [Number(item.id), item]));
const colorByItemId = new Map(
    itemData.items.map((item, index) => [
        Number(item.id),
        `hsl(${Math.round(index * 137.508) % 360} 72% 58%)`
    ])
);

function projectCoordinate(lon, lat) {
    const latitude = Math.max(-85, Math.min(85, lat)) * Math.PI / 180;
    return {
        x: lon * Math.PI / 180,
        y: -Math.log(Math.tan(Math.PI / 4 + latitude / 2))
    };
}

function createProjection() {
    const coordinates = districtData.districtBorders
        .flatMap(district => district.borderVertices)
        .map(([lon, lat]) => projectCoordinate(lon, lat));
    const minX = Math.min(...coordinates.map(point => point.x));
    const maxX = Math.max(...coordinates.map(point => point.x));
    const minY = Math.min(...coordinates.map(point => point.y));
    const maxY = Math.max(...coordinates.map(point => point.y));
    const scale = Math.min(
        (WIDTH - PADDING * 2) / (maxX - minX),
        (HEIGHT - PADDING * 2) / (maxY - minY)
    );
    const offsetX = (WIDTH - (maxX - minX) * scale) / 2;
    const offsetY = (HEIGHT - (maxY - minY) * scale) / 2;

    return (lon, lat) => {
        const point = projectCoordinate(lon, lat);
        return {
            x: offsetX + (point.x - minX) * scale,
            y: offsetY + (point.y - minY) * scale
        };
    };
}

function createSvgElement(name) {
    return document.createElementNS("http://www.w3.org/2000/svg", name);
}

function getItemName(item) {
    return item.name === "beer" ? "Pivo" : item.name;
}

function createDistricts(project) {
    districtData.districtBorders.forEach(district => {
        const polygon = createSvgElement("polygon");
        polygon.classList.add("map-district");
        polygon.dataset.country = district.country;
        polygon.setAttribute("points", district.borderVertices
            .map(([lon, lat]) => {
                const point = project(lon, lat);
                return `${point.x},${point.y}`;
            })
            .join(" "));
        polygon.setAttribute("aria-label", district.name);
        const title = createSvgElement("title");
        title.textContent = `${district.name} · ${district.country}`;
        polygon.appendChild(title);
        polygon.addEventListener("mouseenter", () => {
            document.querySelector("#_districtstatus").textContent
                = `${district.name} · ${district.country === "CZ" ? "Česko" : "Slovensko"}`;
        });
        polygon.addEventListener("mouseleave", () => {
            document.querySelector("#_districtstatus").textContent
                = "Najeďte na okres pro zobrazení jeho názvu.";
        });
        districtLayer.appendChild(polygon);
    });
}

function createItemFilters() {
    itemData.items.forEach(item => {
        const itemId = Number(item.id);
        const color = colorByItemId.get(itemId);
        const label = document.createElement("label");
        label.className = "item-filter";
        label.style.setProperty("--item-color", color);

        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.value = String(itemId);
        checkbox.checked = true;
        checkbox.addEventListener("change", renderFactories);

        const swatch = document.createElement("span");
        swatch.className = "item-swatch";
        const name = document.createElement("span");
        name.textContent = getItemName(item);
        label.append(checkbox, swatch, name);
        itemFilters.appendChild(label);
    });
}

function renderLegend(selectedItemIds) {
    legend.replaceChildren();
    selectedItemIds.forEach(itemId => {
        const item = itemById.get(itemId);
        if (!item) return;
        const entry = document.createElement("span");
        entry.className = "legend-item";
        entry.style.setProperty("--item-color", colorByItemId.get(itemId));
        const swatch = document.createElement("span");
        swatch.className = "legend-swatch";
        const label = document.createElement("span");
        label.textContent = getItemName(item);
        entry.append(swatch, label);
        legend.appendChild(entry);
    });
}

function showFactoryDetails(factory, station, dot) {
    factoryLayer.querySelectorAll(".factory-dot.selected").forEach(selectedDot => {
        selectedDot.classList.remove("selected");
        selectedDot.setAttribute("aria-pressed", "false");
    });
    dot.classList.add("selected");
    dot.setAttribute("aria-pressed", "true");

    const item = itemById.get(Number(factory.itemId));
    factoryDetails.replaceChildren();
    factoryDetails.style.setProperty(
        "--item-color",
        colorByItemId.get(Number(factory.itemId)) || "#e63946"
    );
    const name = document.createElement("strong");
    name.textContent = factory.name;
    const itemLine = document.createElement("p");
    itemLine.textContent = "Zboží: " + getItemName(item || { name: "zboží" });
    const stationLine = document.createElement("p");
    stationLine.textContent = "Stanice: " + station.name;
    factoryDetails.append(name, itemLine, stationLine);
    if (factory.comment) {
        const comment = document.createElement("p");
        comment.textContent = "Poznámka: " + factory.comment;
        factoryDetails.appendChild(comment);
    }
    factoryDetails.hidden = false;
}

function renderFactories() {
    factoryLayer.replaceChildren();
    factoryDetails.replaceChildren();
    factoryDetails.hidden = true;
    const selectedItemIds = [...itemFilters.querySelectorAll("input:checked")]
        .map(input => Number(input.value));
    const selectedItems = new Set(selectedItemIds);
    const visibleFactories = factoryData.factories.filter(factory =>
        selectedItems.has(Number(factory.itemId))
    );
    const project = createProjection();
    let missingStations = 0;

    visibleFactories.forEach(factory => {
        const station = stationByLonLat.get(String(factory.lonlat));
        if (!station) {
            missingStations++;
            return;
        }
        const itemId = Number(factory.itemId);
        const point = project(station.lon, station.lat);
        const dot = createSvgElement("circle");
        dot.classList.add("factory-dot");
        dot.setAttribute("cx", String(point.x));
        dot.setAttribute("cy", String(point.y));
        dot.setAttribute("r", "6");
        dot.setAttribute("fill", colorByItemId.get(itemId) || "#e63946");
        dot.setAttribute("aria-label", `${factory.name} · ${getItemName(itemById.get(itemId) || { name: "zboží" })}`);
        dot.setAttribute("role", "button");
        dot.setAttribute("tabindex", "0");
        dot.setAttribute("aria-pressed", "false");
        dot.addEventListener("click", () => showFactoryDetails(factory, station, dot));
        dot.addEventListener("keydown", event => {
            if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                showFactoryDetails(factory, station, dot);
            }
        });
        const title = createSvgElement("title");
        title.textContent = `${factory.name} · ${getItemName(itemById.get(itemId) || { name: "zboží" })}`;
        dot.appendChild(title);
        factoryLayer.appendChild(dot);
    });

    const shownCount = visibleFactories.length - missingStations;
    document.querySelector("#_mapsummary").textContent
        = `Zobrazeno ${shownCount} ${shownCount === 1 ? "výrobna" : "výroben"}`
        + (missingStations > 0 ? ` · ${missingStations} bez odpovídající stanice` : "");
    renderLegend(selectedItemIds);
}

function setAllFilters(checked) {
    itemFilters.querySelectorAll("input").forEach(input => {
        input.checked = checked;
    });
    renderFactories();
}

function initialize() {
    const project = createProjection();
    createDistricts(project);
    createItemFilters();
    document.querySelector("#_selectall").addEventListener("click", () => setAllFilters(true));
    document.querySelector("#_selectnone").addEventListener("click", () => setAllFilters(false));
    renderFactories();
}

document.addEventListener("DOMContentLoaded", initialize);
