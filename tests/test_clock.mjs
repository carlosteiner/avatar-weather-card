// 12 or 24 hours on the clock (issue #6):  node tests/test_clock.mjs
import assert from "node:assert";
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../custom_components/avatar_weather_card/frontend/clock.js", import.meta.url), "utf8");
const { uses12Hours, clockText, clockHTML, hourText } = await import("data:text/javascript," + encodeURIComponent(src));
const en = (time_format) => ({ language: "en", time_format }), de = (time_format) => ({ language: "de", time_format });
const system = !!new Intl.DateTimeFormat(undefined, { hour: "numeric" }).resolvedOptions().hour12;
assert.equal(uses12Hours("auto", en("language")), true);
assert.equal(uses12Hours("auto", de("language")), false);
assert.equal(uses12Hours(undefined, en("24")), false);
assert.equal(uses12Hours(undefined, de("12")), true);
assert.equal(uses12Hours("auto", en("system")), system);
assert.equal(uses12Hours("auto", de("system")), system);
assert.equal(uses12Hours("24", en("12")), false);   // the card wins over the profile
assert.equal(uses12Hours(12, de("24")), true);      // a number in the YAML
assert.equal(uses12Hours("auto", undefined, "de"), false);
const t = new Date(2026, 11, 28, 19, 21), m = new Date(2026, 11, 28, 0, 5);
assert.equal(clockText(t, "24", en("language")), "19:21");
assert.match(clockText(t, "12", en("24")), /^07:21\sPM$/);
assert.equal(clockText(m, "24", en("language")), "00:05");
assert.match(clockText(m, "12", en("language")), /^12:05\sAM$/);
assert.match(clockHTML(t, "12", en("24")), /^07:21\s<span class="ap">PM<\/span>$/);
const h = new Date(2026, 11, 28, 3, 0);
assert.match(hourText(h, "12", en("24")), /^3\sAM$/);
assert.equal(hourText(h, "24", en("12")), "03:00");
console.log("ALL OK (system = " + (system ? 12 : 24) + " hours)");
