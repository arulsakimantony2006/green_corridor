/* Green Corridor: live map, route, signals and ambulance simulation */
(function () {
  var $ = function (s) { return document.querySelector(s); };
  var map, line, amb, hos, mk = [], J = [], pts = [], cum = [], total = 0, pos = 0, SPEED = 1, run = false, last = 0, raf = 0;
  var D = { from: [13.0850, 80.2101], to: [13.0604, 80.2521] }; // Anna Nagar -> Greams Road, Chennai
  var col = { Normal: "#d7263d", Clearing: "#e8a100", Green: "#14b86a", Restored: "#7d8f85" };

  function ensure() {
    if (map) { map.invalidateSize(); return; }
    map = L.map("lmap").setView([13.07, 80.23], 12);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "&copy; OpenStreetMap contributors" }).addTo(map);
    loadRoute(D.from, D.to);
  }
  window.gcMap = ensure;
  window.gcStop = function () { stop(); };

  function geo(q, fb) {
    return fetch("https://nominatim.openstreetmap.org/search?format=json&limit=1&q=" + encodeURIComponent(q))
      .then(function (r) { return r.json(); })
      .then(function (a) { return a[0] ? [+a[0].lat, +a[0].lon] : fb; })
      .catch(function () { return fb; });
  }

  function loadRoute(a, b) {
    var url = "https://router.project-osrm.org/route/v1/driving/" + a[1] + "," + a[0] + ";" + b[1] + "," + b[0] + "?overview=full&geometries=geojson";
    return fetch(url).then(function (r) { return r.json(); }).then(function (d) {
      pts = d.routes[0].geometry.coordinates.map(function (c) { return [c[1], c[0]]; });
    }).catch(function () { // fallback: straight line if routing is unavailable
      pts = []; for (var i = 0; i <= 80; i++) pts.push([a[0] + (b[0] - a[0]) * i / 80, a[1] + (b[1] - a[1]) * i / 80]);
    }).then(build);
  }

  function build() {
    stop();
    [line, amb, hos].concat(mk).forEach(function (x) { if (x) map.removeLayer(x); });
    line = L.polyline(pts, { color: "#0f3d2e", weight: 6, opacity: 0.85 }).addTo(map);
    cum = [0];
    for (var i = 1; i < pts.length; i++) cum.push(cum[i - 1] + L.latLng(pts[i - 1]).distanceTo(L.latLng(pts[i])));
    total = cum[cum.length - 1]; SPEED = total / 35; // whole trip takes about 35 s in the demo
    // Demo signals: 6 evenly spaced points. Replace with real signal coordinates from your database.
    J = []; for (var k = 1; k <= 6; k++) { var idx = Math.round(k / 7 * (pts.length - 1)); J.push({ n: "Signal J" + k, d: cum[idx], ll: pts[idx], s: "Normal" }); }
    mk = J.map(function (j) { return L.circleMarker(j.ll, { radius: 9, color: "#fff", weight: 3, fillColor: col.Normal, fillOpacity: 1 }).bindTooltip(j.n).addTo(map); });
    hos = L.marker(pts[pts.length - 1]).bindTooltip("Hospital").addTo(map);
    amb = L.marker(pts[0], { icon: L.divIcon({ className: "ambic", html: "\uD83D\uDE91", iconSize: [30, 30], iconAnchor: [15, 15] }), zIndexOffset: 1000 }).addTo(map);
    map.fitBounds(line.getBounds(), { padding: [30, 30] });
    pos = 0; $("#sStatus").textContent = "Idle";
    $("#log").innerHTML = "<li><time>Now</time>Route ready (" + (total / 1000).toFixed(1) + " km). Press Start.</li>";
    render();
  }

  function pointAt(d) {
    var i = 1; while (i < cum.length - 1 && cum[i] < d) i++;
    var t = Math.min(1, Math.max(0, (d - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1)));
    return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t];
  }
  function status(j) { var a = j.d - pos; return a > 700 ? "Normal" : a > 300 ? "Clearing" : a > -100 ? "Green" : "Restored"; }
  function logit(t) { var li = document.createElement("li"); li.innerHTML = "<time>" + new Date().toLocaleTimeString() + "</time>" + t; var l = $("#log"); l.insertBefore(li, l.firstChild); }

  function render() {
    amb.setLatLng(pointAt(pos));
    var km = (total - pos) / 1000; $("#sDist").textContent = km.toFixed(1) + " km"; $("#sEta").textContent = Math.max(0, Math.ceil(km / 45 * 60)) + " min";
    var g = 0, cls = { Normal: "", Clearing: "wait", Green: "go", Restored: "done" };
    J.forEach(function (j, i) {
      var s = pos > 0 ? status(j) : "Normal";
      if (s !== j.s) {
        j.s = s;
        if (s === "Clearing") logit(j.n + ": cross traffic held, clearing the road.");
        if (s === "Green") logit(j.n + ": green given to the ambulance.");
        if (s === "Restored") logit(j.n + ": ambulance passed, normal cycle restored.");
      }
      mk[i].setStyle({ fillColor: col[s] }); if (s === "Green" || s === "Restored") g++;
    });
    $("#sGreen").textContent = g + " / " + J.length;
    $("#rows").innerHTML = J.map(function (j) {
      return "<tr><td>" + j.n + "</td><td>" + (j.d / 1000).toFixed(1) + " km</td><td><span class=pill><span class='dot " + cls[j.s] + "'></span>" +
        (j.s === "Normal" ? "Red (normal cycle)" : j.s === "Green" ? "Green for ambulance" : j.s) + "</span></td><td>" + (j.s === "Normal" ? "Automatic" : "Green Corridor") + "</td></tr>";
    }).join("");
  }

  function tick(t) {
    if (!run) return;
    pos = Math.min(total, pos + SPEED * (t - last) / 1000); last = t;
    $("#sStatus").textContent = pos >= total ? "Arrived" : "Active"; render();
    if (pos >= total) { run = false; $("#go").textContent = "Start green corridor"; logit("Ambulance reached the hospital. Corridor closed."); return; }
    raf = requestAnimationFrame(tick);
  }
  function start() { if (pos >= total) build(); run = true; last = performance.now(); $("#sStatus").textContent = "Active"; $("#go").textContent = "Pause"; if (pos === 0) logit("Corridor started for " + $("#dAmb").value + "."); raf = requestAnimationFrame(tick); }
  function stop() { run = false; cancelAnimationFrame(raf); var g = $("#go"); if (g) g.textContent = "Start green corridor"; }

  $("#go").onclick = function () { if (!map) ensure(); run ? (stop(), $("#sStatus").textContent = "Paused") : start(); };
  $("#reset").onclick = function () { if (map) build(); };
  $("#dForm").onsubmit = function (e) {
    e.preventDefault();
    fetch("/api/trips",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({ambulance_id:$("#dAmb").value,pickup:$("#dFrom").value,hospital:$("#dTo").value,priority:document.querySelector("#dForm select").value.toLowerCase()})});
    var f = $("#dFrom").value, t = $("#dTo").value;
    $("#rteTitle").textContent = "Ambulance " + $("#dAmb").value + ": " + f + " to " + t;
    document.querySelector("nav button[data-v=live]").click(); ensure();
    Promise.all([geo(f + ", Chennai", D.from), geo(t + ", Chennai", D.to)]).then(function (r) { return loadRoute(r[0], r[1]); }).then(start);
  };
})();
