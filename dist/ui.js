/*
 * Small DOM implementations of the supplied design-system primitives.
 * The source components remain in design-system/components; these counterparts
 * keep the unpacked MV3 build dependency-free while consuming the same tokens.
 */
(function (root) {
  var iconPaths = {
    racket: [["ellipse", { cx: 15, cy: 9, rx: 6, ry: 8, transform: "rotate(40 15 9)" }], ["path", { d: "M10 15L3 22M4 19L6 21M11 6L18 13M11 12L18 5" }]],
    plus: [["path", { d: "M12 4V20M4 12H20" }]],
    activity: [["path", { d: "M22 12h-4l-3 9L9 3l-3 9H2" }]],
    "arrow-left": [["path", { d: "m12 19-7-7 7-7" }], ["path", { d: "M19 12H5" }]],
    "arrow-right": [["path", { d: "m12 5 7 7-7 7" }], ["path", { d: "M5 12h14" }]],
    "pan-left": [["path", { d: "M4 12h16" }], ["path", { d: "m9 7-5 5 5 5" }], ["path", { d: "M14 7v10" }]],
    "pan-right": [["path", { d: "M4 12h16" }], ["path", { d: "m15 7 5 5-5 5" }], ["path", { d: "M10 7v10" }]],
    "interval-start": [["rect", { x: "3", y: "8", width: "18", height: "8", rx: "1" }], ["line", { x1: "11", y1: "4", x2: "11", y2: "20" }], ["line", { x1: "4", y1: "5", x2: "4", y2: "19" }]],
    "interval-end": [["rect", { x: "3", y: "8", width: "18", height: "8", rx: "1" }], ["line", { x1: "13", y1: "4", x2: "13", y2: "20" }], ["line", { x1: "20", y1: "5", x2: "20", y2: "19" }]],
    search: [["circle", { cx: 10, cy: 10, r: 7 }], ["path", { d: "m15 15 6 6" }]],
    undo: [["path", { d: "M9 14 4 9l5-5" }], ["path", { d: "M4 9h10a6 6 0 0 1 0 12h-1" }]],
    redo: [["path", { d: "m15 14 5-5-5-5" }], ["path", { d: "M20 9H10a6 6 0 0 0 0 12h1" }]],
    "zoom-in": [["circle", { cx: "11", cy: "11", r: "7" }], ["line", { x1: "11", y1: "8", x2: "11", y2: "14" }], ["line", { x1: "8", y1: "11", x2: "14", y2: "11" }], ["line", { x1: "16.5", y1: "16.5", x2: "21", y2: "21" }]],
    "zoom-out": [["circle", { cx: "11", cy: "11", r: "7" }], ["line", { x1: "8", y1: "11", x2: "14", y2: "11" }], ["line", { x1: "16.5", y1: "16.5", x2: "21", y2: "21" }]],
    check: [["path", { d: "m5 12 4 4L19 6" }]],
    clock: [["circle", { cx: "12", cy: "12", r: "10" }], ["polyline", { points: "12 6 12 12 16 14" }]],
    "chevron-down": [["path", { d: "m6 9 6 6 6-6" }]],
    "chevron-right": [["path", { d: "m9 18 6-6-6-6" }]],
    "chevron-up": [["path", { d: "m18 15-6-6-6 6" }]],
    crosshair: [["circle", { cx: "12", cy: "12", r: "10" }], ["line", { x1: "22", y1: "12", x2: "18", y2: "12" }], ["line", { x1: "6", y1: "12", x2: "2", y2: "12" }], ["line", { x1: "12", y1: "6", x2: "12", y2: "2" }], ["line", { x1: "12", y1: "22", x2: "12", y2: "18" }]],
    download: [["path", { d: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" }], ["polyline", { points: "7 10 12 15 17 10" }], ["line", { x1: "12", y1: "15", x2: "12", y2: "3" }]],
    upload: [["path", { d: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" }], ["polyline", { points: "17 8 12 3 7 8" }], ["line", { x1: "12", y1: "3", x2: "12", y2: "15" }]],
    external: [["path", { d: "M15 3h6v6" }], ["path", { d: "M10 14 21 3" }], ["path", { d: "M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" }]],
    filter: [["polygon", { points: "22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" }]],
    grip: [["circle", { cx: "9", cy: "5", r: "1" }], ["circle", { cx: "15", cy: "5", r: "1" }], ["circle", { cx: "9", cy: "12", r: "1" }], ["circle", { cx: "15", cy: "12", r: "1" }], ["circle", { cx: "9", cy: "19", r: "1" }], ["circle", { cx: "15", cy: "19", r: "1" }]],
    help: [["circle", { cx: "12", cy: "12", r: "10" }], ["path", { d: "M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" }], ["line", { x1: "12", y1: "17", x2: "12.01", y2: "17" }]],
    info: [["circle", { cx: "12", cy: "12", r: "10" }], ["line", { x1: "12", y1: "16", x2: "12", y2: "12" }], ["line", { x1: "12", y1: "8", x2: "12.01", y2: "8" }]],
    layout: [["rect", { x: "3", y: "3", width: "7", height: "7" }], ["rect", { x: "14", y: "3", width: "7", height: "7" }], ["rect", { x: "14", y: "14", width: "7", height: "7" }], ["rect", { x: "3", y: "14", width: "7", height: "7" }]],
    list: [["line", { x1: "8", y1: "6", x2: "21", y2: "6" }], ["line", { x1: "8", y1: "12", x2: "21", y2: "12" }], ["line", { x1: "8", y1: "18", x2: "21", y2: "18" }], ["line", { x1: "3", y1: "6", x2: "3.01", y2: "6" }], ["line", { x1: "3", y1: "12", x2: "3.01", y2: "12" }], ["line", { x1: "3", y1: "18", x2: "3.01", y2: "18" }]],
    maximize: [["path", { d: "M8 3H5a2 2 0 0 0-2 2v3" }], ["path", { d: "M21 8V5a2 2 0 0 0-2-2h-3" }], ["path", { d: "M3 16v3a2 2 0 0 0 2 2h3" }], ["path", { d: "M16 21h3a2 2 0 0 0 2-2v-3" }]],
    pause: [["rect", { x: "6", y: "4", width: "4", height: "16" }], ["rect", { x: "14", y: "4", width: "4", height: "16" }]],
    pencil: [["path", { d: "M12 20h9" }], ["path", { d: "M16.5 3.5a2.12 2.12 0 0 1 3 3L8 18l-4 1 1-4Z" }]],
    play: [["polygon", { points: "6 3 20 12 6 21 6 3" }]],
    settings: [["path", { d: "M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.38a2 2 0 0 0-.73-2.73l-.15-.09a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" }], ["circle", { cx: "12", cy: "12", r: "3" }]],
    sliders: [["line", { x1: "4", y1: "21", x2: "4", y2: "14" }], ["line", { x1: "4", y1: "10", x2: "4", y2: "3" }], ["line", { x1: "12", y1: "21", x2: "12", y2: "12" }], ["line", { x1: "12", y1: "8", x2: "12", y2: "3" }], ["line", { x1: "20", y1: "21", x2: "20", y2: "16" }], ["line", { x1: "20", y1: "12", x2: "20", y2: "3" }], ["line", { x1: "2", y1: "14", x2: "6", y2: "14" }], ["line", { x1: "10", y1: "8", x2: "14", y2: "8" }], ["line", { x1: "18", y1: "16", x2: "22", y2: "16" }]],
    table: [["path", { d: "M3 3h18v18H3zM3 9h18M3 15h18M9 3v18" }]],
    volume: [["polygon", { points: "11 5 6 9 2 9 2 15 6 15 11 19 11 5" }], ["path", { d: "M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07" }]],
    x: [["line", { x1: "18", y1: "6", x2: "6", y2: "18" }], ["line", { x1: "6", y1: "6", x2: "18", y2: "18" }]],
    "triangle-alert": [["path", { d: "m21.73 18-8-14a2 2 0 0 0-3.46 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" }], ["line", { x1: "12", y1: "9", x2: "12", y2: "13" }], ["line", { x1: "12", y1: "17", x2: "12.01", y2: "17" }]]
  };

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    attrs = attrs || {};
    Object.keys(attrs).forEach(function (key) {
      var value = attrs[key];
      if (value == null) return;
      // ARIA state is string-valued. Treating true as a presence-only
      // attribute produced aria-checked="" and broke both styling and assistive
      // state; false also needs to remain explicit for switches/radios.
      if (key.slice(0, 5) === "aria-" && typeof value === "boolean") {
        node.setAttribute(key, String(value));
        return;
      }
      if (value === false) return;
      if (key === "className") node.className = value;
      else if (key === "text") node.textContent = value;
      else if (key === "style" && typeof value === "object") Object.assign(node.style, value);
      else if (key === "dataset") Object.keys(value).forEach(function (dataKey) { node.dataset[dataKey] = value[dataKey]; });
      else if (key.slice(0, 2) === "on" && typeof value === "function") node.addEventListener(key.slice(2).toLowerCase(), value);
      else if (key === "checked") node.checked = Boolean(value);
      else if (key === "disabled") node.disabled = Boolean(value);
      else if (key === "html") node.innerHTML = value;
      else node.setAttribute(key, value === true ? "" : value);
    });
    (Array.isArray(children) ? children : [children]).forEach(function (child) {
      if (child == null || child === false) return;
      node.appendChild(child.nodeType ? child : document.createTextNode(String(child)));
    });
    return node;
  }

  function svgEl(tag, attrs) {
    var node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    Object.keys(attrs || {}).forEach(function (key) { node.setAttribute(key, attrs[key]); });
    return node;
  }

  var strokes = {
    Serve: "M4 3L16 7L20 17Q21 23 15 20L5 16ZM5 4L15 15M13 18L18 13",
    Clear: "M2 14Q13 -6 22 13M17 11L22 13V8", Drop: "M2 5Q15 4 16 20L12 16M16 20L19 15",
    Smash: "M2 3L22 21H15M22 21V14M2 9L10 16", "Half Smash": "M2 5L21 18H15M21 18V12",
    Lift: "M2 21Q10 1 22 5L17 2M22 5L17 9", "Net Shot": "M3 16Q12 1 18 18L13 16M18 18L20 13",
    "Net Kill": "M4 4L15 21L9 18M15 21L17 14", Push: "M3 9L19 14L14 10M19 14L13 17",
    Drive: "M2 12H22L17 7M22 12L17 17", Block: "M3 12H13L8 7M13 12L8 17M18 4V20",
    Short: "M2 17Q10 7 15 16L11 15", Flick: "M2 18L21 6L16 5M21 6L20 11", High: "M2 21Q14 -9 22 11L18 9",
    Singles: "M8 7a4 4 0 1 0 8 0a4 4 0 1 0 -8 0M4 21q0 -8 8 -8t8 8",
    Doubles: "M3 7a3 3 0 1 0 6 0a3 3 0 1 0 -6 0M15 7a3 3 0 1 0 6 0a3 3 0 1 0 -6 0M1 20q0 -7 5 -7t5 7M13 20q0 -7 5 -7t5 7"
  };
  Object.keys(strokes).forEach(function (name) { iconPaths[name] = [["path", { d: strokes[name] }]]; });
  ["To the T", "Middle", "Across", "Outside"].forEach(function (name, i) {
    iconPaths[name] = [["path", { d: "M2 3H22V21H2ZM2 15H22M12 3V15" }], ["circle", { cx: [12, 17, 5, 21][i], cy: 12, r: 2, fill: "currentColor" }]];
  });

  function icon(name, size) {
    var svg = svgEl("svg", { xmlns: "http://www.w3.org/2000/svg", width: size || 16, height: size || 16, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "1.75", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true", "data-bso-icon": name });
    (Object.hasOwn(iconPaths, name) ? iconPaths[name] : iconPaths.info).forEach(function (item) { var child = svgEl(item[0], item[1]); svg.appendChild(child); });
    return svg;
  }

  // Illustrations, not measured flights. The compact tips shorten both arms
  // about the endpoint; scaling the SVG would also thin the shaft.
  var shotStyle = "arrows";
  var compactShots = {
    Serve: strokes.Serve,
    Clear: "M2 10Q9 3 22 2M17.2 1.28L22 2L18 4.8",
    Drop: "M2 5Q15 4 16 20L12.8 16.8M16 20L18.4 16",
    Smash: "M2 3L22 21H16.4M22 21V15.4M2 9L10 16",
    "Half Smash": "M2 5L21 18H16.2M21 18V13.2",
    Lift: "M2 21Q10 1 22 5L18 2.6M22 5L18 8.2",
    "Net Shot": "M5 15Q10 9 14 13Q16 15 16 21M12.8 17.8L16 21L19.2 17.8",
    "Net Kill": "M4 4L15 21L10.2 18.6M15 21L16.6 15.4",
    Push: "M3 9L19 14L15 10.8M19 14L14.2 16.4",
    Drive: "M2 12H22L18 8M22 12L18 16",
    Block: "M3 12H13L9 8M13 12L9 16M18 4V20"
  };
  var serveMarks = {
    Short: "M32 9Q27 7 27 10.5C27 12.5 32 11 32 14Q32 17 27 15",
    Flick: "M27.5 15.5V8.5H32M27.5 12H31",
    High: "M27 8.5V15.5M27 12H32M32 8.5V15.5"
  };
  // Contact, curve, tip and rotation in the 40 by 26 side view.
  var sketches = {
    Serve: [10, 19, "Q20 5 29 21", 29, 21, 59],
    Flick: [10, 19, "Q28 -3 37 21", 37, 21, 69],
    High: [9, 19, "C17 -4 33 -4 38 21", 38, 21, 79],
    Clear: [3, 10, "Q15 3 37 2.5", 37, 2.5, -9],
    Drop: [3, 8, "C18 6 24 11 26 21", 26, 21, 79],
    Smash: [3, 3, "L33 21", 33, 21, 31],
    "Half Smash": [3, 5, "Q23 10 34 21", 34, 21, 45],
    Lift: [14, 20, "C19 -2 31 -2 38 21", 38, 21, 73],
    "Net Shot": [14, 18, "Q20 5 26 21", 26, 21, 69],
    "Net Kill": [16, 5, "L26 21", 26, 21, 58],
    Push: [14, 12, "Q26 10 34 21", 34, 21, 54],
    Drive: [5, 12, "L37 12", 37, 12, 0],
    Block: [5, 16, "Q20 5 26 21", 26, 21, 69]
  };

  function shotIcon(name, opts) {
    opts = opts || {};
    var style = opts.style || shotStyle;
    if (String(name).startsWith("Serve (")) name = "Serve";
    var key = String(name).replace(/ serve$/, "");
    var typed = Object.hasOwn(serveMarks, key);
    if (!typed && !Object.hasOwn(compactShots, key)) return icon("help", 17);
    var court = style === "court";
    var sketch = court || style === "net";
    var height = sketch ? (opts.inline ? 19 : 24) : 17;
    var width = sketch ? (opts.inline ? 27 : 37) : typed ? 28 : 17;
    var svg = svgEl("svg", { width: width, height: height, viewBox: sketch ? "0 0 40 26" : typed ? "0 0 40 24" : "0 0 24 24",
      fill: "none", stroke: "currentColor", "stroke-width": sketch ? 1.9 : 1.75, "stroke-linecap": "round", "stroke-linejoin": "round",
      "aria-hidden": "true", "data-bso-icon": name });
    if (!sketch) {
      svg.appendChild(svgEl("path", { d: typed ? strokes.Serve : compactShots[key] }));
      if (typed) svg.appendChild(svgEl("path", { "data-serve": key[0], d: serveMarks[key], "stroke-width": 1.2 }));
      return svg;
    }
    var [x, y, curve, endX, endY, angle] = sketches[key === "Short" ? "Serve" : key];
    if (court) {
      svg.appendChild(svgEl("rect", { width: 40, height: 26, rx: 3, fill: "var(--court-fill)", stroke: "none" }));
      svg.appendChild(svgEl("path", { d: "M2 23H38M3 20v3M14 20v3M26 20v3M37 20v3", stroke: "var(--court-line)", "stroke-width": 1 }));
    }
    svg.appendChild(svgEl("path", { "data-net": "true", d: "M20 16V23M17.5 16h5M18 23h4", stroke: court ? "var(--text-primary)" : "var(--bv-secondary)", "stroke-width": 1.6 }));
    var path = svgEl("g", { stroke: court ? "var(--lime-400)" : "currentColor" });
    path.appendChild(svgEl("circle", { cx: x, cy: y, r: 1 }));
    path.appendChild(svgEl("path", { d: `M${x} ${y}${curve}` }));
    path.appendChild(svgEl("path", { transform: `translate(${endX} ${endY}) rotate(${angle})`, d: "M-2.8 -1.6L0 0L-2.8 1.6" }));
    svg.appendChild(path);
    return svg;
  }

  function shotName(label, type) {
    if (label !== "Serve" || !type) return label || "Unlabelled";
    return Object.hasOwn(serveMarks, type) ? type + " serve" : "Serve (" + type + ")";
  }

  function playerCode(player) {
    return el("strong", { "data-review-side": /^(?:Player )?([AB])[12]?$/i.exec(player)?.[1].toUpperCase() }, [player || "Unknown"]);
  }

  function reviewState(text, tone) {
    var glyph = { approved: "check", added: "plus", corrected: "pencil", pending: "clock", failed: "triangle-alert", suggested: "crosshair" }[tone];
    return el("span", { className: "bv-review-state", "data-state": tone }, [icon(glyph || "info", 16), text]);
  }

  function field(label, attrs, options) {
    return el(options ? "select" : "input", Object.assign({}, attrs, {
      className: "bv-field " + (attrs.className || ""), "aria-label": label
    }), options);
  }

  function dismissibleHelp(trigger, container) {
    function reset() { container.setAttribute("data-dismissed", "false"); }
    trigger.addEventListener("focus", reset);
    trigger.addEventListener("mouseenter", reset);
    trigger.addEventListener("click", reset);
    trigger.addEventListener("keydown", function (event) {
      if (event.key !== "Escape" || container.getAttribute("data-dismissed") === "true") return;
      event.preventDefault();
      event.stopPropagation();
      container.setAttribute("data-dismissed", "true");
    });
  }

  function tool(name, label, opts) {
    var control = iconButton(name, label, Object.assign({ iconSize: 17 }, opts));
    control.className += " bv-tool";
    dismissibleHelp(control, control);
    control.appendChild(el("span", { className: "bv-tool-name", "aria-hidden": "true" }, [label]));
    return control;
  }

  function disclosure(label, summary, id, expanded, onClick) {
    return el("button", { className: "bv-link-button", type: "button", "aria-expanded": expanded, "aria-controls": id,
      "aria-label": (expanded ? "Collapse " : "Expand ") + label, onClick: onClick },
    [summary, icon(expanded ? "chevron-up" : "chevron-down", 16)]);
  }

  function choiceGroup(label, options, value, onChange) {
    var group = segmented(options, value, onChange, true);
    group.setAttribute("aria-label", label);
    var buttons = Array.from(group.children);
    buttons.forEach(function (control) {
      control.setAttribute("aria-label", control.textContent);
      control.setAttribute("tabindex", control.getAttribute("aria-checked") === "true" ? "0" : "-1");
      control.addEventListener("keydown", function (event) {
        var step = ["ArrowRight", "ArrowDown"].includes(event.key) ? 1 : ["ArrowLeft", "ArrowUp"].includes(event.key) ? -1 : 0;
        if (!step) return;
        event.preventDefault();
        var enabled = buttons.filter(function (item) { return !item.disabled; });
        var next = enabled[(enabled.indexOf(control) + step + enabled.length) % enabled.length];
        next.focus();
        next.click();
      });
    });
    return group;
  }

  function button(label, opts) {
    opts = opts || {};
    var children = [];
    if (opts.shot) children.push(shotIcon(opts.shot));
    else if (opts.icon) children.push(icon(opts.icon, opts.iconSize || 16));
    if (label != null && label !== "") children.push(el("span", { className: "bv-button-label" }, [label]));
    if (opts.iconRight) children.push(icon(opts.iconRight, opts.iconSize || 13));
    var attrs = { className: "bv-button " + (opts.variant || "secondary") + (opts.size ? " " + opts.size : "") + (opts.full ? " full" : "") + (opts.compact ? " compact" : ""), type: "button", disabled: opts.disabled, title: opts.title, "aria-label": opts.ariaLabel, "aria-pressed": opts.pressed, onClick: opts.onClick, style: opts.style };
    return el("button", attrs, children);
  }

  function iconButton(name, label, opts) {
    opts = opts || {};
    return el("button", { className: "bv-icon-button " + (opts.size || "") + (opts.variant || "") + (opts.active ? " active" : ""), type: "button", "aria-label": label, title: label, disabled: opts.disabled, onClick: opts.onClick }, [icon(name, opts.iconSize || 14)]);
  }

  var badgeTone = { neutral: "neutral", accent: "accent", in: "in", out: "out", warn: "warn", info: "info", unknown: "unknown", correction: "correction" };
  function badge(text, tone, uppercase) { return el("span", { className: "bv-badge " + (badgeTone[tone] || "neutral"), style: uppercase === false ? { textTransform: "none", letterSpacing: "0" } : null }, [text]); }
  function kbd(text, accent) { return el("kbd", { className: "bv-kbd" + (accent ? " accent" : "") }, [text]); }

  function confidence(value, opts) {
    opts = opts || {};
    var band = value == null ? "unknown" : value >= .75 ? "high" : value >= .45 ? "medium" : "low";
    var count = value == null ? 0 : Math.max(1, Math.round(value * 4));
    var segments = el("span", { className: "bv-confidence-segments " + band });
    for (var i = 0; i < 4; i += 1) segments.appendChild(el("i", { className: i < count ? "filled" : "" }));
    var label = opts.label ? el("span", { className: "bv-label" }, [opts.label]) : null;
    var word = band === "high" ? "sure" : band === "medium" ? "fairly sure" : band === "low" ? "not sure" : "unknown";
    var valueText = value == null ? "unknown" : (opts.showWord ? word + " " : "") + Math.round(value * 100) + "%";
    return el("span", { className: "bv-confidence " + band, title: value == null ? "confidence unknown" : "confidence " + Math.round(value * 100) + "%" }, [label, segments, (opts.showValue !== false || opts.showWord) ? el("span", { className: "bv-confidence-value" }, [valueText]) : null]);
  }

  function statusChip(state, label, detail, onClick) {
    var className = "bv-status-chip " + (state || "off");
    var node = el("div", { className: className, role: onClick ? "button" : null, tabindex: onClick ? "0" : null, onClick: onClick }, [el("span", { className: "bv-status-dot" }), el("span", { className: "bv-status-label" }, [label || (state === "live" ? "Live" : state === "ready" ? "Ready" : "Off")]), detail ? el("span", { className: "bv-status-detail" }, [detail]) : null]);
    if (onClick) node.addEventListener("keydown", function (event) { if (event.key === "Enter" || event.key === " ") onClick(event); });
    return node;
  }

  function panel(title, opts, children) {
    opts = opts || {};
    var movable = Boolean(opts.layoutId);
    var collapsed = Boolean(opts.collapsed);
    var section = el("section", {
      className: "bv-panel" + (opts.solid ? " solid" : "") + (opts.className ? " " + opts.className : "") + (movable ? " bv-panel-layout" : "") + (collapsed ? " bv-panel-collapsed" : ""),
      style: opts.style,
      "aria-label": title,
      "data-bso-panel": opts.layoutId,
      "data-bso-panel-layout": movable ? "true" : null,
      "data-bso-panel-resizable": movable && opts.resizable !== false ? "true" : "false",
      "data-bso-panel-collapsed": String(collapsed)
    });
    if (title || opts.actions) {
      var movementHelp = movable ? "Move the " + title.toLowerCase() + " panel. Drag this header or use arrow keys; Home resets the panel." : null;
      // Every movable overlay panel gets a header collapse/expand affordance.
      // A collapsed panel keeps only its header bar so it stops covering the
      // video while staying one click away from full content.
      var actions = (opts.actions || []).slice();
      if (movable && opts.collapsible !== false) {
        var collapseToggle = iconButton(collapsed ? "chevron-down" : "chevron-up", (collapsed ? "Expand " : "Collapse ") + title.toLowerCase() + " panel", {
          size: "sm",
          onClick: function (event) {
            if (event && event.stopPropagation) event.stopPropagation();
            if (opts.onToggleCollapse) opts.onToggleCollapse(!collapsed);
          }
        });
        collapseToggle.setAttribute("aria-expanded", String(!collapsed));
        collapseToggle.setAttribute("data-bso-panel-collapse", "true");
        actions.unshift(collapseToggle);
      }
      // Header dragging listens on the parent header. Explicitly fence every
      // action control at pointerdown so SVG/icon hit targets cannot be
      // retargeted into a panel move or leak to the page underneath. The
      // control's own click handler still runs normally.
      actions.forEach(function (action) {
        if (action && typeof action.addEventListener === "function") {
          action.addEventListener("pointerdown", function (event) {
            if (event && event.stopPropagation) event.stopPropagation();
          });
        }
      });
      var heading = el("header", {
        className: "bv-panel-header",
        tabindex: movable ? "0" : null,
        role: movable ? "group" : null,
        "aria-label": movable ? title + " panel header; drag to move, or use arrow keys" : null,
        "aria-keyshortcuts": movable ? "ArrowLeft ArrowRight ArrowUp ArrowDown Home" : null,
        "aria-grabbed": movable ? "false" : null,
        title: movementHelp,
        "data-bso-panel-drag-handle": movable ? "true" : null
      }, [opts.icon ? icon(opts.icon, 13) : null, title ? el("h2", {}, [title]) : null, opts.mediaTime ? el("span", { className: "bv-panel-time" + (opts.stale ? " stale" : "") }, [opts.mediaTime + (opts.stale ? " · stale" : "")]) : null, el("span", { className: "bv-panel-actions" }, actions)]);
      section.appendChild(heading);
    }
    if (!collapsed) section.appendChild(el("div", { className: "bv-panel-body", style: opts.bodyStyle }, children || []));
    if (!collapsed && opts.footer) section.appendChild(el("footer", { className: "bv-panel-footer" }, opts.footer));
    if (movable && opts.resizable !== false && !collapsed) section.appendChild(el("button", {
      className: "bv-panel-resize-handle",
      type: "button",
      "aria-label": "Resize " + title.toLowerCase() + " panel",
      "aria-keyshortcuts": "ArrowLeft ArrowRight ArrowUp ArrowDown Home",
      title: "Drag to resize. Use arrow keys for precise sizing; Home resets the size.",
      "data-bso-panel-resize-handle": "true"
    }, [icon("grip", 12)]));
    return section;
  }

  // Compact callouts (opts.tooltip) keep the standing copy to the body's first
  // sentence and open the full body in a tooltip on hover or keyboard focus,
  // so info boxes stop carrying long persistent text. Nothing is lost: the
  // summary line is keyboard-focusable and its aria-describedby points at the
  // role="tooltip" sibling that always carries the whole body. Single-sentence
  // bodies have nothing to collapse and keep the plain rendering.
  var calloutTooltipSeq = 0;
  function calloutFirstSentence(text) {
    var match = /^([\s\S]*?\.)\s+[\s\S]+$/.exec(String(text == null ? "" : text));
    return match ? match[1] : null;
  }
  function callout(tone, title, body, opts) {
    opts = opts || {};
    var iconName = tone === "warn" ? "triangle-alert" : tone === "info" ? "info" : "help";
    var fullText = String(body == null ? "" : body);
    var summary = opts.tooltip ? calloutFirstSentence(fullText) : null;
    var compact = summary !== null && summary.length < fullText.length;
    var copyChildren = [title ? el("strong", {}, [title]) : null];
    if (compact) {
      var tooltipId = "bv-callout-tooltip-" + (++calloutTooltipSeq);
      var summaryTrigger = el("span", { className: "bv-callout-body", tabindex: "0", "aria-describedby": tooltipId }, [summary]);
      copyChildren.push(summaryTrigger);
      copyChildren.push(el("span", { className: "bv-callout-tooltip", id: tooltipId, role: "tooltip" }, [fullText]));
    } else {
      copyChildren.push(el("span", { className: "bv-callout-body" }, [body]));
    }
    var content = [el("span", { className: "bv-callout-icon" }, [icon(iconName, 14)]), el("span", { className: "bv-callout-copy" }, copyChildren)];
    if (compact) dismissibleHelp(summaryTrigger, content[1]);
    if (opts.onDismiss) content.push(iconButton("x", "Dismiss", { size: "sm", onClick: opts.onDismiss }));
    var attrs = { className: "bv-callout " + (tone || "guide"), role: tone === "warn" ? "status" : null };
    if (compact) attrs["data-bso-callout-compact"] = "true";
    return el("div", attrs, content);
  }

  function stepDots(current, labels) {
    var node = el("div", { className: "bv-step-dots", "aria-label": "Court seed step " + Math.min(current + 1, 4) + " of 4" });
    for (var i = 0; i < 4; i += 1) node.appendChild(el("span", { className: "bv-step-dot " + (i < current ? "done" : i === current ? "active" : ""), title: labels && labels[i] }, [i + 1]));
    return node;
  }

  function segmented(options, value, onChange, full, valueAttribute) {
    var node = el("div", { className: "bv-segmented" + (full ? " full" : ""), role: "radiogroup" });
    options.forEach(function (option) {
      option = typeof option === "string" ? { value: option, label: option } : option;
      var attrs = { type: "button", role: "radio", "aria-checked": option.value === value, disabled: option.disabled, onClick: function () { if (onChange && !option.disabled) onChange(option.value); } };
      if (valueAttribute) attrs[valueAttribute] = option.value;
      node.appendChild(el("button", attrs, [option.icon ? icon(option.icon) : null, option.label]));
    });
    return node;
  }

  function toggle(label, description, checked, onChange, opts) {
    opts = opts || {};
    var sw = el("button", { className: "bv-toggle-switch", id: opts.id, type: "button", role: "switch", "aria-checked": Boolean(checked), disabled: opts.disabled, "aria-label": "Toggle " + label, onClick: function () { if (onChange && !opts.disabled) onChange(!checked); } }, [el("i")]);
    // A label wrapping a button can synthesize a second activation in Chrome;
    // that made one click look inert because the two toggles cancelled out.
    // The switch is the sole interactive control, so keep the copy in a
    // neutral container rather than using label activation semantics.
    return el("div", { className: "bv-toggle" + (opts.disabled ? " disabled" : "") }, [el("span", { className: "bv-toggle-copy" }, [el("strong", {}, [label]), description ? el("span", {}, [description]) : null]), sw]);
  }

  function chip(text, selected, onClick, count) { return el("button", { className: "bv-chip", type: "button", "aria-pressed": Boolean(selected), onClick: onClick }, [text, count == null ? null : el("span", { className: "bv-mono", style: { fontSize: "var(--fs-11)" } }, [count])]); }

  function stat(label, value, unit, note, accent) { return el("div", { className: "bv-stat" }, [el("span", { className: "bv-stat-label" }, [label]), el("span", { className: "bv-stat-value" + (accent ? " accent" : "") }, [value, unit ? el("small", { className: "bv-stat-unit" }, [unit]) : null]), note ? el("span", { className: "bv-stat-note" }, [note]) : null]); }

  function mixBar(segments) {
    var total = segments.reduce(function (sum, item) { return sum + item.value; }, 0) || 1;
    var bar = el("div", { className: "bv-mix-bar", role: "img", "aria-label": segments.map(function (item) { return item.label + " " + item.value; }).join(", ") });
    segments.forEach(function (item) { bar.appendChild(el("i", { style: { flex: String(item.value) + " 1 0", background: item.color || "var(--signal-unknown)" }, title: item.label + ": " + Math.round(item.value / total * 100) + "%" })); });
    var legend = el("div", { className: "bv-mix-legend" });
    segments.forEach(function (item) { legend.appendChild(el("span", { className: "bv-mix-item" }, [el("i", { className: "bv-mix-dot", style: { background: item.color || "var(--signal-unknown)" } }), item.label, el("b", {}, [Math.round(item.value / total * 100) + "%"])])); });
    return el("div", { className: "bv-mix" }, [bar, legend]);
  }

  function strokeFeedItem(stroke, onClick) {
    var unknown = stroke.status === "unclassified";
    var sourceTone = stroke.status === "corrected" ? "info" : stroke.status === "unclassified" ? "unknown" : "in";
    var player = root.BVAnalysis && root.BVAnalysis.hitter(stroke);
    var manual = ["manual", "manual-edit", "manual-correction"].includes(stroke.source);
    var sourceLabel = stroke.fixtureRow ? "fixture" : manual ? "manual" : stroke.source === "auto" ? "suggestion" : stroke.status;
    if (stroke.fixtureRow) sourceTone = "neutral";
    var row = el("div", { className: "bv-feed-row" + (stroke.selected ? " selected" : "") + (manual && !stroke.fixtureRow ? " manual" : ""), role: onClick ? "button" : null, tabindex: onClick ? "0" : null, "data-bso-event-id": stroke.eventId, "data-bso-label-source": stroke.fixtureRow ? "fixture" : stroke.source || "unknown", onClick: onClick }, [el("span", { className: "bv-feed-seq" }, [stroke.sequence]), el("span", { className: "bv-feed-player " + (!player ? "unknown" : player[0] === "B" ? "b" : "") }), el("span", { className: "bv-feed-copy" }, [el("span", { className: "bv-feed-shot" + (unknown ? " unknown" : "") }, [manual ? icon(stroke.shot) : null, unknown ? "unclassified" : stroke.shot]), el("span", { className: "bv-feed-time" }, [stroke.time || "—"]) ]), el("span", { className: "bv-feed-meta" }, [stroke.confidence !== undefined && stroke.confidence !== null ? confidence(stroke.confidence, { showValue: false }) : null, badge(sourceLabel, sourceTone)] )]);
    if (manual) {
      var copy = row.querySelector(".bv-feed-copy");
      var details = stroke.shot === "Serve" && [stroke.serveType, stroke.servePlacement].filter(Boolean).join(" · ");
      if (details) copy.appendChild(el("small", { className: "bv-serve-details" }, [details]));
      copy.appendChild(el("small", {}, [player || (root.BVAnalysis && root.BVAnalysis.exportPlayer(stroke)) || "Unknown"]));
    }
    if (onClick) row.addEventListener("keydown", function (event) { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onClick(event); } });
    return row;
  }

  function suggestionRow(suggestion, onAccept, onCorrect) {
    return el("div", { className: "bv-suggestion" }, [el("span", { className: "bv-suggestion-copy" }, [el("span", { className: "bv-suggestion-line" }, [el("span", { className: "bv-suggestion-label" }, ["looks like"]), el("span", { className: "bv-suggestion-shot" }, [suggestion.shot]), el("span", { className: "bv-suggestion-time" }, [suggestion.time])]), confidence(suggestion.confidence, { showWord: true })]), button("Looks right", { variant: "primary", size: "sm", iconRight: null, onClick: onAccept }), button("Change it", { variant: "ghost", size: "sm", onClick: onCorrect })]);
  }

  function dimensionAxis(label, options, value, onChange) {
    return el("div", { className: "bv-axis", "data-bso-axis": label }, [el("span", { className: "bv-axis-label" }, [label]), el("span", { className: "bv-axis-options" }, options.map(function (option) { return el("button", { className: "bv-axis-option" + (option === value ? " selected" : ""), type: "button", "aria-pressed": option === value, "data-bso-axis-option": option, onClick: function () { onChange(option); } }, [option]); }))]);
  }

  function shotPicker(value, suggested, onChange) {
    var shots = ["Serve", "Clear", "Drop", "Smash", "Half Smash", "Lift", "Net Shot", "Net Kill", "Push", "Drive", "Block"];
    return el("div", { className: "bv-shot-picker" }, shots.map(function (shot, i) { var selected = value === shot; return el("button", { className: "bv-shot" + (selected ? " selected" : suggested === shot ? " suggested" : ""), type: "button", "aria-pressed": selected, "data-bso-shot": shot, onClick: function () { onChange(shot); } }, [icon(shot), shot, i < 9 ? kbd(i + 1, selected) : null]); }));
  }

  function courtDiagram(opts) {
    opts = opts || {};
    var margin = .55, width = 6.1 + margin * 2, height = 13.4 + margin * 2, svg = svgEl("svg", { viewBox: "0 0 " + width + " " + height, width: opts.renderWidth || 200, height: (opts.renderWidth || 200) * height / width, class: "bv-court", role: "img", "aria-label": opts.ariaLabel || "Canonical badminton court" });
    var X = function (x) { return x + margin; }, Y = function (y) { return y + margin; };
    svg.appendChild(svgEl("rect", { x: 0, y: 0, width: width, height: height, fill: "var(--court-fill-alt)" }));
    svg.appendChild(svgEl("rect", { x: X(0), y: Y(0), width: 6.1, height: 13.4, fill: "var(--court-fill)" }));
    function line(x1, y1, x2, y2, opacity) { svg.appendChild(svgEl("line", { x1: X(x1), y1: Y(y1), x2: X(x2), y2: Y(y2), stroke: "var(--court-line)", "stroke-width": .04, "stroke-linecap": "square", opacity: opacity == null ? 1 : opacity })); }
    line(0, 0, 6.1, 0); line(0, 13.4, 6.1, 13.4); line(0, 0, 0, 13.4); line(6.1, 0, 6.1, 13.4); line(.46, 0, .46, 13.4, .75); line(5.64, 0, 5.64, 13.4, .75); line(0, 4.72, 6.1, 4.72, .75); line(0, 8.68, 6.1, 8.68, .75); line(0, .76, 6.1, .76, .55); line(0, 12.64, 6.1, 12.64, .55); line(3.05, 0, 3.05, 4.72, .75); line(3.05, 8.68, 3.05, 13.4, .75);
    svg.appendChild(svgEl("line", { x1: X(-.28), y1: Y(6.7), x2: X(6.38), y2: Y(6.7), stroke: "var(--court-net)", "stroke-width": .07 }));
    if (opts.trajectory && opts.trajectory.length > 1) svg.appendChild(svgEl("polyline", { points: opts.trajectory.map(function (p) { return X(p.x) + "," + Y(p.y); }).join(" "), fill: "none", stroke: "var(--lime-500)", "stroke-width": .06, "stroke-linecap": "round", "stroke-dasharray": ".22 .16" }));
    if (opts.landing) { var landingColor = opts.call === "IN" ? "var(--signal-in)" : opts.call === "OUT" ? "var(--signal-out)" : "var(--signal-unknown)"; svg.appendChild(svgEl("circle", { cx: X(opts.landing.x), cy: Y(opts.landing.y), r: .34, fill: "none", stroke: landingColor, "stroke-width": .05, opacity: .55 })); svg.appendChild(svgEl("circle", { cx: X(opts.landing.x), cy: Y(opts.landing.y), r: .14, fill: landingColor })); }
    (opts.landings || []).forEach(function (p) { var color = opts.colorBy === "player" ? p.side === "b" ? "var(--player-b)" : "var(--player-a)" : p.call === "IN" ? "var(--signal-in)" : p.call === "OUT" ? "var(--signal-out)" : "var(--signal-unknown)"; svg.appendChild(svgEl("circle", { cx: X(p.x), cy: Y(p.y), r: .13, fill: p.call === "UNKNOWN" ? "transparent" : color, stroke: p.call === "UNKNOWN" ? color : "none", "stroke-width": .045, "stroke-dasharray": p.call === "UNKNOWN" ? ".09 .07" : "none", "fill-opacity": .72 })); });
    (opts.players || []).forEach(function (p) { var color = p.side === "b" ? "var(--player-b)" : "var(--player-a)"; svg.appendChild(svgEl("circle", { cx: X(p.x), cy: Y(p.y), r: .36, fill: color, opacity: .22 })); svg.appendChild(svgEl("circle", { cx: X(p.x), cy: Y(p.y), r: .19, fill: color })); });
    if (opts.labels) { var text = svgEl("text", { x: X(3.05), y: Y(-.16), "text-anchor": "middle", fill: "var(--text-faint)", "font-size": ".34", "font-family": "var(--font-mono)" }); text.textContent = "6.10 m"; svg.appendChild(text); }
    return svg;
  }

  function legend(items) { return el("div", { className: "bv-legend" }, items.map(function (item) { return el("span", { className: "bv-legend-item" }, [el("i", { className: "bv-legend-dot" + (item.dashed ? " dashed" : ""), style: item.dashed ? null : { background: item.color } }), item.label, item.value == null ? null : el("b", {}, [item.value])]); })); }

  function rallyRow(rally, rank, onReview) {
    return el("div", { className: "bv-rally-row" }, [el("span", { className: "bv-rally-rank" }, [rank]), el("span", { className: "bv-rally-index-wrap" }, [el("span", { className: "bv-rally-index" }, [rally.index == null ? "—" : rally.index]), rally.partial ? el("span", { className: "bv-mono", style: { color: "var(--signal-warn)", fontSize: "var(--fs-10)" } }, ["*"]) : null]), el("span", { className: "bv-rally-copy" }, [el("strong", {}, ["Rally " + rally.rallyId]), el("span", { className: "bv-rally-meta" }, [rally.shots + " shots · " + rally.duration])]), badge(rally.outcome, rally.outcome === "winner" ? "in" : rally.outcome === "forced error" ? "warn" : rally.outcome === "unforced error" ? "out" : "unknown"), el("button", { className: "bv-review", type: "button", onClick: function () { onReview(rally); } }, [rally.timestamp])]);
  }

  function emptyState(title, body, action, iconName) { return el("div", { className: "bv-empty" }, [el("span", { className: "bv-empty-icon" }, [icon(iconName || "info", 20)]), el("strong", {}, [title]), el("p", {}, [body]), action]); }

  function infoTip(term, body) {
    var wrapper = el("span", { style: { position: "relative", display: "inline-flex" } });
    var trigger = iconButton("help", term ? "What is " + term + "?" : "More information", { size: "sm", iconSize: 16 });
    var tooltip = el("span", { role: "tooltip", style: { display: "none", position: "absolute", zIndex: 40, width: "min(244px, 80vw)", left: "50%", bottom: "100%", padding: "9px 11px", borderRadius: "var(--radius-md)", background: "var(--ink-800)", border: "1px solid var(--border-subtle)", boxShadow: "var(--shadow-raised)", textAlign: "left" } }, [term ? el("strong", { className: "bv-label", style: { color: "var(--lime-500)" } }, [term]) : null, el("span", { style: { display: "block", marginTop: "4px", font: "var(--type-ui-sm)", fontSize: "var(--fs-12)", color: "var(--text-body)" } }, [body])]);
    function setOpen(open) {
      tooltip.style.display = open ? "block" : "none";
      if (!open) return;
      var center = wrapper.getBoundingClientRect().left + wrapper.offsetWidth / 2;
      var width = tooltip.offsetWidth;
      tooltip.style.left = Math.max(8, Math.min(center - width / 2, window.innerWidth - width - 8)) - wrapper.getBoundingClientRect().left + "px";
    }
    tooltip.id = "bv-help-" + (++calloutTooltipSeq);
    trigger.setAttribute("aria-describedby", tooltip.id);
    trigger.addEventListener("mouseenter", function () { setOpen(true); });
    wrapper.addEventListener("mouseleave", function () { if (document.activeElement !== trigger) setOpen(false); });
    trigger.addEventListener("focus", function () { setOpen(true); });
    trigger.addEventListener("blur", function () { setOpen(false); });
    trigger.addEventListener("click", function () { setOpen(true); });
    trigger.addEventListener("keydown", function (event) {
      if (event.key !== "Escape" || tooltip.style.display === "none") return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    });
    wrapper.appendChild(trigger);
    wrapper.appendChild(tooltip);
    return wrapper;
  }

  function scoreBoard(rows, time, choose, scope, block) {
    var summary = time === null;
    var games = new Map();
    rows.forEach(function (row) { if (row.game && !games.has(row.game)) games.set(row.game, row); });
    var board = el("div", { className: "bv-score-board", role: "group", "aria-label": summary ? "Filter by game" : "Score at playhead" }, [
      el("div", { className: "bv-score-sides" }, ["Last marked", el("b", { className: "bv-side-a" }, ["Side A"]), el("b", { className: "bv-side-b" }, ["Side B"])])
    ]);
    function update(clock) {
      games.forEach(function (first, game) {
        var score = root.BVRallyLabeler.scoreAt(rows, game, clock);
        var column = columns.get(game);
        var label = (summary ? "Filter by Game " : "Go to first serve in Game ") + game + (score ? ", Side A " + score[0] + ", Side B " + score[1] : ", score unknown");
        if (column.button.getAttribute("aria-label") === label) return;
        column.button.setAttribute("aria-label", label);
        column.a.textContent = score ? String(score[0]) : "–";
        column.b.textContent = score ? String(score[1]) : "–";
      });
    }
    var columns = new Map();
    games.forEach(function (first, game) {
      var a = el("b"), b = el("b");
      var control = el("button", { type: "button", disabled: Boolean(block), "data-score-game": String(game), "aria-pressed": summary ? scope === game : null,
        onClick: function () { choose(first); } }, ["Game " + game, a, b]);
      columns.set(game, { button: control, a: a, b: b });
      board.appendChild(control);
    });
    if (!games.size) board.appendChild(el("div", {}, ["Score", el("b", {}, ["–"]), el("b", {}, ["–"])]));
    update(summary ? Infinity : time);
    board.updateScore = update;
    return board;
  }

  root.BVUI = { reviewState, playerCode, shotName, shotIcon, shotStyle, field, tool, disclosure, choiceGroup, scoreBoard: scoreBoard, el: el, icon: icon, button: button, iconButton: iconButton, badge: badge, kbd: kbd, confidence: confidence, statusChip: statusChip, panel: panel, callout: callout, stepDots: stepDots, segmented: segmented, toggle: toggle, chip: chip, stat: stat, mixBar: mixBar, strokeFeedItem: strokeFeedItem, suggestionRow: suggestionRow, dimensionAxis: dimensionAxis, shotPicker: shotPicker, courtDiagram: courtDiagram, legend: legend, rallyRow: rallyRow, emptyState: emptyState, infoTip: infoTip };
})(typeof globalThis !== "undefined" ? globalThis : window);
