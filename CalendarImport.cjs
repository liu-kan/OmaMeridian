'use strict';

const { dateValue, distance, parseRule } = require('./CalendarRecurrence.cjs');
const calendarAliases = new Map([['gregorian', 'gregory'], ['islamicc', 'islamic-civil']]);

function textValue(value) {
  return value.replace(/\\([nN,;\\])/g, (_, c) => c.toLowerCase() === 'n' ? '\n' : c);
}

function property(line) {
  const match = /^((?:[^":]|"[^"]*")+):(.*)$/.exec(line);
  if (!match) throw Error('Invalid iCalendar content line');
  const [name, ...parameters] = match[1].match(/(?:[^;"]|"[^"]*")+/g);
  return {
    key: name.toUpperCase(),
    isDate: parameters.some(value => /^VALUE="?DATE"?$/i.test(value)),
    value: match[2]
  };
}

function readEvents(text) {
  const lines = text.replace(/^\uFEFF/, '').replace(/(?:\r\n|\n|\r)[ \t]/g, '').split(/\r\n|\n|\r/);
  const stack = [];
  const events = [];
  let event;
  let root = false;
  for (const line of lines) {
    if (!line) continue;
    const { key, value, isDate } = property(line);
    if (key === 'BEGIN') {
      const component = value.toUpperCase();
      if (!stack.length) {
        if (root || component !== 'VCALENDAR') throw Error('Expected one VCALENDAR');
        root = true;
      }
      if (stack.length === 1 && component === 'VEVENT') event = {};
      stack.push(component);
    } else if (key === 'END') {
      if (stack.pop() !== value.toUpperCase()) throw Error('Mismatched iCalendar components');
      if (event && stack.length === 1) {
        events.push(event);
        event = null;
      }
    } else if (!stack.length) throw Error('Content outside VCALENDAR');
    else if (stack.length === 1 && key === 'CALSCALE' && value.toUpperCase() !== 'GREGORIAN')
      throw Error('Use Gregorian date values and set RSCALE in the recurrence rule');
    else if (event && stack.length === 2) {
      if (['RDATE', 'EXDATE'].includes(key)) {
        if (!isDate) throw Error('Only all-day recurrence dates are supported');
        event[key] = (event[key] || []).concat(value.split(',').map(dateValue));
      } else if (['DTSTART', 'DTEND', 'RECURRENCE-ID'].includes(key)) {
        if (!isDate) throw Error('Only all-day events are supported');
        if (event[key]) throw Error('Repeated ' + key);
        event[key] = dateValue(value);
      } else if (['UID', 'SUMMARY', 'DESCRIPTION', 'RRULE', 'SEQUENCE', 'STATUS', 'DURATION'].includes(key)) {
        if (event[key] !== undefined) throw Error('Repeated ' + key);
        event[key] = value;
      }
    }
  }
  if (stack.length || !root) throw Error('Incomplete iCalendar file');
  return events;
}

function eventDuration(event) {
  if (event.DURATION && event.DTEND) throw Error('Use either DTEND or DURATION');
  let length = event.DTEND ? distance(event.DTSTART, event.DTEND) : 1;
  if (event.DURATION) {
    const duration = /^P(?:(\d+)W|(\d+)D)$/.exec(event.DURATION.toUpperCase());
    if (!duration) throw Error('Expected all-day DURATION');
    length = duration[1] ? 7 * Number(duration[1]) : Number(duration[2]);
  }
  if (length < 1 || length > 3660) throw Error('Event duration out of range');
  return length;
}

function parseIcs(text, binding, known) {
  if (binding && !known.includes(binding)) throw Error('Unknown calendar: ' + binding);
  const entries = new Map();
  for (const event of readEvents(text)) {
    if (!event.UID?.trim() || event.UID.length > 1024) throw Error('VEVENT requires a UID');
    const key = JSON.stringify([event.UID, event['RECURRENCE-ID'] || '']);
    if (!entries.has(key) || Number(event.SEQUENCE || 0) >= Number(entries.get(key).SEQUENCE || 0))
      entries.set(key, event);
  }

  const exceptions = new Map();
  const primary = new Map();
  const eventList = [];
  for (const [key, event] of entries) {
    const recurrenceId = event['RECURRENCE-ID'];
    if (recurrenceId) {
      const dates = exceptions.get(event.UID) || [];
      dates.push(recurrenceId);
      exceptions.set(event.UID, dates);
    } else primary.set(event.UID, event);

    if (event.STATUS?.toUpperCase() === 'CANCELLED') continue;
    if (!event.DTSTART) throw Error('VEVENT requires DTSTART: ' + event.UID);
    const rule = event.RRULE ? parseRule(event.RRULE) : null;
    if (recurrenceId && rule) throw Error('Recurring overrides are not supported');
    const declared = rule?.RSCALE?.toLowerCase();
    const scale = calendarAliases.get(declared) || declared;
    const supported = known.includes(scale) ? scale
      : scale?.startsWith('x-') && known.includes(scale.slice(2)) ? scale.slice(2) : '';
    if (rule && declared && !supported && !binding) throw Error('Choose a calendar for ' + declared);
    eventList.push({
      key, uid: event.UID, recurrenceId, start: event.DTSTART, duration: eventDuration(event),
      title: textValue(event.SUMMARY || event.UID).slice(0, 512),
      body: textValue(event.DESCRIPTION || '').slice(0, 8192),
      rule, calendar: rule ? supported || binding || 'gregory' : 'gregory',
      binding: rule ? supported ? 'declared' : binding ? 'manual' : 'default' : 'fixed',
      declared: declared || '', rdates: event.RDATE || [], exdates: event.EXDATE || []
    });
  }

  return eventList.filter(event =>
    !event.recurrenceId || primary.get(event.uid)?.STATUS?.toUpperCase() !== 'CANCELLED')
    .map(event => {
      if (!event.recurrenceId) event.exdates.push(...(exceptions.get(event.uid) || []));
      return event;
    });
}

module.exports = { parseIcs };
