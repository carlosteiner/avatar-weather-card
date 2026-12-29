// Avatar Weather Card - visual editor for the Lovelace card (opens from "Edit" on the card).
// Every field is a small ha-form of its own, so it looks like the other cards and follows the theme, with a round "i" next to it:
// the explanations are only there, not on the page (as in the Avatar Weather panel).
// The global settings (weather sources, times of day, pictures, prompts) live in the Avatar Weather panel in the sidebar;
// the editor only covers what is specific to this one card.
const DEFAULTS = { layout: "cards", clock_size: 1, clock_format: "auto", music_controls: true, pause_grace: 30, height: 420, avatar_x: 0.74, avatar_size: 0.74, show_clock: true, show_details: true, show_forecast: true, tap_popup: true, show_picture: false };

const ACTIVE = "__active";   // the choice "the active set" (stored as no image_set at all)

const bool = { boolean: {} }, text = { text: {} };
const pick = (options) => ({ select: { mode: "dropdown", options: options.map(([value, label]) => ({ value, label })) } });
const slider = (min, max, step, unit) => ({ number: { min, max, step, mode: "slider", ...(unit ? { unit_of_measurement: unit } : {}) } });
const entity = (domain, device_class) => ({ entity: { domain, ...(device_class ? { device_class } : {}) } });

// [title, fields]; a field = [name, label, selector, help]. The first group has no title and is always open.
const GROUPS = [
  ["", [
    ["name", "Name", text, "Shown small above the clock. Leave empty for none."],
    ["image_set", "Picture set", pick([[ACTIVE, "The active set"]]), "<b>The active set</b> follows the choice made in the Avatar Weather panel, <i>Settings</i>. Pick another one to give this card its own character."],
    ["layout", "Layout", pick([["cards", "Cards"], ["classic", "Classic"]]), "<b>Cards</b>: glass panels with icons.<br><b>Classic</b>: plain text on the sky."],
    ["height", "Height", slider(200, 900, 10, "px"), "Everything in the card scales with it."],
  ]],
  ["Clock", [
    ["show_clock", "Clock and date", bool, "The big clock with today's date."],
    ["clock_format", "Time format", pick([["auto", "Automatic"], ["24", "24 hours"], ["12", "12 hours (AM/PM)"]]), "<b>Automatic</b> follows the time format in the profile of the user logged in on the display."],
    ["clock_size", "Size", slider(0.5, 2, 0.05), "Clock and date: 0.5 = half, 2 = double."],
  ]],
  ["Weather", [
    ["show_details", "Humidity and wind", bool, "Shown next to the temperature."],
    ["show_forecast", "Tomorrow", bool, "Tomorrow's weather and, in the cards layout, the next hour."],
    ["tap_popup", "Pop-up on tap", bool, "A tap on the card opens the forecast, or the queue while music plays (Sonos)."],
    ["forecast_entity", "Forecast from", entity("weather"), "Leave empty to use the weather source with the most weight."],
    ["temperature_entity", "Temperature sensor", entity("sensor", "temperature"), "<p>Replaces the temperature in this card: the number <b>and</b> the outfit of the avatar. Handy for a thermometer of your own, such as one on the balcony.</p><p>Leave empty to use the weather sources of the Avatar Weather panel.</p>"],
    ["humidity_entity", "Humidity sensor", entity("sensor", "humidity"), "Replaces only the number shown, not the picture. Leave empty to use the weather sources."],
  ]],
  ["Avatar", [
    ["avatar_x", "Position", slider(0.1, 0.9, 0.05), "From left to right: 0.5 = centred, 0.74 = on the right."],
    ["avatar_size", "Size", slider(0.4, 1, 0.02), "Height of the avatar as a fraction of the card."],
    ["show_picture", "Show the picture name", bool, "Writes at the bottom which picture was chosen and why. For testing."],
  ]],
  ["Music", [
    ["media_player", "Media player", entity("media_player"), "While it plays, the card shows the cover, the track and the avatar in the armchair. Leave empty for no music view."],
    ["music_controls", "Buttons", bool, "Previous, play/pause, next, mute and volume."],
    ["pause_grace", "Stay after a pause", { number: { min: 0, max: 300, step: 5, mode: "box", unit_of_measurement: "s" } }, "Seconds before the weather comes back."],
  ]],
];
const SENSOR = [
  ["entity", "Sensor", entity("sensor")],
  ["label", "Label", text, "Leave empty for the name of the sensor."],
  ["icon", "Icon", pick([["thermometer", "Thermometer"], ["humidity", "Humidity"], ["wind", "Wind"], ["pressure", "Pressure"]]), "Leave empty to choose it from the kind of sensor."],
  ["unit", "Unit", text, "Leave empty for the unit of the sensor."],
];
const SENSORS_HELP = "Up to three panels under the forecast. They do not change the avatar or the temperature above.";

const attr = (x) => String(x).replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));
const info = (about, html) => `<button type="button" class="i" aria-label="${attr("Help: " + about)}" data-help="${attr(html)}">i</button>`;

const CSS = `
  :host { display:block }
  .f { display:flex; align-items:center; gap:4px; margin:10px 0 } .f ha-form { flex:1; min-width:0 } .f[hidden] { display:none }
  details { border-top:1px solid var(--divider-color); padding:2px 0 } summary { cursor:pointer; padding:12px 0; font-weight:500 }
  details[open] { padding-bottom:8px } .sub { margin:14px 0 0; font-weight:500; color:var(--secondary-text-color) }
  button.i { all:unset; box-sizing:border-box; position:relative; display:inline-flex; align-items:center; justify-content:center; width:18px; height:18px; margin:0 4px; border:1.5px solid currentColor; border-radius:50%;
  font:italic 700 12px/1 Georgia, "Times New Roman", serif; color:var(--secondary-text-color); vertical-align:middle; cursor:pointer; flex:none }
  button.i::after { content:""; position:absolute; inset:-9px } button.i:hover, button.i:focus-visible { color:var(--primary-color) } button.i:focus-visible { outline:2px solid var(--primary-color); outline-offset:2px }
  .tip { position:fixed; inset:auto; margin:0; box-sizing:border-box; width:max-content; max-width:min(380px, calc(100vw - 16px)); max-height:60vh; overflow:auto; padding:12px 14px; border:1px solid var(--divider-color); border-radius:10px;
  background:var(--card-background-color,#fff); color:var(--primary-text-color); font-size:14px; line-height:1.45; box-shadow:0 6px 24px rgba(0,0,0,.35); overflow-wrap:anywhere }
  .tip p { margin:0 0 8px } .tip > :last-child { margin-bottom:0 } .tip ul, .tip ol { margin:0 0 8px; padding-left:20px }
`;

// The config without empty values and without the defaults, so the YAML stays short. sensor_1..3 of the form become the `sensors` list.
export function cleanConfig(value, type) {
  const out = { type }, sensors = [];
  Object.keys(value || {}).forEach((k) => {
    const v = value[k];
    if (/^sensor_\d$/.test(k)) {
      if (v && v.entity) { const x = { entity: v.entity }; ["label", "icon", "unit"].forEach((f) => { if (v[f]) x[f] = v[f]; }); sensors.push(x); }
      return;
    }
    if (k === "sensors") return;
    if (k === "image_set" && v === ACTIVE) return;
    if (v === undefined || v === null || v === "") return;
    if (k in DEFAULTS && (typeof DEFAULTS[k] === "boolean" ? v === DEFAULTS[k] : typeof DEFAULTS[k] === "number" ? Number(v) === DEFAULTS[k] : v === DEFAULTS[k])) return;   // only what differs from the defaults
    if (v === false && !(k in DEFAULTS)) return;
    out[k] = v;
  });
  if (sensors.length) out.sensors = sensors;
  return out;
}

class AvatarWeatherCardEditor extends HTMLElement {
  setConfig(config) {
    this._config = config || {};
    this._render();
  }

  set hass(hass) {
    const first = !this._hass;
    this._hass = hass;
    (this._fields || []).forEach((f) => { f.form.hass = hass; });
    if (first) this._loadSets();
  }

  // The picture sets for the dropdown (administrators only: the editor is for them anyway).
  async _loadSets() {
    try {
      const r = await this._hass.callWS({ type: "avatar_weather_card/sets_list" });
      const act = r.sets.find((x) => x.id === r.active);
      this._sets = [[ACTIVE, `The active set (${(act || {}).name || r.active})`],
        ...r.sets.filter((x) => x.id !== r.active).map((x) => [x.id, `${x.name} (${x.count} pictures)`]),
        ...(act ? [[r.active, `${act.name} (the active one, fixed)`]] : [])];
      this._render();
    } catch (err) { /* an older integration without sets: the dropdown keeps its single choice */ }
  }

  // One field: its form and its "i". `sensor` = "sensor_1".. for the fields of an extra sensor.
  _field(box, [name, label, selector, help], sensor) {
    const row = document.createElement("div"), form = document.createElement("ha-form");
    row.className = "f"; row.innerHTML = help ? info(label, help) : ""; row.prepend(form); box.appendChild(row);
    form.schema = [{ name, selector }];
    form.computeLabel = () => label;
    form.computeHelper = () => "";
    form.addEventListener("value-changed", (ev) => {
      ev.stopPropagation();
      const v = (ev.detail.value || {})[name];
      if (sensor) this._value[sensor] = { ...this._value[sensor], [name]: v }; else this._value[name] = v;
      this._config = cleanConfig(this._value, this._config.type || "custom:avatar-weather-card");
      this.dispatchEvent(new CustomEvent("config-changed", { detail: { config: this._config }, bubbles: true, composed: true }));
      this._render();
    });
    this._fields.push({ name, sensor, row, form });
  }

  _build() {
    const root = this.attachShadow({ mode: "open" });
    root.innerHTML = `<style>${CSS}</style>`;
    this._fields = [];
    const group = (title, help) => {
      const box = document.createElement(title ? "details" : "div");
      if (title) box.innerHTML = `<summary>${title}${help ? " " + info(title, help) : ""}</summary>`;
      root.appendChild(box);
      return box;
    };
    GROUPS.forEach(([title, fields]) => { const box = group(title); fields.forEach((f) => this._field(box, f)); });
    const box = group("Extra sensors", SENSORS_HELP);
    [1, 2, 3].forEach((n) => {
      box.insertAdjacentHTML("beforeend", `<div class="sub">Sensor ${n}</div>`);
      SENSOR.forEach((f) => this._field(box, f, `sensor_${n}`));
    });
    this._initHelp(root);
  }

  // The "i" buttons: one bubble for all of them, in the top layer. A click elsewhere, Esc or the same "i" closes it.
  _initHelp(root) {
    let was = null;   // the button whose bubble was open when the pointer went down: the browser closes the bubble before the click arrives
    const close = () => { if (this._tip) this._tip.remove(); this._tip = null; };
    root.addEventListener("pointerdown", () => { was = this._tip && this._tip.matches(":popover-open") ? this._tip._for : null; }, true);
    root.addEventListener("click", (e) => {
      const b = e.target.closest && e.target.closest("button.i"), again = b && b === was; was = null;
      if (!b) return;
      e.preventDefault(); e.stopPropagation();
      close();
      if (again) return;
      const tip = (this._tip = document.createElement("div"));
      tip.className = "tip"; tip.setAttribute("popover", "auto"); tip.setAttribute("role", "note"); tip._for = b;
      tip.innerHTML = b.dataset.help;
      root.appendChild(tip);
      tip.showPopover();
      const a = b.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight, below = a.bottom + 8;
      tip.style.left = Math.max(8, Math.min(document.documentElement.clientWidth - w - 8, a.left - 12)) + "px";
      tip.style.top = Math.max(8, below + h > window.innerHeight - 8 && a.top - h - 8 > 0 ? a.top - h - 8 : Math.min(below, window.innerHeight - h - 8)) + "px";
    }, true);
    this._onScroll = (e) => { if (this._tip && e.target !== this._tip) close(); };
    if (this.isConnected) this.connectedCallback();
  }
  connectedCallback() { if (this._onScroll) window.addEventListener("scroll", this._onScroll, true); }
  disconnectedCallback() { if (this._onScroll) window.removeEventListener("scroll", this._onScroll, true); }

  _render() {
    if (!this._fields) this._build();
    const list = Array.isArray(this._config.sensors) ? this._config.sensors : [];
    const val = (this._value = { ...DEFAULTS, image_set: ACTIVE, ...this._config });
    val.clock_format = String(val.clock_format);   // 24 without quotes in the YAML is a number
    [1, 2, 3].forEach((n) => { val[`sensor_${n}`] = list[n - 1] || {}; });
    const set = this._config.image_set;
    const sets = this._sets && (this._sets.some(([v]) => v === set) || !set ? this._sets : [...this._sets, [set, `${set} (not found)`]]);
    this._fields.forEach(({ name, sensor, row, form }) => {
      const from = sensor ? val[sensor] : val;
      if (name === "image_set" && sets) form.schema = [{ name, selector: pick(sets) }];
      form.hass = this._hass;
      form.data = { [name]: from[name] };
      row.hidden = !!sensor && name !== "entity" && !from.entity;   // label, icon and unit only once a sensor is chosen
    });
  }
}

customElements.define("avatar-weather-card-editor", AvatarWeatherCardEditor);
