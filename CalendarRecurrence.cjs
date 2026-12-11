'use strict';

const weekdays = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
const frequencies = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'];
const ruleKeys = ['FREQ', 'RSCALE', 'SKIP', 'INTERVAL', 'COUNT', 'UNTIL',
  'BYMONTH', 'BYMONTHDAY', 'BYDAY', 'BYSETPOS', 'WKST'];
const iso = date => date.withCalendar('iso8601').toString();
const plus = (date, days) => iso(Temporal.PlainDate.from(date).add({ days }));
const distance = (from, to) => Temporal.PlainDate.from(from)
  .until(Temporal.PlainDate.from(to)).days;

function dateValue(value) {
  if (!/^\d{8}$/.test(value)) throw Error('Expected an all-day date (YYYYMMDD)');
  return iso(Temporal.PlainDate.from(value));
}

function listOfIntegers(text, max, unsigned = false) {
  const parts = text.split(',');
  if (parts.some(part => !/^[+-]?\d+$/.test(part))) throw Error('Invalid recurrence number');
  const values = parts.map(Number);
  if (values.some(value => !value || Math.abs(value) > max || (unsigned && value < 1)))
    throw Error('Recurrence number out of range');
  return values;
}

function parseRule(text) {
  const rule = {};
  for (const part of text.toUpperCase().split(';')) {
    const match = /^([A-Z]+)=(.+)$/.exec(part);
    if (!match || !ruleKeys.includes(match[1]) || Object.hasOwn(rule, match[1]))
      throw Error('Unsupported or invalid recurrence part: ' + part);
    rule[match[1]] = match[2];
  }
  if (!frequencies.includes(rule.FREQ)) throw Error('Unsupported recurrence frequency');
  for (const key of ['INTERVAL', 'COUNT']) {
    if (rule[key] && (!/^\d+$/.test(rule[key]) || !Number.isSafeInteger(+rule[key]) || +rule[key] < 1))
      throw Error('Invalid ' + key);
  }
  if (rule.UNTIL) dateValue(rule.UNTIL);
  if (rule.UNTIL && rule.COUNT) throw Error('A rule cannot set both COUNT and UNTIL');
  if (rule.RSCALE && !/^[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(rule.RSCALE)) throw Error('Invalid RSCALE');
  if (rule.SKIP && !['OMIT', 'BACKWARD', 'FORWARD'].includes(rule.SKIP)) throw Error('Invalid SKIP');
  if (rule.WKST && !weekdays.includes(rule.WKST)) throw Error('Invalid WKST');
  if (rule.BYMONTH && !rule.BYMONTH.split(',').every(value => /^(0?[1-9]|[12]\d)L?$/.test(value)))
    throw Error('Invalid BYMONTH');
  if (rule.BYMONTHDAY) {
    listOfIntegers(rule.BYMONTHDAY, 120);
    if (rule.FREQ === 'WEEKLY') throw Error('BYMONTHDAY requires a daily, monthly or yearly rule');
  }
  if (rule.BYDAY) {
    for (const value of rule.BYDAY.split(',')) {
      const match = /^([+-]?\d{1,2})?(MO|TU|WE|TH|FR|SA|SU)$/.exec(value);
      if (!match || (match[1] && (!Number(match[1]) || Math.abs(+match[1]) > 53 ||
          !['MONTHLY', 'YEARLY'].includes(rule.FREQ)))) throw Error('Invalid BYDAY');
    }
  }
  if (rule.BYSETPOS) {
    listOfIntegers(rule.BYSETPOS, 366);
    if (!rule.BYMONTH && !rule.BYMONTHDAY && !rule.BYDAY) throw Error('BYSETPOS requires another BY rule');
  }
  return rule;
}

function monthAt(date, fields) {
  const value = fields(date);
  return { first: plus(date, 1 - value.day), length: value.daysInMonth, code: value.monthCode, year: value.year };
}

function yearAt(date, fields) {
  let current = monthAt(date, fields);
  for (;;) {
    const previous = monthAt(plus(current.first, -1), fields);
    if (previous.year !== current.year) break;
    current = previous;
  }
  const months = [];
  const first = current.first;
  const year = current.year;
  while (current.year === year) {
    months.push(current);
    current = monthAt(plus(current.first, current.length), fields);
  }
  return { first, next: current.first, months };
}

function shiftInvalidDay(month, day, policy) {
  const index = day > 0 ? day - 1 : month.length + day;
  if (index >= 0 && index < month.length) return plus(month.first, index);
  if (policy === 'OMIT') return null;
  if (policy === 'BACKWARD') return plus(month.first, index < 0 ? -1 : month.length - 1);
  return plus(month.first, index < 0 ? 0 : month.length);
}

function monthCandidates(month, rule, anchor, policy) {
  if (rule.BYMONTHDAY) return listOfIntegers(rule.BYMONTHDAY, 120)
    .map(day => shiftInvalidDay(month, day, policy)).filter(Boolean);
  if (rule.BYDAY) return Array.from({ length: month.length }, (_, i) => plus(month.first, i));
  return [shiftInvalidDay(month, anchor.day, policy)].filter(Boolean);
}

function requestedMonths(year, codes, policy, fields) {
  if (!codes) return year.months;
  const months = [];
  for (const code of codes) {
    let chosen = year.months.find(month => month.code === code);
    if (!chosen && policy !== 'OMIT') {
      // Month codes identify the regular month and its leap counterpart.
      // If the leap counterpart is absent, use its adjacent valid month.
      const order = value => Number(value.slice(1, 3)) * 2 + Number(value.endsWith('L'));
      const neighbor = policy === 'BACKWARD'
        ? year.months.findLast(month => order(month.code) < order(code))
        : year.months.find(month => order(month.code) > order(code));
      chosen = neighbor || monthAt(policy === 'BACKWARD' ? plus(year.first, -1) : year.next, fields);
    }
    if (chosen) months.push(chosen);
  }
  return months;
}

function matchesWeekday(date, tokens, rangeStart, length) {
  const weekday = weekdays[Temporal.PlainDate.from(date).dayOfWeek - 1];
  const offset = distance(rangeStart, date);
  return tokens.some(token => {
    if (!token.endsWith(weekday)) return false;
    const ordinal = Number(token.slice(0, -2));
    return !ordinal || (ordinal > 0 ? Math.floor(offset / 7) + 1 === ordinal
      : -Math.floor((length - 1 - offset) / 7) - 1 === ordinal);
  });
}

function* occurrences(record, readFields, rangeStart, rangeEnd) {
  const start = record.date || record.start;
  yield start;
  const rule = record.rule || (record.repeat && record.repeat !== 'none'
    ? { FREQ: record.repeat.toUpperCase(), SKIP: (record.skip || 'omit').toUpperCase() } : null);
  if (!rule) return;
  const calendar = record.calendar || 'gregory';
  const fields = date => readFields(date, calendar);
  const anchor = fields(start);
  const codes = rule.BYMONTH?.split(',').map(value => 'M' + value.padStart(value.endsWith('L') ? 3 : 2, '0'));
  const byDay = rule.BYDAY?.split(',');
  const policy = rule.SKIP || 'OMIT';
  const interval = +(rule.INTERVAL || 1);
  const count = +(rule.COUNT || Infinity);
  const until = rule.UNTIL ? dateValue(rule.UNTIL) : rangeEnd;
  const horizon = until < rangeEnd ? until : rangeEnd;
  const week = rule.FREQ === 'WEEKLY';
  const day = rule.FREQ === 'DAILY';
  const year = rule.FREQ === 'YEARLY';
  const weekOffset = (Temporal.PlainDate.from(start).dayOfWeek - 1 - weekdays.indexOf(rule.WKST || 'MO') + 7) % 7;
  let cursor = week ? plus(start, -weekOffset) : day ? start
    : year ? yearAt(start, fields).first : monthAt(start, fields).first;
  let generated = 1;
  const seen = new Set([start]);
  if ((week || day) && !rule.COUNT) {
    const step = interval * (week ? 7 : 1);
    cursor = plus(cursor, Math.max(0, Math.floor(distance(cursor, rangeStart) / step)) * step);
  }
  for (let period = 0; cursor <= plus(horizon, 1) && generated < count; period++) {
    if (period > 250000) throw Error('Recurrence spans too many periods');
    let candidates = [];
    let next;
    if (week || day) {
      const length = week ? 7 : 1;
      candidates = Array.from({ length }, (_, i) => plus(cursor, i)).filter(date => {
        const value = fields(date);
        if (codes && !codes.includes(value.monthCode)) return false;
        if (rule.BYMONTHDAY && !listOfIntegers(rule.BYMONTHDAY, 120).some(number =>
          value.day === (number > 0 ? number : value.daysInMonth + number + 1))) return false;
        if (byDay) return matchesWeekday(date, byDay, cursor, length);
        return !week || date === plus(cursor, weekOffset);
      });
      next = plus(cursor, interval * length);
    } else if (year) {
      const yearData = yearAt(cursor, fields);
      const months = requestedMonths(yearData, codes || (!byDay && !rule.BYMONTHDAY ? [anchor.monthCode] : null), policy, fields);
      candidates = months.flatMap(month => monthCandidates(month, rule, anchor, policy).filter(date => {
        if (!byDay) return true;
        return codes ? matchesWeekday(date, byDay, month.first, month.length)
          : matchesWeekday(date, byDay, yearData.first, distance(yearData.first, yearData.next));
      }));
      next = yearData.next;
      for (let index = 1; index < interval && next <= horizon; index++) next = yearAt(next, fields).next;
    } else {
      const month = monthAt(cursor, fields);
      if (!codes || codes.includes(month.code)) candidates = monthCandidates(month, rule, anchor, policy)
        .filter(date => !byDay || matchesWeekday(date, byDay, month.first, month.length));
      next = plus(month.first, month.length);
      for (let index = 1; index < interval && next <= horizon; index++) next = plus(next, fields(next).daysInMonth);
    }
    candidates = [...new Set(candidates)].sort();
    if (rule.BYSETPOS) candidates = [...new Set(listOfIntegers(rule.BYSETPOS, 366)
      .map(position => candidates.at(position > 0 ? position - 1 : position)).filter(Boolean))].sort();
    for (const date of candidates) {
      if (date < start || date > horizon || seen.has(date)) continue;
      seen.add(date);
      generated++;
      if (date >= rangeStart) yield date;
      if (generated >= count) break;
    }
    cursor = next;
  }
}

function daysInRange(record, start, end, fields) {
  const length = record.duration || 1;
  const earliest = plus(start, 1 - length);
  const starts = new Set([...occurrences(record, fields, earliest, end), ...(record.rdates || [])]);
  const days = new Set();
  for (const date of starts) {
    if (date < earliest || date > end || (record.exdates || []).includes(date)) continue;
    for (let offset = 0; offset < length; offset++) {
      const day = plus(date, offset);
      if (day > end) break;
      if (day >= start) days.add(day);
    }
  }
  return days;
}

module.exports = { dateValue, parseRule, daysInRange, distance };
