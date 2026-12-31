/* Pure, deterministic adapters for fixture data and future inference results. */
(function (root) {
  var SHOT_FIELDS = [
    "video_url", "shot_id", "start_sec", "end_sec", "label",
    "longitudinal_position", "lateral_position", "timing", "intention", "impact", "direction"
  ];
  var COARSE_FAMILIES = ["clear", "drop", "smash", "net"];
  var WEIGHTS = {
    lengthPercentile: 0.40,
    variety: 0.25,
    outcomePressure: 0.20,
    meanTrackingConfidence: 0.15
  };

  function numberOrNull(value) {
    return typeof value === "number" && isFinite(value) ? value : null;
  }

  function shotCount(rally) {
    var value = rally && rally.shot_count != null ? rally.shot_count : rally && rally.shots;
    return numberOrNull(value) == null ? 0 : Math.max(0, value);
  }

  function coarseFamily(value) {
    if (typeof value !== "string") return null;
    var normalized = value.toLowerCase().replace(/[ _-]+/g, "");
    if (normalized === "clear") return "clear";
    if (normalized === "drop") return "drop";
    if (normalized === "smash" || normalized === "halfsmash") return "smash";
    if (normalized === "net" || normalized === "netshot" || normalized === "netkill") return "net";
    return null;
  }

  function families(rally) {
    var values = rally && (rally.coarse_shot_families || rally.shotFamilies);
    if (!Array.isArray(values)) return [];
    return Array.from(new Set(values.map(coarseFamily).filter(Boolean)));
  }

  function outcome(rally) {
    var value = rally && (rally.winner_state && rally.winner_state.label || rally.outcome || rally.lose_reason);
    if (typeof value !== "string") return "unclassified";
    var normalized = value.toLowerCase().replace(/[ -]+/g, "_");
    return normalized === "forcederror" ? "forced_error" : normalized === "unforcederror" ? "unforced_error" : normalized;
  }

  function scoreContext(rally) {
    var context = rally && rally.score_context;
    if (context && typeof context === "object") {
      var state = context.state || "unknown";
      var gamePoint = typeof context.game_point === "boolean" ? context.game_point : null;
      var score = context.score;
      if (score && typeof score === "object") {
        var left = score.player_a != null ? score.player_a : score.a;
        var right = score.player_b != null ? score.player_b : score.b;
        if (typeof left === "number" && typeof right === "number" && isFinite(left) && isFinite(right)) {
          if (state === "unknown") state = Math.abs(left - right) <= 2 && Math.max(left, right) >= 18 ? "tight" : "ordinary";
          if (gamePoint == null) gamePoint = Math.max(left, right) >= 20 && Math.abs(left - right) <= 1;
        }
      }
      if (state === "unknown" && gamePoint !== true) return { known: false, tight: false, gamePoint: null, reason: "score-unavailable-ordinary-fallback" };
      return { known: state !== "unknown" || gamePoint === true, tight: state === "tight" || gamePoint === true, gamePoint: gamePoint, reason: state === "tight" || gamePoint === true ? "tight-or-game-point" : "ordinary-score-state" };
    }
    if (rally && rally.scoreOcrUnavailable) return { known: false, tight: false, gamePoint: null, reason: "score-unavailable-ordinary-fallback" };
    if (rally && typeof rally.tightScore === "boolean") return { known: true, tight: rally.tightScore, gamePoint: null, reason: rally.tightScore ? "tight-or-game-point" : "ordinary-score-state" };
    return { known: false, tight: false, gamePoint: null, reason: "score-unavailable-ordinary-fallback" };
  }

  function percentile(value, values) {
    if (!values.length) return 0;
    return values.filter(function (entry) { return entry <= value; }).length / values.length;
  }

  function confidence(rally) {
    var value = rally && rally.meanTrackingConfidence;
    if (value == null && rally && rally.aggregate_confidence && rally.aggregate_confidence.status === "known") value = rally.aggregate_confidence.value;
    value = numberOrNull(value);
    return value == null ? 0 : Math.max(0, Math.min(1, value));
  }

  function isCompleted(rally) {
    if (!rally) return false;
    if (rally.status != null) return rally.status === "completed" && rally.end_media_time != null;
    return rally.completed !== false;
  }

  function calculateHighlightsIndex(rally, completedRallies) {
    var history = (completedRallies || []).filter(isCompleted);
    var currentId = rally && (rally.rally_id != null ? rally.rally_id : rally.rallyId);
    if (!history.some(function (entry) { return (entry.rally_id != null ? entry.rally_id : entry.rallyId) === currentId; }) && rally && isCompleted(rally)) history = history.concat([rally]);
    var shotCounts = history.map(shotCount);
    var lengthPercentile = percentile(shotCount(rally), shotCounts);
    var uniqueFamilies = families(rally).length;
    var variety = Math.min(uniqueFamilies / COARSE_FAMILIES.length, 1);
    var resultOutcome = outcome(rally);
    var score = scoreContext(rally);
    var outcomePressure = resultOutcome === "winner" || resultOutcome === "forced_error" ? (score.tight ? 1 : 0.7) : resultOutcome === "unclassified" ? 0 : 0.4;
    var meanTrackingConfidence = confidence(rally);
    var partialComponents = [];
    if ((resultOutcome === "winner" || resultOutcome === "forced_error") && !score.known) partialComponents.push("outcome_pressure");
    if (!rally || (rally.meanTrackingConfidence == null && !(rally.aggregate_confidence && rally.aggregate_confidence.status === "known"))) partialComponents.push("mean_tracking_confidence");
    var available = history.length >= 10;
    var scoreValue = available ? Math.round(100 * (
      WEIGHTS.lengthPercentile * lengthPercentile +
      WEIGHTS.variety * variety +
      WEIGHTS.outcomePressure * outcomePressure +
      WEIGHTS.meanTrackingConfidence * meanTrackingConfidence
    )) : null;
    return {
      score: scoreValue,
      index: scoreValue,
      lengthPercentile: lengthPercentile,
      variety: variety,
      outcomePressure: outcomePressure,
      meanTrackingConfidence: meanTrackingConfidence,
      sampleSize: history.length,
      minimumSampleSize: 10,
      available: available,
      partial: partialComponents.length > 0,
      partialComponents: partialComponents,
      components: {
        length_percentile: lengthPercentile,
        variety: variety,
        outcome_pressure: outcomePressure,
        mean_tracking_confidence: meanTrackingConfidence
      },
      weights: {
        length_percentile: WEIGHTS.lengthPercentile,
        variety: WEIGHTS.variety,
        outcome_pressure: WEIGHTS.outcomePressure,
        mean_tracking_confidence: WEIGHTS.meanTrackingConfidence
      },
      componentReasons: {
        outcome_pressure: score.reason,
        mean_tracking_confidence: partialComponents.indexOf("mean_tracking_confidence") >= 0 ? "missing confidence contributed 0" : "confidence supplied"
      },
      scoreContext: rally && rally.score_context || null,
      outcomeEvidence: rally && rally.winner_state || null,
      sourceTimestamp: {
        start_media_time: rally && (rally.start_media_time != null ? rally.start_media_time : rally.startSec),
        end_media_time: rally && (rally.end_media_time != null ? rally.end_media_time : rally.endSec)
      }
    };
  }

  function rankRallies(rallies) {
    var completed = (rallies || []).filter(isCompleted);
    if (completed.length < 10) return [];
    return completed.map(function (rally) {
      var components = calculateHighlightsIndex(rally, completed);
      return Object.assign({}, rally, {
        index: components.score,
        partial: components.partial,
        indexComponents: components
      });
    }).sort(function (a, b) {
      var aIndex = a.index == null ? -1 : a.index;
      var bIndex = b.index == null ? -1 : b.index;
      var aEnd = a.end_media_time != null ? a.end_media_time : a.endSec;
      var bEnd = b.end_media_time != null ? b.end_media_time : b.endSec;
      aEnd = numberOrNull(aEnd); bEnd = numberOrNull(bEnd);
      return bIndex - aIndex || (aEnd == null ? Infinity : aEnd) - (bEnd == null ? Infinity : bEnd) || String(a.rally_id != null ? a.rally_id : a.rallyId).localeCompare(String(b.rally_id != null ? b.rally_id : b.rallyId));
    });
  }

  function escapeCsv(value) {
    var text = value == null ? "" : String(value);
    return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
  }

  function toCsv(rows, fields) {
    return [fields.join(",")].concat((rows || []).map(function (row) {
      return fields.map(function (field) { return escapeCsv(row[field]); }).join(",");
    })).join("\n") + "\n";
  }

  function toRalliesCsv(rows) {
    return toCsv(rows, ["rally_id", "start_sec", "end_sec", "shot_count", "winner", "lose_reason", "highlight_index", "aggregate_confidence"]);
  }

  /*
   * Manual-label input contract
   * ----------------------------
   * The current UI stores a flat `bvState.manualLabels` array.  The durable
   * labeling store may instead provide a state/object containing
   * `manualLabelsByVideo` (or `labelsByVideo`/`videos`) whose values are
   * arrays or `{ labels: [...] }` records.  A video container supplies its
   * video key/url to child labels.  A direct array is treated as the selected
   * local manual dataset, unless an item explicitly says it is an automatic,
   * suggested, model, fixture, or demo result.  This adapter intentionally
   * never reads fixture rows or suggestions unless they are explicitly passed
   * as data; exact `fixtureRows` (or explicit `fixtureEventIds`) can be supplied
   * when a caller is adapting a mixed review feed.
   *
   * The functions below are deliberately dependency-free so they can run in
   * the summary page, an extension worker, or a Node test VM without DOM,
   * storage, network, or playback access.
   */
  var MANUAL_DIMENSIONS = [
    { key: "longitudinal_position", label: "Longitudinal", aliases: ["longitudinal_position", "longitudinal", "Longitudinal", "Longitudinal Position"] },
    { key: "lateral_position", label: "Lateral", aliases: ["lateral_position", "lateral", "Lateral", "Lateral Position"] },
    { key: "timing", label: "Timing", aliases: ["timing", "Timing"] },
    { key: "intention", label: "Intention", aliases: ["intention", "Intention"] },
    { key: "impact", label: "Impact", aliases: ["impact", "Impact"] },
    { key: "direction", label: "Direction", aliases: ["direction", "Direction"] }
  ];
  var UNKNOWN_LABELS = { "": true, unknown: true, unclassified: true, "not classified": true, "n/a": true, na: true, none: true, null: true };
  var NON_MANUAL_SOURCES = { auto: true, automatic: true, model: true, inference: true, predicted: true, suggestion: true, suggested: true, estimated: true, fixture: true, demo: true, "fixture-probe": true, "fixture-probe-v1": true };

  function cloneAnalysisValue(value) {
    if (value == null || typeof value !== "object") return value;
    if (Array.isArray(value)) return value.map(cloneAnalysisValue);
    var copy = {};
    Object.keys(value).forEach(function (key) { copy[key] = cloneAnalysisValue(value[key]); });
    return copy;
  }

  function textValue(value) {
    if (typeof value !== "string" && typeof value !== "number") return null;
    var text = String(value).trim();
    return text ? text : null;
  }

  function manualMediaSeconds(value, allowElapsedMinutes) {
    if (typeof value === "number") return isFinite(value) && value >= 0 ? value : null;
    if (typeof value !== "string") return null;
    var text = value.trim();
    if (!text) return null;
    if (/^\d+(?:\.\d+)?$/.test(text)) return Number(text);
    var parts = text.split(":");
    if (parts.length === 2 || parts.length === 3) {
      var elapsedMinutes = allowElapsedMinutes && parts.length === 2;
      var seconds = Number(parts.pop());
      var minutes = Number(parts.pop());
      var hours = parts.length ? Number(parts.pop()) : 0;
      if (isFinite(hours) && isFinite(minutes) && isFinite(seconds) && hours >= 0 && minutes >= 0 && seconds >= 0 && (elapsedMinutes || minutes < 60) && seconds < 60) return hours * 3600 + minutes * 60 + seconds;
    }
    return null;
  }

  function firstValue(record, keys) {
    for (var i = 0; i < keys.length; i += 1) {
      if (record && record[keys[i]] != null && record[keys[i]] !== "") return record[keys[i]];
    }
    return null;
  }

  function identityFrom(value, inherited) {
    var identity = {
      videoKey: inherited && inherited.videoKey != null ? inherited.videoKey : null,
      videoUrl: inherited && inherited.videoUrl != null ? inherited.videoUrl : null
    };
    if (!value || typeof value !== "object") return identity;
    var key = firstValue(value, ["videoKey", "video_key", "videoId", "video_id"]);
    var url = firstValue(value, ["videoUrl", "video_url", "url"]);
    var nestedVideo = firstValue(value, ["video", "videoInfo", "video_info"]);
    if (nestedVideo && typeof nestedVideo === "object") {
      if (key == null) key = firstValue(nestedVideo, ["videoKey", "video_key", "videoId", "video_id", "id", "key"]);
      if (url == null) url = firstValue(nestedVideo, ["videoUrl", "video_url", "url", "href"]);
    }
    if (key && typeof key === "object") key = firstValue(key, ["id", "key", "videoKey"]);
    if (url && typeof url === "object") url = firstValue(url, ["url", "href"]);
    if (key != null) identity.videoKey = textValue(key);
    if (url != null) identity.videoUrl = textValue(url);
    return identity;
  }

  function hasAny(value, keys) {
    return keys.some(function (key) { return value && Object.prototype.hasOwnProperty.call(value, key); });
  }

  function isLabelRecord(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    // Containers are checked before this predicate so a per-video record with
    // `{ videoKey, labels }` is not mistaken for one label.
    if (hasAny(value, ["labels", "manualLabels", "manual_labels", "records", "items", "annotations"])) return false;
    return hasAny(value, ["eventId", "event_id", "shotId", "shot_id", "id", "shot", "label", "shot_family", "shotFamily", "startSec", "start_sec", "startTime", "start_media_time", "hit_media_time", "media_time", "endSec", "end_sec", "endTime", "end_media_time", "time", "timestamp", "player", "playerId", "player_id", "source", "provenance", "status"]);
  }

  function collectManualCandidates(value, inheritedIdentity, inheritedManual, output, seen, scope) {
    if (value == null) return;
    if (Array.isArray(value)) {
      value.forEach(function (entry) { collectManualCandidates(entry, inheritedIdentity, inheritedManual, output, seen, scope); });
      return;
    }
    if (typeof value !== "object") return;
    if (seen.indexOf(value) >= 0) return;
    seen.push(value);
    // Check each enclosing identity before a child can override it, including
    // the bucket key even when the record repeats the selected URL.
    var stateRoot = scope && !inheritedManual;
    var matches = !scope || scope(value);
    if (!matches && !stateRoot) return;
    var identity = matches ? identityFrom(value, inheritedIdentity) : {};
    var manualContainers = ["manualLabels", "manual_labels", "manualRecords", "manual_records", "manualLabelRecords", "manual_label_records", "labelRecords", "label_records", "manualLabelsByVideo", "manual_labels_by_video", "labelsByVideo", "labels_by_video", "labelsByVideoId", "labels_by_video_id", "manualByVideo", "manual_by_video", "byVideo", "by_video"];
    var foundContainer = false;
    function collectBuckets(map) {
      Object.keys(map).forEach(function (key) {
        if (!scope({ videoKey: key })) return;
        collectManualCandidates(map[key], identityFrom({ videoKey: key }, identity), true, output, seen, scope);
      });
    }
    if (stateRoot) {
      // Match the state reader's fallback order even when the current map is
      // empty. The active identity owns the flat projection, not every bucket.
      var saved = value.manualLabelsByVideo || value.labelsByVideo || (value.manualLabelStore && value.manualLabelStore.videos);
      if (saved) collectBuckets(saved);
      manualContainers = manualContainers.filter(function (name) { return name !== "manualLabelsByVideo" && name !== "labelsByVideo"; });
    }
    manualContainers.forEach(function (key) {
      if (Object.prototype.hasOwnProperty.call(value, key)) {
        foundContainer = true;
        if (scope && /by_?video/i.test(key) && value[key] && !Array.isArray(value[key])) collectBuckets(value[key]);
        else if (matches || !Array.isArray(value[key])) collectManualCandidates(value[key], identity, true, output, seen, scope);
      }
    });
    ["videos", "videoRecords", "video_records", "datasets"].forEach(function (key) {
      if (Object.prototype.hasOwnProperty.call(value, key)) {
        foundContainer = true;
        collectManualCandidates(value[key], identity, true, output, seen, scope);
      }
    });
    if (stateRoot) return;
    if (foundContainer) {
      // A state object can have both the fallback array and a durable map. Do
      // not descend into unrelated fields such as fixture strokes.
      return;
    }
    if (hasAny(value, ["labels", "records", "items", "annotations"])) {
      ["labels", "records", "items", "annotations"].forEach(function (key) {
        if (Object.prototype.hasOwnProperty.call(value, key)) collectManualCandidates(value[key], identity, true, output, seen, scope);
      });
      return;
    }
    if (isLabelRecord(value)) {
      output.push({ record: value, identity: identity, inheritedManual: inheritedManual });
      return;
    }
    // A durable map is commonly keyed by video id. It has no fixed property
    // name, so only descend into object values that look like label containers.
    Object.keys(value).forEach(function (key) {
      var child = value[key];
      if (isLabelRecord(child)) {
        // An object keyed by event id is a label map, not a video map.
        collectManualCandidates(child, identity, inheritedManual, output, seen, scope);
      } else if (Array.isArray(child) || (child && typeof child === "object" && hasAny(child, ["labels", "manualLabels", "records", "items", "annotations"]))) {
        if (scope && !scope({ videoKey: key })) return;
        var childIdentity = identityFrom({ videoKey: key }, identity);
        collectManualCandidates(child, childIdentity, inheritedManual, output, seen, scope);
      }
    });
  }

  function provenanceSource(record) {
    var candidates = [record && record.source, record && record.origin, record && record.labelSource, record && record.provenance];
    function find(value) {
      if (typeof value === "string") return value.toLowerCase().replace(/[ _]+/g, "-");
      if (Array.isArray(value)) {
        for (var i = value.length - 1; i >= 0; i -= 1) { var found = find(value[i]); if (found) return found; }
      }
      if (value && typeof value === "object") return find(value.source != null ? value.source : value.origin != null ? value.origin : value.type != null ? value.type : value.kind);
      return null;
    }
    for (var i = 0; i < candidates.length; i += 1) {
      var source = find(candidates[i]);
      if (source) return source;
    }
    return null;
  }

  function hasManualProvenance(record) {
    var source = provenanceSource(record);
    if (source === "manual" || source === "corrected" || source === "human" || source === "user") return true;
    if (source && NON_MANUAL_SOURCES[source]) return false;
    var status = textValue(record && record.status);
    if (status && ["suggested", "predicted", "model"].indexOf(status.toLowerCase()) >= 0) return false;
    return null;
  }

  function fixtureEventIds(rows) {
    var ids = Object.create(null);
    (Array.isArray(rows) ? rows : []).forEach(function (row) {
      if (!row || typeof row !== "object") return;
      var id = firstValue(row, ["eventId", "event_id", "shotId", "shot_id", "id"]);
      if (id != null) {
        var key = String(id);
        if (!ids[key]) ids[key] = [];
        ids[key].push(JSON.stringify(row));
      }
    });
    return ids;
  }

  function explicitlyFixture(record, options, ids) {
    if (!record || typeof record !== "object") return false;
    if (record.fixture === true || record.isFixture === true || record.demo === true || record.isDemo === true) return true;
    var dataset = textValue(firstValue(record, ["dataset", "datasetType", "recordType"]));
    if (dataset && ["fixture", "demo", "fixture-probe", "fixture-probe-v1"].indexOf(dataset.toLowerCase()) >= 0) return true;
    var source = provenanceSource(record);
    if (source && ["fixture", "demo", "fixture-probe", "fixture-probe-v1"].indexOf(source) >= 0) return true;
    var id = firstValue(record, ["eventId", "event_id", "shotId", "shot_id", "id"]);
    if (id != null && ids[String(id)] && ids[String(id)].indexOf(JSON.stringify(record)) >= 0) return true;
    return Boolean(options && options.fixtureEventIds && options.fixtureEventIds[String(id)]);
  }

  function valueFromDimension(record, dimension) {
    var axes = record && (record.axes || record.dimensions);
    for (var i = 0; i < dimension.aliases.length; i += 1) {
      var alias = dimension.aliases[i];
      if (record && record[alias] != null) return textValue(record[alias]);
      if (axes && typeof axes === "object" && axes[alias] != null) return textValue(axes[alias]);
    }
    return null;
  }

  function playerText(player) {
    if (player && typeof player === "object") player = firstValue(player, ["id", "name", "label", "side"]);
    return textValue(player);
  }

  function normalizeManualRecord(candidate, index, allowElapsedMinutes) {
    var record = candidate.record || {};
    var identity = candidate.identity || {};
    var eventId = firstValue(record, ["eventId", "event_id", "shotId", "shot_id", "id"]);
    var label = firstValue(record, ["shot", "label", "shot_family", "shotFamily", "classification"]);
    label = textValue(label);
    if (label && UNKNOWN_LABELS[label.toLowerCase()]) label = null;
    var startValue = firstValue(record, ["startSec", "start_sec", "startTime", "start_time", "start_media_time", "hit_media_time", "media_time", "start", "time"]);
    var endValue = firstValue(record, ["endSec", "end_sec", "endTime", "end_time", "end_media_time", "end"]);
    var timestamp = record.timestamp;
    if (timestamp && typeof timestamp === "object") {
      if (startValue == null) startValue = firstValue(timestamp, ["startSec", "start_sec", "start", "time"]);
      if (endValue == null) endValue = firstValue(timestamp, ["endSec", "end_sec", "end"]);
    } else if (startValue == null && timestamp != null) startValue = timestamp;
    var startSec = manualMediaSeconds(startValue, allowElapsedMinutes);
    var endSec = manualMediaSeconds(endValue, allowElapsedMinutes);
    function invalidClock(value, parsed) {
      return value != null && (parsed == null || !Number.isSafeInteger(Math.round(parsed * 1000)) ||
        (typeof value === "string" && !/^\d+(?::\d+){0,2}(?:\.\d+)?$/.test(value.trim())));
    }
    var player = firstValue(record, ["player", "playerId", "player_id", "playerIdentity", "player_identity", "hitter", "side"]);
    player = exportPlayer(record, player) || null;
    var dimensions = {};
    MANUAL_DIMENSIONS.forEach(function (dimension) {
      var value = valueFromDimension(record, dimension);
      if (value != null && !UNKNOWN_LABELS[value.toLowerCase()]) dimensions[dimension.label] = value;
    });
    var normalizedEventId = eventId == null ? null : String(eventId);
    var normalizedShotId = normalizedEventId == null ? "local-s" + String(index + 1).padStart(2, "0") : normalizedEventId;
    var normalizedVideoKey = identity.videoKey || textValue(firstValue(record, ["videoKey", "video_key", "videoId", "video_id"]));
    var normalizedVideoUrl = identity.videoUrl || textValue(firstValue(record, ["videoUrl", "video_url"]));
    return {
      eventId: normalizedEventId,
      event_id: normalizedEventId,
      shotId: normalizedShotId,
      shot_id: normalizedShotId,
      videoKey: normalizedVideoKey,
      video_key: normalizedVideoKey,
      videoUrl: normalizedVideoUrl,
      video_url: normalizedVideoUrl,
      invalidStart: invalidClock(startValue, startSec),
      invalidEnd: invalidClock(endValue, endSec),
      startSec: startSec,
      start_sec: startSec,
      endSec: endSec,
      end_sec: endSec,
      time: firstValue(record, ["time", "startTime", "start_time"]) == null ? null : String(firstValue(record, ["time", "startTime", "start_time"])),
      label: label,
      shot: label,
      player: player,
      playerId: player,
      player_id: player,
      dimensions: dimensions,
      axes: cloneAnalysisValue(record.axes || record.dimensions || {}),
      source: provenanceSource(record) || "manual",
      status: textValue(record.status) || (label ? "accepted" : "unclassified"),
      provenance: cloneAnalysisValue(record.provenance != null ? record.provenance : record.correction_provenance != null ? record.correction_provenance : record.source != null ? record.source : "manual"),
      original: cloneAnalysisValue(record)
    };
  }

  function videoMatches(record, options) {
    if (!options) return true;
    var targetKey = textValue(options.videoKey || options.video_id || options.videoId);
    var targetUrl = textValue(options.videoUrl || options.video_url);
    if (!targetKey && !targetUrl) return true;
    // A flat fallback label has no identity because the current state is
    // already video-local. Keep it when selecting the current video.
    if (!record.videoKey && !record.videoUrl) return true;
    if (targetKey && record.videoKey && String(record.videoKey) === String(targetKey)) return true;
    if (targetUrl && record.videoUrl && String(record.videoUrl) === String(targetUrl)) return true;
    return false;
  }

  function normalizeManualLabels(input, options) {
    options = options || {};
    // Selection options are filters, not identities to stamp onto every
    // child. This matters when a durable map has multiple video buckets and
    // a bucket omits a redundant URL/key on its child records.
    var inherited = identityFrom(input, { videoKey: null, videoUrl: null });
    var candidates = [];
    collectManualCandidates(input, inherited, Array.isArray(input), candidates, [], options.manualScope);
    var fixtureIds = fixtureEventIds(options.fixtureRows);
    var result = [];
    var positions = Object.create(null);
    candidates.forEach(function (candidate, index) {
      var record = candidate.record;
      if (explicitlyFixture(record, options, fixtureIds)) return;
      if (options.onSavedStroke && record.source === "auto" && record.status === "accepted" &&
          record.provenance === "suggestion" && (candidate.identity.videoKey || candidate.identity.videoUrl)) {
        options.onSavedStroke(record);
      }
      var manual = hasManualProvenance(record);
      if (manual === false) return;
      if (manual !== true && candidate.inheritedManual !== true && !Array.isArray(input) && !isLabelRecord(input)) return;
      var normalized = normalizeManualRecord(candidate, index, Boolean(options.manualScope));
      if (options.manualScope) {
        if (!normalized.videoKey && !normalized.videoUrl) return;
        var excluded = [normalized.status, normalized.source, provenanceSource({ provenance: record.provenance }), record.evidence_state, record.evidenceState].some(function (value) {
          var tag = String(value || "").toLowerCase().replace(/[ _]+/g, "-");
          return NON_MANUAL_SOURCES[tag] || tag === "auto-accepted" || tag === "cv";
        });
        if (excluded) return;
      } else if (!videoMatches(normalized, options)) return;
      if (options.onSavedStroke) options.onSavedStroke(record, normalized);
      var key = normalized.eventId == null ? "index:" + String(index) : "event:" + normalized.eventId;
      if (positions[key] == null) {
        positions[key] = result.length;
        result.push(normalized);
      } else {
        // Correction/upsert semantics: the later manual record replaces the
        // same event while retaining collection order and no duplicate.
        result[positions[key]] = normalized;
      }
    });
    return result;
  }

  function metric(value, reason) {
    if (value == null || !isFinite(value)) return { known: false, status: "insufficient-data", value: null, reason: reason || "insufficient data" };
    return { known: true, status: "known", value: value, reason: null };
  }

  function percent(count, total) {
    return total > 0 ? Math.round(count / total * 1000) / 10 : null;
  }

  function coverageMetric(count, total, reason) {
    var result = metric(total > 0 ? percent(count, total) : null, reason || (total ? null : "no manual labels"));
    result.count = count;
    result.total = total;
    result.percentage = result.value;
    result.ratio = result.value == null ? null : result.value / 100;
    return result;
  }

  function countsFor(records, getter) {
    var counts = Object.create(null);
    var known = 0;
    records.forEach(function (record) {
      var value = textValue(getter(record));
      if (!value || UNKNOWN_LABELS[value.toLowerCase()]) return;
      counts[value] = (counts[value] || 0) + 1;
      known += 1;
    });
    return { counts: counts, known: known };
  }

  function publicCounts(counts, known) {
    var result = {};
    Object.keys(counts).sort().forEach(function (key) { result[key] = counts[key]; });
    var percentages = {};
    Object.keys(result).forEach(function (key) { percentages[key] = percent(result[key], known); });
    return { counts: result, percentages: percentages };
  }

  function calculateManualDatasetSummary(input, options) {
    options = options || {};
    var records = normalizeManualLabels(input, options);
    var total = records.length;
    var classified = records.filter(function (record) { return record.label != null; }).length;
    var unclassified = total - classified;
    var labels = countsFor(records, function (record) { return record.label; });
    var shots = publicCounts(labels.counts, labels.known);
    var players = countsFor(records, function (record) { return record.player; });
    var playerPublic = publicCounts(players.counts, players.known);
    var dimensions = {};
    var dimensionCounts = {};
    var dimensionPercentages = {};
    MANUAL_DIMENSIONS.forEach(function (dimension) {
      var values = countsFor(records, function (record) { return record.dimensions[dimension.label]; });
      if (!values.known) return;
      var publicValue = publicCounts(values.counts, values.known);
      var dimensionResult = {
        counts: publicValue.counts,
        percentages: publicValue.percentages,
        knownCount: values.known,
        unknownCount: total - values.known,
        coverage: coverageMetric(values.known, total, null),
        status: "known"
      };
      dimensions[dimension.label] = dimensionResult;
      dimensionCounts[dimension.label] = publicValue.counts;
      dimensionPercentages[dimension.label] = publicValue.percentages;
    });
    var timestamped = records.filter(function (record) { return record.startSec != null || record.endSec != null; }).length;
    var completeTimestamps = records.filter(function (record) { return record.startSec != null && record.endSec != null; }).length;
    var starts = records.map(function (record) { return record.startSec; }).filter(function (value) { return value != null; });
    var ends = records.map(function (record) { return record.endSec; }).filter(function (value) { return value != null; });
    var startSec = starts.length ? Math.min.apply(Math, starts) : null;
    var endSec = ends.length ? Math.max.apply(Math, ends) : null;
    var durationSec = startSec != null && endSec != null && endSec >= startSec ? endSec - startSec : null;
    var timestampMetric = timestamped ? coverageMetric(timestamped, total, null) : coverageMetric(0, total, total ? "manual labels have no timestamps" : "no manual labels");
    var durationMetric = durationSec != null ? metric(durationSec, null) : metric(null, total ? "at least one timestamp boundary is missing" : "no manual labels");
    var classificationCoverage = {
      classified: coverageMetric(classified, total, total ? null : "no manual labels"),
      unclassified: coverageMetric(unclassified, total, total ? null : "no manual labels")
    };
    var playerCoverage = players.known ? coverageMetric(players.known, total, null) : coverageMetric(0, total, total ? "manual labels have no player identity" : "no manual labels");
    var shotStatus = labels.known ? "known" : total ? "insufficient-data" : "insufficient-data";
    var dataset = {
      videoKey: textValue(options.videoKey || (input && input.videoKey)),
      videoUrl: textValue(options.videoUrl || (input && (input.videoUrl || input.video_url))),
      label: textValue(options.datasetLabel || options.dataset || "selected local video") || "selected local video"
    };
    return {
      dataset: dataset,
      records: records,
      totalLabels: total,
      total: total,
      classifiedCount: classified,
      unclassifiedCount: unclassified,
      classified: classified,
      unclassified: unclassified,
      classifiedPercentage: percent(classified, total),
      unclassifiedPercentage: percent(unclassified, total),
      coverage: classificationCoverage,
      classificationCoverage: classificationCoverage,
      shotLabels: {
        counts: shots.counts,
        percentages: shots.percentages,
        knownCount: labels.known,
        unknownCount: total - labels.known,
        status: shotStatus,
        coverage: coverageMetric(labels.known, total, total ? "no classified shot labels" : "no manual labels")
      },
      shotLabelCounts: shots.counts,
      shotLabelPercentages: shots.percentages,
      shotCounts: shots.counts,
      shotPercentages: shots.percentages,
      labelCounts: shots.counts,
      labelPercentages: shots.percentages,
      players: {
        counts: playerPublic.counts,
        percentages: playerPublic.percentages,
        knownCount: players.known,
        unknownCount: total - players.known,
        status: players.known ? "known" : "insufficient-data",
        coverage: playerCoverage
      },
      perPlayerCounts: playerPublic.counts,
      perPlayerPercentages: playerPublic.percentages,
      playerCounts: playerPublic.counts,
      playerPercentages: playerPublic.percentages,
      dimensions: dimensions,
      dimensionCounts: dimensionCounts,
      dimensionPercentages: dimensionPercentages,
      dimensionsStatus: Object.keys(dimensions).length ? "known" : "insufficient-data",
      timestamps: {
        knownCount: timestamped,
        completeCount: completeTimestamps,
        missingCount: total - timestamped,
        coverage: timestampMetric,
        percentage: percent(timestamped, total),
        startSec: startSec,
        endSec: endSec,
        durationSec: durationSec,
        durationSeconds: durationSec,
        duration: durationMetric,
        status: timestamped ? "known" : "insufficient-data"
      },
      timestampCoverage: timestampMetric,
      timestampCoveragePercentage: percent(timestamped, total),
      durationSec: durationSec,
      durationSeconds: durationSec,
      duration: durationMetric,
      insufficientData: total === 0 ? "No manual labels are saved for this video." : null,
      status: total === 0 ? "empty" : "known"
    };
  }

  function manualRecordToShotRow(record, videoUrl, index) {
    var normalized = record && Object.prototype.hasOwnProperty.call(record, "shotId") && Object.prototype.hasOwnProperty.call(record, "dimensions") ? record : normalizeManualLabels([record])[0];
    normalized = normalized || {};
    var dimensions = normalized.dimensions || {};
    function dimension(name) { return dimensions[name] == null ? "" : dimensions[name]; }
    return {
      video_url: normalized.videoUrl || videoUrl || "",
      shot_id: normalized.shotId || normalized.eventId || "local-s" + String(index + 1).padStart(2, "0"),
      start_sec: normalized.startSec == null ? "" : normalized.startSec,
      end_sec: normalized.endSec == null ? "" : normalized.endSec,
      label: normalized.label || "unclassified",
      longitudinal_position: dimension("Longitudinal"),
      lateral_position: dimension("Lateral"),
      timing: dimension("Timing"),
      intention: dimension("Intention"),
      impact: dimension("Impact"),
      direction: dimension("Direction"),
      player: exportPlayer(normalized.original || normalized, normalized.player),
      provenance: normalized.provenance == null ? "" : typeof normalized.provenance === "string" ? normalized.provenance : JSON.stringify(normalized.provenance)
    };
  }

  function toShotsCsv(rows, options) {
    options = options || {};
    var fields = options.includeManualMetadata ? SHOT_FIELDS.concat(["player", "provenance"]) : SHOT_FIELDS;
    return toCsv(rows, fields);
  }

  /*
   * CSV import contract
   * -------------------
   * The Import CSV control restores a previously exported shots CSV into the
   * current video's per-video label store. Parsing and normalization are
   * deliberately dependency-free: they only read the exported columns, never
   * invent evidence, and never claim an automatic/fixture row as manual.
   */
  var IMPORT_COLUMN_ALIASES = {
    shot_id: "eventId", eventid: "eventId", event_id: "eventId", shotid: "eventId", id: "eventId",
    start_sec: "startSec", startsec: "startSec", start_time: "startSec", start: "startSec", time: "startSec",
    end_sec: "endSec", endsec: "endSec", end_time: "endSec", end: "endSec",
    label: "shot", shot: "shot", shot_family: "shot", shotfamily: "shot",
    player: "player", player_id: "player", playerid: "player",
    provenance: "provenance", source: "source",
    longitudinal_position: "Longitudinal", longitudinal: "Longitudinal",
    lateral_position: "Lateral", lateral: "Lateral",
    timing: "Timing", intention: "Intention", impact: "Impact", direction: "Direction"
  };
  var IMPORT_AXIS_KEYS = ["Longitudinal", "Lateral", "Timing", "Intention", "Impact", "Direction"];

  function parseCsvRows(text) {
    if (typeof text !== "string") return { error: "CSV is empty" };
    text = text.replace(/^\uFEFF/, "");
    if (!text.trim()) return { error: "CSV is empty" };
    var rows = [];
    var row = [];
    var field = "";
    var inQuotes = false;
    for (var i = 0; i < text.length; i += 1) {
      var character = text[i];
      if (inQuotes) {
        if (character === '"') {
          if (text[i + 1] === '"') { field += '"'; i += 1; }
          else inQuotes = false;
        } else field += character;
      } else if (character === '"') inQuotes = true;
      else if (character === ",") { row.push(field); field = ""; }
      else if (character === "\n" || character === "\r") {
        if (character === "\r" && text[i + 1] === "\n") i += 1;
        row.push(field); field = "";
        if (row.some(function (value) { return String(value).trim() !== ""; })) rows.push(row);
        row = [];
      } else field += character;
    }
    row.push(field);
    if (row.some(function (value) { return String(value).trim() !== ""; })) rows.push(row);
    if (!rows.length) return { error: "CSV has no data rows" };
    return { fields: rows[0], rows: rows.slice(1) };
  }

  function parseShotsCsv(text) {
    var parsed = parseCsvRows(text);
    if (parsed.error) return { ok: false, error: parsed.error };
    var mapped = Object.create(null), playerColumns = [];
    parsed.fields.forEach(function (field, index) {
      var key = String(field || "").trim().toLowerCase().replace(/\s+/g, "_");
      var target = IMPORT_COLUMN_ALIASES[key];
      if (target === "player") playerColumns.push(index);
      if (target && mapped[target] == null) mapped[target] = index;
    });
    if (mapped.eventId == null || mapped.shot == null) {
      return { ok: false, error: "Unrecognized CSV header. Expected a badminton-vision shots export with shot_id, start_sec, and label columns." };
    }
    var rows = parsed.rows.map(function (values) {
      var record = {};
      Object.keys(mapped).forEach(function (key) { record[key] = values[mapped[key]] != null ? String(values[mapped[key]]).trim() : ""; });
      // Conflicting aliases cannot establish different hitters in a quick exchange.
      if (playerColumns.length > 1) {
        var names = playerColumns.map(function (index) { return textValue(values[index]); }).filter(Boolean);
        if (names.length) record.player = names.every(function (name) {
          return name === names[0] || hitter({ player: name, playerId: names[0] });
        }) ? names[0] : "Unknown";
      }
      return record;
    });
    return { ok: true, fields: parsed.fields, rows: rows };
  }

  function formatImportTime(seconds) {
    if (!Number.isFinite(seconds)) return null;
    var minutes = Math.floor(seconds / 60);
    var remaining = seconds - minutes * 60;
    return String(minutes).padStart(2, "0") + ":" + remaining.toFixed(3).padStart(6, "0");
  }

  var shotFamilies = ["Serve", "Clear", "Drop", "Smash", "Half Smash", "Lift", "Net Shot", "Net Kill", "Push", "Drive", "Block"];
  var serveOptions = { serveType: ["Short", "Flick", "High"], servePlacement: ["To the T", "Middle", "Across", "Outside"] };
  function playerAliases(record) {
    return [record.player, record.playerId, record.player_id].map(playerText).filter(Boolean);
  }
  function exportPlayer(record, fallback) {
    var aliases = playerAliases(record);
    if (!aliases.length) return playerText(fallback) || "";
    return aliases.every(function (id) { return id === aliases[0]; }) ? aliases[0] : hitter(record);
  }
  function hitter(record) {
    var ids = playerAliases(record).map(function (id) {
      var match = /^(?:player\s+)?([ab][12]?)$/i.exec(String(id).trim());
      return match ? match[1].toUpperCase() : "";
    });
    return ids.length && ids.every(function (id) { return id === ids[0]; }) ? ids[0] : "";
  }
  function opening(group, videoKey, confirmations, hits) {
    var all = group.items.map(function (item) { return item.record; });
    var shots = all.slice(0, 3).map(function (record) {
      var raw = record.original;
      return { id: record.eventId, start: record.startSec, end: record.endSec, player: hitter(raw), shot: record.label,
        type: record.label === "Serve" ? raw.serveType || null : null, placement: record.label === "Serve" ? raw.servePlacement || null : null };
    });
    var server = shots[0] && shots[0].shot === "Serve" && shots[0].player;
    var result = { group: group, shots: shots, side: server ? server[0] : "", format: server ? server.length === 1 ? "Singles" : "Doubles" : "" };
    var gap = (hits || []).reduce(function (first, hit) {
      if (hit.timeMs < group.start || hit.timeMs >= group.end || shots[2] && hit.timeMs > Math.round(shots[2].start * 1000)) return first;
      return Math.min(first, hit.timeMs);
    }, Infinity);
    if (Number.isFinite(gap)) result.reason = "Label the hit at " + formatImportTime(gap / 1000) + " first";
    else if (!shots.length || shots[0].shot !== "Serve") result.reason = "Mark the serve first";
    else if (shots.some(function (s, i) { return all[i + 1] && Math.round(s.start * 1000) === Math.round(all[i + 1].startSec * 1000); })) {
      if (all[1] && Math.round(shots[0].start * 1000) === Math.round(all[1].startSec * 1000)) result.side = result.format = "";
      result.reason = "Two shots share a time";
    } else if (shots.length < 3) result.reason = "Mark the " + (shots.length === 1 ? "return and third shot" : "third shot");
    else if (shots.slice(1).some(function (s) { return s.shot === "Serve"; })) result.reason = "More than one serve";
    else if (shots.some(function (s) { return !s.id || !shotFamilies.includes(s.shot); })) result.reason = "Check the shot labels";
    else if (shots.some(function (s) { return !s.player; })) result.reason = "Choose who played each shot";
    else if (shots.some(function (s) { return s.player.length !== server.length; })) result.reason = "Mixed singles and doubles";
    else if (shots[1].player[0] === server[0] || shots[2].player[0] !== server[0]) result.reason = "Check the sides on the return and third shot";
    else if ((shots[0].type && !serveOptions.serveType.includes(shots[0].type)) || (shots[0].placement && !serveOptions.servePlacement.includes(shots[0].placement))) result.reason = "Check the serve details";
    else {
      result.signature = JSON.stringify([videoKey, group.id, group.start, group.end, shots]);
      result.confirmed = Boolean(confirmations && confirmations[group.id] === result.signature);
      if (!result.confirmed) result.reason = "Not confirmed";
    }
    return result;
  }

  function compareOpenings(openings) {
    var sides = new Map(), unassigned = [];
    openings.forEach(function (entry) {
      if (!entry.side) { unassigned.push(entry); return; }
      var key = entry.format + " · " + entry.side + " serves";
      if (!sides.has(key)) sides.set(key, { key: key, side: entry.side, total: 0, patterns: [], returns: [], excluded: [] });
      var side = sides.get(key);
      if (!entry.confirmed) { side.excluded.push(entry); return; }
      side.total++;
      var pattern = JSON.stringify(entry.shots.map(function (s) { return [s.player, s.shot, s.type, s.placement]; }));
      [ [side.patterns, pattern], [side.returns, entry.shots[1].shot] ].forEach(function (pair) {
        var bucket = pair[0].find(function (b) { return b.key === pair[1]; });
        if (!bucket) { bucket = { key: pair[1], entries: [] }; pair[0].push(bucket); }
        bucket.entries.push(entry);
      });
    });
    // Stable sort keeps the earliest reviewed start first when counts tie.
    function frequency(a, b) { return b.entries.length - a.entries.length; }
    sides.forEach(function (side) { side.patterns.sort(frequency); side.returns.sort(frequency); });
    return { sides: Array.from(sides.values()).sort(function (a, b) { return a.side.localeCompare(b.side); }), unassigned: unassigned };
  }
  function videoScope(key) {
    function matchesKey(value) {
      if (value == null || value === "") return true;
      if (typeof value === "object") return matchesKey(value.key) && matchesKey(value.id) && matchesKey(value.videoKey);
      if (/^https?:/i.test(value)) return matchesUrl(value);
      return value === key || "youtube:" + value === key;
    }
    function matchesUrl(value) {
      if (value == null || value === "") return true;
      if (typeof value === "object") return matchesUrl(value.url) && matchesUrl(value.href);
      return root.BVState.videoKeyForUrl(value) === key;
    }
    function inScope(value) {
      return [value.videoKey, value.video_key, value.videoId, value.video_id].every(matchesKey) &&
        [value.videoUrl, value.video_url, value.url].every(matchesUrl) &&
        [value.video, value.videoInfo, value.video_info].every(function (video) {
          return !video || typeof video !== "object" || (matchesKey(video) && matchesUrl(video) && inScope(video));
        });
    }
    return inScope;
  }
  function groupLabels(rows, records, rallyName) {
    var groups = rows.map(function (row) {
      return { id: row.rally_id, start: Math.round(row.start_sec * 1000), end: Math.round(row.end_sec * 1000), items: [] };
    });
    var apart = [];
    function start(record) { return record.startSec == null || record.invalidStart ? Infinity : Math.round(record.startSec * 1000); }
    var index = 0;
    records.slice().sort(function (a, b) { return start(a) - start(b); }).forEach(function (record) {
      var ms = start(record);
      var end = record.endSec == null ? null : Math.round(record.endSec * 1000);
      // Reviewed rows are chronological and non-overlapping. A shared endpoint
      // belongs to the later row, but a segment can finish on the earlier end.
      while (index < groups.length && groups[index].end <= ms) index++;
      var group = groups[index];
      var reason = "";
      if (record.invalidStart) reason = "Invalid start time";
      else if (record.startSec == null) reason = "Missing start time";
      else if (record.invalidEnd || (end != null && end < ms)) reason = "Invalid end time";
      else if (!group || ms < group.start) reason = "Outside the reviewed rallies";
      else if (end != null && end > group.end) reason = "Ends after " + (rallyName ? rallyName(group.id) : group.id);
      (reason ? apart : group.items).push({ record: record, reason: reason });
    });
    // Derived spans are presentation only. Signatures and exports use the raw record.
    groups.forEach(function (group) {
      group.items.forEach(function (item, i, items) {
        var next = items[i + 1], previous = items[i - 1];
        var contact = start(item.record);
        if ((previous && start(previous.record) === contact) || (next && start(next.record) === contact)) return;
        item.link = next ? "Next shot" : "Rally end";
        item.until = (next ? start(next.record) : group.end) / 1000;
      });
    });
    return { groups: groups, apart: apart };
  }

  function importedRowDuplicate(record, existing, seenIds, seenWindows, windowSeconds) {
    var id = record && record.eventId;
    if (id != null) {
      if (seenIds[id]) return true;
      if ((existing || []).some(function (item) { return item && item.eventId != null && String(item.eventId) === String(id); })) return true;
    }
    if (record && record.startSec != null) {
      var start = Number(record.startSec);
      var shot = String(record.shot || "").toLowerCase();
      function near(item) {
        var player = hitter(record), other = item && hitter(item);
        if (other && player && player !== other && player.length === other.length && textValue(item.eventId) && String(item.eventId) !== id) return false;
        return item && item.startSec != null && Math.abs(Number(item.startSec) - start) < windowSeconds && String(item.shot || "").toLowerCase() === shot;
      }
      if (seenWindows.some(near)) return true;
      if ((existing || []).some(near)) return true;
    }
    return false;
  }

  function normalizeImportedShots(rows, options) {
    options = options || {};
    var now = options.now || new Date().toISOString();
    var existing = Array.isArray(options.existing) ? options.existing : [];
    var windowSeconds = Number.isFinite(Number(options.windowSeconds)) ? Number(options.windowSeconds) : 0.5;
    var records = [];
    var seenIds = Object.create(null);
    var seenWindows = [];
    var skipped = 0;
    var invalid = 0;
    (Array.isArray(rows) ? rows : []).forEach(function (row) {
      if (!row || typeof row !== "object") { invalid += 1; return; }
      var eventId = textValue(row.eventId);
      var shot = textValue(row.shot);
      var startSec = manualMediaSeconds(row.startSec);
      var endRaw = row.endSec != null ? String(row.endSec).trim() : "";
      var endSec = endRaw === "" ? null : manualMediaSeconds(endRaw);
      var provenance = textValue(row.provenance) || textValue(row.source) || "manual";
      var sourceKey = String(provenance).toLowerCase().replace(/[ _]+/g, "-");
      // Only rows that are genuinely manual (or unmarked exports) are restored
      // as labels. Automatic, suggested, model, and fixture rows are skipped:
      // importing must never turn CV evidence into a manual label.
      if (NON_MANUAL_SOURCES[sourceKey]) { skipped += 1; return; }
      if (!eventId || !shot) { invalid += 1; return; }
      var record = {
        eventId: String(eventId),
        shot: shot,
        startSec: startSec,
        endSec: endSec,
        time: startSec == null ? null : formatImportTime(startSec),
        axes: {},
        source: "manual",
        provenance: provenance,
        status: "accepted",
        createdAt: now,
        updatedAt: now
      };
      var player = textValue(row.player) || textValue(row.playerId) || textValue(row.player_id);
      if (player && !hitter(row) && [row.player, row.playerId, row.player_id].filter(textValue).length > 1) player = "Unknown";
      // Match the form-created record shape: player fields are omitted (not
      // null) when the export has no player identity.
      if (player != null) { record.playerId = player; record.player = player; }
      IMPORT_AXIS_KEYS.forEach(function (axis) {
        var value = textValue(row[axis]);
        if (value && !UNKNOWN_LABELS[value.toLowerCase()]) record.axes[axis] = value;
      });
      if (importedRowDuplicate(record, existing, seenIds, seenWindows, windowSeconds)) { skipped += 1; return; }
      seenIds[record.eventId] = true;
      if (record.startSec != null) seenWindows.push(record);
      records.push(record);
    });
    return { records: records, imported: records.length, skipped: skipped, invalid: invalid };
  }

  root.BVAnalysis = {
    families: shotFamilies, serveOptions: serveOptions, hitter: hitter, exportPlayer: exportPlayer, videoScope: videoScope,
    groupLabels: groupLabels, opening: opening, compareOpenings: compareOpenings,
    shotFields: SHOT_FIELDS,
    manualShotFields: SHOT_FIELDS.concat(["player", "provenance"]),
    manualDimensions: MANUAL_DIMENSIONS.map(function (dimension) { return dimension.label; }),
    calculateHighlightsIndex: calculateHighlightsIndex,
    rankRallies: rankRallies,
    rankHighlights: rankRallies,
    scoreRallyHighlights: rankRallies,
    normalizeManualLabels: normalizeManualLabels,
    normalizeManualLabelCollection: normalizeManualLabels,
    calculateManualDatasetSummary: calculateManualDatasetSummary,
    calculateManualStats: calculateManualDatasetSummary,
    manualDatasetSummary: calculateManualDatasetSummary,
    summarizeManualLabels: calculateManualDatasetSummary,
    summarizeManualDataset: calculateManualDatasetSummary,
    manualRecordToShotRow: manualRecordToShotRow,
    toShotsCsv: toShotsCsv,
    toRalliesCsv: toRalliesCsv,
    parseCsvRows: parseCsvRows,
    parseShotsCsv: parseShotsCsv,
    normalizeImportedShots: normalizeImportedShots,
    escapeCsv: escapeCsv
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
