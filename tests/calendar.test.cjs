const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
process.env.XDG_DATA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'omarchy-calendar-test-'));
const calendar = require('../calendar-backend.cjs');

test('five calendars generate month grids for the same day', () => {
  for (const id of ['gregory','chinese','hebrew','persian','islamic-civil']) {
    const result = calendar.main({action:'month',date:'2026-12-11',primary:id,secondary:'gregory'});
    assert.ok(result.cells.some(cell => cell.date === '2026-12-11'));
    assert.ok(result.previous < result.first);
    assert.ok(result.next > result.first);
  }
});

test('Chinese dates use traditional month and day labels in both calendar rows and the bar', () => {
  const dates = {
    '2025-07-25':'闰六月初一',
    '2026-02-17':'正月初一',
    '2026-12-11':'十一月初三',
    '2026-12-18':'十一月初十',
    '2026-12-28':'十一月二十',
    '2027-01-01':'十一月廿四',
    '2027-01-07':'十一月三十'
  };
  for (const [date, label] of Object.entries(dates)) {
    const formatted = calendar.main({action:'format', date, calendars:['chinese'], locale:'en-US'});
    assert.deepEqual(formatted.values, [label]);
    const primary = calendar.month(date, 'chinese', '', [], 'en-US').cells.find(cell => cell.date === date);
    assert.equal(primary.primary, label);
    assert.equal(primary.primaryDate, label);
    const secondary = calendar.month(date, 'gregory', 'chinese', [], 'en-US').cells.find(cell => cell.date === date);
    assert.equal(secondary.secondary, label);
    assert.equal(secondary.secondaryDate, label);
  }
});

test('other calendars format dates and grid numerals in their own languages', () => {
  const date = '2026-12-11';
  for (const [id, label, day] of [
    ['hebrew', '1 בטבת', '1'],
    ['persian', '۲۰ آذر', '۲۰'],
    ['islamic-civil', '١ رجب', '١']
  ]) {
    const main = calendar.main({action:'format', date, calendars:[id], locale:'en-US'});
    assert.deepEqual(main.values, [label]);
    const cell = calendar.month(date, id, '', [], 'en-US').cells.find(cell => cell.date === date);
    assert.equal(cell.primary, day);
    assert.equal(cell.primaryDate, label);
  }
  assert.deepEqual(calendar.main({action:'format', date, calendars:['gregory'], locale:'ar-SA'}).values, [date]);
});

test('custom epochs, leap months, exceptions and dates before the epoch', () => {
  const def = {id:'my-calendar',name:'My calendar',epoch:'2026-01-01',epochYear:1,
    months:[{name:'A',days:30},{name:'B',days:30}],
    leap:{kind:'month',every:2,offset:1,afterMonth:1,name:'Leap',days:10},
    exceptions:{'2':[{code:'M01',name:'A',days:31},{code:'M02',name:'B',days:30}]}};
  calendar.validateDefinition(def);
  assert.equal(calendar.customDate('2026-01-31',def).monthCode,'M01L');
  assert.equal(calendar.customDate('2026-03-12',def).year,2);
  assert.equal(calendar.customDate('2025-12-31',def).year,0);
  const file=path.join(process.env.XDG_DATA_HOME,'custom.json'); fs.writeFileSync(file,JSON.stringify(def));
  calendar.main({action:'importCalendar',path:file});
  assert.equal(calendar.main({action:'format',date:'2026-01-31',calendars:['my-calendar']}).values[0],'1年Leap1日');
});

test('shared notes recur in their calendar and both views show them', () => {
  calendar.main({action:'saveNote',date:'2026-12-11',title:'shared',calendar:'chinese',repeat:'yearly',skip:'omit'});
  for (const primary of ['gregory','chinese']) {
    const view=calendar.main({action:'month',date:'2026-12-11',primary,secondary:''});
    assert.ok(view.cells.find(c=>c.date==='2026-12-11').items.some(n=>n.title==='shared'));
  }
  assert.equal(calendar.occurs({date:'2024-02-29',calendar:'gregory',repeat:'yearly',skip:'backward'},'2025-02-28',[]),true);
  assert.equal(calendar.occurs({date:'2024-02-29',calendar:'gregory',repeat:'yearly',skip:'forward'},'2025-03-01',[]),true);
});

test('RSCALE wins over manual binding and failed import keeps source', () => {
  const file=path.join(process.env.XDG_DATA_HOME,'holidays.ics');
  fs.writeFileSync(file,'BEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VEVENT\nUID:newyear\nDTSTART;VALUE=DATE:20260217\nRRULE:RSCALE=CHINESE;FREQ=YEARLY\nSUMMARY:春节\nEND:VEVENT\nEND:VCALENDAR\n');
  calendar.main({action:'importIcs',path:file,binding:'gregory'});
  const view=calendar.main({action:'month',date:'2027-02-06',primary:'gregory'});
  assert.ok(view.cells.find(c=>c.date==='2027-02-06').items.some(e=>e.title==='春节'));
  fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace('FREQ=YEARLY','FREQ=SECONDLY'));
  assert.throws(()=>calendar.main({action:'importIcs',path:file,binding:'gregory'}));
  assert.ok(calendar.main({action:'month',date:'2027-02-06',primary:'gregory'}).cells.find(c=>c.date==='2027-02-06').items.some(e=>e.title==='春节'));
});

test('manual mapping, source visibility and reimport deduplication', () => {
  const file=path.join(process.env.XDG_DATA_HOME,'manual.ics');
  fs.writeFileSync(file,'BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:test\nDTSTART;VALUE=DATE:20260217\nRRULE:RSCALE=X-UNSUPPORTED;FREQ=YEARLY\nSUMMARY:Holiday\nEND:VEVENT\nEND:VCALENDAR\n');
  calendar.main({action:'importIcs',path:file,binding:'chinese'});
  calendar.main({action:'importIcs',path:file,binding:'chinese'});
  const get = hiddenSources => calendar.main({action:'month',date:'2027-02-06',primary:'gregory',hiddenSources}).cells.find(c=>c.date==='2027-02-06').items.filter(e=>e.title==='Holiday');
  assert.equal(get([]).length,1);
  assert.equal(get([file]).length,0);
});

test('RDATE and EXDATE include and exclude individual all-day occurrences', () => {
  const file=path.join(process.env.XDG_DATA_HOME,'exceptions.ics');
  fs.writeFileSync(file,'BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:exception\nDTSTART;VALUE=DATE:20260101\nRRULE:FREQ=YEARLY\nEXDATE;VALUE=DATE:20270101\nRDATE;VALUE=DATE:20270102\nSUMMARY:exception holiday\nEND:VEVENT\nEND:VCALENDAR\n');
  calendar.main({action:'importIcs',path:file,binding:'gregory'});
  const cells=calendar.main({action:'month',date:'2027-01-01',primary:'gregory'}).cells;
  assert.ok(!cells.find(c=>c.date==='2027-01-01').items.some(e=>e.title==='exception holiday'));
  assert.ok(cells.find(c=>c.date==='2027-01-02').items.some(e=>e.title==='exception holiday'));
});

test('leap month repeats follow the configured skip policy', () => {
  const entry={date:'2025-07-25',calendar:'chinese',repeat:'yearly',skip:'backward'};
  assert.equal(calendar.occurs(entry,'2026-07-14',[]),true);
  entry.skip='forward';
  assert.equal(calendar.occurs(entry,'2026-08-13',[]),true);
  entry.skip='omit';
  assert.equal(calendar.occurs(entry,'2026-08-13',[]),false);
});

test('preview uses explicit RSCALE, custom fallback, and fixed ISO dates in the same file', () => {
  const file = path.join(process.env.XDG_DATA_HOME, 'mixed.ics');
  fs.writeFileSync(file, [
    'BEGIN:VCALENDAR', 'VERSION:2.0',
    'BEGIN:VEVENT', 'UID:declared', 'DTSTART;VALUE=DATE:20260217',
    'RRULE:FREQ=YEARLY;RSCALE=CHINESE', 'SUMMARY:Declared', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:unknown', 'DTSTART;VALUE=DATE:20260131',
    'RRULE:FREQ=YEARLY;RSCALE=X-UNRECOGNIZED', 'SUMMARY:Unknown', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:default', 'DTSTART;VALUE=DATE:20260131',
    'RRULE:FREQ=YEARLY', 'SUMMARY:Default', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:fixed', 'DTSTART;VALUE=DATE:20260201',
    'SUMMARY:Fixed', 'END:VEVENT', 'END:VCALENDAR'
  ].join('\r\n'));
  assert.throws(() => calendar.main({action:'previewIcs', path:file}), /Choose a calendar/);
  const preview = calendar.main({action:'previewIcs', path:file, binding:'my-calendar'});
  assert.deepEqual(preview.samples.map(event => [event.calendar, event.binding]), [
    ['chinese', 'declared'], ['my-calendar', 'manual'], ['my-calendar', 'manual'], ['gregory', 'fixed']
  ]);
  assert.ok(!calendar.main({action:'catalog'}).sources.some(source => source.source === file));
  calendar.main({action:'importIcs',path:file,binding:'my-calendar'});
  const view = calendar.main({action:'month',date:'2026-02-01',primary:'gregory'});
  assert.ok(view.cells.find(cell => cell.date === '2026-02-01').items.some(event => event.title === 'Fixed'));
});

test('holiday rules handle nth weekdays, BYSETPOS, intervals, COUNT and inclusive UNTIL', () => {
  const rule = require('../CalendarRecurrence.cjs').parseRule;
  const event = (start, value) => ({start, rule:rule(value), calendar:'gregory'});
  const thanksgiving = event('2025-11-27', 'FREQ=YEARLY;BYMONTH=11;BYDAY=4TH');
  assert.ok(calendar.occurs(thanksgiving,'2026-11-26',[]));
  assert.ok(!calendar.occurs(thanksgiving,'2026-11-19',[]));
  const lastWeekday = event('2026-01-30', 'FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1;COUNT=2');
  assert.ok(calendar.occurs(lastWeekday,'2026-02-27',[]));
  assert.ok(!calendar.occurs(lastWeekday,'2026-03-31',[]));
  const biweekly = event('2026-01-05', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;UNTIL=20260121');
  assert.ok(calendar.occurs(biweekly,'2026-01-07',[]));
  assert.ok(!calendar.occurs(biweekly,'2026-01-12',[]));
  assert.ok(calendar.occurs(biweekly,'2026-01-21',[]));
  assert.ok(!calendar.occurs(biweekly,'2026-02-02',[]));
});

test('multi-day events and moved or cancelled occurrences use the whole date range', () => {
  const text = [
    'BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'UID:long', 'DTSTART;VALUE=DATE:20260110',
    'DTEND;VALUE=DATE:20260113', 'RRULE:FREQ=MONTHLY;COUNT=4', 'SUMMARY:Long', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:long', 'RECURRENCE-ID;VALUE=DATE:20260210', 'STATUS:CANCELLED', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:long', 'RECURRENCE-ID;VALUE=DATE:20260310', 'DTSTART;VALUE=DATE:20260311',
    'DURATION:P2D', 'SUMMARY:moved', 'END:VEVENT', 'END:VCALENDAR'
  ].join('\n');
  const [regular, moved] = calendar.parseIcs(text, '', ['gregory']);
  assert.ok(calendar.occurs(regular,'2026-01-12',[]));
  assert.ok(!calendar.occurs(regular,'2026-01-13',[]));
  assert.ok(!calendar.occurs(regular,'2026-02-11',[]));
  assert.ok(!calendar.occurs(regular,'2026-03-10',[]));
  assert.ok(calendar.occurs(moved,'2026-03-12',[]));
  assert.ok(calendar.occurs(regular,'2026-04-10',[]));
  assert.ok(!calendar.occurs(regular,'2026-05-10',[]));
});
