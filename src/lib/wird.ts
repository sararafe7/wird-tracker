/** Total pages in the standard Madinah mushaf */
export const TOTAL_PAGES = 604;

/** The wird day ends at this local hour (around Fajr), not at midnight */
export const DAY_START_HOUR = 5;

export interface Member {
  id: string;
  groupId: string;
  name: string;
  daily: number; // pages per day
  startPage: number; // page she was at before her first record, 1..TOTAL_PAGES
  hideAmount: boolean; // the screenshot table shows «—» instead of her pages
  daysOnly: boolean; // no daily pages: only her reading days count (no pages, from/to or khatmas)
}

/** One recorded day: value multiplies her daily pages; 0 counts the day without moving pages */
export interface WirdRecord {
  memberId: string;
  date: string; // YYYY-MM-DD wird day
  value: number;
  daily: number; // her daily pages when recorded, so later changes keep history intact
}

/** A page range; a wird that passes the last page splits into two */
export type Span = { from: number; to: number };

export interface DayView {
  record: WirdRecord | null;
  spans: Span[]; // what she read (recorded) or what is due (not recorded)
  page: number; // page she starts the day on
}

export function clampDaily(daily: number): number {
  return Math.min(TOTAL_PAGES, Math.max(1, Math.round(daily)));
}

export function clampPage(page: number): number {
  return Math.min(TOTAL_PAGES, Math.max(1, Math.round(page)));
}

// Avoid float drift from values like 0.3 when summing pages
const tidy = (x: number) => Math.round(x * 1e6) / 1e6;

export const recordPages = (r: WirdRecord) => tidy(r.value * r.daily);

/** Mushaf page holding an absolute offset (pages read since page 1 of the first khatma) */
function pageAt(offset: number): number {
  return (Math.floor(offset) % TOTAL_PAGES) + 1;
}

/** Pages touched when reading `pages` from `offset`, split at each khatma boundary */
export function spansAt(offset: number, pages: number): Span[] {
  if (pages <= 0) return [];
  const first = Math.floor(offset) + 1;
  const last = Math.max(first, Math.ceil(tidy(offset + pages)));
  const out: Span[] = [];
  for (let a = first; a <= last; ) {
    const base = Math.floor((a - 1) / TOTAL_PAGES) * TOTAL_PAGES;
    const b = Math.min(last, base + TOTAL_PAGES);
    out.push({ from: a - base, to: b - base });
    a = b + 1;
  }
  return out;
}

function memberRecords(records: WirdRecord[], memberId: string): WirdRecord[] {
  return records.filter((r) => r.memberId === memberId);
}

function offsetBefore(member: Member, records: WirdRecord[], date: string): number {
  let offset = member.startPage - 1;
  for (const r of memberRecords(records, member.id)) {
    if (r.date < date) offset += recordPages(r);
  }
  return tidy(offset);
}

export function dayView(member: Member, records: WirdRecord[], date: string): DayView {
  const record = memberRecords(records, member.id).find((r) => r.date === date) ?? null;
  // Days only: whether she read, never which pages
  if (member.daysOnly) return { record, spans: [], page: 0 };
  const offset = offsetBefore(member, records, date);
  const pages = record ? recordPages(record) : member.daily;
  return { record, spans: spansAt(offset, pages), page: pageAt(offset) };
}

/** Completed khatmas across all her records */
export function khatmat(member: Member, records: WirdRecord[]): number {
  if (member.daysOnly) return 0;
  const total = memberRecords(records, member.id).reduce((sum, r) => sum + recordPages(r), 0);
  return Math.floor(tidy(member.startPage - 1 + total) / TOTAL_PAGES);
}

/** Days with any record (including 0) and pages read, within [from, to] inclusive */
export function stats(
  records: WirdRecord[],
  memberId: string,
  from: string,
  to: string,
): { days: number; pages: number } {
  const inRange = memberRecords(records, memberId).filter((r) => r.date >= from && r.date <= to);
  return {
    days: inRange.length,
    pages: tidy(inRange.reduce((sum, r) => sum + recordPages(r), 0)),
  };
}

export function setRecord(
  records: WirdRecord[],
  member: Member,
  date: string,
  value: number,
): WirdRecord[] {
  const existing = records.find((r) => r.memberId === member.id && r.date === date);
  const record: WirdRecord = {
    memberId: member.id,
    date,
    value: Math.max(0, value),
    daily: existing?.daily ?? member.daily,
  };
  return [...records.filter((r) => r !== existing), record].sort((a, b) =>
    a.date.localeCompare(b.date),
  );
}

export function removeRecord(records: WirdRecord[], memberId: string, date: string): WirdRecord[] {
  return records.filter((r) => !(r.memberId === memberId && r.date === date));
}

export function localDate(d = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** The wird day for a moment: before DAY_START_HOUR it still belongs to the previous day */
export function wirdDate(now = new Date()): string {
  const d = new Date(now);
  if (d.getHours() < DAY_START_HOUR) d.setDate(d.getDate() - 1);
  return localDate(d);
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + days);
  return localDate(d);
}

/** Day names in the app's spelling (with shadda), Sunday first; date formatting would drop it */
const DAY_NAMES = ["الأحد", "الإثنين", "الثّلاثاء", "الأربعاء", "الخميس", "الجمعة", "السّبت"];

export function dayName(date: string): string {
  return DAY_NAMES[dateValue(date).getDay()];
}

/** Midday on a YYYY-MM-DD date, safe for formatting in any time zone offset */
export function dateValue(date: string): Date {
  return new Date(`${date}T12:00:00`);
}

/** The Friday on or before this date (Friday itself stays) */
export function fridayOnOrBefore(date: string): string {
  return addDays(date, -((dateValue(date).getDay() + 2) % 7));
}

export interface MonthStats {
  month: string; // YYYY-MM
  days: number; // days with a record, including 0
  pages: number;
  from: number | null; // first page she read that month; null if she read no pages
  to: number | null; // last page she read that month
  khatmat: number; // khatmas completed during the month
}

/**
 * After all her recorded readings: the last page she reached (null before any pages), and the page
 * her next wird starts from. `reached` matches the end of the latest month in monthHistory.
 */
export function progress(
  member: Member,
  records: WirdRecord[],
): { reached: number | null; next: number } {
  if (member.daysOnly) return { reached: null, next: 0 };
  let offset = member.startPage - 1;
  let reached: number | null = null;
  for (const r of memberRecords(records, member.id).sort((a, b) => a.date.localeCompare(b.date))) {
    const spans = spansAt(offset, recordPages(r));
    if (spans.length > 0) reached = spans[spans.length - 1].to;
    offset = tidy(offset + recordPages(r));
  }
  return { reached, next: pageAt(offset) };
}

/** Her readings month by month, newest first */
export function monthHistory(member: Member, records: WirdRecord[]): MonthStats[] {
  const mine = memberRecords(records, member.id).sort((a, b) => a.date.localeCompare(b.date));
  const months = new Map<string, MonthStats>();
  let offset = member.startPage - 1;
  for (const r of mine) {
    const key = r.date.slice(0, 7);
    const m = months.get(key) ?? {
      month: key,
      days: 0,
      pages: 0,
      from: null,
      to: null,
      khatmat: 0,
    };
    m.days += 1;
    // Days only: the month counts days, nothing about pages
    if (!member.daysOnly) {
      const spans = spansAt(offset, recordPages(r));
      if (spans.length > 0) {
        m.from ??= spans[0].from;
        m.to = spans[spans.length - 1].to;
      }
      const before = Math.floor(offset / TOTAL_PAGES);
      offset = tidy(offset + recordPages(r));
      m.pages = tidy(m.pages + recordPages(r));
      m.khatmat += Math.floor(offset / TOTAL_PAGES) - before;
    }
    months.set(key, m);
  }
  return [...months.values()].reverse();
}

/** Sunday that starts the week (Sunday to Saturday) holding this date */
export function weekStart(date: string): string {
  return addDays(date, -dateValue(date).getDay());
}

export interface WeekStar {
  member: Member;
  number: number; // her position in the group, as in the table
  days: number;
}

/**
 * Members to celebrate for the week starting on `start`: everyone who read on at least `min` days
 * (0 counts as a day), most days first. `anyRead` tells an empty week from one where nobody
 * reached the minimum.
 */
export function weekStars(
  members: Member[],
  records: WirdRecord[],
  start: string,
  min: number,
): { stars: WeekStar[]; anyRead: boolean } {
  const end = addDays(start, 6);
  const ranked = members
    .map((member, i) => ({
      member,
      number: i + 1,
      days: stats(records, member.id, start, end).days,
    }))
    .filter((s) => s.days > 0)
    .sort((a, b) => b.days - a.days || a.number - b.number);
  return { stars: ranked.filter((s) => s.days >= min), anyRead: ranked.length > 0 };
}

const HIJRI_LOCALE = "ar-u-ca-islamic-umalqura-nu-latn";
const HIJRI_ERA = "هـ";

/** Hijri month names as browsers spell them, with the shadda the app's spelling uses */
const HIJRI_MONTH_SPELLING: Record<string, string> = {
  محرم: "محرّم",
  "ربيع الأول": "ربيع الأوّل",
  شوال: "شوّال",
  "ذو الحجة": "ذو الحجّة",
};

/** Umm al-Qura Hijri day, month name and year, or null where the browser lacks that calendar */
function hijriParts(date: string): { day: string; month: string; year: string } | null {
  try {
    const format = new Intl.DateTimeFormat(HIJRI_LOCALE, {
      day: "numeric",
      month: "long",
      year: "numeric",
    });
    // Browsers without the calendar silently fall back to Gregorian; never show that as Hijri
    if (format.resolvedOptions().calendar !== "islamic-umalqura") return null;
    const parts = format.formatToParts(dateValue(date));
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
    const month = get("month");
    return { day: get("day"), month: HIJRI_MONTH_SPELLING[month] ?? month, year: get("year") };
  } catch {
    return null;
  }
}

/** e.g. "16 جمادى الأولى 1448 هـ", or "16 جمادى الأولى" without the year; "" if unavailable */
export function hijriDate(date: string, withYear = true): string {
  const h = hijriParts(date);
  if (!h) return "";
  return withYear ? `${h.day} ${h.month} ${h.year} ${HIJRI_ERA}` : `${h.day} ${h.month}`;
}

/** A Hijri date range, e.g. "14–20 جمادى الأولى 1448 هـ"; "" if unavailable */
export function hijriRange(start: string, end: string): string {
  const a = hijriParts(start);
  const b = hijriParts(end);
  if (!a || !b) return "";
  if (a.month === b.month && a.year === b.year) {
    return `${a.day}–${b.day} ${a.month} ${a.year} ${HIJRI_ERA}`;
  }
  const from = a.year === b.year ? `${a.day} ${a.month}` : `${a.day} ${a.month} ${a.year}`;
  return `${from} – ${b.day} ${b.month} ${b.year} ${HIJRI_ERA}`;
}
