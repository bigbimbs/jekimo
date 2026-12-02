import { useTranslation } from "react-i18next";

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 24 * 3600],
  ["month", 30 * 24 * 3600],
  ["week", 7 * 24 * 3600],
  ["day", 24 * 3600],
  ["hour", 3600],
  ["minute", 60],
  ["second", 1],
];

export function formatRelative(locale: string, iso: string, now = Date.now()): string {
  const seconds = Math.round((Date.parse(iso) - now) / 1000);
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  for (const [unit, size] of UNITS) {
    if (Math.abs(seconds) >= size || unit === "second") return rtf.format(Math.round(seconds / size), unit);
  }
  return rtf.format(0, "second");
}

const LARGE_UNIT_PAIRS = [
  ["day", 86400000, "hour", 3600000],
  ["hour", 3600000, "minute", 60000],
] as const;
const MINUTES_AND_SECONDS = ["minute", 60000, "second", 1000] as const;

/** Milliseconds under a second, tenths of a second under a minute, then the two largest whole units. */
export function formatDuration(locale: string, ms: number): string {
  const unit = (value: number, name: string, maximumFractionDigits = 0) =>
    new Intl.NumberFormat(locale, { style: "unit", unit: name, unitDisplay: "short", maximumFractionDigits }).format(
      value,
    );
  const milliseconds = Math.max(0, Math.round(ms));
  if (milliseconds < 1000) return unit(milliseconds, "millisecond");
  const tenths = Math.round(milliseconds / 100);
  if (tenths < 600) return unit(tenths / 10, "second", 1);
  const [major, majorSize, minor, minorSize] =
    LARGE_UNIT_PAIRS.find(([, size, , step]) => Math.round(milliseconds / step) * step >= size) ?? MINUTES_AND_SECONDS;
  const total = Math.round(milliseconds / minorSize) * minorSize;
  const majorCount = Math.floor(total / majorSize);
  const minorCount = (total - majorCount * majorSize) / minorSize;
  const parts = minorCount > 0 ? [unit(majorCount, major), unit(minorCount, minor)] : [unit(majorCount, major)];
  return new Intl.ListFormat(locale, { type: "unit", style: "narrow" }).format(parts);
}

export function formatDateTime(locale: string, iso: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "medium" }).format(new Date(iso));
}

/** Date and time with its zone's name, in `timeZone` (an IANA name) or else the viewer's zone. */
export function formatDateTimeWithZone(locale: string, iso: string, timeZone?: string): string {
  const options: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "long" };
  const date = new Date(iso);
  try {
    return new Intl.DateTimeFormat(locale, { ...options, ...(timeZone && { timeZone }) }).format(date);
  } catch {
    // A zone missing from the browser's time zone data falls back to local time, still labelled.
    return new Intl.DateTimeFormat(locale, options).format(date);
  }
}

export function formatNumber(locale: string, value: number, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(locale, options).format(value);
}

/** Intl formatters bound to the active locale. */
export function useFormat() {
  const { i18n } = useTranslation();
  const locale = i18n.language;
  return {
    relative: (iso: string) => formatRelative(locale, iso),
    dateTime: (iso: string) => formatDateTime(locale, iso),
    dateTimeWithZone: (iso: string, timeZone?: string) => formatDateTimeWithZone(locale, iso, timeZone),
    number: (value: number, options?: Intl.NumberFormatOptions) => formatNumber(locale, value, options),
    duration: (ms: number) => formatDuration(locale, ms),
  };
}
