#!/usr/bin/node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { parseIcs } = require('./CalendarImport.cjs');
const { daysInRange } = require('./CalendarRecurrence.cjs');

const builtin = ['gregory', 'chinese', 'hebrew', 'persian', 'islamic-civil'];
const calendarLocales = new Map([
  ['chinese', 'zh-CN'],
  ['hebrew', 'he-IL'],
  ['persian', 'fa-IR'],
  ['islamic-civil', 'ar-SA']
]);
const dataDir = path.join(process.env.XDG_DATA_HOME || path.join(process.env.HOME, '.local/share'), 'omarchy-timezone-clock');
function database() {
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path.join(dataDir, 'calendar.sqlite'));
  db.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS calendars (id TEXT PRIMARY KEY, definition TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY, date TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', calendar TEXT NOT NULL DEFAULT 'gregory', repeat TEXT NOT NULL DEFAULT 'none', skip TEXT NOT NULL DEFAULT 'omit');
    CREATE TABLE IF NOT EXISTS sources (id INTEGER PRIMARY KEY, name TEXT NOT NULL, source TEXT NOT NULL UNIQUE, enabled INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE IF NOT EXISTS events (source_id INTEGER NOT NULL, uid TEXT NOT NULL, event TEXT NOT NULL, PRIMARY KEY(source_id,uid), FOREIGN KEY(source_id) REFERENCES sources(id) ON DELETE CASCADE);
    PRAGMA foreign_keys=ON;`);
  return db;
}
function definitions(db) {
  return db.prepare('SELECT id, definition FROM calendars ORDER BY id').all().map(r => ({id:r.id, ...JSON.parse(r.definition)}));
}
function customDate(date, def) {
  const day = Temporal.PlainDate.from(date);
  const epoch = Temporal.PlainDate.from(def.epoch);
  let remaining = epoch.until(day, {largestUnit:'days'}).days;
  let year = def.epochYear;
  for (let count = 0; remaining < 0 && count < 20000; count++) {
    year--;
    remaining += customMonths(def, year).reduce((n, m) => n + m.days, 0);
  }
  if (remaining < 0) throw Error('Custom date is outside the supported range');
  for (let count = 0; count < 20000; count++, year++) {
    const months = customMonths(def, year);
    const total = months.reduce((n, m) => n + m.days, 0);
    if (remaining >= total) { remaining -= total; continue; }
    for (const month of months) {
      if (remaining < month.days) return {year, monthCode:month.code, monthName:month.name, day:remaining+1, daysInMonth:month.days};
      remaining -= month.days;
    }
  }
  throw Error('Custom date is outside the supported range');
}
function customMonths(def, year) {
  const months = def.months.map((m, i) => ({code:`M${String(i+1).padStart(2,'0')}`, name:m.name, days:m.days}));
  const leap = def.leap;
  if (leap && ((year - leap.offset) % leap.every + leap.every) % leap.every === 0) {
    if (leap.kind === 'day') months[leap.afterMonth-1].days += leap.days;
    else months.splice(leap.afterMonth, 0, {code:`M${String(leap.afterMonth).padStart(2,'0')}L`, name:leap.name, days:leap.days});
  }
  const exception = def.exceptions && def.exceptions[String(year)];
  if (exception) return exception;
  return months;
}
function validateDefinition(definition) {
  const integerInRange = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
  const label = value => typeof value === 'string' && !!value.trim() && value.length <= 64;
  const validMonth = month => month && label(month.name) && integerInRange(month.days, 1, 60);
  if (!definition || typeof definition.id !== 'string' || !/^[a-z][a-z0-9-]{1,63}$/.test(definition.id)
      || builtin.includes(definition.id) || ['gregorian','islamicc'].includes(definition.id))
    throw Error('Invalid or reserved calendar id');
  if (definition.name !== undefined && !label(definition.name)) throw Error('Invalid calendar name');
  if (definition.locale !== undefined &&
      (typeof definition.locale !== 'string' || !Intl.getCanonicalLocales(definition.locale).length))
    throw Error('Invalid calendar locale');
  if (typeof definition.epoch !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(definition.epoch))
    throw Error('Expected an ISO epoch date (YYYY-MM-DD)');
  Temporal.PlainDate.from(definition.epoch);
  if (!integerInRange(definition.epochYear, -1000000, 1000000) ||
      !Array.isArray(definition.months) || !integerInRange(definition.months.length, 1, 24) ||
      !definition.months.every(validMonth)) throw Error('Invalid calendar year or months');
  const leap = definition.leap;
  if (leap && (!['day','month'].includes(leap.kind) || !integerInRange(leap.every, 1, 1000)
      || !integerInRange(leap.offset, -1000000, 1000000)
      || !integerInRange(leap.afterMonth, 1, definition.months.length)
      || !integerInRange(leap.days, 1, 60) || (leap.kind === 'month' && !label(leap.name))))
    throw Error('Invalid leap rule');
  if (definition.exceptions) {
    if (typeof definition.exceptions !== 'object' || Array.isArray(definition.exceptions))
      throw Error('Expected an object of exception years');
    for (const [year, months] of Object.entries(definition.exceptions)) {
      if (!/^-?(0|[1-9]\d*)$/.test(year) || !integerInRange(+year, -1000000, 1000000)
          || !Array.isArray(months) || !integerInRange(months.length, 1, 25)
          || !months.every(month => validMonth(month) && /^M(?:0[1-9]|1\d|2[0-4])L?$/.test(month.code))
          || new Set(months.map(month => month.code)).size !== months.length)
        throw Error('Invalid exception months for ' + year);
    }
  }
  return definition;
}
const formatters = new Map();
function formatDate(date, calendar, locale, options) {
  const key = JSON.stringify([calendar, locale, options]);
  if (!formatters.has(key))
    formatters.set(key, new Intl.DateTimeFormat(locale, {calendar, timeZone:'UTC', ...options}));
  return formatters.get(key).format(new Date(date + 'T12:00:00Z'));
}

function lunarDay(day) {
  const digits = '〇一二三四五六七八九十';
  if (day <= 10) return '初' + digits[day];
  if (day < 20) return '十' + digits[day - 10];
  if (day === 20) return '二十';
  if (day < 30) return '廿' + digits[day - 20];
  return '三十';
}

function fields(date, calendar, defs, locale = 'zh-CN', format = true) {
  if (builtin.includes(calendar)) {
    const d = Temporal.PlainDate.from(date).withCalendar(calendar);
    const value = {year:d.year, monthCode:d.monthCode, day:d.day, daysInMonth:d.daysInMonth};
    if (format) {
      const language = calendarLocales.get(calendar) || locale;
      value.title = formatDate(date, calendar, language, {year:'numeric', month:'long'});
      if (calendar === 'chinese') {
        value.shortDay = lunarDay(d.day);
        value.text = formatDate(date, calendar, language, {month:'long'}) + value.shortDay;
      } else {
        value.shortDay = formatDate(date, calendar, language, {day:'numeric'});
        value.text = calendar === 'gregory' ? date
          : formatDate(date, calendar, language, {month:'long', day:'numeric'});
      }
    }
    return value;
  }
  const def = defs.find(d => d.id === calendar);
  if (!def) throw Error('Calendar unavailable: ' + calendar);
  const v = customDate(date, def);
  if (!format) return v;
  const language = def.locale || locale;
  const numberFormat = new Intl.NumberFormat(language, {useGrouping:false});
  const yearName = numberFormat.format(v.year);
  const dayName = numberFormat.format(v.day);
  const zh = /^zh\b/.test(language);
  return { ...v, text: zh ? `${yearName}年${v.monthName}${dayName}日` : `${v.monthName} ${dayName}, ${yearName}`,
    title: zh ? `${yearName}年${v.monthName}` : `${v.monthName} ${yearName}`,
    shortDay: dayName };
}

function shift(date, days) { return Temporal.PlainDate.from(date).add({days}).toString(); }

function month(date, primary, secondary, defs, locale = 'zh-CN', weekStart = 0) {
  const current = fields(date, primary, defs, locale);
  const first = shift(date, 1 - current.day);
  const firstDow = (Temporal.PlainDate.from(first).dayOfWeek - weekStart + 7) % 7;
  const start = shift(first, -firstDow);
  const weeks = Math.ceil((firstDow + current.daysInMonth) / 7);
  const cells = Array.from({length:weeks * 7}, (_, i) => {
    const iso = shift(start, i);
    const mainDate = fields(iso, primary, defs, locale);
    const secondDate = secondary ? fields(iso, secondary, defs, locale) : null;
    let secondLine = '';
    if (secondDate) {
      secondLine = secondary === 'chinese' || secondDate.day === 1 ? secondDate.text : secondDate.shortDay;
      if (secondary === 'gregory' && secondDate.day === 1)
        secondLine = formatDate(iso, secondary, locale, {month:'short', day:'numeric'});
    }
    return {
      date:iso,
      outside:mainDate.monthCode !== current.monthCode || mainDate.year !== current.year,
      primary:primary === 'chinese' ? mainDate.text : mainDate.shortDay,
      secondary:secondLine,
      primaryDate:mainDate.text,
      secondaryDate:secondDate?.text || ''
    };
  });
  return {cells, previous:shift(first, -1), next:shift(first, current.daysInMonth), title:current.title, first};
}

function occurs(record, date, defs) {
  return daysInRange(record, date, date, (day, calendar) => fields(day, calendar, defs, undefined, false)).has(date);
}

function readLocalFile(input) {
  if (typeof input !== 'string' || !input.trim()) throw Error('Choose a local file');
  const file = fs.realpathSync(path.resolve(input.trim()));
  const stat = fs.statSync(file);
  if (!stat.isFile() || stat.size > 4 * 1024 * 1024) throw Error('Choose a regular file smaller than 4 MiB');
  return {file, text:fs.readFileSync(file, 'utf8')};
}

function monthWithEntries(db, req, defs) {
  const view = month(req.date, req.primary, req.secondary, defs, req.locale, req.weekStart);
  const notes = db.prepare('SELECT * FROM notes ORDER BY id').all();
  const events = db.prepare('SELECT events.event,sources.source FROM events JOIN sources ON sources.id=events.source_id ORDER BY sources.name,events.uid').all()
    .filter(row => !(req.hiddenSources || []).includes(row.source)).map(row => JSON.parse(row.event));
  const dates = new Map(view.cells.map(cell => [cell.date, cell.items = []]));
  const cache = new Map();
  const readFields = (date, calendar) => {
    const key = calendar + '/' + date;
    if (!cache.has(key)) cache.set(key, fields(date, calendar, defs, undefined, false));
    return cache.get(key);
  };
  for (const record of [...notes, ...events]) {
    const occurrences = daysInRange(record, view.cells[0].date, view.cells.at(-1).date, readFields);
    for (const date of occurrences) dates.get(date).push(record);
  }
  return view;
}

function main(req) {
  const ids = req.calendars || [];
  if (req.action === 'format' && ids.every(id => builtin.includes(id)))
    return {values:ids.map(id => fields(req.date, id, [], req.locale).text)};
  const db = database();
  try {
    return run(db, req);
  } finally {
    db.close();
  }
}

function run(db, req) {
  const defs = definitions(db);
  const known = [...builtin, ...defs.map(d => d.id)];
  if (req.action==='catalog') return {calendars:[...builtin.map(id=>({id,name:id})),
    ...defs.map(d=>({id:d.id,name:d.name||d.id,custom:true}))],
    sources:db.prepare('SELECT id,name,source FROM sources ORDER BY name, id').all()};
  if (req.action==='format') return {values:req.calendars.map(id=>fields(req.date,id,defs,req.locale).text)};
  if (req.action==='month') return monthWithEntries(db, req, defs);
  if (req.action==='saveNote') {
    if (!req.date || !req.title?.trim() || !known.includes(req.calendar) || !['none','yearly','monthly'].includes(req.repeat) || !['omit','backward','forward'].includes(req.skip || 'omit')) throw Error('Invalid note');
    Temporal.PlainDate.from(req.date); fields(req.date,req.calendar,defs);
    if (req.id) db.prepare('UPDATE notes SET date=?,title=?,body=?,calendar=?,repeat=?,skip=? WHERE id=?').run(req.date,req.title.trim(),req.body||'',req.calendar,req.repeat,req.skip || 'omit',req.id);
    else db.prepare('INSERT INTO notes(date,title,body,calendar,repeat,skip) VALUES(?,?,?,?,?,?)').run(req.date,req.title.trim(),req.body||'',req.calendar,req.repeat,req.skip || 'omit');
    return {ok:true};
  }
  if (req.action==='deleteNote') { db.prepare('DELETE FROM notes WHERE id=?').run(req.id); return {ok:true}; }
  if (req.action==='previewCalendar' || req.action==='importCalendar') {
    const d = validateDefinition(JSON.parse(readLocalFile(req.path).text));
    const samples = [d.epoch, shift(d.epoch, 1), shift(d.epoch, 60)]
      .map(date => ({date, value:fields(date, d.id, [d], req.locale).text}));
    if (req.action === 'previewCalendar') return {name:d.name || d.id, samples};
    db.prepare('INSERT INTO calendars(id,definition) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET definition=excluded.definition').run(d.id,JSON.stringify(d)); return {ok:true};
  }
  if (req.action==='previewIcs' || req.action==='importIcs') {
    const {file, text} = readLocalFile(req.path);
    const events = parseIcs(text, req.binding, known);
    if (req.action === 'previewIcs') {
      return {count:events.length, samples:events.slice(0, 5).map(event => ({
        title:event.title, date:event.start, calendar:event.calendar, binding:event.binding
      }))};
    }
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('INSERT INTO sources(name,source) VALUES(?,?) ON CONFLICT(source) DO UPDATE SET name=excluded.name').run(path.basename(file),file);
      const id=db.prepare('SELECT id FROM sources WHERE source=?').get(file).id;
      db.prepare('DELETE FROM events WHERE source_id=?').run(id);
      const add=db.prepare('INSERT INTO events(source_id,uid,event) VALUES(?,?,?)');
      for (const e of events) add.run(id,e.key,JSON.stringify(e));
      db.exec('COMMIT'); return {ok:true,count:events.length};
    } catch(e) { db.exec('ROLLBACK'); throw e; }
  }
  throw Error('Unknown action');
}
if (require.main === module) {
  try { process.stdout.write(JSON.stringify(main(JSON.parse(process.argv[2])))+'\n'); }
  catch(e) { process.stdout.write(JSON.stringify({error:e.message})+'\n'); process.exitCode=1; }
}
module.exports = { main, fields, month, parseIcs, occurs, customDate, validateDefinition };
