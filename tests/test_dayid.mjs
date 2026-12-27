// The names of the special days:  node tests/test_dayid.mjs
import assert from "node:assert";
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../custom_components/avatar_weather_card/frontend/selector.js", import.meta.url), "utf8");
const { dayId } = await import("data:text/javascript," + encodeURIComponent(src));
const CASES = { Geburtstag: "geburtstag", birthday: "birthday", new_year2: "new_year2", _x_: "_x_", "  Mamas Geburtstag ": "mamas_geburtstag", "Mädchentag": "maedchentag", "Ma\u0308dchen": "maedchen",
  "Fête d'été": "fete_d_ete", "Straßenfest!": "strassenfest", "Día-Niño": "dia_nino", "生日": "", "": "", ["A".repeat(40)]: "a".repeat(32) };
for (const [a, b] of Object.entries(CASES)) { assert.strictEqual(dayId(a), b, a); assert.strictEqual(dayId(b), b); }
console.log("ALL OK");
