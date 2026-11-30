/**
 * The map on a pin's "Map position" field (see inc/map-field.php).
 *
 * Click places the map position (or the icon, when that's selected); drag a
 * marker to move it; drag the map to pan, scroll to zoom. Coordinates are
 * map units: the 3840 x 2160 artwork's pixels, y down — the same space as
 * the app's `anchor` and `iconOffset`. Writes go into the ACF inputs, which
 * remain what's saved.
 *
 * The piece the Artwork field is set to is outlined on the map and shown
 * under the field (its cut-out: the map image lacks the parts the kiosk
 * animates); clicking that centers the map on it.
 *
 * On a location set to show a Trail path, "Draw trail" edits the trail:
 * one or more line segments, written as JSON ([[[x, y], ...], ...]) into
 * the hidden Trail path field. Click adds a point to the current segment,
 * drag a point to move it, Alt-click a point to delete it, click a line to
 * add a point there.
 *
 * The directions route is previewed on the map, planned by the app's own
 * planner (assets/routing.js) from the field values as they stand. "Route
 * via" places waypoints that steer it — for when a longer road is the
 * better drive — written as JSON ([[x, y], ...]) into the hidden Route via
 * field. Each click lands on the nearest road and slots in where it adds
 * the least detour; drag a point to move it, Alt-click to delete it.
 */
(function () {
  const config = window.maytableMapField;
  const SVG_NS = "http://www.w3.org/2000/svg";
  const MAX_ZOOM = 4; // map units per screen px at full zoom-in: 1 unit = 4 px
  const CLICK_SLOP_PX = 4; // pointer travel beyond which a press is a pan, not a click
  const PREVIEW_PX = 160; // the Artwork field's preview fits in this square
  const UNDO_LIMIT = 100;

  acf.addAction("ready", () => {
    const field = document.querySelector('.acf-field[data-key="field_pin_anchor"]');
    if (field) fetch(config.mapData).then((r) => r.json()).then((data) => mount(field, data));
  });

  function mount(field, data) {
    const input = (key) => document.querySelector(`.acf-field[data-key="${key}"] input`);
    const inputs = {
      anchorX: input("field_pin_anchor_x"),
      anchorY: input("field_pin_anchor_y"),
      offsetX: input("field_pin_icon_offset_x"),
      offsetY: input("field_pin_icon_offset_y"),
    };
    const artworkSelect = document.querySelector('.acf-field[data-key="field_pin_artwork"] select');
    // Locations only: the "Show on map" choice and the trail it draws.
    const trailInput = document.querySelector('.acf-field[data-key="field_location_trail"] textarea');
    const actionField = document.querySelector('.acf-field[data-key="field_location_map_action"]');
    const viaInput = document.querySelector('.acf-field[data-key="field_pin_via"] textarea');
    const pieces = new Map((config.artwork ?? []).map((piece) => [piece.id, piece]));
    const piece = () => pieces.get(artworkSelect?.value ?? "") ?? null;

    const ui = element("div", "maytable-map");
    ui.innerHTML = `
      <div class="maytable-map__toolbar">
        <span class="maytable-map__mode">
          <label><input type="radio" name="maytable-map-mode" value="anchor" checked> Click places the map position</label>
          <label><input type="radio" name="maytable-map-mode" value="icon"> Click places the icon</label>
          <label class="maytable-map__via-only"><input type="radio" name="maytable-map-mode" value="via"> Route via</label>
          <label class="maytable-map__trail-only"><input type="radio" name="maytable-map-mode" value="trail"> Draw trail</label>
        </span>
        <span class="maytable-map__pin-tools">
          <button type="button" class="button" data-action="snap">Snap to road</button>
          <button type="button" class="button" data-action="clear-offset">Reset icon</button>
        </span>
        <span class="maytable-map__trail-tools">
          <button type="button" class="button" data-action="trail-new">New segment</button>
          <button type="button" class="button" data-action="trail-undo">Undo</button>
          <button type="button" class="button" data-action="trail-delete">Delete segment</button>
          <button type="button" class="button" data-action="trail-clear">Clear trail</button>
        </span>
        <span class="maytable-map__via-tools">
          <button type="button" class="button" data-action="via-undo">Undo</button>
          <button type="button" class="button" data-action="via-clear">Clear route via</button>
        </span>
        <span class="maytable-map__spacer"></span>
        <label><input type="checkbox" data-action="roads" checked> Roads</label>
        <label class="maytable-map__via-only"><input type="checkbox" data-action="route" checked> Route</label>
        <button type="button" class="button" data-action="zoom-out" aria-label="Zoom out">−</button>
        <button type="button" class="button" data-action="zoom-in" aria-label="Zoom in">+</button>
        <button type="button" class="button" data-action="fit">Fit</button>
      </div>
      <div class="maytable-map__viewport">
        <div class="maytable-map__stage" style="width:${data.width}px;height:${data.height}px">
          <img src="${config.mapImage}" alt="" draggable="false" width="${data.width}" height="${data.height}">
          <svg viewBox="0 0 ${data.width} ${data.height}" width="${data.width}" height="${data.height}">
            <g class="maytable-map__roads"></g>
            <rect class="maytable-map__artwork"></rect>
            <g class="maytable-map__route"></g>
            <g class="maytable-map__trail"></g>
            <g class="maytable-map__others"></g>
            <line class="maytable-map__snap-line"></line>
            <line class="maytable-map__offset-line"></line>
            <circle class="maytable-map__icon"></circle>
            <circle class="maytable-map__anchor"></circle>
            <g class="maytable-map__via"></g>
          </svg>
        </div>
      </div>
      <p class="maytable-map__status"></p>`;
    field.querySelector(".acf-input").prepend(ui);

    const viewport = ui.querySelector(".maytable-map__viewport");
    const stage = ui.querySelector(".maytable-map__stage");
    const roads = ui.querySelector(".maytable-map__roads");
    const others = ui.querySelector(".maytable-map__others");
    const snapLine = ui.querySelector(".maytable-map__snap-line");
    const offsetLine = ui.querySelector(".maytable-map__offset-line");
    const anchorMarker = ui.querySelector(".maytable-map__anchor");
    const iconMarker = ui.querySelector(".maytable-map__icon");
    const status = ui.querySelector(".maytable-map__status");
    const artworkOutline = ui.querySelector(".maytable-map__artwork");
    const trailLayer = ui.querySelector(".maytable-map__trail");
    const routeLayer = ui.querySelector(".maytable-map__route");
    const viaLayer = ui.querySelector(".maytable-map__via");

    // Under the Artwork field: the chosen piece.
    const preview = element("button", "maytable-map__artwork-preview");
    preview.type = "button";
    preview.title = "Show on the map";
    const previewImage = element("img", "");
    previewImage.alt = "";
    preview.append(previewImage);
    artworkSelect?.closest(".acf-input")?.append(preview);
    preview.addEventListener("click", () => {
      const p = piece();
      if (p) centerOn([p.box[0] + p.box[2] / 2, p.box[1] + p.box[3] / 2], Math.max(view.scale, fitScale() * 4));
    });
    function renderArtwork() {
      const p = piece();
      artworkOutline.style.display = p ? "" : "none";
      preview.style.display = p ? "" : "none";
      if (!p) return;
      const [x, y, w, h] = p.box;
      artworkOutline.setAttribute("x", x);
      artworkOutline.setAttribute("y", y);
      artworkOutline.setAttribute("width", w);
      artworkOutline.setAttribute("height", h);
      const scale = Math.min(PREVIEW_PX / w, PREVIEW_PX / h);
      previewImage.src = `${config.artworkDir}${p.id}.svg`;
      previewImage.width = w * scale;
      previewImage.height = h * scale;
    }
    // ACF's select2 reports changes through jQuery, which native listeners don't hear.
    if (artworkSelect) window.jQuery(artworkSelect).on("change", renderArtwork);
    renderArtwork();

    for (const road of data.roads) {
      const line = svg("polyline");
      line.setAttribute("points", road.map((p) => p.join(",")).join(" "));
      roads.append(line);
    }
    for (const origin of data.origins) {
      others.append(dot(origin.point, `Start of routes: ${origin.id}`, "maytable-map__origin"));
    }
    fetch(config.content)
      .then((r) => r.json())
      .then((content) => {
        for (const pin of [...content.modelHomes, ...content.locations]) {
          if (pin.id === config.pinId) continue;
          others.append(dot(pin.anchor, pin.name ?? pin.title, "maytable-map__other"));
        }
        render();
      })
      .catch(() => {}); // Reference only; the field works without them.

    // ── View: stage transform = translate(x, y) scale(scale) ──
    const view = { x: 0, y: 0, scale: 1 };
    const fitScale = () => viewport.clientWidth / data.width;

    function setView(scale, x, y) {
      const min = fitScale();
      view.scale = Math.min(MAX_ZOOM, Math.max(min, scale));
      // Keep the artwork covering the viewport: no panning off its edges.
      const w = data.width * view.scale;
      const h = data.height * view.scale;
      view.x = Math.min(0, Math.max(viewport.clientWidth - w, x));
      view.y = Math.min(0, Math.max(viewport.clientHeight - h, y));
      stage.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`;
      render();
    }

    /** Zoom to `scale` keeping the map point under screen point (sx, sy) still. */
    function zoomAt(scale, sx, sy) {
      const mx = (sx - view.x) / view.scale;
      const my = (sy - view.y) / view.scale;
      const next = Math.min(MAX_ZOOM, Math.max(fitScale(), scale));
      setView(next, sx - mx * next, sy - my * next);
    }

    function centerOn(point, scale) {
      setView(scale, viewport.clientWidth / 2 - point[0] * scale, viewport.clientHeight / 2 - point[1] * scale);
    }

    // ── Values, read from and written to the ACF inputs ──
    const read = (el) => (el.value === "" ? null : Number(el.value));
    const anchor = () => {
      const x = read(inputs.anchorX);
      const y = read(inputs.anchorY);
      return x === null || y === null ? null : [x, y];
    };
    const offset = () => [read(inputs.offsetX) ?? 0, read(inputs.offsetY) ?? 0];

    function write(el, value) {
      el.value = value === "" ? "" : String(Math.round(value * 100) / 100);
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }
    function setAnchor(point) {
      write(inputs.anchorX, point[0]);
      write(inputs.anchorY, point[1]);
      render();
    }
    function setIcon(point) {
      const a = anchor();
      if (!a) return setAnchor(point);
      write(inputs.offsetX, point[0] - a[0]);
      write(inputs.offsetY, point[1] - a[1]);
      render();
    }

    // ── Trail: segments of [x, y] points, in the Trail path field ──
    const trail = { segments: [], active: 0, undo: [] };
    if (trailInput) {
      try {
        const parsed = JSON.parse(trailInput.value || "[]");
        if (Array.isArray(parsed)) {
          trail.segments = parsed
            .filter(Array.isArray)
            .map((segment) => segment.filter((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)))
            .filter((segment) => segment.length);
        }
      } catch {
        // Unreadable: start over rather than break the page.
      }
      trail.active = Math.max(0, trail.segments.length - 1);
    }
    const showsTrail = () => !!trailInput && actionField?.querySelector("input:checked")?.value === "trail";
    const round = (n) => Math.round(n * 100) / 100;

    /** Call before each change, so Undo can step back to here. */
    function remember() {
      trail.undo.push(JSON.stringify({ segments: trail.segments, active: trail.active }));
      if (trail.undo.length > UNDO_LIMIT) trail.undo.shift();
    }
    function saveTrail() {
      const segments = trail.segments.filter((segment) => segment.length);
      trailInput.value = segments.length ? JSON.stringify(segments.map((s) => s.map(([x, y]) => [round(x), round(y)]))) : "";
      trailInput.dispatchEvent(new Event("change", { bubbles: true }));
      render();
    }
    function activeSegment() {
      if (!trail.segments[trail.active]) {
        trail.segments.push([]);
        trail.active = trail.segments.length - 1;
      }
      return trail.segments[trail.active];
    }

    function renderTrail() {
      trailLayer.replaceChildren();
      ui.classList.toggle("shows-trail", showsTrail());
      if (!showsTrail()) return;
      const px = 1 / view.scale;
      trail.segments.forEach((segment, s) => {
        const isActive = s === trail.active;
        const points = segment.map((p) => p.join(",")).join(" ");
        const hit = svg("polyline");
        hit.setAttribute("class", "maytable-map__trail-hit");
        hit.setAttribute("points", points);
        hit.dataset.seg = s;
        const visible = svg("polyline");
        visible.setAttribute("class", `maytable-map__trail-line${isActive ? " is-active" : ""}`);
        visible.setAttribute("points", points);
        trailLayer.append(visible, hit);
        segment.forEach((point, i) => {
          const isEnd = isActive && i === segment.length - 1;
          const vertex = svg("circle");
          vertex.setAttribute("class", `maytable-map__trail-point${isActive ? " is-active" : ""}${isEnd ? " is-end" : ""}`);
          vertex.setAttribute("r", (isEnd ? 7 : isActive ? 6 : 4.5) * px);
          place(vertex, point);
          vertex.dataset.seg = s;
          vertex.dataset.pt = i;
          trailLayer.append(vertex);
        });
      });
    }

    function trailStatus() {
      const points = trail.segments.reduce((n, segment) => n + segment.length, 0);
      const drawn = trail.segments.filter((segment) => segment.length >= 2).length;
      status.className = "maytable-map__status";
      if (!points) {
        status.textContent = "Click the map to start the trail.";
        return;
      }
      status.textContent =
        `${drawn} segment${drawn === 1 ? "" : "s"}, ${points} point${points === 1 ? "" : "s"}. ` +
        `Clicks add to segment ${trail.active + 1}. Drag a point to move it, Alt-click to delete it, click a line to add a point.`;
    }

    // ── Route via: waypoints in the Route via field, and the route preview ──
    const via = { points: [], undo: [] };
    let showRouteLayer = true; // The toolbar's Route checkbox.
    if (viaInput) {
      try {
        const parsed = JSON.parse(viaInput.value || "[]");
        if (Array.isArray(parsed)) via.points = parsed.filter((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite));
      } catch {
        // Unreadable: start over rather than break the page.
      }
    }
    // Directions only: a location showing its trail isn't routed to.
    const showsRoute = () => !!viaInput && !!window.maytableRouting && !!data.network && !showsTrail();

    function rememberVia() {
      via.undo.push(JSON.stringify(via.points));
      if (via.undo.length > UNDO_LIMIT) via.undo.shift();
    }
    function saveVia() {
      viaInput.value = via.points.length ? JSON.stringify(via.points.map(([x, y]) => [round(x), round(y)])) : "";
      viaInput.dispatchEvent(new Event("change", { bubbles: true }));
      render();
    }

    /**
     * Where a new via point goes in the order: between the two stops
     * (origin, via points, map position) it adds the least detour to.
     */
    function viaInsertIndex(point) {
      const a = anchor();
      const origin = plan()?.route?.originId;
      const start = data.origins.find((o) => o.id === origin)?.point;
      const stops = [start, ...via.points, a];
      let best = { cost: Infinity, index: via.points.length };
      for (let i = 0; i + 1 < stops.length; i++) {
        const from = stops[i];
        const to = stops[i + 1];
        if (!from || !to) continue;
        const cost = dist(from, point) + dist(point, to) - dist(from, to);
        if (cost < best.cost) best = { cost, index: i };
      }
      return best.index;
    }

    // Planned only when the inputs change, not on every pan and zoom.
    let planned = { key: null, value: null };
    function plan() {
      const a = anchor();
      if (!a || !showsRoute()) return null;
      const key = JSON.stringify([a, via.points]);
      if (planned.key !== key) {
        const id = config.pinId || "this pin";
        const result = window.maytableRouting.planRoutes(
          data.network,
          data.origins,
          [{ id, point: a, via: via.points }],
          data.maxSnapDistance,
        );
        // The map position's own road distance is reported by render(); keep
        // the route-via and reachability problems.
        const problems = result.problems.filter((p) => /route-via|unreachable/.test(p));
        planned = { key, value: { route: result.routes.get(id) ?? null, problems } };
      }
      return planned.value;
    }

    function renderRoute() {
      routeLayer.replaceChildren();
      viaLayer.replaceChildren();
      ui.classList.toggle("can-route-via", showsRoute());
      if (!showsRoute() || !showRouteLayer) return;
      const result = plan();
      const px = 1 / view.scale;
      if (result?.route) {
        const { route } = result;
        if (route.autoCoordinates) {
          const auto = svg("polyline");
          auto.setAttribute("class", "maytable-map__route-auto");
          auto.setAttribute("points", route.autoCoordinates.map((p) => p.join(",")).join(" "));
          routeLayer.append(auto);
        }
        const drawn = svg("polyline");
        drawn.setAttribute("class", "maytable-map__route-line");
        drawn.setAttribute("points", route.coordinates.map((p) => p.join(",")).join(" "));
        routeLayer.append(drawn);
      }
      via.points.forEach((point, i) => {
        const group = svg("g");
        group.setAttribute("class", "maytable-map__via-point");
        group.setAttribute("transform", `translate(${point[0]} ${point[1]}) scale(${px})`);
        const circle = svg("circle");
        circle.setAttribute("r", 10);
        circle.dataset.via = i;
        const label = svg("text");
        label.textContent = i + 1;
        label.setAttribute("dy", "0.35em");
        group.append(circle, label);
        viaLayer.append(group);
      });
    }

    function routeStatus() {
      const result = plan();
      if (!result) return;
      const { route, problems } = result;
      const parts = [];
      if (!route) parts.push("No route reaches the map position.");
      else if (route.viaCount) {
        const longer = route.autoDistance ? Math.round((route.distance / route.autoDistance - 1) * 100) : 0;
        parts.push(
          `Route via ${route.viaCount} point${route.viaCount === 1 ? "" : "s"}: ${Math.round(route.distance)} long, ` +
            `${longer}% longer than the shortest route (dashed).`,
        );
      } else parts.push(`Shortest route: ${Math.round(route.distance)} long.`);
      parts.push(...problems.map((p) => p.replace(/^"[^"]*" /, "")));
      if (mode() === "via") parts.push("Click a road to add a point, drag one to move it, Alt-click to delete it.");
      const bad = problems.length > 0 || !route;
      status.className = `maytable-map__status ${bad ? "is-far" : "is-ok"}`;
      status.textContent = parts.join(" ");
    }

    // ── Drawing ──
    function render() {
      renderTrail();
      renderRoute();
      // Markers keep a constant on-screen size whatever the zoom.
      const px = 1 / view.scale;
      anchorMarker.setAttribute("r", 9 * px);
      iconMarker.setAttribute("r", 7 * px);
      for (const other of others.children) other.setAttribute("r", 5 * px);

      const a = anchor();
      ui.classList.toggle("is-empty", !a);
      if (!a) {
        status.textContent = "Click the map to place this pin.";
        status.className = "maytable-map__status";
        if (mode() === "trail") trailStatus();
        return;
      }
      const o = offset();
      const icon = [a[0] + o[0], a[1] + o[1]];
      place(anchorMarker, a);
      place(iconMarker, icon);
      ui.classList.toggle("has-offset", o[0] !== 0 || o[1] !== 0);
      line(offsetLine, a, icon);

      const near = nearestRoadPoint(a);
      line(snapLine, a, near.point);
      const ok = near.distance <= data.maxSnapDistance;
      ui.classList.toggle("is-far", !ok);
      status.className = `maytable-map__status ${ok ? "is-ok" : "is-far"}`;
      status.textContent = ok
        ? `${near.distance.toFixed(1)} from the nearest road. Directions end where the dashed line meets it.`
        : `${near.distance.toFixed(1)} from the nearest road — over the ${data.maxSnapDistance} limit. ` +
          `Move the pin onto the road at the entrance, or use Snap to road.`;
      if (mode() === "trail") trailStatus();
      if (mode() === "via" && ok) routeStatus();
    }

    function nearestRoadPoint(p) {
      let best = { distance: Infinity, point: p };
      for (const road of data.roads) {
        for (let i = 1; i < road.length; i++) {
          const q = projectOnSegment(p, road[i - 1], road[i]);
          const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
          if (d < best.distance) best = { distance: d, point: q };
        }
      }
      return best;
    }

    // ── Input ──
    const mode = () => ui.querySelector('input[name="maytable-map-mode"]:checked').value;
    const toMap = (e) => {
      const r = viewport.getBoundingClientRect();
      return [(e.clientX - r.left - view.x) / view.scale, (e.clientY - r.top - view.y) / view.scale];
    };

    let press = null;
    viewport.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      viewport.setPointerCapture(e.pointerId);
      let target = e.target === anchorMarker ? "anchor" : e.target === iconMarker ? "icon" : null;
      const drawing = mode() === "trail" && showsTrail();
      if (drawing && e.target.dataset?.pt !== undefined) target = "trail-point";
      else if (drawing && e.target.dataset?.seg !== undefined) target = "trail-line";
      if (mode() === "via" && e.target.dataset?.via !== undefined) target = "via-point";
      press = {
        target,
        seg: Number(e.target.dataset?.seg),
        pt: Number(e.target.dataset?.pt),
        via: Number(e.target.dataset?.via),
        alt: e.altKey,
        startX: e.clientX,
        startY: e.clientY,
        viewX: view.x,
        viewY: view.y,
        moved: false,
      };
    });
    viewport.addEventListener("pointermove", (e) => {
      if (!press) return;
      const dx = e.clientX - press.startX;
      const dy = e.clientY - press.startY;
      if (!press.moved && Math.hypot(dx, dy) < CLICK_SLOP_PX) return;
      if (!press.moved && press.target === "trail-point") {
        remember();
        trail.active = press.seg;
      }
      if (!press.moved && press.target === "via-point") rememberVia();
      press.moved = true;
      if (press.target === "trail-point") {
        trail.segments[press.seg][press.pt] = toMap(e);
        saveTrail();
      } else if (press.target === "via-point") {
        via.points[press.via] = nearestRoadPoint(toMap(e)).point;
        saveVia();
      } else if (press.target === "anchor") setAnchor(toMap(e));
      else if (press.target === "icon") setIcon(toMap(e));
      else {
        viewport.classList.add("is-panning");
        setView(view.scale, press.viewX + dx, press.viewY + dy);
      }
    });
    viewport.addEventListener("pointerup", (e) => {
      if (press && !press.moved) {
        if (mode() === "trail" && press.target !== "anchor" && press.target !== "icon") trailClick(press, toMap(e));
        else if (mode() === "via" && press.target !== "anchor" && press.target !== "icon") viaClick(press, toMap(e));
        else if (mode() === "anchor" || mode() === "icon") (mode() === "icon" ? setIcon : setAnchor)(toMap(e));
      }
      press = null;
      viewport.classList.remove("is-panning");
    });
    function viaClick(p, point) {
      if (!showsRoute()) return;
      rememberVia();
      if (p.target === "via-point") {
        if (!p.alt) return via.undo.pop(); // Plain click on a point: nothing to do.
        via.points.splice(p.via, 1);
      } else {
        const onRoad = nearestRoadPoint(point).point;
        via.points.splice(viaInsertIndex(onRoad), 0, onRoad);
      }
      saveVia();
    }
    function trailClick(p, point) {
      if (!showsTrail()) return;
      if (p.target === "trail-point" && p.alt) {
        remember();
        trail.segments[p.seg].splice(p.pt, 1);
        if (!trail.segments[p.seg].length) trail.segments.splice(p.seg, 1);
        trail.active = Math.min(p.seg, Math.max(0, trail.segments.length - 1));
      } else if (p.target === "trail-point") {
        trail.active = p.seg; // Selects that segment: clicks now add to it.
        return render();
      } else if (p.target === "trail-line") {
        // Into the stretch of the line nearest the click.
        const segment = trail.segments[p.seg];
        let best = { distance: Infinity, index: 1, point };
        for (let i = 1; i < segment.length; i++) {
          const q = projectOnSegment(point, segment[i - 1], segment[i]);
          const d = Math.hypot(q[0] - point[0], q[1] - point[1]);
          if (d < best.distance) best = { distance: d, index: i, point: q };
        }
        remember();
        segment.splice(best.index, 0, best.point);
        trail.active = p.seg;
      } else {
        remember();
        activeSegment().push(point);
      }
      saveTrail();
    }

    viewport.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        const r = viewport.getBoundingClientRect();
        zoomAt(view.scale * Math.exp(-e.deltaY * 0.002), e.clientX - r.left, e.clientY - r.top);
      },
      { passive: false },
    );

    ui.querySelector(".maytable-map__toolbar").addEventListener("click", (e) => {
      const action = e.target.closest("[data-action]")?.dataset.action;
      const middle = () => [viewport.clientWidth / 2, viewport.clientHeight / 2];
      if (action === "zoom-in") zoomAt(view.scale * 1.5, ...middle());
      if (action === "zoom-out") zoomAt(view.scale / 1.5, ...middle());
      if (action === "fit") setView(fitScale(), 0, 0);
      if (action === "snap" && anchor()) setAnchor(nearestRoadPoint(anchor()).point);
      if (action === "trail-new") {
        // An empty segment already waiting doesn't need another.
        if (trail.segments[trail.active]?.length !== 0) {
          remember();
          trail.segments.push([]);
          trail.active = trail.segments.length - 1;
        }
        render();
      }
      if (action === "trail-undo" && trail.undo.length) {
        Object.assign(trail, JSON.parse(trail.undo.pop()));
        saveTrail();
      }
      if (action === "trail-delete" && trail.segments[trail.active]) {
        remember();
        trail.segments.splice(trail.active, 1);
        trail.active = Math.max(0, trail.segments.length - 1);
        saveTrail();
      }
      if (action === "trail-clear" && trail.segments.length && window.confirm("Clear the whole trail?")) {
        remember();
        trail.segments = [];
        trail.active = 0;
        saveTrail();
      }
      if (action === "via-undo" && via.undo.length) {
        via.points = JSON.parse(via.undo.pop());
        saveVia();
      }
      if (action === "via-clear" && via.points.length && window.confirm("Clear the route-via points?")) {
        rememberVia();
        via.points = [];
        saveVia();
      }
      if (action === "clear-offset") {
        write(inputs.offsetX, "");
        write(inputs.offsetY, "");
        render();
      }
    });
    ui.querySelector('[data-action="roads"]').addEventListener("change", (e) => {
      roads.style.display = e.target.checked ? "" : "none";
    });
    ui.querySelector('[data-action="route"]').addEventListener("change", (e) => {
      showRouteLayer = e.target.checked;
      render();
    });
    for (const el of Object.values(inputs)) el.addEventListener("input", render);

    // Draw trail is offered only while "Show on map" is Trail path, and
    // Route via only while it's Directions.
    function syncTrailMode() {
      ui.classList.toggle("can-draw-trail", showsTrail());
      ui.classList.toggle("can-route-via", showsRoute());
      if (!showsTrail() && mode() === "trail") ui.querySelector('input[value="anchor"]').checked = true;
      if (!showsRoute() && mode() === "via") ui.querySelector('input[value="anchor"]').checked = true;
      syncMode();
    }
    function syncMode() {
      ui.classList.toggle("is-trail-mode", mode() === "trail");
      ui.classList.toggle("is-via-mode", mode() === "via");
      render();
    }
    actionField?.addEventListener("change", syncTrailMode);
    ui.querySelector(".maytable-map__mode").addEventListener("change", syncMode);
    syncTrailMode();

    // The viewport is hidden until its tab shows, so size the view then.
    let started = false;
    new ResizeObserver(() => {
      if (!viewport.clientWidth) return;
      const a = anchor();
      if (!started && a) centerOn(a, Math.min(MAX_ZOOM, fitScale() * 4));
      else setView(started ? view.scale : fitScale(), view.x, view.y);
      started = true;
    }).observe(viewport);
  }

  function dist(p, q) {
    return Math.hypot(q[0] - p[0], q[1] - p[1]);
  }

  function projectOnSegment(p, a, b) {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const lengthSquared = dx * dx + dy * dy;
    const t = lengthSquared ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lengthSquared)) : 0;
    return [a[0] + t * dx, a[1] + t * dy];
  }

  function element(tag, className) {
    const el = document.createElement(tag);
    el.className = className;
    return el;
  }

  function svg(tag) {
    return document.createElementNS(SVG_NS, tag);
  }

  function dot(point, label, className) {
    const circle = svg("circle");
    circle.setAttribute("class", className);
    place(circle, point);
    const title = svg("title");
    title.textContent = label;
    circle.append(title);
    return circle;
  }

  function place(circle, point) {
    circle.setAttribute("cx", point[0]);
    circle.setAttribute("cy", point[1]);
  }

  function line(el, from, to) {
    el.setAttribute("x1", from[0]);
    el.setAttribute("y1", from[1]);
    el.setAttribute("x2", to[0]);
    el.setAttribute("y2", to[1]);
  }
})();
