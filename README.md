# OmaMeridian

English · [简体中文](README.zh-CN.md) · [GitHub](https://github.com/liu-kan/OmaMeridian)

OmaMeridian is a multi-time-zone clock and calendar for the Omarchy bar. Each clock has its own display name, time format, and calendar settings. The month view, shared notes, and imported holiday calendars work offline.

## Install from GitHub

You need Omarchy Shell and Node.js 26 or later with ICU, Temporal, and SQLite. The plugin runs its backend through `/usr/bin/node` and uses the system time zone database for daylight saving transitions.

Run the Omarchy plugin installer and select `center` if it asks where to place the clock.

```sh
omarchy plugin add https://github.com/liu-kan/OmaMeridian.git --enable
```

To update a GitHub installation, run `omarchy plugin update liuk.timezone-clock`. If the bar still shows an earlier version after an update, run `omarchy restart shell`.

## Configure the clock and calendar

| Action | What it does |
| --- | --- |
| Right-click the time, time zone, or display name | Open settings for that clock |
| Right-click the date | Open that clock’s month view |
| Click a day in the month view | See holidays and notes for the day, or add a note |

Clock settings let you choose the time zone, display name, 12- or 24-hour format, and whether to hide the time zone or show its abbreviation or UTC offset. Turn on **Show date** to select a primary calendar and an optional secondary calendar. The primary calendar controls month navigation, and the secondary date appears on the second line of each day cell. The month view opens on today in that clock’s time zone.

After choosing a secondary calendar, turn on **Show secondary date on the bar** to display it there as well. This switch is off by default, and the secondary date still appears in the month view. Gregorian dates on the bar use `YYYY-MM-DD`. Chinese lunisolar dates use traditional Chinese labels such as `十一月初三` and `闰六月初一` in both the bar and month view. The Hebrew, Persian, and Islamic civil calendars use Hebrew, Persian, and Arabic date labels respectively.

## Add multiple time zones

Edit `~/.config/omarchy/shell.json` and add clock entries to the `bar.layout.center` array. Omarchy centers the widgets in this array as a group. Keep the existing widgets and give each clock a distinct `instance` value. Here are two example entries.

```json
[
  {
    "id": "liuk.timezone-clock",
    "instance": "shanghai",
    "clock": {
      "timeZone": "Asia/Shanghai",
      "label": "上海",
      "showDate": true,
      "primaryCalendar": "gregory",
      "secondaryCalendar": "chinese",
      "showSecondaryOnBar": false
    }
  },
  {
    "id": "liuk.timezone-clock",
    "instance": "los-angeles",
    "clock": {
      "timeZone": "America/Los_Angeles",
      "zoneDisplay": "abbreviation"
    }
  }
]
```

The default is time only in the local time zone (`local`), using the 24-hour format. When editing the configuration directly, set `hourCycle` to `"12"` or `"24"`, and `zoneDisplay` to `hidden`, `abbreviation`, or `offset`. Drag a clock along the bar to reorder it. Drag it off the bar or delete its layout entry by `instance` to remove that clock.

## Shared notes and holiday calendars

Click a day to view, add, edit, or delete notes. All clocks share one local SQLite notebook at `$XDG_DATA_HOME/omarchy-timezone-clock/calendar.sqlite`, using `~/.local/share` when `XDG_DATA_HOME` is unset. A note can appear once on the selected day or repeat monthly or yearly in a chosen calendar. If a date is missing in a recurrence, you can skip it or move it earlier or later. Editing or deleting a recurring note affects the whole series.

Open **Calendars** from the month view or the clock settings, choose a local `.ics` file, select **Preview**, and then select **Import**. A recognized `RSCALE` takes priority. Recurrence rules without `RSCALE` follow the Gregorian calendar by default. For a missing or unrecognized calendar, use the dropdown to bind the recurrence to a built-in or imported custom calendar. Fixed dates are read from the file as given. Importing the same path updates its source, and each clock can show or hide a source independently. [Example holiday calendar](examples/holidays.ics)

Import supports all-day and multi-day events, daily through yearly recurrence, count or end dates, month and weekday filters, `BYSETPOS`, `RDATE`, `EXDATE`, and individual rescheduling. The preview reports files with timed events or unsupported recurrence rules.

## Custom calendars

Under **Calendars**, choose **Custom calendar (.json)**, select a rule file, preview the converted dates, and import it. You can then use that calendar in clock settings, recurring notes, and `.ics` bindings. [Example custom calendar](examples/custom-calendar.json)

The rule file requires a unique `id`, a Gregorian epoch date `epoch`, a starting year `epochYear`, and `months` with their names and lengths. Set `name` to give the calendar a display name. The fields below are optional.

| Field | What it does |
| --- | --- |
| `locale` | Set the locale for date numerals, such as `fa-IR`. Month names come from `months`. |
| `leap` | Apply a leap rule when `year - offset` is divisible by `every`. Set `kind: "month"` to insert a leap month after `afterMonth`, or `kind: "day"` to add `days` to that month. |
| `exceptions` | Define a complete month sequence for a given year. Leap month codes end in `L`, as in `M06L`. |

## Development

### Install from a local checkout

Run these commands from the project root to install the source files and place the widget in the center section of the bar.

```sh
omarchy plugin validate .
mkdir -p ~/.config/omarchy/plugins/liuk.timezone-clock
cp -r LICENSE manifest.json *.qml Clock.js *.cjs i18n examples ~/.config/omarchy/plugins/liuk.timezone-clock/
omarchy-shell shell rescanPlugins
omarchy plugin enable liuk.timezone-clock --section center --index 1
```

To update a local installation, copy the files again and run `omarchy restart shell`.

### Verify

Run these commands from the project root to validate the plugin, run the automated tests, and preview the bar widget.

```sh
omarchy plugin validate .
node --test tests/*.test.cjs
omarchy agent look plugin .
```

## License

OmaMeridian is licensed under the [Apache License 2.0](LICENSE).
