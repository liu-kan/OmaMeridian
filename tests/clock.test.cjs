const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");

const source = readFileSync(join(__dirname, "..", "Clock.js"), "utf8");
const model = runInNewContext(source.replace(/^\.pragma library\n/, "") +
  "\n({ clockSettings, parseZones, dateCommand, parseDate, displayText, findSlot })");
const locale = { amText: "AM", pmText: "PM" };

function at(zone, timestamp) {
  const [command, ...args] = Array.from(model.dateCommand(zone));
  return model.parseDate(execFileSync(command, [...args, "-d", timestamp], { encoding: "utf8" }));
}

test("uses the target time zone's calendar date", () => {
  const instant = "2026-12-10 17:05:00 UTC";
  const shanghai = at("Asia/Shanghai", instant);
  const california = at("America/Los_Angeles", instant);
  assert.equal(shanghai.date, "2026-12-11");
  assert.equal(california.date, "2026-12-10");
  assert.equal(model.displayText(shanghai, model.clockSettings({
    label: "上海", showDate: true
  }), locale, false), "上海 01:05 · 2026-12-11");
  assert.equal(model.displayText(california, model.clockSettings({
    zoneDisplay: "abbreviation", hourCycle: "12"
  }), locale, false), "9:05 AM PST");
});

test("updates the abbreviation and UTC offset at a DST transition", () => {
  const zone = "America/Los_Angeles";
  const before = at(zone, "2026-03-08 09:59:00 UTC");
  const after = at(zone, "2026-03-08 10:00:00 UTC");
  assert.equal(before.abbreviation + " " + before.offset, "PST UTC-08:00");
  assert.equal(after.abbreviation + " " + after.offset, "PDT UTC-07:00");
  assert.equal(at("Asia/Kathmandu", "2026-12-10 17:05:00 UTC").offset, "UTC+05:45");
});

test("parses time zone names and aliases from tzdata", () => {
  const zones = model.parseZones(readFileSync("/usr/share/zoneinfo/tzdata.zi", "utf8"));
  for (const zone of ["UTC", "Asia/Shanghai", "America/Los_Angeles", "US/Pacific"]) {
    assert.ok(zones.includes(zone), zone);
  }
});

test("resolves only the requested instance, including after a reorder", () => {
  const id = "liuk.timezone-clock";
  const clock = model.clockSettings();
  const first = { id, instance: "first", clock };
  const second = { id, instance: "second", clock };
  const layout = { centerEnd: [first, second] };
  assert.equal(model.findSlot(layout, id, "second", clock).index, 1);
  layout.centerEnd.reverse();
  assert.equal(model.findSlot(layout, id, "second", clock).index, 0);
  layout.left = [second];
  assert.equal(model.findSlot(layout, id, "second", clock), null);
  const changed = model.clockSettings({ showDate: true });
  assert.equal(model.findSlot({ right: [{ id, instance: "second", clock: changed }] },
    id, "second", clock), null);
});

test("accepts a single unnamed clock and refuses indistinguishable entries", () => {
  const id = "liuk.timezone-clock";
  const clock = model.clockSettings();
  assert.equal(model.findSlot({ centerEnd: [{ id }] }, id, "", clock).index, 0);
  assert.equal(model.findSlot({ centerEnd: [{ id }, { id }] }, id, "", clock), null);
});

test("renders markup-shaped names through the native plain-text label", () => {
  const clock = model.clockSettings({ label: "<img src=x>" });
  const parts = model.parseDate("2026-12-10|09|05|PST|-08:00");
  assert.equal(model.displayText(parts, clock, locale, false), "<img src=x> 09:05");
  const widget = readFileSync(join(__dirname, "..", "BarWidget.qml"), "utf8");
  assert.match(widget, /tooltipText:.*translations\.t\("unavailable"\).*translations\.t\("tooltip"\)/);
  assert.match(widget, /textFormat: Text\.PlainText/);
});

test("keeps legacy clock settings addressable and defaults an existing date to Gregorian", () => {
  const id = "liuk.timezone-clock";
  const legacy = { timeZone: "Asia/Shanghai", label: "上海", showDate: true };
  const clock = model.clockSettings(legacy);
  assert.equal(clock.primaryCalendar, "gregory");
  assert.equal(clock.secondaryCalendar, "");
  assert.equal(model.findSlot({ center: [{ id, instance: "shanghai", clock: legacy }] },
    id, "shanghai", clock).index, 0);
  assert.equal(model.clockSettings({ primaryCalendar: "chinese", secondaryCalendar: "chinese" }).secondaryCalendar, "");
});

test("keeps a chosen secondary calendar for the month view and hides it from the bar by default", () => {
  const clock = model.clockSettings({ showDate: true, secondaryCalendar: "chinese" });
  assert.equal(clock.secondaryCalendar, "chinese");
  assert.equal(clock.showSecondaryOnBar, false);
  assert.equal(model.clockSettings({ ...clock, showSecondaryOnBar: true }).showSecondaryOnBar, true);
  assert.equal(model.clockSettings({ ...clock, secondaryCalendar: "", showSecondaryOnBar: true }).showSecondaryOnBar, false);
});
