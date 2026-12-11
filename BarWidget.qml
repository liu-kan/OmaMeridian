pragma ComponentBehavior: Bound
import QtQuick
import Quickshell
import Quickshell.Io
import qs.Commons as Commons
import qs.Ui as Ui
import "Clock.js" as Clock

Ui.BarWidget {
  id: root
  moduleName: "liuk.timezone-clock"

  readonly property var clock: Clock.clockSettings(setting("clock", null))
  readonly property string timeZone: clock.timeZone
  readonly property string instance: String(setting("instance", ""))
  readonly property var locale: Qt.locale(Commons.I18n.formatLocale)
  property var zones: []
  property var parts: null
  property string sampledZone: ""
  property bool editing: false
  property bool calendarOpen: false
  readonly property bool opened: editing || calendarOpen
  property var customCalendars: []
  readonly property var calendarOptions: ["gregory","chinese","hebrew","persian","islamic-civil"]
    .map(function(id) { return {value:id, label:translations.t(id)}; }).concat(customCalendars)
  readonly property string currentDate: parts && sampledZone === timeZone ? parts.date : ""
  readonly property string formatLanguage: Commons.I18n.formatLocale
  readonly property alias timeAnchor: button
  readonly property alias dateAnchor: dateButton
  property string dateLabel: ""
  property string formatKey: ""
  property bool keepPanelOnSave: false
  property var pendingClock: null
  property string saveError: ""
  readonly property alias strings: translations
  readonly property string displayText: parts && sampledZone === timeZone
    ? Clock.displayText(parts, Object.assign({}, clock, {showDate:false}), locale, vertical) : "—"
  readonly property bool hasDate: clock.showDate && !vertical
  readonly property string barSecondaryCalendar: clock.showSecondaryOnBar ? clock.secondaryCalendar : ""

  implicitWidth: button.implicitWidth + (hasDate ? dateButton.implicitWidth : 0)
  implicitHeight: Math.max(button.implicitHeight, hasDate ? dateButton.implicitHeight : 0)

  Commons.Translations {
    id: translations
    directory: Qt.resolvedUrl("i18n")
  }

  FileView {
    path: "/usr/share/zoneinfo/tzdata.zi"
    printErrors: false
    watchChanges: true
    onLoaded: root.zones = Clock.parseZones(text())
    onFileChanged: reload()
    onLoadFailed: root.zones = []
  }

  SystemClock {
    precision: SystemClock.Minutes
    onDateChanged: root.refresh()
  }

  function refresh() {
    if (sample.running || (timeZone !== "local" && !zones.includes(timeZone))) return;
    sample.requestZone = timeZone;
    sample.command = Clock.dateCommand(timeZone);
    sample.running = true;
  }

  function refreshCalendarDate() {
    if (!currentDate || !hasDate || formatProcess.running || formatKey === requestedFormat) return;
    if (clock.primaryCalendar === "gregory" && !barSecondaryCalendar) {
      dateLabel = currentDate;
      formatKey = requestedFormat;
      return;
    }
    formatProcess.requestKey = requestedFormat;
    formatProcess.command = calendarCommand({action:"format", date:currentDate, locale:formatLanguage,
      calendars:[clock.primaryCalendar].concat(barSecondaryCalendar ? [barSecondaryCalendar] : [])});
    formatProcess.running = true;
  }

  readonly property string requestedFormat: JSON.stringify([currentDate, clock.primaryCalendar, barSecondaryCalendar, formatLanguage])
  onRequestedFormatChanged: refreshCalendarDate()
  onHasDateChanged: refreshCalendarDate()
  onClockChanged: { finishSave(); refreshCalendarDate(); }
  function calendarCommand(request) {
    var script = decodeURIComponent(Qt.resolvedUrl("calendar-backend.cjs").toString().replace(/^file:\/\//, ""));
    return ["/usr/bin/node", "--no-warnings", script, JSON.stringify(request)];
  }

  function setCalendarCatalog(records) {
    customCalendars = records.filter(record => record.custom).map(record => ({value:record.id, label:record.name}));
  }

  Process {
    id: formatProcess
    property string requestKey: ""
    stdout: StdioCollector { id: formatOutput }
    onExited: function(code) {
      if (requestKey !== root.requestedFormat) {
        Qt.callLater(root.refreshCalendarDate);
        return;
      }
      try {
        var result = JSON.parse(formatOutput.text);
        if (code === 0) {
          root.dateLabel = result.values.join(" · ");
          root.formatKey = requestKey;
        }
      } catch (error) { console.warn("Calendar date unavailable", error); }
    }
  }

  Component.onCompleted: refresh()
  onZonesChanged: {
    if (timeZone !== "local") {
      if (!zones.includes(timeZone)) parts = null;
      refresh();
    }
  }
  onTimeZoneChanged: refresh()

  Process {
    id: sample
    property string requestZone: ""
    stdout: StdioCollector { id: dateOutput }
    onExited: function(code) {
      if (requestZone === root.timeZone && (requestZone === "local" || root.zones.includes(requestZone))) {
        root.sampledZone = requestZone;
        root.parts = code === 0 ? Clock.parseDate(dateOutput.text) : null;
      } else {
        Qt.callLater(root.refresh);
      }
    }
  }

  function openSettings() {
    if (editing) {
      close();
      return;
    }
    saveError = "";
    calendarOpen = false;
    if (!catalogProcess.running) catalogProcess.running = true;
    if (editor.item) {
      editor.item.begin(clock);
      editing = true;
    } else {
      editor.setSource(Qt.resolvedUrl("ClockSettings.qml"), { hostWidget: root, anchorItem: button });
    }
  }

  Process {
    id: catalogProcess
    command: root.calendarCommand({action:"catalog"})
    stdout: StdioCollector { id: catalogOutput }
    onExited: function(code) {
      if (code !== 0) return;
      try { root.setCalendarCatalog(JSON.parse(catalogOutput.text).calendars); }
      catch (error) { console.warn("Calendar catalog unavailable", error); }
    }
  }

  function open() {
    if (!editing) openSettings();
  }

  function close() {
    editing = false;
    calendarOpen = false;
  }

  property string calendarMode: "calendar"

  function openCalendar(mode) {
    if (calendarOpen && mode === "calendar") { close(); return; }
    saveError = "";
    editing = false;
    calendarMode = mode;
    if (calendarLoader.item) { calendarLoader.item.begin(mode); calendarOpen = true; }
    else calendarLoader.setSource(Qt.resolvedUrl("CalendarPanel.qml"), {hostWidget:root});
  }

  function save(nextClock, stayOpen) {
    if (pendingClock) return;
    saveError = "";
    if (JSON.stringify(clock) === JSON.stringify(nextClock)) {
      if (!stayOpen) close();
      return;
    }
    var slot = Clock.findSlot(bar ? bar.layoutConfig : null, moduleName, instance, clock);
    if (!slot) {
      saveError = translations.t("ambiguous");
      return;
    }
    pendingClock = nextClock;
    keepPanelOnSave = !!stayOpen;
    writer.command = ["omarchy-shell", "shell", "setBarWidget", moduleName, "clock",
      JSON.stringify(nextClock), JSON.stringify({ section: slot.section, index: slot.index })];
    writer.running = true;
    saveTimeout.restart();
  }

  function finishSave() {
    if (!pendingClock || JSON.stringify(clock) !== JSON.stringify(pendingClock)) return;
    saveTimeout.stop();
    pendingClock = null;
    if (!keepPanelOnSave) close();
  }

  Timer {
    id: saveTimeout
    interval: 3500
    onTriggered: {
      root.pendingClock = null;
      root.saveError = translations.t("saveFailed");
    }
  }

  Process {
    id: writer
    stdout: StdioCollector { id: saveOutput }
    onExited: function(code) {
      if (code === 0 && saveOutput.text.trim() === "ok") {
        root.finishSave();
      } else if (root.pendingClock) {
        saveTimeout.stop();
        root.pendingClock = null;
        root.saveError = translations.t("saveFailed");
      }
    }
  }

  Ui.WidgetButton {
    id: button
    anchors.left: parent.left
    height: parent.height
    width: implicitWidth
    bar: root.bar
    horizontalMargin: root.hasDate ? 5 : 8.5
    text: root.vertical ? "" : root.displayText
    labelVisible: !root.vertical
    hasVisualContent: true
    fixedHeight: root.vertical ? verticalLabel.implicitHeight + Commons.Style.space(12) : -1
    tooltipText: root.displayText === "—" ? translations.t("unavailable") : translations.t("tooltip")
    pressFeedbackButtons: Qt.RightButton
    onPressed: function(mouseButton) {
      if (mouseButton === Qt.RightButton) root.openSettings();
    }

    Text {
      id: verticalLabel
      anchors.centerIn: parent
      visible: root.vertical
      text: root.vertical ? root.displayText : ""
      textFormat: Text.PlainText
      horizontalAlignment: Text.AlignHCenter
      color: button.foreground
      font.family: button.fontFamily
      font.pixelSize: button.fontSize
    }
  }

  Ui.WidgetButton {
    id: dateButton
    anchors.left: button.right
    height: parent.height
    width: implicitWidth
    visible: root.hasDate
    bar: root.bar
    horizontalMargin: 5
    text: "· " + (root.formatKey === root.requestedFormat ? root.dateLabel : (root.currentDate || "—"))
    tooltipText: translations.t("calendarTooltip")
    onPressed: function(mouseButton) {
      if (mouseButton !== Qt.RightButton) return;
      root.openCalendar("calendar");
    }
  }

  Loader {
    id: calendarLoader
    onLoaded: {
      item.begin(root.calendarMode);
      root.calendarOpen = true;
    }
  }

  Loader {
    id: editor
    onLoaded: {
      item.begin(root.clock);
      root.editing = true;
    }
  }
}
