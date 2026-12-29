// The time as text: 12 or 24 hours from the card option `clock_format`, else from the Home Assistant user profile.

// Pure: true = AM/PM. `format` is the card option ("auto", "12", "24"); the profile has "language", "system", "12" or "24".
// "system" asks the browser (no language given), like Home Assistant itself does.
export function uses12Hours(format, locale, language) {
  const f = String(format) === "12" || String(format) === "24" ? String(format) : (locale || {}).time_format;
  if (f === "12" || f === "24") return f === "12";
  const lang = f === "system" ? undefined : (locale || {}).language || language || undefined;
  return !!new Intl.DateTimeFormat(lang, { hour: "numeric" }).resolvedOptions().hour12;
}

// [{ type, value }], so the card can write AM/PM smaller than the digits. h23: midnight is 00:05, not 24:05.
export function clockParts(d, format, locale, language) {
  const lang = (locale || {}).language || language || undefined;
  const cycle = uses12Hours(format, locale, language) ? "h12" : "h23";
  return new Intl.DateTimeFormat(lang, { hour: "2-digit", minute: "2-digit", hourCycle: cycle }).formatToParts(d);
}
export const clockText = (...a) => clockParts(...a).map((p) => p.value).join("");
export const clockHTML = (...a) => clockParts(...a).map((p) => (p.type === "dayPeriod" ? `<span class="ap">${p.value.replace(/[&<>]/g, "")}</span>` : p.value)).join("");

// The narrow labels of the forecast chart: "3 AM", or "03:00" with 24 hours.
export function hourText(d, format, locale, language) {
  if (!uses12Hours(format, locale, language)) return clockText(d, format, locale, language);
  return new Intl.DateTimeFormat((locale || {}).language || language || undefined, { hour: "numeric", hourCycle: "h12" }).format(d);
}
