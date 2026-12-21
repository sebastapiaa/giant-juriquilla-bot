// Opening-hours arithmetic, done in code so the model never has to work out
// "what day is it, are we open, when do we open next" by itself. The model has
// no clock and reasons badly about dates; it only paraphrases what this says.

const TZ = process.env.TIMEZONE || 'America/Mexico_City';

// 0 = domingo … 6 = sábado. null = cerrado. 24h clock, local time.
// Keep in sync with nothing: knowledge.js builds its "Horario" line from this.
export const HOURS = {
  0: null,
  1: { open: '10:00', close: '20:00' },
  2: { open: '10:00', close: '20:00' },
  3: { open: '10:00', close: '20:00' },
  4: { open: '10:00', close: '20:00' },
  5: { open: '10:00', close: '20:00' },
  6: { open: '09:00', close: '17:00' },
};

// Dates whose hours differ from the weekday norm, or one-off closures.
// Value: { open, close } or null (cerrado). These win over everything else.
//
// Built in: the holiday-season hours the shop publishes each December. Past
// dates are harmless; refresh the list when the shop announces the next one.
// Without a deploy, add or override dates from Railway:
//   SPECIAL_HOURS="2026-12-24=10:00-18:00,2027-01-06=cerrado"
//   CLOSED_DATES="2027-02-15,2027-02-16"        (plain closures, same effect as =cerrado)
export const SPECIAL_HOURS = new Map([
  ['2026-12-24', { open: '10:00', close: '18:00' }],
  ['2026-12-25', null],
  ['2026-12-26', { open: '10:00', close: '16:00' }],
  ['2026-12-31', { open: '10:00', close: '18:00' }],
  ['2027-01-01', null],
  ['2027-01-02', { open: '10:00', close: '16:00' }],
]);

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const RANGE_RE = /^(\d{1,2}:\d{2})-(\d{1,2}:\d{2})$/;

// "2026-12-24=10:00-18:00,2027-01-06=cerrado" -> Map. Malformed entries are
// skipped and logged rather than taking the bot down.
export function parseSpecialHours(spec = '', closedList = '') {
  const out = new Map();
  for (const raw of (spec || '').split(',')) {
    const entry = raw.trim();
    if (!entry) continue;
    const [date, value = ''] = entry.split('=').map(s => s.trim());
    const m = RANGE_RE.exec(value);
    if (!DATE_RE.test(date) || (!m && !/^cerrado$/i.test(value))) {
      console.warn(`[hours] ignoring malformed SPECIAL_HOURS entry "${entry}"`);
      continue;
    }
    out.set(date, m ? { open: pad(m[1]), close: pad(m[2]) } : null);
  }
  for (const raw of (closedList || '').split(',')) {
    const date = raw.trim();
    if (DATE_RE.test(date)) out.set(date, null);
  }
  return out;
}

function pad(hhmm) { return hhmm.length === 4 ? `0${hhmm}` : hhmm; }

// Effective overrides: built-in list, then Railway on top (Railway wins).
export const OVERRIDES = new Map([
  ...SPECIAL_HOURS,
  ...parseSpecialHours(process.env.SPECIAL_HOURS, process.env.CLOSED_DATES),
]);

// Day-of-month of the n-th given weekday (0=domingo…6=sábado) in year/month (1-12).
function nthWeekday(year, month, weekday, n) {
  const firstDow = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  return 1 + ((weekday - firstDow + 7) % 7) + (n - 1) * 7;
}

export function isoDate({ year, month, day }) {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

// Mexico's statutory holidays (Ley Federal del Trabajo, art. 74), including
// the Monday-observed ones, for any year. The shop closes on all of them.
export function holidayName({ year, month, day }) {
  if (month === 1 && day === 1) return 'Año Nuevo';
  if (month === 2 && day === nthWeekday(year, 2, 1, 1)) return 'Día de la Constitución';
  if (month === 3 && day === nthWeekday(year, 3, 1, 3)) return 'Natalicio de Benito Juárez';
  if (month === 5 && day === 1) return 'Día del Trabajo';
  if (month === 9 && day === 16) return 'Día de la Independencia';
  if (month === 11 && day === nthWeekday(year, 11, 1, 3)) return 'Día de la Revolución';
  if (month === 12 && day === 25) return 'Navidad';
  return null;
}

// Everything about one local date:
//   hours   { open, close } or null
//   special true when a SPECIAL_HOURS / Railway entry applied
//   closedReason  why it is closed, if it is: holiday name or 'cierre programado'
export function dayInfo(parts, overrides = OVERRIDES) {
  const iso = isoDate(parts);
  const holiday = holidayName(parts);
  if (overrides.has(iso)) {
    const hours = overrides.get(iso);
    return { hours, special: true, closedReason: hours ? null : (holiday || 'cierre programado') };
  }
  if (holiday) return { hours: null, special: false, closedReason: holiday };
  return { hours: HOURS[parts.weekday], special: false, closedReason: null };
}

export function hoursFor(parts, overrides = OVERRIDES) {
  return dayInfo(parts, overrides).hours;
}

const DAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const DAY_INDEX = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };

// "20:00" -> "8:00 pm"
export function fmt12(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  const suffix = h < 12 ? 'am' : 'pm';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

function range(h) { return `${fmt12(h.open)}–${fmt12(h.close)}`; }

function minutes(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

// One-line regular schedule for the knowledge base, generated so it can never
// drift from HOURS. Groups consecutive weekdays with identical hours.
export function hoursSummary() {
  const parts = [];
  let i = 1; // start on lunes, wrap to domingo last
  const order = [1, 2, 3, 4, 5, 6, 0];
  while (i < order.length + 1) {
    const d = order[i - 1];
    let j = i;
    const key = JSON.stringify(HOURS[d]);
    while (j < order.length && JSON.stringify(HOURS[order[j]]) === key) j++;
    const first = DAYS[d], last = DAYS[order[j - 1]];
    const label = first === last ? cap(first) : `${cap(first)} a ${last}`;
    parts.push(HOURS[d] ? `${label} ${range(HOURS[d])}` : `${label} cerrado`);
    i = j + 1;
  }
  return parts.join(' · ');
}

function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

// Local wall-clock components of `date` in the shop's timezone.
export function localParts(date = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: TZ, weekday: 'short', year: 'numeric', month: 'numeric', day: 'numeric',
      hour: 'numeric', minute: 'numeric', hour12: false,
    }).formatToParts(date).filter(p => p.type !== 'literal').map(p => [p.type, p.value])
  );
  return {
    weekday: DAY_INDEX[parts.weekday.slice(0, 3).toLowerCase()],
    day: Number(parts.day), month: Number(parts.month), year: Number(parts.year),
    minutes: (Number(parts.hour) % 24) * 60 + Number(parts.minute),
  };
}

function longDate(date) {
  return new Intl.DateTimeFormat('es-MX', {
    timeZone: TZ, weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
  }).format(date);
}

function dayLabel(date) {
  return new Intl.DateTimeFormat('es-MX', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' }).format(date);
}

function shortLabel(date) {
  return new Intl.DateTimeFormat('es-MX', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' }).format(date).replace(/\./g, '');
}

// Special dates from today through the next `days` days, as one line, so the
// bot can answer "¿qué horario tienen en Navidad / fin de año?" outright.
export function upcomingSpecialHours(now = new Date(), overrides = OVERRIDES, days = 45) {
  const items = [];
  for (let i = 0; i <= days; i++) {
    const d = new Date(now.getTime() + i * 24 * 3_600_000);
    const p = localParts(d);
    const iso = isoDate(p);
    if (!overrides.has(iso)) continue;
    const h = overrides.get(iso);
    items.push(`${shortLabel(d)} ${h ? range(h) : 'cerrado'}`);
  }
  return items.join(' · ');
}

// The block injected into the system prompt. Everything the model needs to
// answer "¿están abiertos?", "¿a qué hora cierran?", "¿mañana abren?" is
// stated outright, so it has nothing to compute.
export function scheduleContext(now = new Date(), overrides = OVERRIDES) {
  const today = localParts(now);
  const tomorrowDate = new Date(now.getTime() + 24 * 3_600_000);
  const tomorrow = localParts(tomorrowDate);
  const T = dayInfo(today, overrides);
  const M = dayInfo(tomorrow, overrides);
  const h = T.hours, hT = M.hours;
  const nowTime = new Intl.DateTimeFormat('es-MX', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: true }).format(now);
  const specialNote = T.special && h ? ' (horario especial de temporada)' : '';

  let status;
  if (!h && T.closedReason && T.closedReason !== 'cierre programado') status = `CERRADA todo el día: hoy es día festivo (${T.closedReason}) y no abrimos.`;
  else if (!h && T.closedReason) status = `CERRADA todo el día (cierre programado, hoy no abrimos).`;
  else if (!h) status = `CERRADA todo el día (los ${DAYS[today.weekday]}s no abrimos).`;
  else if (today.minutes < minutes(h.open)) status = `CERRADA todavía; hoy abrimos a las ${fmt12(h.open)} y cerramos a las ${fmt12(h.close)}${specialNote}.`;
  else if (today.minutes < minutes(h.close)) status = `ABIERTA; hoy cerramos a las ${fmt12(h.close)}${specialNote}.`;
  else status = `CERRADA ya por hoy (hoy cerramos a las ${fmt12(h.close)}${specialNote}).`;

  let tomorrowLine;
  if (hT) tomorrowLine = `abrimos ${fmt12(hT.open)} – ${fmt12(hT.close)}${M.special ? ' (horario especial de temporada)' : ''}`;
  else if (M.closedReason && M.closedReason !== 'cierre programado') tomorrowLine = `cerrado, es día festivo (${M.closedReason})`;
  else tomorrowLine = 'cerrado';

  // Next time the doors open, searching forward from now.
  let next = null;
  for (let i = 0; i < 14 && !next; i++) {
    const d = new Date(now.getTime() + i * 24 * 3_600_000);
    const hh = hoursFor(localParts(d), overrides);
    if (!hh) continue;
    if (i === 0 && today.minutes >= minutes(hh.open)) continue;
    next = `${i === 0 ? 'hoy' : i === 1 ? 'mañana' : 'el'} ${dayLabel(d)} a las ${fmt12(hh.open)}`;
  }

  const special = upcomingSpecialHours(now, overrides);
  return [
    `Fecha y hora actual en Juriquilla, Querétaro: ${longDate(now)}, ${nowTime}`,
    `Hoy es ${DAYS[today.weekday]}. La tienda está ${status}`,
    `Mañana (${dayLabel(tomorrowDate)}): ${tomorrowLine}.`,
    `Próxima apertura: ${next}.`,
    `Horario general: ${hoursSummary()}. Cerramos en días festivos oficiales.`,
    ...(special ? [`Horario especial de temporada (estas fechas sustituyen al horario general): ${special}.`] : []),
    `Usa SIEMPRE estos datos tal cual para cualquier pregunta sobre fecha, día, hora, si estamos abiertos o a qué hora abrimos/cerramos. NO calcules el día de la semana ni el horario tú mismo. Los mensajes anteriores de esta conversación pueden ser de otro día: ignora cualquier fecha, día u horario mencionado antes y usa solo lo de arriba.`,
  ].join('\n');
}
