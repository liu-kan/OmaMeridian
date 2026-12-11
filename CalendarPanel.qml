pragma ComponentBehavior: Bound
import QtQuick
import QtQuick.Layouts
import QtQuick.Dialogs
import Quickshell.Io
import qs.Commons as Commons
import qs.Ui as Ui

Ui.KeyboardPanel {
  id: panel
  required property var hostWidget
  anchorItem: hostWidget.hasDate ? hostWidget.dateAnchor : hostWidget.timeAnchor
  owner: hostWidget
  bar: hostWidget.bar
  open: hostWidget.calendarOpen
  focusTarget: mode === "calendar" ? todayButton : importPath
  contentWidth: fittedContentWidth(Commons.Style.space(mode === "calendar" && showsLunar ? 650 : 500))
  contentHeight: fittedContentHeight(form.implicitHeight)

  readonly property var strings: hostWidget.strings
  readonly property color foreground: Commons.Color.popups.text
  readonly property int weekStart: hostWidget.locale.firstDayOfWeek % 7
  readonly property var options: hostWidget.calendarOptions
  readonly property bool showsLunar: hostWidget.clock.primaryCalendar === "chinese" ||
    hostWidget.clock.secondaryCalendar === "chinese"
  readonly property var selectedCell: view.cells.find(cell => cell.date === selectedDate)
  readonly property var dayEntries: selectedCell?.items || []
  property string selectedDate: ""
  property string monthDate: ""
  property var view: ({cells: []})
  property string errorText: ""
  property string mode: "calendar"
  property string importType: "ics"
  property string bindingCalendar: ""
  property var preview: null
  property string noteCalendar: "gregory"
  property string noteRepeat: "none"
  property string noteSkip: "omit"
  property string noteStartDate: ""
  property int editingId: 0
  property var sources: []
  property var requests: []
  property var activeRequest: null
  readonly property bool busy: activeRequest !== null

  function begin(initialMode) {
    var today = hostWidget.currentDate;
    selectedDate = today || Qt.formatDate(new Date(), "yyyy-MM-dd");
    monthDate = selectedDate;
    mode = initialMode;
    errorText = "";
    resetNote();
    requests = [];
    request({action:"catalog"});
    loadMonth();
  }

  function resetNote() {
    editingId = 0;
    noteStartDate = selectedDate;
    noteCalendar = hostWidget.clock.primaryCalendar;
    noteRepeat = "none";
    noteSkip = "omit";
    titleInput.text = "";
    bodyInput.text = "";
  }

  function request(data) {
    data.locale = hostWidget.formatLanguage;
    requests = requests.concat([data]);
    dispatch();
  }

  function dispatch() {
    if (activeRequest || worker.running || !requests.length) return;
    activeRequest = requests[0];
    requests = requests.slice(1);
    worker.command = hostWidget.calendarCommand(activeRequest);
    worker.running = true;
  }

  function loadMonth() {
    if (!monthDate) return;
    requests = requests.filter(data => data.action !== "month");
    request({action:"month", date:monthDate, primary:hostWidget.clock.primaryCalendar,
      secondary:hostWidget.clock.secondaryCalendar, hiddenSources:hostWidget.clock.hiddenSources,
      weekStart:weekStart});
  }

  function goToMonth(date) {
    if (!date) return;
    selectedDate = date;
    monthDate = date;
    resetNote();
    loadMonth();
  }

  function chooseDate(date) {
    selectedDate = date;
    resetNote();
  }

  function saveNote() {
    if (!titleInput.text.trim() || !selectedDate || busy) return;
    request({action:"saveNote", id:editingId, date:editingId ? noteStartDate : selectedDate,
      title:titleInput.text, body:bodyInput.text, calendar:noteCalendar, repeat:noteRepeat, skip:noteSkip});
  }

  function editNote(note) {
    editingId = note.id;
    noteStartDate = note.date;
    titleInput.text = note.title;
    bodyInput.text = note.body;
    noteCalendar = note.calendar;
    noteRepeat = note.repeat;
    noteSkip = note.skip;
    titleInput.forceActiveFocus();
  }

  function setSource(source) {
    var next = Object.assign({}, hostWidget.clock);
    var hidden = next.hiddenSources.slice();
    var index = hidden.indexOf(source);
    if (index < 0) hidden.push(source);
    else hidden.splice(index, 1);
    next.hiddenSources = hidden;
    hostWidget.save(next, true);
  }

  function importFile(commit) {
    if (!importPath.text.trim()) return;
    var prefix = commit ? "import" : "preview";
    request({action:prefix + (importType === "ics" ? "Ics" : "Calendar"),
      path:importPath.text, binding:bindingCalendar});
  }

  property Connections clockConnection: Connections {
    target: panel.hostWidget
    function onClockChanged() {
      if (panel.open) panel.loadMonth();
    }
  }

  property FileDialog browser: FileDialog {
    title: panel.strings.t("chooseFile")
    nameFilters: panel.importType === "ics" ? ["iCalendar (*.ics)"] : ["JSON (*.json)"]
    onAccepted: importPath.text = decodeURIComponent(selectedFile.toString().replace(/^file:\/\//, ""))
  }

  property Process worker: Process {
    id: worker
    stdout: StdioCollector { id: output }
    onExited: function(code) {
      var finished = panel.activeRequest;
      try {
        var result = JSON.parse(output.text);
        panel.errorText = result.error || "";
        if (!result.error) {
          if (finished.action === "catalog") {
            panel.hostWidget.setCalendarCatalog(result.calendars);
            panel.sources = result.sources;
          } else if (finished.action === "month") {
            if (finished.date === panel.monthDate) panel.view = result;
          } else if (finished.action.startsWith("preview")) {
            if (finished.path === importPath.text && finished.binding === panel.bindingCalendar &&
                finished.action === (panel.importType === "ics" ? "previewIcs" : "previewCalendar"))
              panel.preview = result;
          } else {
            if (finished.action === "saveNote" || finished.action === "deleteNote") panel.resetNote();
            if (finished.action.startsWith("import")) {
              panel.preview = null;
              importPath.clear();
              panel.request({action:"catalog"});
            }
            panel.loadMonth();
          }
        }
      } catch (failure) {
        panel.errorText = panel.strings.t("calendarFailed");
        console.warn("Timezone clock calendar:", failure);
      }
      panel.activeRequest = null;
      Qt.callLater(panel.dispatch);
    }
  }

  component Label: Text {
    textFormat: Text.PlainText
    color: panel.foreground
    font.family: Commons.Style.font.family
    font.pixelSize: Commons.Style.font.body
    wrapMode: Text.Wrap
  }

  Flickable {
    id: body
    anchors.fill: parent
    contentWidth: width
    contentHeight: form.implicitHeight
    clip: true
    boundsBehavior: Flickable.StopAtBounds
    Keys.onEscapePressed: panel.close()

    ColumnLayout {
      id: form
      width: body.width
      spacing: Commons.Style.space(6)

      RowLayout {
        Layout.fillWidth: true
        Ui.Button {
          visible: panel.mode === "calendar"
          text: "‹"
          foreground: panel.foreground
          tooltipText: panel.strings.t("previousMonth")
          onClicked: panel.goToMonth(panel.view.previous)
        }
        Label {
          Layout.fillWidth: true
          text: panel.mode === "calendar" ? (panel.view.title || "") : panel.strings.t("manageCalendars")
          horizontalAlignment: Text.AlignHCenter
          font.bold: true
        }
        Ui.Button {
          visible: panel.mode === "calendar"
          text: "›"
          foreground: panel.foreground
          tooltipText: panel.strings.t("nextMonth")
          onClicked: panel.goToMonth(panel.view.next)
        }
        Ui.Button {
          id: todayButton
          visible: panel.mode === "calendar"
          text: panel.strings.t("today")
          foreground: panel.foreground
          onClicked: panel.goToMonth(panel.hostWidget.currentDate)
        }
        Ui.Button {
          text: panel.strings.t(panel.mode === "calendar" ? "manage" : "calendar")
          foreground: panel.foreground
          onClicked: panel.mode = panel.mode === "calendar" ? "manage" : "calendar"
        }
      }

      GridLayout {
        visible: panel.mode === "calendar"
        Layout.fillWidth: true
        columns: 7
        columnSpacing: Commons.Style.space(2)
        rowSpacing: Commons.Style.space(2)
        Repeater {
          model: 7
          delegate: Label {
            required property int index
            Layout.fillWidth: true
            Layout.preferredWidth: 0
            text: panel.hostWidget.locale.dayName(((panel.weekStart + index + 6) % 7) + 1, Locale.ShortFormat)
            horizontalAlignment: Text.AlignHCenter
          }
        }
        Repeater {
          model: panel.view.cells
          delegate: Ui.Button {
            required property var modelData
            Layout.fillWidth: true
            Layout.preferredWidth: 0
            horizontalPadding: Commons.Style.space(3)
            text: modelData.primary + (modelData.items.length ? " •" : "") +
              (modelData.secondary ? "\n" + modelData.secondary : "")
            foreground: panel.foreground
            selected: modelData.date === panel.selectedDate
            bordered: modelData.date === panel.hostWidget.currentDate
            opacity: modelData.outside ? 0.55 : 1
            onClicked: panel.chooseDate(modelData.date)
          }
        }
      }

      Label {
        visible: panel.mode === "calendar"
        text: panel.selectedCell ? panel.selectedCell.primaryDate +
          (panel.selectedCell.secondaryDate ? " · " + panel.selectedCell.secondaryDate : "") : panel.selectedDate
        font.bold: true
      }

      Repeater {
        model: panel.mode === "calendar" ? panel.dayEntries : []
        delegate: RowLayout {
          id: entry
          required property var modelData
          Layout.fillWidth: true
          Label {
            Layout.fillWidth: true
            text: entry.modelData.title + (entry.modelData.body ? "\n" + entry.modelData.body : "")
          }
          Ui.Button {
            visible: entry.modelData.id !== undefined
            enabled: !panel.busy
            text: "✎"
            tooltipText: panel.strings.t("editNote")
            foreground: panel.foreground
            onClicked: panel.editNote(entry.modelData)
          }
          Ui.Button {
            visible: entry.modelData.id !== undefined
            enabled: !panel.busy
            text: "×"
            tooltipText: panel.strings.t("deleteNote")
            foreground: panel.foreground
            onClicked: panel.request({action:"deleteNote", id:entry.modelData.id})
          }
        }
      }

      Ui.TextField {
        id: titleInput
        visible: panel.mode === "calendar"
        Layout.fillWidth: true
        maximumLength: 256
        placeholderText: panel.strings.t("noteTitle")
        foreground: panel.foreground
        onAccepted: panel.saveNote()
      }
      Ui.TextField {
        id: bodyInput
        visible: panel.mode === "calendar"
        Layout.fillWidth: true
        maximumLength: 4096
        placeholderText: panel.strings.t("noteBody")
        foreground: panel.foreground
        onAccepted: panel.saveNote()
      }
      RowLayout {
        visible: panel.mode === "calendar"
        Layout.fillWidth: true
        Ui.Dropdown {
          Layout.fillWidth: true
          options: [{value:"none", label:panel.strings.t("once")},
            {value:"yearly", label:panel.strings.t("yearly")}, {value:"monthly", label:panel.strings.t("monthly")}]
          value: panel.noteRepeat
          onChanged: function(value) { panel.noteRepeat = value; }
        }
        Ui.Dropdown {
          visible: panel.noteRepeat !== "none"
          Layout.fillWidth: true
          options: panel.options
          value: panel.noteCalendar
          onChanged: function(value) { panel.noteCalendar = value; }
        }
        Ui.Button {
          visible: panel.editingId !== 0
          text: panel.strings.t("cancel")
          foreground: panel.foreground
          onClicked: panel.resetNote()
        }
        Ui.Button {
          text: panel.strings.t("save")
          foreground: panel.foreground
          enabled: !panel.busy && !!titleInput.text.trim()
          onClicked: panel.saveNote()
        }
      }

      Ui.Dropdown {
        visible: panel.mode === "calendar" && panel.noteRepeat !== "none"
        Layout.fillWidth: true
        options: ["omit", "backward", "forward"].map(value => ({value:value, label:panel.strings.t(value)}))
        value: panel.noteSkip
        onChanged: function(value) { panel.noteSkip = value; }
      }

      Ui.ButtonGroup {
        visible: panel.mode === "manage"
        value: panel.importType
        options: [
          {value:"ics", label:panel.strings.t("holidayFile")},
          {value:"json", label:panel.strings.t("customCalendar")}
        ]
        foreground: panel.foreground
        onChanged: function(value) {
          panel.importType = value;
          panel.preview = null;
          importPath.clear();
        }
      }

      RowLayout {
        visible: panel.mode === "manage"
        Layout.fillWidth: true
        Ui.TextField {
          id: importPath
          Layout.fillWidth: true
          placeholderText: panel.strings.t("filePath")
          foreground: panel.foreground
          onTextChanged: panel.preview = null
          onAccepted: panel.importFile(false)
        }
        Ui.Button {
          text: panel.strings.t("chooseFile")
          foreground: panel.foreground
          onClicked: panel.browser.open()
        }
      }

      Ui.Dropdown {
        visible: panel.mode === "manage" && panel.importType === "ics"
        Layout.fillWidth: true
        label: panel.strings.t("fallbackCalendar")
        options: [{value:"", label:panel.strings.t("automatic")}].concat(panel.options)
        value: panel.bindingCalendar
        onChanged: function(value) {
          panel.bindingCalendar = value;
          panel.preview = null;
        }
      }

      RowLayout {
        visible: panel.mode === "manage"
        Ui.Button {
          text: panel.strings.t("preview")
          foreground: panel.foreground
          enabled: !panel.busy && !!importPath.text.trim()
          onClicked: panel.importFile(false)
        }
        Ui.Button {
          text: panel.strings.t("import")
          foreground: panel.foreground
          enabled: !panel.busy && panel.preview !== null
          onClicked: panel.importFile(true)
        }
      }

      Label {
        visible: panel.mode === "manage" && panel.preview !== null
        Layout.fillWidth: true
        text: panel.preview ? (panel.preview.name || panel.strings.t("eventCount").arg(panel.preview.count)) : ""
      }
      Repeater {
        model: panel.mode === "manage" && panel.preview ? panel.preview.samples : []
        delegate: Label {
          required property var modelData
          Layout.fillWidth: true
          text: modelData.date + "  " + (modelData.value || (modelData.title + " · " + modelData.calendar))
        }
      }

      Repeater {
        model: panel.mode === "manage" ? panel.sources : []
        delegate: Ui.Toggle {
          required property var modelData
          Layout.fillWidth: true
          label: modelData.name
          checked: !panel.hostWidget.clock.hiddenSources.includes(modelData.source)
          foreground: panel.foreground
          enabled: !panel.hostWidget.pendingClock
          onClicked: panel.setSource(modelData.source)
        }
      }

      Label {
        Layout.fillWidth: true
        visible: text !== ""
        color: Commons.Color.urgent
        text: panel.errorText || panel.hostWidget.saveError
      }
    }
  }
}
