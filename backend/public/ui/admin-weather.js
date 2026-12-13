const el = (id) => document.getElementById("weather-" + id);
const canvas = el("map");
const ctx = canvas.getContext("2d");
const stations = el("list");
const north = 111320;
const east = north * Math.cos((38 * Math.PI) / 180);
let coast,
    points = [],
    visible = [],
    selected,
    zoom = 1,
    cx = 0,
    cy = 0,
    drag,
    busy = false;
const x = (p) => (p.lon - 15) * east;
const y = (p) => (38 - p.lat) * north;
const date = (ms) =>
    ms == null
        ? "—"
        : new Date(ms).toISOString().slice(0, 16).replace("T", " ") + " UTC";
const knots = (ms) =>
    ms == null ? "—" : ((ms * 3600) / 1852).toFixed(1) + " kn";
const normal = (value) =>
    value.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
const colors = {
    fresh: "#146451",
    stale: "#ad5b0d",
    fallback: "#963f39",
    missing: "#494860",
};
const scale = () =>
    zoom *
    Math.min(
        canvas.clientWidth / (44 * east),
        canvas.clientHeight / (18 * north),
    );

function draw() {
    const dpr = Math.min(2, devicePixelRatio);
    const w = canvas.clientWidth,
        h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    if (!coast) return;
    const s = scale();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = "#b8d7dc";
    ctx.fillRect(0, 0, w, h);
    ctx.translate(w / 2 - cx * s, h / 2 - cy * s);
    ctx.save();
    ctx.scale(s, s);
    ctx.fillStyle = "#f2e3bf";
    ctx.strokeStyle = "#8a7753";
    ctx.lineWidth = 1 / s;
    ctx.fill(coast);
    ctx.stroke(coast);
    ctx.restore();
    for (const p of visible) {
        ctx.save();
        ctx.translate(x(p) * s, y(p) * s);
        const r = zoom < 2 ? 3 : 5;
        ctx.fillStyle = ctx.strokeStyle = colors[p.state];
        ctx.beginPath();
        if (p.state === "missing") {
            ctx.lineWidth = 1.5;
            ctx.moveTo(-r, -r);
            ctx.lineTo(r, r);
            ctx.moveTo(r, -r);
            ctx.lineTo(-r, r);
            ctx.stroke();
        } else {
            if (p.state === "stale") {
                ctx.moveTo(0, -r - 1);
                ctx.lineTo(-r, r);
                ctx.lineTo(r, r);
            } else if (p.state === "fallback") ctx.rect(-r, -r, 2 * r, 2 * r);
            else ctx.arc(0, 0, r, 0, Math.PI * 2);
            ctx.fill();
        }
        if (
            p.data?.wind_from_deg != null &&
            p.data.wind_speed_ms > 0 &&
            zoom >= 2
        ) {
            ctx.rotate((p.data.wind_from_deg * Math.PI) / 180);
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(0, 15);
            ctx.lineTo(-3, 10);
            ctx.moveTo(0, 15);
            ctx.lineTo(3, 10);
            ctx.lineWidth = 1.7;
            ctx.stroke();
        }
        ctx.restore();
    }
    if (selected) {
        const px = x(selected) * s,
            py = y(selected) * s;
        ctx.strokeStyle = "#152a49";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(px, py, 9, 0, Math.PI * 2);
        ctx.stroke();
        ctx.font = "bold 14px Georgia";
        ctx.fillStyle = "#192e43";
        ctx.strokeStyle = "#fff4d5";
        ctx.lineWidth = 4;
        ctx.strokeText(selected.name, px + 12, py - 6);
        ctx.fillText(selected.name, px + 12, py - 6);
    }
}

function choose(id, centre) {
    selected = visible.find((p) => p.id === id);
    const info = el("info");
    info.replaceChildren();
    if (selected) {
        const p = selected,
            row = p.data;
        stations.value = p.id;
        if (centre) {
            cx = x(p);
            cy = y(p);
            zoom = Math.max(4, zoom);
        }
        const lines = [
            p.name,
            p.id + " · " + p.state,
            p.lat.toFixed(4) + "°, " + p.lon.toFixed(4) + "° · " + p.timeZone,
        ];
        if (row)
            lines.push(
                row.source +
                    " · revision " +
                    row.revision +
                    " · " +
                    row.sea_state,
                "Wind " +
                    knots(row.wind_speed_ms) +
                    (row.wind_from_deg == null
                        ? ""
                        : " from " + row.wind_from_deg.toFixed(1) + "°"),
                "Gust " +
                    knots(row.gust_ms) +
                    " · Cloud " +
                    (row.cloud_cover == null
                        ? "—"
                        : Math.round(100 * row.cloud_cover) + "%"),
                "Precipitation " +
                    (row.precipitation_mm == null
                        ? "—"
                        : row.precipitation_mm + " mm"),
                "Forecast " + date(row.observed_at_ms),
                "Published " + date(row.effective_at_ms),
                "Next update " + date(row.next_refresh_due_ms),
            );
        for (const [i, text] of lines.entries()) {
            const node = document.createElement(i === 0 ? "h2" : "p");
            node.textContent = text;
            info.append(node);
        }
    } else info.textContent = "No matching stations.";
    draw();
}

function filter(centre = false) {
    const query = normal(el("search").value.trim()),
        state = el("filter").value;
    visible = points.filter(
        (p) =>
            (!state || p.state === state || p.kind === state) &&
            normal(p.name + " " + p.id).includes(query),
    );
    stations.replaceChildren(
        ...visible.map((p) => new Option(p.name + " · " + p.state, p.id)),
    );
    choose(visible.includes(selected) ? selected.id : visible[0]?.id, centre);
}

function change(
    factor,
    offsetX = canvas.clientWidth / 2,
    offsetY = canvas.clientHeight / 2,
) {
    const old = scale();
    zoom = Math.max(1, Math.min(96, zoom * factor));
    cx += (offsetX - canvas.clientWidth / 2) * (1 / old - 1 / scale());
    cy += (offsetY - canvas.clientHeight / 2) * (1 / old - 1 / scale());
    if (zoom === 1) cx = cy = 0;
    draw();
}
el("in").onclick = () => change(2);
el("out").onclick = () => change(0.5);
el("fit").onclick = () => change(1 / zoom);
el("search").oninput = () => filter(true);
el("filter").onchange = () => filter();
stations.onchange = () => choose(stations.value, true);
canvas.onwheel = (e) => {
    e.preventDefault();
    change(e.deltaY < 0 ? 1.4 : 1 / 1.4, e.offsetX, e.offsetY);
};
canvas.onpointerdown = (e) => {
    if (!e.isPrimary) return;
    drag = { x: e.offsetX, y: e.offsetY, cx, cy };
    canvas.setPointerCapture(e.pointerId);
};
canvas.onpointermove = (e) => {
    if (!drag || !e.isPrimary) return;
    cx = drag.cx - (e.offsetX - drag.x) / scale();
    cy = drag.cy - (e.offsetY - drag.y) / scale();
    draw();
};
canvas.onpointerup = (e) => {
    if (!drag || !e.isPrimary) return;
    if (Math.hypot(e.offsetX - drag.x, e.offsetY - drag.y) < 6) {
        const dx = e.offsetX - canvas.clientWidth / 2,
            dy = e.offsetY - canvas.clientHeight / 2;
        const dist = (p) =>
            Math.hypot((x(p) - cx) * scale() - dx, (y(p) - cy) * scale() - dy);
        const p = visible.slice().sort((a, b) => dist(a) - dist(b))[0];
        if (p && dist(p) < 18) choose(p.id, false);
    }
    drag = null;
};
canvas.onpointercancel = () => {
    drag = null;
};
new ResizeObserver(draw).observe(canvas);

async function get(url) {
    const res = await fetch(url, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error();
    return res.json();
}
async function refresh() {
    if (busy || document.hidden) return;
    busy = true;
    const status = el("status");
    try {
        if (!coast) {
            const shape = await get(el("root").dataset.coast);
            coast = new Path2D();
            for (const ring of shape.coastlines) {
                coast.moveTo(ring[0].x, -ring[0].z);
                for (const p of ring) coast.lineTo(p.x, -p.z);
                coast.closePath();
            }
        }
        const data = await get(el("root").dataset.points);
        points = data.points.sort((a, b) => a.name.localeCompare(b.name));
        selected = points.find((p) => p.id === selected?.id);
        filter();
        status.dataset.state = "live";
        status.textContent =
            points.length +
            " stations · " +
            Object.keys(colors)
                .map(
                    (k) => points.filter((p) => p.state === k).length + " " + k,
                )
                .join(" · ") +
            " · " +
            date(data.serverTimeMs);
    } catch {
        status.dataset.state = "stale";
        status.textContent =
            "Refresh failed. Displayed readings may be outdated.";
    } finally {
        busy = false;
    }
}
el("reload").onclick = refresh;
document.addEventListener("visibilitychange", refresh);
setInterval(refresh, 300000);
refresh();
