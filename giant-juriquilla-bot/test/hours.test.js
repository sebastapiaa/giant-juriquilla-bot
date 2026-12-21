import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  scheduleContext, hoursSummary, localParts, holidayName, hoursFor, dayInfo,
  parseSpecialHours, upcomingSpecialHours, SPECIAL_HOURS,
} from '../src/hours.js';

const ctx = iso => scheduleContext(new Date(iso));
const NONE = new Map(); // no special dates, so weekday/holiday logic is tested alone

test('summary line matches the shop hours', () => {
  assert.equal(hoursSummary(), 'Lunes a viernes 10:00 am–8:00 pm · Sábado 9:00 am–5:00 pm · Domingo cerrado');
});

test('weekday is computed in Mexico City time, not UTC', () => {
  // 02:30 UTC Saturday is still Friday 8:30 pm in Querétaro.
  assert.equal(localParts(new Date('2026-11-07T02:30:00Z')).weekday, 5);
});

test('friday afternoon: open, closes 8 pm, tomorrow saturday 9-5', () => {
  const c = ctx('2026-11-06T21:17:00Z');
  assert.match(c, /Hoy es viernes\. La tienda está ABIERTA; hoy cerramos a las 8:00 pm/);
  assert.match(c, /Mañana \(sábado, 7 de noviembre\): abrimos 9:00 am – 5:00 pm/);
});

test('saturday after close: next opening is monday', () => {
  const c = ctx('2026-11-07T23:30:00Z');
  assert.match(c, /Hoy es sábado\. La tienda está CERRADA ya por hoy/);
  assert.match(c, /Mañana \(domingo, 8 de noviembre\): cerrado/);
  assert.match(c, /Próxima apertura: el lunes, 9 de noviembre a las 10:00 am/);
});

test('sunday: closed all day, opens tomorrow', () => {
  const c = ctx('2026-11-08T18:00:00Z');
  assert.match(c, /Hoy es domingo\. La tienda está CERRADA todo el día \(los domingos no abrimos\)/);
  assert.match(c, /Próxima apertura: mañana lunes, 9 de noviembre a las 10:00 am/);
});

test('before opening: closed, opens later today', () => {
  const c = ctx('2026-11-09T14:30:00Z');
  assert.match(c, /CERRADA todavía; hoy abrimos a las 10:00 am y cerramos a las 8:00 pm/);
  assert.match(c, /Próxima apertura: hoy lunes, 9 de noviembre a las 10:00 am/);
});

test('statutory holidays are closed in any year', () => {
  assert.equal(holidayName({ year: 2026, month: 11, day: 16 }), 'Día de la Revolución'); // 3rd Monday
  assert.equal(holidayName({ year: 2027, month: 11, day: 15 }), 'Día de la Revolución');
  assert.equal(holidayName({ year: 2026, month: 11, day: 20 }), null); // the historical date, a Friday
  assert.equal(holidayName({ year: 2027, month: 2, day: 1 }), 'Día de la Constitución'); // 1st Monday
  assert.equal(holidayName({ year: 2027, month: 3, day: 15 }), 'Natalicio de Benito Juárez'); // 3rd Monday
  for (const [m, d] of [[1, 1], [5, 1], [9, 16], [12, 25]]) assert.ok(holidayName({ year: 2030, month: m, day: d }));
  assert.equal(hoursFor({ year: 2030, month: 12, day: 25, weekday: 3 }, NONE), null);
});

test('monday 16 nov 2026 (Revolución): closed all day, opens tuesday', () => {
  const c = ctx('2026-11-16T17:00:00Z');
  assert.match(c, /Hoy es lunes\. La tienda está CERRADA todo el día: hoy es día festivo \(Día de la Revolución\)/);
  assert.match(c, /Mañana \(martes, 17 de noviembre\): abrimos 10:00 am – 8:00 pm/);
  assert.match(c, /Próxima apertura: mañana martes, 17 de noviembre a las 10:00 am/);
});

test('day before a holiday says tomorrow is closed and skips it for the next opening', () => {
  const c = ctx('2026-11-15T18:00:00Z'); // domingo
  assert.match(c, /Mañana \(lunes, 16 de noviembre\): cerrado, es día festivo \(Día de la Revolución\)/);
  assert.match(c, /Próxima apertura: el martes, 17 de noviembre a las 10:00 am/);
});

test('CLOSED_DATES / "=cerrado" add one-off closures', () => {
  const extra = parseSpecialHours('2026-11-19=cerrado', '2026-11-18');
  assert.deepEqual([...extra.keys()], ['2026-11-19', '2026-11-18']);
  assert.equal(dayInfo({ year: 2026, month: 11, day: 18, weekday: 3 }, extra).closedReason, 'cierre programado');
  const c = scheduleContext(new Date('2026-11-18T18:00:00Z'), extra);
  assert.match(c, /CERRADA todo el día \(cierre programado, hoy no abrimos\)/);
  assert.match(c, /Mañana \(jueves, 19 de noviembre\): cerrado\./);
  assert.match(c, /Próxima apertura: el viernes, 20 de noviembre a las 10:00 am/);
});

test('SPECIAL_HOURS env parsing: ranges, cerrado, padding, bad entries skipped', () => {
  const m = parseSpecialHours('2027-01-06=9:30-14:00, 2027-01-07=cerrado ,garbage,2027-1-9=10:00-11:00,2027-01-08=10am-6pm');
  assert.deepEqual([...m.entries()], [
    ['2027-01-06', { open: '09:30', close: '14:00' }],
    ['2027-01-07', null],
  ]);
});

test('built-in year-end 2026 hours match the published poster', () => {
  assert.deepEqual([...SPECIAL_HOURS.entries()], [
    ['2026-12-24', { open: '10:00', close: '18:00' }],
    ['2026-12-25', null],
    ['2026-12-26', { open: '10:00', close: '16:00' }],
    ['2026-12-31', { open: '10:00', close: '18:00' }],
    ['2027-01-01', null],
    ['2027-01-02', { open: '10:00', close: '16:00' }],
  ]);
});

test('24 dec (thursday): special close at 6 pm, tomorrow Navidad closed', () => {
  const c = ctx('2026-12-24T18:00:00Z'); // 12:00 local
  assert.match(c, /Hoy es jueves\. La tienda está ABIERTA; hoy cerramos a las 6:00 pm \(horario especial de temporada\)/);
  assert.match(c, /Mañana \(viernes, 25 de diciembre\): cerrado, es día festivo \(Navidad\)/);
  assert.match(c, /Próxima apertura: el sábado, 26 de diciembre a las 10:00 am/);
});

test('24 dec at 7 pm: already closed because of the special hours, not open until 8', () => {
  const c = ctx('2026-12-25T01:00:00Z'); // 19:00 local on the 24th
  assert.match(c, /CERRADA ya por hoy \(hoy cerramos a las 6:00 pm \(horario especial de temporada\)\)/);
});

test('26 dec (saturday): opens 10 not 9, closes 4 not 5', () => {
  const c = ctx('2026-12-26T15:30:00Z'); // 09:30 local — a normal Saturday would be open
  assert.match(c, /CERRADA todavía; hoy abrimos a las 10:00 am y cerramos a las 4:00 pm \(horario especial de temporada\)/);
});

test('1 jan: closed for Año Nuevo, next opening is sat 2 jan at 10', () => {
  const c = ctx('2027-01-01T18:00:00Z');
  assert.match(c, /CERRADA todo el día: hoy es día festivo \(Año Nuevo\)/);
  assert.match(c, /Mañana \(sábado, 2 de enero\): abrimos 10:00 am – 4:00 pm \(horario especial de temporada\)/);
  assert.match(c, /Próxima apertura: mañana sábado, 2 de enero a las 10:00 am/);
});

test('the upcoming special-hours line lists the whole season and drops past dates', () => {
  const line = upcomingSpecialHours(new Date('2026-12-20T18:00:00Z'));
  assert.match(line, /jue 24 de dic 10:00 am–6:00 pm/);
  assert.match(line, /vie 25 de dic cerrado/);
  assert.match(line, /sáb 26 de dic 10:00 am–4:00 pm/);
  assert.match(line, /jue 31 de dic 10:00 am–6:00 pm/);
  assert.match(line, /vie 1 de ene cerrado/);
  assert.match(line, /sáb 2 de ene 10:00 am–4:00 pm/);
  assert.match(ctx('2026-12-20T18:00:00Z'), /Horario especial de temporada .*24 de dic/);
  // From 27 Dec the Christmas dates are gone, the New Year ones remain.
  const later = upcomingSpecialHours(new Date('2026-12-27T18:00:00Z'));
  assert.doesNotMatch(later, /24 de dic|25 de dic|26 de dic/);
  assert.match(later, /31 de dic/);
  // Far outside the season nothing is listed and the line is omitted.
  assert.equal(upcomingSpecialHours(new Date('2027-03-01T18:00:00Z')), '');
  assert.doesNotMatch(ctx('2027-03-01T18:00:00Z'), /Horario especial/);
});
