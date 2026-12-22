// Times of day: the start of the night, the optional times:  node tests/test_moments.mjs
import assert from "assert";
import fs from "fs";
const src = fs.readFileSync(new URL("../custom_components/avatar_weather_card/frontend/selector.js", import.meta.url));
const { createSelector } = await import("data:text/javascript;base64," + src.toString("base64"));
const at = (sel, day, hm) => { const [h, m] = hm.split(":").map(Number); // December 2026: 18 = Friday
  return sel.foldMoment(sel.momentOf({ isDay: h >= 8 && h < 17 }, new Date(2026, 11, day, h, m))); };
const check = (sel, rows) => rows.forEach(([day, hm, want]) => assert.equal(at(sel, day, hm), want, `Dec ${day} ${hm}`));

check(createSelector({ moments: { NIGHT: "01:00" } }), [[16, "18:30", "evening"], [16, "23:30", "evening"], [17, "00:30", "evening"], [17, "01:00", "night"], [17, "05:00", "earlymorning"]]);
check(createSelector({ moments: { NIGHT: "22:00" } }), [[16, "18:30", "evening"], [16, "21:59", "evening"], [16, "22:00", "night"], [17, "00:00", "night"], [17, "04:59", "night"], [17, "05:00", "earlymorning"]]);
// weekdays 22:00, weekend 02:00
check(createSelector({ moments: { NIGHT: "22:00" }, freeMoments: { NIGHT: "02:00" } }), [
  [18, "22:30", "night"], [19, "00:30", "night"], [19, "03:00", "night"],        // Friday to Saturday: no evening in the middle of the night
  [19, "23:00", "evening"], [20, "01:30", "evening"], [20, "02:00", "night"],     // Saturday to Sunday
  [20, "23:00", "evening"], [21, "01:30", "evening"], [21, "02:00", "night"], [21, "22:00", "night"]]);
// weekdays 01:00, weekend 23:00
check(createSelector({ moments: { NIGHT: "01:00" }, freeMoments: { NIGHT: "23:00" } }), [
  [18, "23:30", "evening"], [19, "00:30", "evening"], [19, "01:00", "night"], [19, "23:00", "night"], [20, "00:30", "night"], [21, "00:30", "night"]]);

// optional times of day. Sun: up 8:00-17:00, evening 60 minutes after the sunset, golden hour 60 minutes
const mo = { MORNING: "08:30", MIDDAY: "12:00", AFTERNOON: "14:00", LATEEVENING: "21:00", NIGHT: "23:00" };
const sunAt = (h) => ({ isDay: h >= 8 && h < 17, solar: h === 16 ? "sunset" : null, sunset: 1020 });
const day = (extraMoments) => { const s = createSelector({ moments: mo, duskOffset: 60, extraMoments });
  return [9, 12, 14, 16, 17, 18, 21, 23].map((h) => s.want({}, { ...sunAt(h), temp: 20, condition: "sunny" }, new Date(2026, 11, 16, h, 0)).moment); };
assert.deepEqual(day([]), ["morning", "morning", "afternoon", "afternoon", "afternoon", "evening", "evening", "night"]);
assert.deepEqual(day(["midday", "goldenhour", "lateevening"]), ["morning", "midday", "afternoon", "goldenhour", "goldenhour", "evening", "lateevening", "night"]);
assert.deepEqual(day(["goldenhour"]), ["morning", "morning", "afternoon", "goldenhour", "goldenhour", "evening", "evening", "night"]);

// with only the 195 pictures of a complete set, switching the optional times on changes nothing
const slots = {}, five = ["earlymorning", "morning", "afternoon", "evening", "night"];
for (const wk of ["", "_weekend"]) for (const m of five) {
  for (const t of ["cold", "chilly", "mild", "warm", "hot"]) for (const k of ["clear", "cloudy", "rain", "snow"]) if ((k !== "snow" || t === "cold") && (m !== "night" || k !== "cloudy")) slots[`${t}_${k}_${m}${wk}`] = {};
  for (const t of ["cold", "mild", "hot"]) slots[`music_${t}_${m}${wk}`] = {};
}
for (const m of five) slots[`xmas_${m}`] = {};
const fold = { midday: "morning", goldenhour: "afternoon", lateevening: "evening" }, any = createSelector({ events: { xmas: ["12-25", "12-25"] } });
let n = 0;
for (const m of Object.keys(fold)) for (const temp of ["cold", "chilly", "mild", "warm", "hot"]) for (const sky of ["clear", "cloudy", "rain", "snow"]) for (const weekend of [false, true]) for (const event of [null, "xmas"]) for (const music of [false, true]) {
  const w = { event, temp, hum: "any", sky, weekend };
  assert.equal(any.choose(slots, { ...w, moment: m }, music, "").name, any.choose(slots, { ...w, moment: fold[m] }, music, "").name, `${m} ${temp} ${sky} ${weekend} ${event} ${music}`); n++;
}
assert.equal(any.choose({ ...slots, mild_clear_midday: {} }, { event: null, temp: "mild", hum: "any", sky: "clear", weekend: false, moment: "midday" }, false, "").name, "mild_clear_midday");
console.log("moments OK,", n, "fallbacks");
