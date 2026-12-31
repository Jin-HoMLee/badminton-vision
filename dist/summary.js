(function () {
  var ui = window.BVUI;
  var data = window.BVFixtures;
  var app = document.getElementById("app");
  var filter = "all";
  var mapMode = "call";
  var notice = "";
  var runtimeStatus = null;
  var storedState = {}, openingHits = [];

  function fixtureRuntime() {
    return Boolean(runtimeStatus && (runtimeStatus.resultKind === "runtime-integration-probe" || runtimeStatus.analyzer === "fixture-probe-v1"));
  }
  function runtimeResult() {
    return runtimeStatus && runtimeStatus.result && typeof runtimeStatus.result === "object" ? runtimeStatus.result : null;
  }
  function evidenceStrokes(inScope) {
    var result = runtimeResult();
    if (!inScope(runtimeStatus || {}) || !inScope(result || {})) return [];
    if (!inScope(storedState) && !(runtimeStatus && (runtimeStatus.videoKey || runtimeStatus.videoUrl) || result && (result.videoKey || result.videoUrl))) return [];
    if (fixtureRuntime()) return data.strokes.slice();
    if (!result || !Array.isArray(result.strokeEvents)) return [];
    return result.strokeEvents.filter(function (stroke) { return stroke && typeof stroke === "object" && inScope(stroke); });
  }

  function formatTime(seconds) {
    var minutes = Math.floor(seconds / 60);
    var remaining = Math.floor(seconds % 60);
    return String(minutes).padStart(2, "0") + ":" + String(remaining).padStart(2, "0");
  }
  function count(predicate) { return data.landings.filter(predicate).length; }
  function currentVideoUrl() {
    var from = "";
    try { from = new URLSearchParams(window.location.search).get("from") || ""; } catch (_) {}
    return (openingKey && !matchesVideo(storedState, openingKey) ? from : storedState.videoUrl) || (from && /^https?:/.test(from) ? from : data.video.url);
  }
  function currentVideoLabel() {
    var url = currentVideoUrl();
    return url === data.video.url ? data.video.title : "selected local video";
  }
  function manualDatasetSummary() {
    var key = openingKey || storedState.videoKey || window.BVState.videoKeyForUrl(currentVideoUrl());
    var inScope = window.BVAnalysis.videoScope(key);
    // Feed ordering breaks time and sequence ties by first occurrence, across
    // both accepted suggestions and manual labels. Corrections keep that slot.
    var overrides = new Map();
    var summary = window.BVAnalysis.calculateManualDatasetSummary(storedState, {
      videoKey: key, videoUrl: currentVideoUrl(), datasetLabel: currentVideoLabel(), manualScope: inScope, fixtureRows: data.strokes,
      onSavedStroke: function (record, manual) {
        if (manual) overrides.set(manual.shotId, Object.assign({}, record, { eventId: manual.shotId, startSec: manual.startSec }));
        else if (!overrides.has(String(record.eventId))) overrides.set(String(record.eventId), record);
      }
    });
    summary.strokes = window.BVReview.mergeStrokes(evidenceStrokes(inScope), Array.from(overrides.values()));
    return summary;
  }
  function manualSummaryViewModel(summary) {
    var dataset = summary && summary.dataset || {};
    var identity = dataset.videoKey || dataset.videoUrl || dataset.label || "selected local video";
    var total = summary ? summary.totalLabels : 0;
    var classified = summary && summary.classifiedCount || 0;
    var unclassified = summary && summary.unclassifiedCount || 0;
    return {
      dataset: identity,
      total: total,
      classified: classified,
      unclassified: unclassified,
      classifiedText: summary && summary.classifiedPercentage != null ? classified + " (" + summary.classifiedPercentage + "%)" : classified + " (unknown coverage)",
      unclassifiedText: summary && summary.unclassifiedPercentage != null ? unclassified + " (" + summary.unclassifiedPercentage + "%)" : unclassified + " (unknown coverage)",
      timestampText: summary && summary.timestamps && summary.timestamps.percentage != null ? summary.timestamps.knownCount + " / " + total + " (" + summary.timestamps.percentage + "%)" : "unknown — timestamps unavailable",
      empty: total === 0
    };
  }
  function reviewedRallies(raw, videoKey) {
    if (!raw.settings?.rallyLabelerEnabled && !raw.videoKey && !raw.videoUrl) return null;
    var review = window.BVState.lookupSavedReview(raw, videoKey, "active");
    if (!raw.settings?.rallyLabelerEnabled && !review.present) return null;
    var api = window.BVRallyLabeler;
    var model = { count: 0, rows: [], reason: "Open Match summary from the matching video." };
    if (!videoKey || !videoKey.startsWith("youtube:") || review.status === "mismatched") return model;
    if (review.status === "missing") {
      model.reason = "No saved review for this video.";
      return model;
    }
    if (review.status === "invalid") {
      model.tone = "failed";
      model.reason = "Check the saved review in Rally boundary review.";
      return model;
    }
    var doc = review.document;
    var status = api.completion(doc);
    model.range = doc.source.reviewWindow;
    model.complete = status.complete;
    model.scores = api.scoreRows(doc, raw.scoresByVideo?.[videoKey]);
    model.checkable = api.shotRows(doc, true, status);
    model.intervalIds = doc.intervals.map(function (item) { return item.id; });
    model.pending = status.unresolved.length;
    var blockers = [];
    if (status.overlaps.length) blockers.push("Resolve overlapping rallies.");
    if (status.contradictions.length) blockers.push("Resolve conflicting review controls.");
    if (status.unresolved.length) {
      var missingEvidence = doc.intervals.filter(function (item) { return item.action !== "unresolved" && !api.completeMetadata(item); }).length +
        doc.controls.filter(function (item) { return item.state !== "unresolved" && !api.completeMetadata(item); }).length;
      if (status.unresolved.length > missingEvidence) blockers.push("Finish unresolved decisions.");
      if (missingEvidence) blockers.push("Supply missing review evidence.");
    }
    model.reason = blockers.join(" ");
    if (status.overlaps.length || status.contradictions.length) {
      model.tone = "failed";
      return model;
    }
    var total = 0;
    var longest = 0;
    doc.intervals.forEach(function (item) {
      if (item.action === "unresolved" || !api.completeMetadata(item)) return;
      var bounds = api.effectiveBounds(item);
      if (!bounds) return;
      var duration = Math.round(bounds.endSec * 1000) - Math.round(bounds.startSec * 1000);
      total += duration;
      longest = Math.max(longest, duration);
      if (status.complete) model.rows.push({
        rally_id: item.id, start_sec: bounds.startSec.toFixed(3), end_sec: bounds.endSec.toFixed(3),
        action: item.action, duration: duration
      });
      model.count++;
    });
    if (model.count) model.totals = { total: total, mean: Math.round(total / model.count), longest: longest };
    if (status.complete && !model.rows.length) model.reason = "No rallies retained. This does not mean there was no play.";
    // CSV quoting preserves delimiters but cannot force spreadsheet readers to treat IDs as text.
    if (model.rows.some(function (row) { return /^[\s\p{Cc}\p{Cf}]*[=+@-]/u.test(row.rally_id.normalize("NFKC")); })) {
      model.tone = "failed";
      model.reason = "A rally ID looks like a spreadsheet formula. Use a safe ID before exporting Reviewed rows.";
    }
    return model;
  }
  function matchesVideo(record, key) {
    return (!record.videoKey || record.videoKey === key) && (!record.videoUrl || window.BVState.videoKeyForUrl(record.videoUrl) === key);
  }
  function seconds(ms) { return (ms / 1000).toFixed(3); }
  var selectedSide = "", selectedReturn = "", patternPage = 0;
  var patternControls = new Map(), linkedRows = new Map();
  function cue(shot, legend, type) {
    var attack = ["Smash", "Half Smash", "Net Kill"].includes(shot);
    var tone = attack ? "Attack" : shot === "Lift" ? "Defence" : shot === "Drive" ? "Neutral" : "";
    var name = legend ? tone : ui.shotName(shot || "Unclassified", type);
    if (!tone) return ui.el("strong", { className: "bv-shot-name" }, [ui.shotIcon(name), name]);
    var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("aria-hidden", "true");
    var path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", attack ? "M8 13 16 3 21 3 21 8 11 16 M5 10 14 19 M3 21 9 15 M2 18 6 22" :
      shot === "Lift" ? "M12 2 21 6V11Q21 18 12 22Q3 18 3 11V6Z" : "M3 12H21M16 7L21 12 16 17");
    svg.appendChild(path);
    return ui.el("strong", { className: "bv-cue " + tone.toLowerCase(), "aria-label": legend ? tone : name + ", " + tone }, [legend ? null : ui.shotIcon(shot), svg, name]);
  }
  function patternButton(key, children, action, selected) {
    var button = ui.el("button", { type: "button", "aria-pressed": selected, onClick: function () {
      reviewSnapshot = null;
      action();
    } }, children);
    patternControls.set(key, button);
    return button;
  }
  function timeLink(entry) {
    var group = entry.group;
    var button = ui.el("button", { type: "button", onClick: function () {
      expanded = "row:" + group.id;
      syncDisclosures();
      var link = disclosures.get(expanded);
      (link ? link.button : linkedRows.get(group.id)).focus();
    } }, [window.BVRallyLabeler.formatSeconds(group.start / 1000)]);
    patternControls.set("time:" + group.id, button);
    return button;
  }
  function exclusions(title, entries) {
    if (!entries.length) return null;
    var list = ui.el("ul", {}, entries.map(function (entry) { return ui.el("li", {}, [timeLink(entry), " ", entry.reason]); }));
    var button = disclosureButton(title, "exclusions-" + disclosures.size, title + " (" + entries.length + ")", list);
    return ui.el("div", {}, [button, list]);
  }
  function patterns(groups) {
    var api = window.BVAnalysis;
    var map = (storedState.openingsByVideo || {})[openingKey];
    var model = api.compareOpenings(groups.map(function (g) { return api.opening(g, openingKey, map, openingHits); }));
    var side = model.sides.find(function (s) { return s.key === selectedSide; }) || model.sides[0];
    var children = [ui.el("h3", {}, ["Patterns in the first 3 shots"])];
    if (side) {
      if (side.key !== selectedSide) { selectedSide = side.key; selectedReturn = ""; patternPage = 0; }
      children.push(ui.el("div", { className: "bv-pattern-line" }, model.sides.map(function (item) {
        return patternButton(item.key, [item.key], function () { selectedSide = item.key; selectedReturn = ""; patternPage = 0; render(); }, item === side);
      })), ui.el("p", {}, [side.total + " of " + (side.total + side.excluded.length) + " openings confirmed"]));
    }
    if (!side || !side.total) { selectedReturn = ""; patternPage = 0; }
    if (side && side.total) {
      if (!side.returns.some(function (r) { return r.key === selectedReturn; })) selectedReturn = "";
      children.push(ui.el("div", { className: "bv-pattern-line" }, [cue("Smash", true), cue("Lift", true), cue("Drive", true), "Guide only"]));
      children.push(ui.el("h4", {}, [(side.side === "A" ? "B" : "A") + "’s returns"]));
      side.returns.forEach(function (item) {
        var active = selectedReturn === item.key;
        var bar = patternButton("return:" + item.key, [cue(item.key), ui.el("span", {}, [ui.el("i", { style: { width: 100 * item.entries.length / side.total + "%" } })]), item.entries.length], function () {
          selectedReturn = active ? "" : item.key; patternPage = 0; render();
        }, active);
        bar.className = "bv-return";
        var description = bar.children[0].getAttribute("aria-label") || item.key;
        bar.setAttribute("aria-label", description + " returns: " + item.entries.length + " of " + side.total);
        children.push(bar);
      });
      var matches = side.patterns.filter(function (p) { return !selectedReturn || p.entries[0].shots[1].shot === selectedReturn; });
      if (patternPage >= matches.length) patternPage = 0;
      var entries = matches[patternPage].entries;
      function page(direction) {
        var button = patternButton("page:" + direction, [direction === 1 ? "Next" : "Previous"], function () {
          patternPage = (patternPage + direction + matches.length) % matches.length; render();
        });
        button.setAttribute("aria-label", direction === 1 ? "Next pattern" : "Previous pattern");
        return button;
      }
      children.push(ui.el("div", { className: "bv-pattern-line" }, [matches.length > 1 ? page(-1) : null,
        ui.el("strong", { "aria-live": "polite" }, ["Pattern " + (patternPage + 1) + " of " + matches.length]), matches.length > 1 ? page(1) : null]));
      children.push(ui.el("div", { className: "bv-order" }, entries[0].shots.map(function (shot, i) {
        return ui.el("div", {}, [["1st shot", "2nd shot", "3rd shot"][i], ui.playerCode(shot.player), cue(shot.shot, false, shot.type),
          i ? null : ui.el("small", {}, [shot.placement])]);
      })));
      children.push(ui.el("div", { className: "bv-pattern-line" }, [ui.el("strong", {}, [entries.length + " of " + side.total])].concat(entries.map(timeLink))));
    } else children.push(ui.el("p", {}, ["Label the serve, return and third shot, then check them above."]));
    children.push(side ? exclusions("Not counted", side.excluded) : null, exclusions("Server not assigned", model.unassigned));
    return ui.el("section", { className: "bv-patterns" }, children);
  }
  var expanded = null;
  var disclosures = new Map();
  function syncDisclosures() {
    if (!disclosures.has(expanded)) expanded = null;
    disclosures.forEach(function (entry, key) {
      entry.button.setAttribute("aria-expanded", String(key === expanded));
      entry.panel.hidden = key !== expanded;
    });
  }
  function disclosureButton(key, id, label, panel, title) {
    var button = ui.button(label, {
      ariaLabel: title || label, iconRight: "chevron-down", size: "sm", onClick: function () {
        expanded = expanded === key ? null : key;
        syncDisclosures();
      }
    });
    button.setAttribute("aria-controls", id);
    panel.setAttribute("id", id);
    disclosures.set(key, { button: button, panel: panel });
    return button;
  }
  function labelDisclosure(items, rallyId, columns, rallyName) {
    var key = rallyId == null ? "apart" : "row:" + rallyId;
    var id = "saved-labels-" + disclosures.size;
    var count = items.length + (items.length === 1 ? " label" : " labels");
    var title = rallyId == null ? "Not grouped (" + items.length + ")" : count + " for " + rallyName;
    var time = window.BVRallyLabeler.formatSeconds;
    var list = ui.el("ul", { className: "bv-saved-labels", "aria-label": title }, items.map(function (item) {
      var record = item.record;
      var clock = record.invalidStart || record.startSec == null ? "Time unknown" : time(record.startSec);
      var end = item.until == null ? record.endSec : item.until;
      if (end != null && !record.invalidEnd) clock += " – " + time(end);
      var player = record.player;
      if (!player || /^(unknown|n\/a)$/i.test(player)) player = "Player unknown";
      if (/^[AB]$/.test(player)) player = "Player " + player;
      return ui.el("li", { "data-player": player }, [
        ui.playerCode(player), ui.el("span", {}, [cue(record.label, false, record.original?.serveType), record.label === "Serve" ? ui.el("small", { style: { display: "block" } }, [record.original?.servePlacement]) : null]),
        ui.el("span", { className: "bv-saved-time" }, [clock]), item.reason ? ui.el("small", {}, [item.reason]) : null
      ]);
    }));
    var panel = rallyId == null ? list : ui.el("tr", {}, [ui.el("td", { colspan: columns }, [list])]);
    var button = disclosureButton(key, id, rallyId == null ? title : count, panel, title);
    return { button: button, panel: panel };
  }
  async function openEditor(id, request, failed) {
    var tabId = Number(new URLSearchParams(window.location.search).get("tab"));
    try {
      var tabs = await chrome.tabs.query({ url: ["*://www.youtube.com/*", "*://youtube.com/*", "*://m.youtube.com/*"] });
      var tab = tabs.find(function (item) { return (!tabId || item.id === tabId) && window.BVState.videoKeyForUrl(item.url) === openingKey; });
      if (!tab || !(await chrome.tabs.sendMessage(tab.id, { type: request.seek ? "GO_TO_SERVE" : "EDIT_RALLY", key: openingKey, rally: id, target: request.target, version: request.version }))?.ok) throw Error();
      await chrome.tabs.update(tab.id, { active: true });
      await chrome.windows.update(tab.windowId, { focused: true });
    } catch (_) { failed("Check the latest rally and open the matching video first."); }
  }
  function openingCheck(groups, intervalIds) {
    var map = (storedState.openingsByVideo || {})[openingKey];
    var version = (storedState.matchVersions || {})[openingKey] || "";
    var entries = groups.map(function (group) { return window.BVAnalysis.opening(group, openingKey, map, openingHits); });
    var current = selectedOpening ? entries.find(function (entry) { return entry.group.id === selectedOpening; }) : entries[0];
    if (!current) {
      var missing = ui.el("p", { role: "status", tabindex: "-1" }, ["This rally is not available for an opening check. Review its timing first.",
        entries.length ? ui.button("Choose another rally", { onClick: function () { selectedOpening = null; refresh(); } }) : null]);
      patternControls.set("opening-selector", missing);
      return missing;
    }
    var id = selectedOpening = current.group.id;
    var i = entries.indexOf(current);
    var next = entries.slice(i + 1).concat(entries.slice(0, i)).find(function (entry) { return entry.signature && !entry.confirmed; });
    function refresh(message) { checkNotice = message || ""; reviewSnapshot = null; render(); }
    var selector = ui.field("Check rally", { onChange: function (event) {
      selectedOpening = event.target.value; refresh();
    } }, entries.map(function (entry) {
      var number = intervalIds.indexOf(entry.group.id);
      return ui.el("option", { value: entry.group.id }, ["Rally " + (number + 1) + " · " + window.BVRallyLabeler.formatSeconds(entry.group.start / 1000)]);
    }));
    selector.value = id;
    patternControls.set("opening-selector", selector);
    function confirm() {
      var action = patternControls.get("confirmation");
      if (action.getAttribute("aria-busy") === "true") return;
      reviewTools.announce("");
      action.setAttribute("aria-busy", "true");
      action.setAttribute("aria-disabled", "true");
      chrome.runtime.sendMessage({ type: "CHECK_OPENING", key: openingKey, rally: id, version: version,
        previous: map && map[id] || "", signature: current.confirmed ? "" : current.signature }, function (ok) {
        action.setAttribute("aria-busy", "false");
        action.setAttribute("aria-disabled", "false");
        checkNotice = chrome.runtime.lastError || !ok ? "Opening check not saved. Check the latest labels and try again." : "";
        reviewTools.announce(checkNotice || (current.confirmed ? "Confirmation removed." : "Opening confirmed."));
        reviewSnapshot = null; readStorage();
      });
    }
    function edit() { openEditor(id, {}, refresh); }
    function control(key, label, options) {
      var action = ui.button(label, options);
      if (key === "confirmation") action.setAttribute("aria-describedby", "opening-verdict");
      patternControls.set(key, action);
      return action;
    }
    var verdict = checkNotice || (current.confirmed ? "Confirmed" : current.signature ? "Not confirmed. Did you mark every hit up to shot three?" : current.reason);
    return ui.el("section", { className: "bv-opening-check" }, [
      ui.el("h3", {}, [ui.icon("Serve"), "First 3 shots"]), ui.el("label", {}, ["Check rally", selector]),
      control("next-opening", "Next unchecked", { icon: "arrow-right", size: "sm", disabled: !next, title: next ? null : "No other opening is ready to check", onClick: function () { selectedOpening = next.group.id; refresh(); } }),
      next ? null : ui.el("small", {}, ["No other opening is ready to check."]),
      ui.el("ol", {}, current.shots.map(function (shot, index) {
        var item = current.group.items[index], time = window.BVRallyLabeler.formatSeconds;
        return ui.el("li", {}, [["Serve", "Return", "Third shot"][index] + " · ", ui.playerCode(shot.player), " ", cue(shot.shot, false, shot.type),
          " " + [shot.placement, time(shot.start), item.until != null ? "– " + time(item.until) : ""].filter(Boolean).join(" ")]);
      })),
      ui.el("p", { id: "opening-verdict" }, [ui.reviewState(verdict, checkNotice ? "failed" : current.confirmed ? "approved" : "pending")]),
      current.signature ? control("confirmation", current.confirmed ? "Undo confirmation" : "Confirm first 3 shots", { variant: current.confirmed ? "secondary" : "primary", icon: current.confirmed ? "undo" : "check", size: "sm", onClick: confirm }) : null,
      control("edit-opening", "Edit labels", { icon: "pencil", size: "sm", onClick: edit })
    ]);
  }
  var gameScope;
  function selectGame(row) {
    gameScope = row ? row.game : undefined;
    selectedOpening = null;
    selectedReturn = selectedSide = checkNotice = "";
    patternPage = 0;
    reviewSnapshot = null;
    render();
  }
  function gameReview(model, scores) {
    function included(row) { return (scores.get(row.rally_id)?.game ?? null) === gameScope; }
    var kept = model.checkable.filter(included);
    var durations = kept.map(function (row) { return Math.round(row.end_sec * 1000) - Math.round(row.start_sec * 1000); });
    var total = durations.reduce(function (a, b) { return a + b; }, 0);
    return Object.assign({}, model, { checkable: kept, rows: model.rows.filter(included), count: kept.length,
      totals: model.totals && kept.length ? { total: total, mean: Math.round(total / kept.length), longest: Math.max.apply(null, durations) } : null });
  }
  function reviewedBlock(model, records) {
    if (!model) return null;
    var time = window.BVRallyLabeler.formatSeconds;
    var meta = openingKey || "Video unavailable";
    if (model.range) meta += " · Editor range " + time(model.range.startSec) + " – " + time(model.range.endSec);
    var details = [];
    var scores = new Map((model.scores || []).map(function (row) { return [row.id, row]; }));
    var scored = model.scores?.some(function (row) { return row.game || row.result || row.stale; });
    if (gameScope && !model.scores?.some(function (row) { return row.game === gameScope; })) gameScope = undefined;
    if (model.scores?.some(function (row) { return row.game; })) {
      var board = ui.scoreBoard(model.scores, null, selectGame, gameScope);
      var all = ui.button("Match", { icon: "list", pressed: gameScope === undefined, onClick: function () { selectGame(null); } });
      patternControls.set("game-all", all);
      Array.from(board.children).slice(1).forEach(function (control) { patternControls.set("game-" + control.getAttribute("data-score-game"), control); });
      details.push(ui.el("div", { className: "bv-score-line" }, [board, all]));
      if (gameScope !== undefined) model = gameReview(model, scores);
    }
    if (model.reason) details.push(ui.el("p", { role: "status" }, [
      ui.reviewState((model.pending ? model.pending + " pending · " : "") + model.reason, model.tone || (model.pending ? "pending" : "neutral"))
    ]));
    if (model.totals) {
      details.push(ui.el("p", {}, [model.complete ? "Only saved, reviewed rallies count, not all play in the editor range." + (records.length ? " Saved labels may cover only some shots." : "") : "Provisional totals · Only checked and retained rallies so far."]));
      details.push(ui.el("div", { className: "bv-reviewed-stats" }, [
        ui.stat("Kept", String(model.count)), ui.stat("Total duration", seconds(model.totals.total), "s"),
        ui.stat("Average", seconds(model.totals.mean), "s"), ui.stat("Longest", seconds(model.totals.longest), "s")
      ]));
    }
    var additions = new Set(model.rows.filter(function (row) { return row.action === "addition"; }).map(function (row) { return row.rally_id; }));
    function rallyName(id) { return additions.has(id) ? "Rally " + scores.get(id).number : id; }
    var breakdown;
    if (model.checkable && model.checkable.length) {
      breakdown = window.BVAnalysis.groupLabels(model.checkable, records, rallyName);
      details.push(openingCheck(breakdown.groups, model.intervalIds));
    }
    if (selectedOpening && model.checkable && !model.checkable.length) details.push(openingCheck([], model.intervalIds));
    if (model.checkable) details.push(reviewTools.mount(storedState, openingKey, selectedOpening, gameScope));
    if (model.rows.length) {
      var actions = { approve: "Approved", correction: "Corrected", addition: "Added" };
      var labels = ["Rally", "Start", "End", "Duration", "Review"];
      details.push(patterns(breakdown.groups));
      if (scored) labels.push("Score at serve");
      if (records.length) labels.push("Manual labels");
      var body = [];
      model.rows.forEach(function (row, i) {
        var score = scores.get(row.rally_id);
        var name = rallyName(row.rally_id);
        var cells = [name, time(row.start_sec), time(row.end_sec), seconds(row.duration) + " s", ui.reviewState(actions[row.action], actions[row.action].toLowerCase())];
        if (scored) {
          var result = score.result === "let" ? "Let" : score.result ? score.result + " won" : "";
          cells.push(score.stale ? ui.reviewState("Check score", "pending") : [score.game ? "Game " + score.game : "", score.before?.join("–"), result].filter(Boolean).join(" · ") || "–");
        }
        var items = breakdown.groups[i].items;
        var disclosure = items && items.length ? labelDisclosure(items, row.rally_id, labels.length, row.action === "addition" ? name + " · " + time(row.start_sec) : name) : null;
        if (records.length) cells.push(disclosure ? disclosure.button : "None");
        body.push(ui.el("tr", {}, cells.map(function (cell, index) { return ui.el("td", { "data-label": labels[index] }, [cell]); })));
        var tr = body[body.length - 1];
        tr.setAttribute("tabindex", "-1");
        linkedRows.set(row.rally_id, tr);
        if (disclosure) body.push(disclosure.panel);
      });
      details.push(ui.el("table", { "aria-label": "Reviewed rallies" }, [
        ui.el("thead", {}, [ui.el("tr", {}, labels.map(function (label) { return ui.el("th", { scope: "col" }, [label]); }))]),
        ui.el("tbody", {}, body)
      ]));
      if (gameScope === undefined && breakdown.apart.length) {
        var apart = labelDisclosure(breakdown.apart, null);
        details.push(apart.button, apart.panel);
      }
    }
    return block("Reviewed rallies", meta, ui.el("div", { className: "bv-reviewed" }, details));
  }
  window.BVSummary = Object.freeze({ reviewedRallies: reviewedRallies, manualSummaryViewModel: manualSummaryViewModel });
  if (!app) return;
  var reviewTools = window.BVReviewView.create({
    ready: function (match) {
      var latest = window.BVMatchTools.snapshot(storedState, openingKey, "active");
      return latest && window.BVMatchTools.same(window.BVMatchTools.context(match), window.BVMatchTools.context(latest));
    },
    open: function (rally, match, seek, failed) {
      return openEditor(rally.id, { target: window.BVMatchTools.ref(match, rally), version: match.version, seek: seek }, failed);
    },
    refresh: function () { reviewSnapshot = null; readStorage(); },
    scope: function (game) { selectGame({ game: game }); },
    select: function (id) {
      checkNotice = ""; selectedOpening = id; reviewSnapshot = null; render();
      patternControls.get("opening-selector")?.focus();
    }
  });

  document.body?.appendChild(reviewTools.announcer);
  function copyTimestamp(rally) {
    var text = formatTime(rally.startSec);
    notice = "Timestamp " + text + " ready. Playback was not changed.";
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        notice = "Timestamp " + text + " copied. Playback was not changed.";
        render();
      }).catch(function () { render(); });
    } else render();
  }
  function download(name, content) {
    var link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
    link.download = name;
    link.click();
    setTimeout(function () { URL.revokeObjectURL(link.href); }, 0);
  }
  function shotRows(summary) {
    var videoUrl = currentVideoUrl();
    var saved = new Map(summary.records.map(function (record) { return [record.shotId, record]; }));
    // Keep the feed ordering but serialize saved fields, not display defaults.
    return summary.strokes.map(function (stroke, index) {
      var record = saved.get(String(stroke.eventId));
      return record ? window.BVAnalysis.manualRecordToShotRow(record, videoUrl, index) : window.BVReview.toShotRow(stroke, videoUrl, index);
    });
  }
  function manualDatasetBlock(summary) {
    var model = manualSummaryViewModel(summary);
    var meta = model.total + " manual label" + (model.total === 1 ? "" : "s") + " · selected local dataset";
    if (model.empty) {
      return block("Manual labels", meta, ui.emptyState("No manual labels yet", "No manually saved labels are available for " + model.dataset + ". Fixture rows and unverified model suggestions are excluded from this dataset.", null, "pencil"));
    }
    var shotSegments = Object.keys(summary.shotLabelCounts).map(function (label) {
      return { label: label, value: summary.shotLabelCounts[label], color: label === "Clear" ? "var(--player-a)" : label === "Smash" ? "var(--lime-500)" : "#2f8f77" };
    });
    if (summary.unclassifiedCount) shotSegments.push({ label: "Unclassified", value: summary.unclassifiedCount, color: "var(--signal-unknown)" });
    var details = [
      ui.el("p", { className: "bv-disclaimer" }, ["Dataset: " + model.dataset + ". These statistics use only saved manual labels; fixture rows, auto-accepted results, and suggestions are not counted."]),
      ui.el("div", { className: "bv-overview-grid" }, [
        ui.stat("Total labels", String(model.total)),
        ui.stat("Classified", model.classifiedText),
        ui.stat("Unclassified", model.unclassifiedText),
        ui.stat("Timestamp coverage", model.timestampText)
      ]),
      ui.el("div", { style: { marginTop: "var(--sp-5)" } }, [ui.el("span", { className: "bv-field-label" }, ["Shot labels"]), ui.mixBar(shotSegments)])
    ];
    if (summary.players.knownCount) {
      details.push(ui.el("p", { className: "bv-helper" }, ["Per-player labels: ", Object.keys(summary.players.counts).map(function (player) { return player + " " + summary.players.counts[player] + " (" + summary.players.percentages[player] + "%)"; }).join(" · "), summary.players.unknownCount ? " · " + summary.players.unknownCount + " player unknown" : ""]));
    } else {
      details.push(ui.el("p", { className: "bv-helper" }, ["Per-player counts: unknown — no saved manual label has player identity."]));
    }
    var dimensionNames = Object.keys(summary.dimensions);
    if (dimensionNames.length) {
      details.push(ui.el("p", { className: "bv-helper" }, ["Dimensions: ", dimensionNames.map(function (name) { var dimension = summary.dimensions[name]; return name + " " + Object.keys(dimension.counts).map(function (value) { return value + " " + dimension.counts[value] + " (" + dimension.percentages[value] + "%)"; }).join(", "); }).join(" · ")]));
    } else {
      details.push(ui.el("p", { className: "bv-helper" }, ["Dimension counts: insufficient data — no saved dimension values."]));
    }
    return block("Manual labels", meta, ui.el("div", {}, details));
  }
  function backToVideo() {
    var from = "";
    try { from = new URLSearchParams(window.location.search).get("from") || ""; } catch (_) {}
    if (from && typeof chrome !== "undefined" && chrome.tabs && chrome.tabs.query) {
      chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
        var tab = tabs && tabs[0];
        if (tab && tab.id != null && chrome.tabs.update) chrome.tabs.update(tab.id, { url: from });
        else if (window.location) window.location.href = from;
      });
    } else if (from && window.location) {
      window.location.href = from;
    } else if (window.close) {
      window.close();
      // window.close() is a no-op for a tab not opened by script. History is
      // the local fallback for a summary opened without a source URL.
      if (window.history && window.history.back) window.history.back();
    } else if (window.history && window.history.back) window.history.back();
  }
  function rallyRows() {
    var result = runtimeResult();
    var rallies = fixtureRuntime() ? data.rallies : result && Array.isArray(result.rallies) ? result.rallies : [];
    var ranked = window.BVAnalysis.rankRallies(rallies);
    return ranked.map(function (rally) { return { rally_id: rally.rallyId, start_sec: rally.startSec, end_sec: rally.endSec, shot_count: rally.shots, winner: rally.outcome === "winner" ? "true" : "false", lose_reason: rally.outcome === "winner" ? "" : rally.outcome, highlight_index: rally.index, aggregate_confidence: rally.meanTrackingConfidence }; });
  }
  function block(title, meta, body) {
    return ui.el("section", { className: "bv-block" }, [
      ui.el("div", { className: "bv-block-heading" }, [ui.el("h2", {}, [title]), meta ? ui.el("span", {}, [meta]) : null]),
      body
    ]);
  }
  var selectedOpening = new URLSearchParams(window.location.search).get("rally"), checkNotice = "";
  var from = new URLSearchParams(window.location.search).get("from");
  var openingKey = /^https?:\/\//i.test(from) ? window.BVState.videoKeyForUrl(from) : null;
  var review = null;
  var source = "ranked";
  var revision = 0;
  var readError = false;

  function rallyExport() {
    var demo = fixtureRuntime();
    var rankings = rallyRows();
    var reviewed = source === "reviewed";
    var rows = reviewed ? review.rows : rankings;
    var label = reviewed ? "Reviewed" : demo ? "Ranked (demo)" : "Ranked";
    var reason = reviewed ? review.reason : !rows.length ? "Rankings need at least ten completed rallies." : "";
    if (!reviewed && openingKey && (!matchesVideo(storedState, openingKey) ||
        !matchesVideo(runtimeStatus || {}, openingKey) || !matchesVideo(runtimeResult() || {}, openingKey))) {
      reason = "Open Match summary from the matching video.";
    }
    if (readError) reason = "Could not read local data. Reload Match summary.";
    return { reviewEnabled: Boolean(review), label: label, rows: reason ? [] : rows, reason: reason, hasRankings: rankings.length > 0 };
  }
  function rallyControls() {
    var offer = rallyExport();
    var version = revision;
    var picker = null;
    if (review && (offer.hasRankings || source === "ranked")) {
      picker = ui.choiceGroup("Rallies CSV source", [{ value: "reviewed", label: "Reviewed" }, { value: "ranked", label: fixtureRuntime() ? "Ranked (demo)" : "Ranked" }], source, function (next) {
        if (version !== revision || next === source) return;
        source = next;
        revision++;
        render();
      });
    }
    var button = ui.button("Rallies CSV", { icon: "download", disabled: !offer.rows.length, onClick: function () {
      if (version !== revision || !offer.rows.length) return;
      readStorage(function () {
        var latest = rallyExport();
        if (!latest.rows.length || JSON.stringify(latest) !== JSON.stringify(offer)) return;
        download("badminton-vision-rallies.csv", window.BVAnalysis.toRalliesCsv(latest.rows));
      });
    } });
    button.setAttribute("aria-describedby", "rally-export-status");
    return ui.el("div", { className: "bv-rally-export" }, [picker, button,
      ui.el("div", { id: "rally-export-status", role: "status" }, [offer.label + " · " + offer.rows.length + (offer.rows.length === 1 ? " row" : " rows"), offer.reason ? " · " + offer.reason : ""])
    ]);
  }
  var summaryRoot;
  var reviewSnapshot;
  function render() {
    var manualSummary = manualDatasetSummary();
    var focusKey, patternFocus;
    var activeChoice = document.activeElement?.closest?.('[role="radiogroup"]')?.getAttribute("aria-label");
    function restoreChoice() {
      if (activeChoice) app.querySelector('[role="radiogroup"][aria-label="' + activeChoice + '"] [aria-checked="true"]')?.focus({ preventScroll: true });
    }
    patternControls.forEach(function (button, key) { if (button === document.activeElement) patternFocus = key; });
    if (!review || !review.rows.length) { selectedSide = selectedReturn = ""; patternPage = 0; }
    disclosures.forEach(function (entry, key) { if (entry.button === document.activeElement) focusKey = key; });
    var result = runtimeResult();
    var diagnostic = fixtureRuntime();
    var ranked = window.BVAnalysis.rankRallies(diagnostic ? data.rallies : result && Array.isArray(result.rallies) ? result.rallies : []).slice(0, 5);
    var header = ui.el("header", { className: "bv-summary-header" }, [
      ui.tool("arrow-left", "Back to video", { variant: "solid", size: "md", onClick: backToVideo }),
      ui.el("div", { className: "bv-summary-heading" }, [
        ui.el("h1", {}, ["Match summary"]),
        ui.el("p", {}, ["Video: " + currentVideoLabel() + " · Dataset: " + (openingKey || storedState.videoKey || currentVideoUrl()) + " · local data only, nothing uploaded"])
      ]),
      ui.el("div", { className: "bv-summary-actions" }, [
        ui.button("Shots CSV", { icon: "download", onClick: function () { download("badminton-vision-shots.csv", window.BVAnalysis.toShotsCsv(shotRows(manualSummary), { includeManualMetadata: true })); } }),
        rallyControls()
      ])
    ]);
    var runtimeNotice = runtimeStatus && runtimeStatus.phase === "fallback"
      ? ui.callout("warn", "Local analysis fallback", "Playback was unaffected. Manual labels remain available; no production CV result is asserted.")
      : runtimeStatus && runtimeStatus.inference && runtimeStatus.analyzer !== "fixture-probe-v1"
        ? ui.callout("guide", "Local pose runtime active", "Pose tracking runs on-device and the bounded shuttle candidate stays local. Rally shots, rally ends, and winner attribution remain unknown unless evidence supports them.")
        : ui.callout("guide", runtimeStatus && runtimeStatus.resultKind === "runtime-integration-probe" ? "Fixture result observed" : "Fixture analyzer boundary", "The deterministic local fixture is an integration probe, not production CV. Player detections remain unknown/partial; manual labels stay local and editable.");
    var reviewedStrokes = manualSummary.strokes;
    var shotTotal = 249 + Math.max(0, reviewedStrokes.length - data.strokes.length);
    var reviewMeta = "fixture/demo probe only · not manual statistics · " + shotTotal + " fixture-context shots";
    var overview = block("Fixture/demo context (not manual statistics)", reviewMeta, ui.el("div", { className: "bv-overview-grid" }, [ui.stat("Match duration", "1:12:40"), ui.stat("Rallies", "42"), ui.stat("Shots", String(shotTotal)), ui.stat("Avg rally", "8.4", "shots", "fixture probe"), ui.stat("Longest rally", "31", "shots", "fixture probe · 18:42", true)]));
    var filters = ui.el("div", { className: "bv-filter-row", "aria-label": "Shot mix filters" }, [ui.chip("All", filter === "all", function () { filter = "all"; render(); }), ui.chip("Player A", filter === "player a", function () { filter = "player a"; render(); }), ui.chip("Player B", filter === "player b", function () { filter = "player b"; render(); })]);
    var mixes = ui.el("div", { className: "bv-summary-two-col" }, [block("Fixture/demo shot mix (not manual statistics)", "fixture probe", ui.el("div", {}, [ui.mixBar(data.shotMix), filters])), block("Fixture/demo winner/error probe (not manual statistics)", "fixture probe", ui.el("div", {}, [ui.mixBar(data.outcomeMix), ui.el("p", { className: "bv-disclaimer", style: { marginTop: "var(--sp-6)" } }, ["Attribution needs a known final landing and player identity. Where either is missing the rally stays unclassified rather than being guessed."]) ]))]);
    var rallyList = ui.el("div", { className: "bv-rally-list" }, ranked.map(function (rally, index) { rally.timestamp = formatTime(rally.startSec); return ui.rallyRow(rally, index + 1, copyTimestamp); }));
    if (!ranked.length) rallyList.appendChild(ui.emptyState("No completed rallies", "Rally end and highlight index remain unknown until accepted event evidence is available.", null, "help"));
    var rallyFoot = ui.el("div", { className: "bv-footnote" }, [ui.badge(diagnostic ? "*partial" : "unknown", diagnostic ? "warn" : "unknown"), ui.el("span", {}, [diagnostic ? "index = 0.40 length percentile + 0.25 variety + 0.20 outcome pressure + 0.15 mean tracking confidence. Score OCR unavailable on starred rallies, so outcome pressure used the ordinary-state value." : "Highlights index is unavailable until at least ten completed rallies have accepted event evidence."]) ]);
    if (notice) rallyFoot.appendChild(ui.el("span", { role: "status", style: { marginLeft: "auto", color: "var(--signal-in)" } }, [notice]));
    var topRallies = block("Fixture/demo top rallies (not manual statistics)", "highlights index · deterministic · 12-rally sample", ui.el("div", {}, [rallyList, rallyFoot]));
    var visibleLandings = diagnostic ? data.landings.filter(function (point) { return filter === "all" || point.side === (filter === "player a" ? "a" : "b"); }) : [];
    var located = visibleLandings.filter(function (point) { return point.call !== "UNKNOWN"; }).length;
    var visibleCount = function (predicate) { return visibleLandings.filter(predicate).length; };
    var map = ui.el("div", { className: "bv-map-layout" }, [ui.el("div", {}, [ui.courtDiagram({ renderWidth: 190, labels: true, landings: visibleLandings, colorBy: mapMode, ariaLabel: "Court landing map" })]), ui.el("div", { className: "bv-map-copy" }, [ui.choiceGroup("Landing map mode", [{ value: "call", label: "By line call" }, { value: "player", label: "By player" }, { value: "pro", label: "Compare to pro", disabled: true }], mapMode, function (value) { mapMode = value; render(); }), ui.el("p", {}, [diagnostic ? "One dot per shot: the point on the court where the shuttle came down, for every rally in this match. Dots are projected through the court seed onto the canonical 13.40 × 6.10 m court, so they are comparable across camera angles and across videos." : "No accepted landing evidence is available from the local runtime. The bounded shuttle candidate is not a line call or landing claim."]), mapMode === "player" ? ui.legend([{ color: "var(--player-a)", label: "Player A hit it", value: visibleCount(function (point) { return point.side === "a"; }) }, { color: "var(--player-b)", label: "Player B hit it", value: visibleCount(function (point) { return point.side === "b"; }) }]) : ui.legend([{ color: "var(--signal-in)", label: "Landed in", value: visibleCount(function (point) { return point.call === "IN"; }) }, { color: "var(--signal-out)", label: "Landed out", value: visibleCount(function (point) { return point.call === "OUT"; }) }, { color: "var(--signal-unknown)", label: "Not located", value: visibleCount(function (point) { return point.call === "UNKNOWN"; }), dashed: true }]), ui.el("p", { className: "bv-disclaimer" }, [diagnostic ? "A 40 mm line belongs to the area it bounds (BWF Law 1.3), so a shuttle touching the line reads IN. Shots the shuttle tracker could not locate stay dashed and are excluded from the counts above." : "A 40 mm line belongs to the area it bounds (BWF Law 1.3), but this runtime has no accepted landing or line-call evidence."])])]);
    var landingMap = block("Fixture/demo landing probe (not manual statistics)", located + " of " + visibleLandings.length + " shots located · " + (visibleLandings.length - located) + " unknown", map);
    var before = [header, runtimeNotice, manualDatasetBlock(manualSummary)];
    var after = [overview, mixes, topRallies, landingMap];
    // A confirmation can change without altering a single label or rally.
    var snapshot = review && JSON.stringify([review, manualSummary.records, openingHits, (storedState.matchVersions || {})[openingKey],
      storedState.reviewNotesByVideo?.[openingKey], storedState.reviewEpochs?.[openingKey], (storedState.openingsByVideo || {})[openingKey]]);
    if (snapshot && snapshot === reviewSnapshot) {
      // A detached button loses an in-progress pointer or Space press, even
      // if the replacement regains focus before release.
      before.concat(after).forEach(function (node, i) {
        summaryRoot.replaceChild(node, summaryRoot.children[i < before.length ? i : i + 1]);
      });
      restoreChoice();
      return;
    }
    patternControls.clear(); linkedRows.clear();
    reviewSnapshot = snapshot;
    disclosures.clear();
    summaryRoot = ui.el("div", { className: "bv-summary-inner" }, before.concat(reviewedBlock(review, manualSummary.records), after));
    app.replaceChildren(summaryRoot);
    restoreChoice();
    syncDisclosures();
    if (patternFocus) {
      var target = patternControls.get(patternFocus);
      if (!target || target.disabled) target = patternControls.get("opening-selector");
      target?.focus({ preventScroll: true });
    }
    if (disclosures.has(focusKey)) disclosures.get(focusKey).button.focus({ preventScroll: true });
  }
  function readStorage(onCurrent) {
    var version = onCurrent ? revision : ++revision;
    chrome.storage.local.get(["bvState", "bvRuntimeStatus"], function (result) {
      if (version !== revision) return;
      revision++;
      readError = Boolean(chrome.runtime && chrome.runtime.lastError) || !result;
      var raw = !readError && result.bvState || {};
      var next = reviewedRallies(raw, openingKey);
      if (Boolean(next) !== Boolean(review)) source = next ? "reviewed" : "ranked";
      review = next;
      // Never normalize a projection that has already merged unscoped event IDs.
      storedState = raw;
      openingHits = window.BVState.hitsForVideo(raw, openingKey);
      runtimeStatus = !readError && result.bvRuntimeStatus || null;
      render();
      if (onCurrent && !readError) onCurrent();
    });
  }
  if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
    if (chrome.storage.onChanged && chrome.storage.onChanged.addListener) chrome.storage.onChanged.addListener(function (changes, area) {
      if ((!area || area === "local") && (changes.bvState || changes.bvRuntimeStatus)) readStorage();
    });
    readStorage();
  } else render();
})();
