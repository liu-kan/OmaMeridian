.pragma library

function clockSettings(value) {
  var clock = value && typeof value === "object" ? value : {};
  var primary = typeof clock.primaryCalendar === "string" && clock.primaryCalendar ? clock.primaryCalendar : "gregory";
  var secondary = typeof clock.secondaryCalendar === "string" && clock.secondaryCalendar !== primary ? clock.secondaryCalendar : "";
  return {
    timeZone: typeof clock.timeZone === "string" && clock.timeZone.trim()
      ? clock.timeZone.trim() : "local",
    label: typeof clock.label === "string" ? clock.label.trim().slice(0, 24) : "",
    showDate: clock.showDate === true,
    primaryCalendar: primary,
    secondaryCalendar: secondary,
    showSecondaryOnBar: secondary !== "" && clock.showSecondaryOnBar === true,
    hiddenSources: Array.isArray(clock.hiddenSources) ? clock.hiddenSources.filter(function(x) { return typeof x === "string"; }) : [],
    zoneDisplay: ["abbreviation", "offset"].includes(clock.zoneDisplay)
      ? clock.zoneDisplay : "hidden",
    hourCycle: clock.hourCycle === "12" ? "12" : "24"
  };
}

function parseZones(tzdata) {
  var zones = new Set();
  for (var line of tzdata.split("\n")) {
    var fields = line.split(/\s+/);
    if (fields[0] === "Z" || fields[0] === "Zone") zones.add(fields[1]);
    if (fields[0] === "L" || fields[0] === "Link") zones.add(fields[2]);
  }
  return Array.from(zones).filter(Boolean).sort();
}

function dateCommand(zone) {
  var command = ["/usr/bin/env", "-u", "TZ", "-u", "TZDIR", "LC_ALL=C"];
  if (zone !== "local") command.push("TZ=:" + zone);
  return command.concat(["/usr/bin/date", "+%Y-%m-%d|%H|%M|%Z|%:z"]);
}

function parseDate(output) {
  var match = /^(\d{4})-(\d{2})-(\d{2})\|(\d{2})\|(\d{2})\|([^|]*)\|([+-]\d{2}:\d{2})$/.exec(output.trim());
  if (!match) return null;
  return {
    date: match[1] + "-" + match[2] + "-" + match[3],
    hours: match[4],
    minutes: match[5],
    abbreviation: match[6],
    offset: "UTC" + match[7]
  };
}

function displayText(parts, clock, locale, vertical) {
  var hour = Number(parts.hours);
  var time = parts.hours + ":" + parts.minutes;
  if (clock.hourCycle === "12") {
    var period = hour < 12 ? locale.amText : locale.pmText;
    time = String(hour % 12 || 12) + ":" + parts.minutes + " " + period;
  }
  if (vertical) {
    var lines = time.split(":");
    if (clock.hourCycle === "12") lines = [lines[0]].concat(lines[1].split(" "));
    return lines.join("\n");
  }
  var pieces = [clock.label, time];
  if (clock.zoneDisplay === "abbreviation") pieces.push(parts.abbreviation || parts.offset);
  if (clock.zoneDisplay === "offset") pieces.push(parts.offset);
  if (clock.showDate) pieces.push("· " + parts.date);
  return pieces.filter(Boolean).join(" ");
}

function findSlot(layout, pluginId, instance, clock) {
  var found = null;
  for (var section of Object.keys(layout || {})) {
    var entries = layout[section];
    if (!Array.isArray(entries)) continue;
    for (var index = 0; index < entries.length; index++) {
      var entry = entries[index];
      if (!entry || typeof entry !== "object" || entry.id !== pluginId) continue;
      if (String(entry.instance || "") !== instance) continue;
      if (JSON.stringify(clockSettings(entry.clock)) !== JSON.stringify(clock)) {
        if (instance) return null;
        continue;
      }
      if (found) return null;
      found = { section: section, index: index };
    }
  }
  return found;
}
