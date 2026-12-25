import type { Memo } from './businessMemory';

// Calendar providers may sync events elsewhere. Export only a generic alarm.
export function alarmStart(item: Memo, now = new Date()) {
  if (item.done || !item.due || !/^\d{4}-\d\d-\d\d(?:T\d\d:\d\d)?$/.test(item.due)) return;
  const start = new Date((item.due.includes('T') ? item.due : item.due + 'T08:00') + ':00Z');
  return +start > +now ? start : undefined;
}

export function calendarEvent(item: Memo, now = new Date()) {
  const start = alarmStart(item, now);
  if (!start) return;
  const uid = crypto.randomUUID();
  const stamp = (date: Date) => date.toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Depotek//OURY//FR',
    'BEGIN:VEVENT',
    'UID:' + uid + '@depotek',
    'DTSTAMP:' + stamp(now),
    'DTSTART:' + stamp(start),
    'DURATION:PT10M',
    'SUMMARY:Consulter OURY',
    'CLASS:PRIVATE',
    'BEGIN:VALARM',
    'TRIGGER:PT0S',
    'ACTION:DISPLAY',
    'DESCRIPTION:Consulter OURY',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}
export function downloadAlarm(item: Memo) {
  const event = calendarEvent(item);
  if (!event) return;
  const url = URL.createObjectURL(new Blob([event], { type: 'text/calendar;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'OURY.ics';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
