pragma ComponentBehavior: Bound
import QtQuick
import QtQuick.Layouts
import qs.Commons as Commons
import qs.Ui as Ui
import "Clock.js" as Clock

Ui.KeyboardPanel {
  id: panel

  required property var hostWidget
  readonly property var strings: hostWidget.strings
  readonly property var zones: hostWidget.zones
  readonly property bool saving: hostWidget.pendingClock !== null
  property bool showDate: false
  property string primaryCalendar: "gregory"
  property string secondaryCalendar: ""
  property bool showSecondaryOnBar: false
  property string zoneDisplay: "hidden"
  property string hourCycle: "24"
  property bool triedSave: false
  readonly property color foreground: Commons.Color.popups.text
  readonly property string zoneQuery: zoneInput.text.trim().toLowerCase()
  readonly property string chosenZone: zoneQuery === "" || zoneQuery === "local"
    ? "local" : zones.find(zone => zone.toLowerCase() === zoneQuery) || ""

  owner: hostWidget
  bar: hostWidget.bar
  open: hostWidget.editing

  contentWidth: fittedContentWidth(Commons.Style.space(340))
  contentHeight: fittedContentHeight(form.implicitHeight)
  focusTarget: zoneInput

  function begin(clock) {
    zoneInput.text = clock.timeZone === "local" ? "" : clock.timeZone;
    labelInput.text = clock.label;
    showDate = clock.showDate;
    primaryCalendar = clock.primaryCalendar;
    secondaryCalendar = clock.secondaryCalendar;
    showSecondaryOnBar = clock.showSecondaryOnBar;
    zoneDisplay = clock.zoneDisplay;
    hourCycle = clock.hourCycle;
    triedSave = false;
  }

  function apply() {
    triedSave = true;
    if (!chosenZone || saving) return;
    hostWidget.save(Clock.clockSettings({
      timeZone: chosenZone,
      label: labelInput.text,
      showDate: showDate,
      primaryCalendar: primaryCalendar,
      secondaryCalendar: secondaryCalendar,
      showSecondaryOnBar: showSecondaryOnBar,
      hiddenSources: hostWidget.clock.hiddenSources,
      zoneDisplay: zoneDisplay,
      hourCycle: hourCycle
    }));
  }

  component FormLabel: Text {
    textFormat: Text.PlainText
    color: panel.foreground
    font.family: Commons.Style.font.family
    font.pixelSize: Commons.Style.font.body
  }

  ColumnLayout {
    id: form
    width: parent.width
    spacing: Commons.Style.space(7)
    Keys.onEscapePressed: panel.close()

    FormLabel {
      text: panel.strings.t("title")
      font.bold: true
      font.pixelSize: Commons.Style.font.subtitle
    }

    FormLabel { text: panel.strings.t("zone") }
    RowLayout {
      Layout.fillWidth: true

      Ui.TextField {
        id: zoneInput
        Layout.fillWidth: true
        foreground: panel.foreground
        placeholderText: panel.strings.t("zonePlaceholder")
        Accessible.name: panel.strings.t("zone")
        maximumLength: 96
        enabled: !panel.saving
        onTextEdited: panel.triedSave = false
        onAccepted: panel.apply()
      }

      Ui.Button {
        text: panel.strings.t("local")
        foreground: panel.foreground
        bordered: true
        enabled: !panel.saving
        onClicked: zoneInput.clear()
      }
    }

    ColumnLayout {
      Layout.fillWidth: true
      spacing: Commons.Style.space(2)
      visible: panel.zoneQuery.length >= 2 && panel.chosenZone === ""
      Repeater {
        model: parent.visible ? panel.zones.filter(zone =>
          zone.toLowerCase().includes(panel.zoneQuery.replace(/ /g, "_"))).slice(0, 4) : []
        delegate: Ui.Button {
          required property string modelData
          Layout.fillWidth: true
          text: modelData
          foreground: panel.foreground
          leftAlign: true
          enabled: !panel.saving
          onClicked: {
            zoneInput.text = modelData;
            zoneInput.forceActiveFocus();
          }
        }
      }
    }

    FormLabel { text: panel.strings.t("label") }
    Ui.TextField {
      id: labelInput
      Layout.fillWidth: true
      foreground: panel.foreground
      placeholderText: panel.strings.t("optional")
      Accessible.name: panel.strings.t("label")
      maximumLength: 24
      enabled: !panel.saving
      onAccepted: panel.apply()
    }

    Ui.Toggle {
      Layout.fillWidth: true
      label: panel.strings.t("showDate")
      foreground: panel.foreground
      checked: panel.showDate
      enabled: !panel.saving
      onClicked: panel.showDate = !panel.showDate
    }

    FormLabel { visible: panel.showDate; text: panel.strings.t("primaryCalendar") }
    Ui.Dropdown {
      visible: panel.showDate
      Layout.fillWidth: true
      options: panel.hostWidget.calendarOptions
      value: panel.primaryCalendar
      onChanged: function(value) {
        panel.primaryCalendar = value;
        if (panel.secondaryCalendar === value) {
          panel.secondaryCalendar = "";
          panel.showSecondaryOnBar = false;
        }
      }
    }
    FormLabel { visible: panel.showDate; text: panel.strings.t("secondaryCalendar") }
    Ui.Dropdown {
      visible: panel.showDate
      Layout.fillWidth: true
      options: [{value:"", label:panel.strings.t("none")}].concat(
        panel.hostWidget.calendarOptions.filter(calendar => calendar.value !== panel.primaryCalendar))
      value: panel.secondaryCalendar
      onChanged: function(value) {
        panel.secondaryCalendar = value;
        if (!value) panel.showSecondaryOnBar = false;
      }
    }
    Ui.Toggle {
      visible: panel.showDate && !!panel.secondaryCalendar
      Layout.fillWidth: true
      label: panel.strings.t("showSecondaryOnBar")
      foreground: panel.foreground
      checked: panel.showSecondaryOnBar
      enabled: !panel.saving
      onClicked: panel.showSecondaryOnBar = !panel.showSecondaryOnBar
    }

    FormLabel { text: panel.strings.t("zoneDisplay") }
    Ui.ButtonGroup {
      value: panel.zoneDisplay
      foreground: panel.foreground
      enabled: !panel.saving
      options: [
        { value: "hidden", label: panel.strings.t("hidden") },
        { value: "abbreviation", label: panel.strings.t("abbreviation") },
        { value: "offset", label: panel.strings.t("offset") }
      ]
      onChanged: function(value) { panel.zoneDisplay = value; }
    }

    FormLabel { text: panel.strings.t("hourCycle") }
    Ui.ButtonGroup {
      value: panel.hourCycle
      foreground: panel.foreground
      enabled: !panel.saving
      options: [
        { value: "24", label: panel.strings.t("hours24") },
        { value: "12", label: panel.strings.t("hours12") }
      ]
      onChanged: function(value) { panel.hourCycle = value; }
    }

    FormLabel {
      Layout.fillWidth: true
      visible: text !== ""
      wrapMode: Text.WordWrap
      color: Commons.Color.urgent
      text: panel.triedSave && !panel.chosenZone
        ? panel.strings.t("unknownZone") : panel.hostWidget.saveError
    }

    RowLayout {
      Layout.alignment: Qt.AlignRight

      Ui.Button {
        text: panel.strings.t("manage")
        foreground: panel.foreground
        enabled: !panel.saving
        onClicked: panel.hostWidget.openCalendar("manage")
      }

      Ui.Button {
        text: panel.strings.t("cancel")
        foreground: panel.foreground
        enabled: !panel.saving
        onClicked: panel.close()
      }

      Ui.Button {
        text: panel.saving ? panel.strings.t("saving") : panel.strings.t("save")
        foreground: panel.foreground
        bordered: true
        enabled: !panel.saving
        onClicked: panel.apply()
      }
    }
  }
}
