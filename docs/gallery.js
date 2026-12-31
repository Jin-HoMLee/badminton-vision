const ui = window.BVUI;
const { el, shotIcon } = ui;
const shots = ["Serve", "Short serve", "Flick serve", "High serve", "Clear", "Drop", "Smash", "Half Smash", "Lift", "Net Shot", "Net Kill", "Push", "Drive", "Block"];
for (const name of ["Clear", "Net Shot"]) {
  document.querySelector("#compare").append(el("div", { className: "scale" }, [shotIcon(name), shotIcon(name), name]));
}
for (const [style, title] of [[ui.shotStyle, "Compact arrows"], ["net", "Net sketch"], ["court", "Court strip"]]) {
  const section = el("section", { className: "bv-product" }, [el("h2", {}, [title])]);
  for (const name of shots) {
    const icons = [shotIcon(name, { style })];
    if (style !== "arrows") icons.push(shotIcon(name, { style, inline: true }));
    section.append(el("div", { className: "sample" }, [name, el("span", {}, icons)]));
  }
  document.querySelector("#shots").append(section);
}

function controls(root) {
  const panel = el("div", { className: "bv-product", style: { display: "grid", gap: "var(--bv-gap)" } });
  const row = (...children) => el("div", { className: "example" }, children);
  const status = el("div", { role: "status" });
  const field = ui.field("Which shot?", { onChange: reset }, shots.map(name => el("option", {}, [name])));
  const save = ui.button("Try a failed save", { variant: "primary", icon: "pencil", onClick: fail });
  const retry = ui.button("Retry", { icon: "redo", onClick: recover });
  const undo = ui.tool("undo", "Reset example", { onClick() { field.selectedIndex = 0; reset(); } });
  const help = ui.callout("info", "Practice only", "No match is open. Try choosing a shot and retrying a failed save without changing your labels.", { tooltip: true });
  const toggle = ui.disclosure("Practice help", "Practice help", "help", false, () => {
    help.hidden = !help.hidden;
    toggle.setAttribute("aria-label", help.hidden ? "Expand Practice help" : "Collapse Practice help");
    toggle.setAttribute("aria-expanded", String(!help.hidden));
    toggle.querySelector("svg").replaceWith(ui.icon(help.hidden ? "chevron-down" : "chevron-up"));
  });
  help.hidden = true;
  help.id = "help";
  function reset() {
    status.replaceChildren(ui.statusChip("stale", "Unsaved", field.value));
    retry.hidden = true;
    save.hidden = false;
  }
  function fail() {
    save.hidden = true;
    retry.hidden = false;
    const notice = ui.callout("warn", "Not saved", `Your ${field.value} is still selected. Retry to finish the example.`);
    notice.removeAttribute("role");
    status.replaceChildren(notice);
    retry.focus();
  }
  function recover() {
    reset();
    status.replaceChildren(ui.statusChip("ready", "Example saved", field.value));
    save.focus();
  }
  const choices = el("div");
  function choose(value) {
    choices.replaceChildren(ui.choiceGroup("How much to show", ["Minimal", "Balanced", "Full"], value, next => {
      choose(next);
      choices.querySelector('[aria-checked="true"]').focus();
    }));
  }
  choose("Minimal");
  reset();
  panel.append(row(toggle, undo), help, "How much to show", choices, el("label", {}, ["Which shot?", field]), status,
    row(save, retry), ui.toggle("Court projection", "Set up the court first", false, null, { disabled: true }));
  root.append(panel);
}
controls(document.querySelector("#document"));
const shadow = document.querySelector("#shadow").attachShadow({ mode: "open" });
shadow.append(el("link", { rel: "stylesheet", href: "../dist/styles.css" }), document.querySelector("style").cloneNode(true));
controls(shadow);

function reviewExample(root) {
  const videoKey = "practice";
  const confirmations = {};
  const rallies = ["Short", "Flick", ""].map((serveType, index) => {
    const start = 139 + index * 25;
    const items = ["Serve", "Lift", index === 1 ? "Clear" : "Smash"].map((label, n) => ({
      record: { eventId: `${index}-${n}`, startSec: start + n, label,
        original: { player: ["A1", "B1", index === 1 ? "A1" : "A2"][n], serveType: n ? null : serveType } }
    }));
    const group = { id: `example-${index}`, start: start * 1000, end: (start + 4) * 1000, items };
    if (index < 2) confirmations[group.id] = BVAnalysis.opening(group, videoKey).signature;
    return { number: index + 6, group, score: { id: group.id, eligible: true, stale: false,
      bounds: { startSec: start, endSec: start + 4 }, result: index ? "B" : "A" } };
  });
  const snapshot = { videoKey, confirmations, rallies, pendingHits: [{ timeMs: 190500 }] };
  const output = el("div", { "aria-live": "polite" });
  const picker = ui.field("Compare rally 6 with", { onChange: draw }, rallies.slice(1).map(rally =>
    el("option", { value: rally.group.id }, [`Rally ${rally.number}`])));
  function draw() {
    output.replaceChildren(BVOpenings.renderComparison(snapshot, [rallies[0].group.id, picker.value]));
  }
  draw();
  root.append(el("div", { className: "bv-match-tools" }, [
    el("label", {}, ["Compare rally 6 with", picker]), output,
    el("details", {}, [el("summary", {}, ["Rally check, Bookmarks, Doubles and Errors"]),
      el("div", {}, [ui.reviewState("Timing pending", "pending"), ui.reviewState("Bookmark saved", "approved"),
        ui.reviewState("Suggested cover for A2", "suggested"), ui.reviewState("Miss not saved. Try again.", "failed")])])
  ]));
}
reviewExample(document.querySelector("#review"));
