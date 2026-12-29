// Avatar Weather Card - admin panel: settings, prompts, images.
import { SHARED, parsePrompts, serializePrompts, assemble, sceneOf, baseName, DEFAULT_URL, GUIDE_URL } from "./prompts.js?v=0.3.17";
import { detectColor, isOpaque, cutBackground, featherEdge, eraseStrokes, keepShapes, shape, detectPedestal, groundOnBothSides, hex, rgb } from "./bgcut.js?v=0.3.17";
import { createSelector, aggregateWeather, solarMoment, sunriseMinutes, sunsetMinutes, momentsInUse, MUSIC_TEMPS, dayId } from "./selector.js?v=0.3.17";
import { blobUrl, hydrate, IMAGE_API } from "./authimg.js?v=0.3.17";
const VER = "0.3.17";
// The cells of the Images grid (2026-11-08 reduction): 5 temperatures x 4 skies x 5 moments, snow only when cold, no cloudy at night,
// the same cells on the weekend; music: 3 temperatures x 5 moments x weekday/weekend; special days: <id>_<moment>.
// The finer names (freezing, heatwave, fog, wind, storm, hail, sleet, snowstorm, midday, goldenhour, lateevening) are still valid
// file names and still chosen by the selector, but the grids no longer ask for them. The grids ask for midday, goldenhour and
// lateevening only when they are switched on (options.extra_moments); each adds 41 cells with the three default special days.
const TEMPS = ["cold", "chilly", "mild", "warm", "hot"];
const SKIES = ["clear", "cloudy", "rain", "snow"];
const momLabels = (extra) => { const on = (m) => (extra || []).includes(m); return {
  earlymorning: "Early morning", morning: on("midday") ? "Morning" : "Morning (and midday)", midday: "Midday",
  afternoon: on("goldenhour") ? "Afternoon" : "Afternoon (and golden hour)", goldenhour: "Sunset (golden hour)",
  evening: on("lateevening") ? "Evening" : "Evening (and late evening)", lateevening: "Late evening", night: "Night" }; };
const NIGHT_SKY = { clear: 1, rain: 1, snow: 1 };                    // at night cloudy looks like clear
const plaus = (t, k, m) => (k !== "snow" || t === "cold") && (m !== "night" || NIGHT_SKY[k]);
const nameOf = (temp, sky, mom, wk) => `${temp}_${sky}_${mom}${wk ? "_weekend" : ""}`;
// Every picture name the grids ask for, in the order of the prompt file.
function cellNames(events, extra) {
  const out = [], MOM = momentsInUse(extra);
  for (const wk of [false, true]) for (const m of MOM) for (const t of TEMPS) for (const k of SKIES) if (plaus(t, k, m)) out.push(nameOf(t, k, m, wk));
  for (const wk of [false, true]) for (const t of MUSIC_TEMPS) for (const m of MOM) out.push(`music_${t}_${m}${wk ? "_weekend" : ""}`);
  for (const e of events) for (const m of MOM) out.push(`${e}_${m}`);
  return out;
}
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
// The small round "i" next to a title or a setting: a click shows the explanation (html) in a bubble, see _initHelp.
const info = (about, html) => `<button type="button" class="i" aria-label="${esc("Help: " + about)}" data-help="${esc(html)}">i</button>`;

class AvatarWeatherPanel extends HTMLElement {
  set hass(hass) {
    const first = !this._hass;
    this._hass = hass;
    if (first) this._init(); else if (this._cfg && this._tab === "settings") this._updateResult();
  }
  set narrow(v) { this._narrow = v; }
  set panel(p) { this._panel = p; }

  async _init() {
    this.attachShadow({ mode: "open" });
    hydrate(this.shadowRoot, () => this._hass);   // pictures need the login: <img data-asrc> are filled in as blob URLs
    this._initLightbox();
    this._initHelp();
    try {
      this._cfg = await this._hass.callWS({ type: "avatar_weather_card/config_get" });
    } catch (e) {
      this.shadowRoot.innerHTML = `<p style="padding:24px">Cannot load configuration: ${esc(e.message)}</p>`;
      return;
    }
    this._tab = "settings";
    try { this._lib = await this._hass.callWS({ type: "avatar_weather_card/images_list" }); } catch (e) { this._lib = { slots: {} }; }
    this._render();
  }

  // The "i" buttons: one bubble for all of them, in the top layer (so also above the picture pop-up). A click elsewhere, Esc or the same "i" closes it.
  _initHelp() {
    const root = this.shadowRoot;
    let was = null;   // the button whose bubble was open when the pointer went down: the browser closes the bubble before the click arrives
    root.addEventListener("pointerdown", () => { this._down = true; was = this._tip && this._tip.isConnected && this._tip.matches(":popover-open") ? this._tip._for : null; }, true);
    ["pointerup", "pointercancel"].forEach((n) => window.addEventListener(n, () => { this._down = false; }, true));
    root.addEventListener("click", (e) => {
      const b = e.target.closest && e.target.closest("button.i"), again = b && b === was; was = null;
      if (!b) return;
      e.preventDefault(); e.stopPropagation();
      if (this._tip) this._tip.remove();
      if (again) return;
      const tip = (this._tip = document.createElement("div"));
      tip.className = "tip"; tip.setAttribute("popover", "auto"); tip.setAttribute("role", "note"); tip._for = b;
      tip.innerHTML = b.dataset.help;
      (b.closest("dialog") || root).appendChild(tip);
      tip.showPopover();
      const a = b.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight, below = a.bottom + 8;
      tip.style.left = Math.max(8, Math.min(document.documentElement.clientWidth - w - 8, a.left - 12)) + "px";
      tip.style.top = Math.max(8, below + h > window.innerHeight - 8 && a.top - h - 8 > 0 ? a.top - h - 8 : Math.min(below, window.innerHeight - h - 8)) + "px";
    }, true);
    window.addEventListener("scroll", (e) => { if (this._tip && this._tip.isConnected && e.target !== this._tip) this._tip.remove(); }, true);
  }

  // A small pop-up with a message and OK.
  _note(title, html) {
    const d = document.createElement("dialog");
    d.className = "note"; d.setAttribute("aria-label", title);
    d.innerHTML = `<h3>${esc(title)}</h3>${html}<p><button type="button" autofocus>OK</button></p>`;
    d.querySelector("button").onclick = () => d.close();
    d.onclose = () => d.remove();
    this.shadowRoot.appendChild(d);
    d.showModal();
  }

  // Special-day names with characters that a picture name cannot have are converted, and a pop-up says what changed.
  _fixDayIds() {
    const changed = [];
    this.shadowRoot.querySelectorAll('#sd input[data-k="id"]').forEach((x) => {
      const old = x.value.trim(), id = dayId(old);
      if (id !== old) { x.value = id; changed.push([old, id]); }
    });
    if (!changed.length) return;
    this._collect(); this._updateSpecial();
    const show = () => setTimeout(() => this._note("Name changed", `${changed.map(([a, b]) => b
      ? `<p><b>${esc(a)}</b> → <code>${esc(b)}</code></p>` : `<p><b>${esc(a)}</b> cannot be used: please write another name.</p>`).join("")}
      <p>The name of a special day is also used in the names of its pictures${changed[0][1] ? ` (<code>${esc(changed[0][1])}_morning</code>)` : ""}: only lowercase letters (a-z), numbers and _ are possible.</p>`), 60);
    // leaving the field by clicking a button (Save, for example): let that click arrive first
    if (this._down) window.addEventListener("pointerup", show, { once: true }); else show();
  }

  // Click any picture to see it big. Arrows (or the keys, or a swipe) step through the visible pictures; Esc, the cross or a click outside closes.
  _initLightbox() {
    const root = this.shadowRoot;
    const IMG = `img[data-asrc*="${IMAGE_API}/"]`;
    const nameOf = (src) => { const m = /\/([^\/?#]+)\.(?:webp|png)(?:[?#]|$)/.exec(src || ""); return m ? decodeURIComponent(m[1]) : ""; };
    const make = () => {
      const d = document.createElement("dialog");
      d.className = "lb";
      d.innerHTML = '<figure><div class="lbstage"><img alt="" draggable="false">' +
        '<button type="button" class="s lbnav lbprev" aria-label="Previous">\u2039</button>' +
        '<button type="button" class="s lbnav lbnext" aria-label="Next">\u203a</button></div>' +
        '<div class="lbed" hidden></div><figcaption><code></code><span class="lbcount"></span><span class="lbtools">' +
        '<button type="button" class="s lbzo" aria-label="Zoom out" title="Zoom out (-)">\u2212</button>' +
        '<button type="button" class="s lbz1" aria-label="Fit" title="Fit (0)">100%</button>' +
        '<button type="button" class="s lbzi" aria-label="Zoom in" title="Zoom in (+)">+</button>' +
        '<button type="button" class="s lbbg" title="Make the background transparent / change it">Transparency\u2026</button>' +
        '<button type="button" class="s lbdel" title="Delete this picture">Delete</button>' +
        '<button type="button" class="s lbclose" aria-label="Close">\u2715</button></span></figcaption></figure>';
      root.appendChild(d);
      const big = d.querySelector(".lbstage img"), stage = d.querySelector(".lbstage");
      // zoom: this._z = {s: scale, x, y: shift in px}; wheel / pinch zoom around the pointer, drag moves a zoomed picture, double click toggles
      const z = (this._z = { s: 1, x: 0, y: 0 });
      const apply = () => {
        if (z.s <= 1.001) { z.s = 1; z.x = 0; z.y = 0; }
        else { const w = (big.clientWidth * z.s - stage.clientWidth) / 2, h = (big.clientHeight * z.s - stage.clientHeight) / 2;
          z.x = Math.max(-Math.max(w, 0) - 40, Math.min(Math.max(w, 0) + 40, z.x)); z.y = Math.max(-Math.max(h, 0) - 40, Math.min(Math.max(h, 0) + 40, z.y)); }
        big.style.transform = z.s === 1 ? "" : `translate(${z.x}px, ${z.y}px) scale(${z.s})`;
        big.style.cursor = z.s > 1 ? "grab" : "zoom-in";
        d.querySelector(".lbz1").textContent = Math.round(z.s * 100) + "%";
      };
      this._lbZoomReset = () => { z.s = 1; z.x = 0; z.y = 0; apply(); };
      const zoomAt = (f, cx, cy) => {   // keep the point under (cx, cy) fixed
        const r = stage.getBoundingClientRect(), px = cx - (r.left + r.width / 2), py = cy - (r.top + r.height / 2);
        const s2 = Math.max(1, Math.min(8, z.s * f)), k = s2 / z.s;
        z.x = px - (px - z.x) * k; z.y = py - (py - z.y) * k; z.s = s2; apply();
      };
      const zoomMid = (f) => { const r = stage.getBoundingClientRect(); zoomAt(f, r.left + r.width / 2, r.top + r.height / 2); };
      stage.addEventListener("wheel", (e) => { e.preventDefault(); zoomAt(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX, e.clientY); }, { passive: false });
      big.addEventListener("dblclick", (e) => { if (z.s > 1) this._lbZoomReset(); else zoomAt(2.5, e.clientX, e.clientY); });
      const ptr = new Map(); let pinch = 0, moved = false;
      stage.addEventListener("pointerdown", (e) => {
        if (e.target.closest(".lbnav")) return;
        ptr.set(e.pointerId, { x: e.clientX, y: e.clientY }); moved = false;
        if (ptr.size === 2) { const [a, b] = [...ptr.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); }
        try { stage.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
      });
      stage.addEventListener("pointermove", (e) => {
        const o = ptr.get(e.pointerId); if (!o) return;
        if (ptr.size === 2) {
          ptr.set(e.pointerId, { x: e.clientX, y: e.clientY });
          const [a, b] = [...ptr.values()], dist = Math.hypot(a.x - b.x, a.y - b.y);
          if (pinch) zoomAt(dist / pinch, (a.x + b.x) / 2, (a.y + b.y) / 2);
          pinch = dist; moved = true; return;
        }
        const dx = e.clientX - o.x, dy = e.clientY - o.y; ptr.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (z.s > 1 && (dx || dy)) { z.x += dx; z.y += dy; moved = true; apply(); }
      });
      const up = (e) => { ptr.delete(e.pointerId); pinch = 0; };
      stage.addEventListener("pointerup", up); stage.addEventListener("pointercancel", up);
      // swipe to change picture (only when not zoomed)
      let x0 = null;
      d.addEventListener("touchstart", (e) => { x0 = e.touches.length === 1 && z.s === 1 ? e.touches[0].clientX : null; }, { passive: true });
      d.addEventListener("touchend", (e) => {
        if (x0 === null || e.changedTouches.length !== 1) return; const dx = e.changedTouches[0].clientX - x0; x0 = null;
        if (Math.abs(dx) > 50 && z.s === 1) this._lbShow(this._lbAt + (dx < 0 ? 1 : -1));
      });
      d.addEventListener("click", async (e) => {
        if (e.target.closest(".lbprev")) this._lbShow(this._lbAt - 1);
        else if (e.target.closest(".lbnext")) this._lbShow(this._lbAt + 1);
        else if (e.target.closest(".lbzi")) zoomMid(1.4);
        else if (e.target.closest(".lbzo")) zoomMid(1 / 1.4);
        else if (e.target.closest(".lbz1")) this._lbZoomReset();
        else if (e.target.closest(".lbdel")) this._lbDelete();
        else if (e.target.closest(".lbbg")) this._lbEdit();
        else if (e.target === d || e.target.closest(".lbclose")) d.close();
      });
      d.addEventListener("keydown", (e) => {
        if (d.classList.contains("ed")) return;   // sliders and colour field of the transparency editor use the keys
        if (e.key === "ArrowRight") { e.preventDefault(); this._lbShow(this._lbAt + 1); }
        else if (e.key === "ArrowLeft") { e.preventDefault(); this._lbShow(this._lbAt - 1); }
        else if (e.key === "+" || e.key === "=") { e.preventDefault(); zoomMid(1.4); }
        else if (e.key === "-") { e.preventDefault(); zoomMid(1 / 1.4); }
        else if (e.key === "0") { e.preventDefault(); this._lbZoomReset(); }
      });
      return d;
    };
    // what image_delete needs: the set and the picture name, only for pictures of the set shown in the Images tab
    const delOf = (src) => {
      if (this._tab !== "images") return null;
      const m = /\/avatar_weather_card\/image\/(?:([^\/?#]+)\/)?([^\/?#]+)\.webp(?:[?#]|$)/.exec(src || "");
      return m ? { set: m[1] ? decodeURIComponent(m[1]) : "", name: decodeURIComponent(m[2]) } : null;
    };
    this._lbDelete = async () => {
      const it = this._lbSeq[this._lbAt]; if (!it || !it.del) return;
      if (!confirm(`Delete ${it.name}? The picture is removed from the set for good.`)) return;
      try { await this._hass.callWS({ type: "avatar_weather_card/image_delete", name: it.del.name, set: it.del.set }); }
      catch (e) { alert("Cannot delete: " + (e.message || e)); return; }
      this._lbSeq.splice(this._lbAt, 1);
      if (!this._lbSeq.length) this._lbDlg.close(); else { this._lbDlg.classList.toggle("single", this._lbSeq.length < 2); this._lbShow(Math.min(this._lbAt, this._lbSeq.length - 1)); }
      this._renderImages();
    };
    // transparency editor inside the pop-up: hides the picture while open; after Save the picture is shown again, new version
    this._lbEdit = () => {
      const d = this._lbDlg, it = this._lbSeq[this._lbAt]; if (!it || !it.del || !this._openBgIn) return;
      const host = d.querySelector(".lbed"); host.hidden = false; d.classList.add("ed");
      this._openBgIn(it.del.name, host, (how) => {
        d.classList.remove("ed"); host.hidden = true;
        if (how === "saved") { it.src = it.src.split("?")[0] + "?v=" + Date.now(); this._lbShow(this._lbAt); }
      });
    };
    this._lbShow = (i) => {
      const d = this._lbDlg, n = this._lbSeq.length;
      this._lbAt = (i + n) % n;
      const it = this._lbSeq[this._lbAt];
      const big = d.querySelector(".lbstage img");
      big.removeAttribute("src"); big.alt = it.name;
      blobUrl(this._hass, it.src).then((u) => { const cur = this._lbSeq[this._lbAt]; if (cur && cur.src === it.src) big.src = u; }, () => {});
      if (this._lbZoomReset) this._lbZoomReset();
      d.classList.remove("ed"); d.querySelector(".lbed").hidden = true; d.querySelector(".lbed").innerHTML = "";
      d.querySelector(".lbbg").hidden = !(it.del && this._openBgIn && ((this._lib && this._lib.slots[it.del.name]) || {}).orig);
      d.querySelector(".lbdel").hidden = !it.del;   // only a picture of the set being edited in the Images tab can be deleted
      d.querySelector("code").textContent = it.name;
      d.querySelector(".lbcount").textContent = n > 1 ? `${this._lbAt + 1} / ${n}` : "";
    };
    root.addEventListener("click", (e) => {
      const img = e.target.closest && e.target.closest(IMG);
      if (!img || (this._lbDlg && this._lbDlg.contains(img))) return;
      if (!this._lbDlg || !this._lbDlg.isConnected) this._lbDlg = make();
      const seq = [], seen = {};
      root.querySelectorAll(IMG).forEach((im) => {
        if (this._lbDlg.contains(im) || im.closest("[hidden]")) return;
        const src = im.dataset.asrc, key = src.split("?")[0];
        if (!seen[key]) { seen[key] = 1; seq.push({ src, name: nameOf(src), del: delOf(src) }); }
      });
      const at = img.dataset.asrc, k = at.split("?")[0];
      let i = seq.findIndex((x) => x.src.split("?")[0] === k);
      if (i < 0) { seq.unshift({ src: at, name: nameOf(at), del: delOf(at) }); i = 0; }
      this._lbSeq = seq;
      this._lbDlg.classList.toggle("single", seq.length < 2);
      this._lbShow(i);
      if (!this._lbDlg.open) this._lbDlg.showModal();
    });
  }

  _ids(domain) {
    return Object.keys(this._hass.states).filter((e) => e.startsWith(domain + ".")).sort();
  }

  _render() {
    this.shadowRoot.innerHTML = `
      <style>
        :host { display:block; min-height:100vh; box-sizing:border-box; padding:24px; background:var(--primary-background-color);
                color:var(--primary-text-color); font-family:var(--paper-font-body1_-_font-family, sans-serif) }
        h1 { margin:0 0 4px } h2 { margin:28px 0 6px; font-size:18px } p.h { margin:0 0 10px; opacity:.65; font-size:14px }
        section { max-width:900px } label { display:block; padding:4px 0 }
        small { opacity:.55 } input, select, textarea { font:inherit; padding:6px 8px; border-radius:6px; color:inherit;
                background:var(--card-background-color); border:1px solid var(--divider-color) }
        textarea { width:100%; box-sizing:border-box; min-height:70px } table { border-collapse:collapse; width:100% }
        td { padding:3px 6px 3px 0 } button { font:inherit; padding:8px 16px; border-radius:8px; cursor:pointer; border:0;
                background:var(--primary-color); color:var(--text-primary-color,#fff) }
        button.s { background:transparent; color:var(--primary-text-color); border:1px solid var(--divider-color); padding:4px 10px }
        button.i { all:unset; box-sizing:border-box; position:relative; display:inline-flex; align-items:center; justify-content:center; width:18px; height:18px; margin:0 4px; border:1.5px solid currentColor; border-radius:50%;
                font:italic 700 12px/1 Georgia, "Times New Roman", serif; color:var(--secondary-text-color); vertical-align:middle; cursor:pointer; flex:none }
        button.i::after { content:""; position:absolute; inset:-9px } button.i:hover, button.i:focus-visible { color:var(--primary-color) } button.i:focus-visible { outline:2px solid var(--primary-color); outline-offset:2px }
        .tip { position:fixed; inset:auto; margin:0; box-sizing:border-box; width:max-content; max-width:min(380px, calc(100vw - 16px)); max-height:60vh; overflow:auto; padding:12px 14px; border:1px solid var(--divider-color); border-radius:10px;
                background:var(--card-background-color,#fff); color:var(--primary-text-color); font-size:14px; line-height:1.45; box-shadow:0 6px 24px rgba(0,0,0,.35); overflow-wrap:anywhere }
        .tip p { margin:0 0 8px } .tip > :last-child { margin-bottom:0 } .tip ul, .tip ol { margin:0 0 8px; padding-left:20px } a { color:var(--primary-color) }
        dialog.note { box-sizing:border-box; max-width:min(420px, calc(100vw - 32px)); padding:18px 20px; border:1px solid var(--divider-color); border-radius:12px; background:var(--card-background-color,#fff); color:var(--primary-text-color); line-height:1.45 }
        dialog.note::backdrop { background:rgba(10,14,20,.6) } dialog.note h3 { margin:0 0 10px } dialog.note p { margin:0 0 10px } dialog.note p:last-child { margin:14px 0 0; text-align:right }
        #msg { margin-left:12px } .err { color:var(--error-color) }
        .tabs { display:flex; gap:8px; margin:12px 0 4px } .tabs button { background:transparent; color:var(--primary-text-color); border:1px solid var(--divider-color) }
        .tabs button.on { background:var(--primary-color); color:var(--text-primary-color,#fff); border-color:transparent }
        .drop { border:2px dashed var(--divider-color); border-radius:12px; padding:22px; text-align:center; margin:8px 0 }
        .drop.over { border-color:var(--primary-color) } .log div { font-size:13px; padding:1px 0 }
        [hidden] { display:none !important }
        table.grid2 { width:auto; border-collapse:separate; border-spacing:3px } .gh { font-size:10px; opacity:.6; text-align:center; padding:0 2px } .gh2 { font-size:12px; padding-right:8px; opacity:.8 }
        .gc { width:46px; height:28px; border-radius:6px; text-align:center; font-size:12px; cursor:pointer; background:var(--card-background-color); border:1px solid var(--divider-color) }
        .gc.ok { background:#2e8b57; color:#fff; border-color:transparent } .gc.na { opacity:.3; cursor:default } .gc.sel { outline:3px solid var(--primary-color) }
        table.covt { width:auto } .covt { border-collapse:separate; border-spacing:3px; font-size:12px } .covt th { font-weight:500; opacity:.75; text-align:left; white-space:nowrap; padding:0 4px }
        .covt thead th { writing-mode:vertical-rl; transform:rotate(180deg); height:76px; padding:2px 0 } .covt td { width:26px; height:22px; border-radius:4px; padding:0 }
        .covt .cell { all:unset; display:block; width:100%; height:22px; cursor:pointer; border-radius:4px } .covt .cell.sel, .covt .cell:focus-visible { outline:2px solid var(--primary-text-color); outline-offset:1px } .covt .cell.over { outline:3px solid var(--primary-color) }
        .q0, .covlegend i.q0 { background:#2e8b57 } .q1, .covlegend i.q1 { background:#8bbf6a } .q2, .covlegend i.q2 { background:#e0b13a } .q3, .covlegend i.q3 { background:#d9534f } .q4, .covlegend i.q4 { background:rgba(128,128,128,.12); box-shadow:inset 0 0 0 1px rgba(128,128,128,.6) } .q-na { opacity:.2 }
        .covlegend { display:flex; flex-wrap:wrap; gap:14px; font-size:12px; margin:6px 0; opacity:.85 } .covlegend i { display:inline-block; width:12px; height:12px; border-radius:3px; margin-right:5px; vertical-align:-2px }
        .covmode { display:inline-flex; margin:8px 0 2px; border:1px solid var(--divider-color); border-radius:999px; overflow:hidden } .covmode button { border:0; border-radius:0; background:transparent; color:var(--primary-text-color); padding:4px 12px } .covmode button[aria-pressed="true"] { background:var(--primary-color); color:var(--text-primary-color,#fff) }
        .group { border:1px solid var(--divider-color); border-radius:12px; margin:10px 0; padding:2px 14px } .ghead { display:flex; align-items:center; justify-content:space-between } .ghead h3 { margin:0; flex:1 } .gtog { all:unset; cursor:pointer; padding:10px 0; font-size:16px; font-weight:600; display:block; width:100% } .gtog::before { content:"▸ " } .gtog[aria-expanded="true"]::before { content:"▾ " }
        .gcount { opacity:.7; font-size:13px } .gintro { font-size:13px; opacity:.8 } .gbody { padding-bottom:12px } .covinfo { font-size:13px; min-height:18px }
        ul.slots { list-style:none; padding:0; margin:10px 0 0 } li.slot { display:flex; align-items:center; gap:12px; padding:6px 0; border-top:1px solid var(--divider-color) } li.slot .thumb img { height:84px; width:60px; object-fit:contain; background:repeating-conic-gradient(#8883 0 25%, transparent 0 50%) 50%/14px 14px; border-radius:6px }
        li.slot .meta { flex:1 } li.slot .cond { margin:2px 0; font-size:13px; opacity:.8 } .chip { font-size:11px; padding:2px 8px; border-radius:999px } .c-done { background:#2e8b5733; color:#2e8b57 }
        summary { cursor:pointer; padding:6px 0 } details.cov label { display:inline-block; margin:4px 14px 4px 0 }
        details.psec { margin:22px 0 0; max-width:900px } details.psec > summary { padding:6px 0 } details.psec > summary h2 { display:inline; margin:0 }
        .grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(110px,1fr)); gap:10px; margin-top:10px }
        .card { background:var(--card-background-color); border-radius:10px; padding:6px; text-align:center; font-size:11px; word-break:break-all }
        img[data-asrc*="/avatar_weather_card/image/"] { cursor:zoom-in }
        dialog.lb { border:0; padding:0; background:transparent; max-width:100vw; max-height:100vh; color:var(--primary-text-color) }
        dialog.lb::backdrop { background:rgba(10,14,20,.78) }
        dialog.lb figure { max-height:calc(100vh - 16px); overflow:auto; margin:0; background:var(--card-background-color,#fff); border:1px solid var(--divider-color); border-radius:10px; padding:14px }
        dialog.lb .lbstage { position:relative; overflow:hidden; border-radius:6px; touch-action:none; user-select:none }
        dialog.lb img { display:block; max-width:calc(100vw - 64px); max-height:calc(100vh - 110px); width:auto; height:auto; margin:0 auto; cursor:zoom-in; border-radius:6px; transform-origin:center; will-change:transform;
                background:repeating-conic-gradient(#8883 0 25%, transparent 0 50%) 50%/18px 18px }
        dialog.lb figcaption { display:flex; align-items:center; gap:12px; margin-top:10px } dialog.lb code { font-size:13px; overflow-wrap:anywhere }
        dialog.lb .lbtools { margin-left:auto; display:flex; gap:6px; align-items:center } dialog.lb .lbtools button { padding:4px 11px; min-width:34px } dialog.lb .lbz1 { min-width:58px !important }
        dialog.lb .lbdel { color:var(--error-color,#db4437); border-color:var(--error-color,#db4437) } dialog.lb [hidden] { display:none } dialog.lb.ed .lbstage, dialog.lb.ed .lbtools button:not(.lbclose) { display:none } dialog.lb .lbed { width:min(1500px, calc(100vw - 56px)) } dialog.lb .lbcount { opacity:.7; font-size:13px; white-space:nowrap }
        dialog.lb .lbnav { position:absolute; top:50%; transform:translateY(-50%); width:44px; height:64px; padding:0 0 4px; font-size:34px; line-height:1; border-radius:10px;
                background:color-mix(in srgb, var(--card-background-color,#fff) 82%, transparent); color:var(--primary-text-color); border:1px solid var(--divider-color) }
        dialog.lb .lbprev { left:0 } dialog.lb .lbnext { right:0 } dialog.lb.single .lbnav { display:none }
        .card img { width:100%; height:110px; object-fit:contain; background:repeating-conic-gradient(#8883 0 25%, transparent 0 50%) 50%/14px 14px; border-radius:6px }
      </style>
      <section>
        <h1>Avatar Weather Card</h1>
        <div class="tabs"><button data-t="settings" class="${this._tab === "settings" ? "on" : ""}">Settings</button><button data-t="avatar" class="${this._tab === "avatar" ? "on" : ""}">Prompts</button><button data-t="images" class="${this._tab === "images" ? "on" : ""}">Images</button></div>
        <div id="body"></div>
      </section>`;
    this.shadowRoot.querySelectorAll(".tabs button").forEach((b) => (b.onclick = () => { this._tab = b.dataset.t; this._render(); }));
    if (this._tab === "images") this._renderImages(); else if (this._tab === "avatar") this._renderAvatar(); else this._renderSettings();
  }

  // The prompt file of the active set: its own (kept on Home Assistant) or the built-in one. Cached until saved.
  async _prompts(force) {
    const sid = (this._lib && this._lib.set) || "";
    if (this._pr && this._pr.set === sid && !force) return this._pr;
    let own = { text: "", custom: false, set: sid };
    try { own = await this._hass.callWS({ type: "avatar_weather_card/prompts_get", set: sid }); } catch (e) { /* older backend */ }
    let text = own.text;
    if (!own.custom) {
      if (this._defPrompts === undefined) { try { this._defPrompts = await (await fetch(`${DEFAULT_URL}?v=${VER}`, { cache: "no-cache" })).text(); } catch (e) { this._defPrompts = ""; } }
      text = this._defPrompts;
    }
    this._pr = { set: own.set || sid, custom: !!own.custom, text, p: parsePrompts(text) };
    return this._pr;
  }

  async _savePrompts(text) {
    const res = await this._hass.callWS({ type: "avatar_weather_card/prompts_set", set: (this._pr && this._pr.set) || "", text });
    this._pr = null;
    return res;
  }

  _download(name, text, type = "text/plain") {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
    a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  // Everything an AI needs to write a prompt file: the guide, the exact picture names of this installation, the current file.
  async _aiPack(pr) {
    let guide = "";
    try { guide = await (await fetch(`${GUIDE_URL}?v=${VER}`, { cache: "no-cache" })).text(); } catch (e) { guide = "(the guide could not be loaded)"; }
    const names = cellNames(this._cfg.special_days.map((d) => d.id).filter(Boolean), this._cfg.options.extra_moments);
    const lacking = names.filter((n) => !(pr.p.scenes[n] || "").trim());
    const missing = lacking.length ? `# Missing in the current file (${lacking.length})\n\nThese names have no scene yet:\n\n${lacking.join("\n")}\n\n---\n\n` : "";
    return `${guide.trim()}\n\n---\n\n# The pictures to write (${names.length})\n\nWrite one section for each of these names, in this order:\n\n${names.join("\n")}\n\n---\n\n${missing}# The current prompt file (use it as the example and keep what the user does not ask to change)\n\n\`\`\`\n${pr.text.trim()}\n\`\`\`\n`;
  }

  async _renderAvatar() {
    const body = this.shadowRoot.getElementById("body"), r = this.shadowRoot;
    try { this._lib = await this._hass.callWS({ type: "avatar_weather_card/images_list" }); } catch (e) { this._lib = this._lib || { slots: {} }; }
    const pr = await this._prompts();
    const p = pr.p, nScenes = p.order.filter((n) => (p.scenes[n] || "").trim()).length;
    const setName = this._lib.set_name || pr.set;
    const fileName = `awc-prompts-${pr.set || "set"}.txt`;
    body.innerHTML = `
      <h2>Prompts of the set “${esc(setName)}” ${info("prompts", `<p>Every picture's prompt is made of the <b>four shared sections</b> below (style, character, and the pose for weather or for music) plus the <b>scene</b> of that one picture.</p><p>You edit a scene in the <b>Images</b> tab: tap its cell. The whole prompt is there, ready to copy into your image generator.</p>`)}</h2>
      <div style="padding:10px 14px;border-radius:10px;background:var(--card-background-color)">
        <div>${pr.custom ? `This set has <b>its own prompt file</b>` : `This set uses the <b>built-in prompts</b>`}: ${nScenes} scenes.${p.bad.length ? ` <span class="err">Sections not understood: ${esc(p.bad.join(", "))}</span>` : ""}</div>
        <p style="margin:10px 0 0"><button class="s" id="pdl">Download the prompt file</button> <button class="s" id="pload">Load a prompt file…</button><input type="file" id="pfile" accept=".txt,.md,text/plain,text/markdown" hidden>
          <button class="s" id="preset" ${pr.custom ? "" : "disabled"}>Back to the built-in prompts</button></p>
        <div id="pfmsg" class="h" style="margin-top:6px"></div>
      </div>
      <h2>Write your own prompts with an AI ${info("writing prompts with an AI", `<ol><li>Download the instructions. They explain the format, list every picture name you need (your special days included) and contain the current file as the example.</li><li>Give that file to an AI chatbot together with your wishes, for example: <i>“a man in his forties with a beard, a beagle instead of the poodle, watercolour style, he never wears shorts”</i>.</li><li>Save the answer as a .txt file and load it with <b>Load a prompt file</b> above.</li></ol><p>The file is plain text in sections: <code>## STYLE</code>, <code>## CHARACTER</code>, <code>## POSE WEATHER</code>, <code>## POSE MUSIC</code>, then one <code>## picture_name</code> per picture.</p>`)}</h2>
      <p><button id="pai">Download the instructions for an AI</button></p>
      <h2>Shared sections ${info("shared sections", "These are in every prompt. Changing them changes all the pictures of this set that you generate from now on.")}</h2>
      <div id="parts">${SHARED.map(([k, label, hint]) => `<div style="margin:12px 0"><b>${esc(label)}</b> ${info(label, esc(hint))}
        <textarea data-part="${esc(k)}" rows="${k === "STYLE" ? 9 : 5}">${esc(p.shared[k] || "")}</textarea></div>`).join("")}</div>
      <p><button id="psave">Save shared sections</button><span id="pmsg" style="margin-left:12px"></span></p>`;
    const fmsg = r.getElementById("pfmsg"), say = (el, t, bad) => { el.className = bad ? "err" : "h"; el.textContent = t; };
    r.getElementById("pdl").onclick = () => this._download(fileName, pr.text);
    r.getElementById("pai").onclick = async () => this._download(`awc-prompt-instructions-${pr.set || "set"}.md`, await this._aiPack(pr), "text/markdown");
    r.getElementById("pload").onclick = () => r.getElementById("pfile").click();
    r.getElementById("pfile").onchange = async (e) => {
      const f = e.target.files[0]; e.target.value = ""; if (!f) return;
      const text = await f.text(), q = parsePrompts(text);
      if (q.bad.length) { say(fmsg, `${f.name}: these section names are not understood: ${q.bad.slice(0, 8).join(", ")}`, true); return; }
      const missing = SHARED.map(([k]) => k).filter((k) => !(q.shared[k] || "").trim());
      const names = cellNames(this._cfg.special_days.map((d) => d.id).filter(Boolean), this._cfg.options.extra_moments), lacking = names.filter((n) => !(q.scenes[n] || "").trim());
      if (!confirm(`Replace the prompts of “${setName}” with ${f.name}?\n\n${q.order.length} scenes${missing.length ? `\nMissing shared sections: ${missing.join(", ")}` : ""}${lacking.length ? `\n${lacking.length} of the ${names.length} pictures have no scene (e.g. ${lacking.slice(0, 3).join(", ")})` : ""}\n\nDownload the current file first if you may want it back.`)) return;
      try { await this._savePrompts(text); this._renderAvatar(); } catch (err) { say(fmsg, err.message || String(err), true); }
    };
    r.getElementById("preset").onclick = async () => {
      if (!confirm(`Go back to the built-in prompts for “${setName}”? This set's own prompt file is deleted (download it first if you may want it back).`)) return;
      try { await this._savePrompts(""); this._renderAvatar(); } catch (err) { say(fmsg, err.message || String(err), true); }
    };
    r.getElementById("psave").onclick = async () => {
      const m = r.getElementById("pmsg");
      const q = parsePrompts(pr.text);
      r.querySelectorAll("#parts textarea").forEach((ta) => { q.shared[ta.dataset.part] = ta.value.trim(); });
      try { await this._savePrompts(serializePrompts(q)); m.className = ""; m.textContent = "Saved ✓"; this._renderAvatar(); } catch (e) { m.className = "err"; m.textContent = e.message || "Error"; }
    };
  }

  // Asks, inline, a question with three answers: yes (back up first), no (go on without a backup), cancel.
  _ask(msgEl, html, yesText, noText, cb) {
    msgEl.className = "h";
    msgEl.innerHTML = `<div style="padding:10px 14px;margin:8px 0;border-radius:10px;border:1px solid var(--warning-color,#e8a400)">${html}
      <p style="margin:8px 0 0"><button data-c="yes">${yesText}</button> <button class="s" data-c="no">${noText}</button> <button class="s" data-c="cancel">Cancel</button></p></div>`;
    msgEl.querySelectorAll("[data-c]").forEach((b) => (b.onclick = () => { msgEl.innerHTML = ""; if (b.dataset.c !== "cancel") cb(b.dataset.c === "yes"); }));
  }

  // ---- Picture sets (Settings tab) -------------------------------------------------------------------------------
  // Several sets live side by side. The radio button marks the ACTIVE one: the one shown and edited in the Images tab (and used
  // by the cards that do not name a set). Here a set can be created, renamed, duplicated, backed up, exported (zip), deleted,
  // and new ones come from the catalog or from a zip. Installing never touches any other set.
  _showPreview(from) {
    const veil = document.createElement("div"), img = document.createElement("img");
    veil.style.cssText = "position:fixed;inset:0;z-index:1000;display:flex;background:rgba(0,0,0,.85);cursor:zoom-out;overflow:auto";
    img.src = from.src; img.alt = from.alt; img.referrerPolicy = "no-referrer";
    // on a narrow upright screen the wide picture is kept readable and scrolls sideways
    img.style.cssText = "flex:none;width:min(96vw,1200px);min-width:min(900px,250vw);max-height:92vh;object-fit:contain;margin:auto;border-radius:8px";
    const close = () => { veil.remove(); window.removeEventListener("keydown", onKey); from.focus(); };
    const onKey = (e) => { if (e.key === "Escape") close(); };
    veil.onclick = close; window.addEventListener("keydown", onKey);
    veil.appendChild(img); this.shadowRoot.appendChild(veil);
  }

  async _renderSets(box) {
    const esc2 = (x) => String(x == null ? "" : x).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    const mb = (b) => (b ? `${(b / 1048576).toFixed(1)} MB` : "");
    const panel = "padding:10px 14px;margin:8px 0;border-radius:10px;background:var(--card-background-color)";
    let sl, cat, bk;
    try {
      [sl, cat, bk] = await Promise.all([
        this._hass.callWS({ type: "avatar_weather_card/sets_list" }),
        this._hass.callWS({ type: "avatar_weather_card/series_catalog" }),
        this._hass.callWS({ type: "avatar_weather_card/backups_list" }),
      ]);
    } catch (e) { box.innerHTML = `<p class="err">${esc2(e.message || "Could not read the picture sets")} (the integration may need updating and a restart)</p>`; return; }
    const sets = sl.sets, active = sl.active, byId = Object.fromEntries(sets.map((x) => [x.id, x]));
    const nameOf0 = (id) => (byId[id] ? byId[id].name : id);
    const edit = this._setEdit && byId[this._setEdit] ? this._setEdit : null;
    const field = (k, label, v, w) => `<label style="display:block;margin:0 0 6px">${label}<br><input data-s-f="${k}" value="${esc2(v)}" style="width:min(${w || 420}px,100%)"></label>`;
    const rows = sets.map((x) => {
      const on = x.id === active;
      return `<div style="${panel}${on ? ";border:2px solid var(--primary-color)" : ""}">
        <label style="display:flex;gap:10px;align-items:flex-start;cursor:pointer"><input type="radio" name="aset" data-s-act="${esc2(x.id)}" ${on ? "checked" : ""} style="margin-top:4px">
          <span><b>${esc2(x.name)}</b> ${on ? `<span class="chip c-done">active</span>` : ""}
          <br><small>${x.count} pictures${x.bytes ? " · " + mb(x.bytes) : ""}${x.version ? " · v" + esc2(x.version) : ""}${x.author ? " · " + esc2(x.author) : ""}${x.license ? " · " + esc2(x.license) : ""}</small>
          ${x.description ? `<div class="h">${esc2(x.description)}</div>` : ""}</span></label>
        <p style="margin:8px 0 0 26px"><button class="s" data-s-edit="${esc2(x.id)}">${edit === x.id ? "Close" : "Rename / details"}</button>
          <button class="s" data-s-dup="${esc2(x.id)}">Duplicate</button> <button class="s" data-s-bk="${esc2(x.id)}" ${x.count ? "" : "disabled"}>Back up</button>
          <button class="s" data-s-exp="${esc2(x.id)}" ${x.count ? "" : "disabled"}>Export zip</button>
          <button class="s" data-s-del="${esc2(x.id)}" ${on ? 'disabled title="Make another set active first"' : ""}>Delete</button></p>
        ${edit === x.id ? `<div style="margin:8px 0 0 26px">${field("name", "Name", x.name, 360)}${field("description", "Description", x.description)}
          ${field("author", "Author", x.author, 260)}${field("license", "Licence (e.g. CC BY 4.0)", x.license, 260)}${field("version", "Version", x.version, 120)}${field("attribution", "Credits / attribution", x.attribution)}
          <p style="margin:0"><button data-s-save="${esc2(x.id)}">Save</button> ${info("set details", "Author, licence and credits are written in the zip when you export or share the set.")}</p></div>` : ""}
      </div>`;
    });
    const items = (cat.catalog || []).map((c) => {
      const have = byId[c.id], upd = have && c.version && have.version !== c.version;
      return `<div style="${panel}"><b>${esc2(c.name || c.id)}</b> <small>${esc2(c.version)}</small>${have ? ` <span class="chip c-done">${upd ? "update available" : "installed"}</span>` : ""}
        ${c.preview_url ? `<img data-s-prev src="${esc2(c.preview_url)}" alt="Preview of the set ${esc2(c.name || c.id)}" title="Click to enlarge" tabindex="0" role="button" referrerpolicy="no-referrer" style="display:block;width:100%;max-width:720px;aspect-ratio:20/7;object-fit:contain;margin:8px 0;border-radius:8px;cursor:zoom-in">` : ""}
        <div class="h">${esc2(c.description)}</div><small>${c.count || "?"} pictures${c.bytes ? " · " + mb(c.bytes) : ""}${c.license ? " · " + esc2(c.license) : ""}${c.author ? " · " + esc2(c.author) : ""}</small>
        ${c.attribution ? `<div><small>${esc2(c.attribution)}</small></div>` : ""}
        <p style="margin:8px 0 0"><button data-s-si="${esc2(c.id)}" data-name="${esc2(c.name || c.id)}" ${c.zip_url ? "" : "disabled"}>${have ? (upd ? "Update" : "Reinstall") : "Install as a new set"}</button></p></div>`;
    });
    const baks = (Array.isArray(bk) ? bk : bk.backups || []).map((b) => `<div style="${panel}">
        <b>${esc2(b.name || b.reason || "Backup")}</b> ${b.damaged ? `<span class="err">damaged</span>` : `<small>${esc2(new Date(b.created * 1000).toLocaleString())} · set “${esc2(b.set_name || b.set)}” · ${b.count} pictures · ${mb(b.bytes)}</small>`}
        ${b.description ? `<div class="h">${esc2(b.description)}</div>` : ""}${b.name && b.reason && b.reason !== "manual backup" ? `<div><small>${esc2(b.reason)}</small></div>` : ""}
        <p style="margin:8px 0 0">${b.damaged ? "" : `${byId[b.set] || b.set ? `<button data-s-br="${esc2(b.id)}" data-set="${esc2(b.set)}" data-n="${b.count}">Restore</button> ` : ""}<button class="${b.set ? "s" : ""}" data-s-brn="${esc2(b.id)}">Restore as a new set</button> `}<button class="s" data-s-bdl="${esc2(b.id)}">Download</button> <button class="s" data-s-bd="${esc2(b.id)}">Delete</button></p></div>`);
    // the three long lists are collapsible, closed by default; what the user opened stays open when the box is redrawn
    const open = (this._setsOpen = this._setsOpen || {});
    const sec = (key, title, note, help, body) => `<details class="ssec" data-sec="${key}" ${open[key] ? "open" : ""}>
        <summary><h3>${title}</h3> ${info(title, help)}${note ? ` <small class="h">${note}</small>` : ""}</summary>${body}</details>`;
    const nUpd = (cat.catalog || []).filter((c) => byId[c.id] && c.version && byId[c.id].version !== c.version).length;
    const nBak = (Array.isArray(bk) ? bk : bk.backups || []).length;
    box.innerHTML = `<style>
        details.ssec { margin:14px 0 0 } details.ssec label { margin:0 } details.ssec > summary { padding:4px 0 } details.ssec > summary h3 { display:inline; margin:0; font-size:1.1em }
      </style>
      ${sec("sets", "Your sets", `${sets.length} · active: <b>${esc2(nameOf0(active))}</b>`, `<p>You can keep several sets of pictures (different characters or styles). The <b>active</b> set (round button) is the one you see and edit in the <b>Images</b> tab.</p><p>The cards use the active set too, unless you pick another set in the card's own settings: so every card can show a different character.</p>`, `
      ${rows.join("")}
      <p><button id="s-new">New empty set</button> <button class="s" id="s-imp">Import a zip…</button><input type="file" id="s-file" accept=".zip,application/zip" hidden></p>
      <div id="s-newform" hidden style="${panel}">${field("name", "Name of the new set", "", 360)}<p style="margin:0"><button id="s-create">Create</button> <button class="s" id="s-cancel">Cancel</button></p></div>`)}
      <div id="smsg" class="h"></div>

      ${sec("more", "Get more sets", cat.error ? "catalog not available" : `${(cat.catalog || []).length} in the catalog${nUpd ? ` · <b>${nUpd} update${nUpd > 1 ? "s" : ""} available</b>` : ""}`, `Sets from the catalog are installed <b>as new sets</b>: your other sets are never touched. If you already have that set, you can update it (its pictures are replaced, with an optional backup).`, `
      ${cat.error ? `<p class="err">Could not load the catalog (${esc2(cat.error)}). You can still import a zip with the button in Your sets.</p>` : ""}
      ${items.join("")}${!items.length && !cat.error ? `<p class="h">The catalog has no sets yet.</p>` : ""}`)}

      ${sec("bak", "Backups", nBak ? `${nBak}` : "none yet", `<p>A backup is a copy of one set's pictures, kept on Home Assistant (up to 20).</p><p><b>Restore</b> brings back the pictures and the prompts of the set it was taken from (or recreates the set if you deleted it). If that set still exists you are asked first, because it is overwritten.</p><p><b>Restore as a new set</b> adds the backup as a separate set. If a set with the same name exists you are asked to overwrite it. Backups made before sets existed can only be restored this way.</p>`, `
      ${baks.join("") || `<p class="h">No backups yet.</p>`}`)}

      ${sec("share", "Share a set", "", `<ol><li>Fill in <i>Rename / details</i>: name, author, <b>licence</b>, credits (say which models made the pictures).</li><li><i>Export zip</i>.</li><li>Send the zip to the images repository: open a pull request adding it, or an issue with the zip attached.</li></ol><p>Only share pictures you are allowed to share under the licence you wrote.</p>`, `
      <p class="h">Export the zip, then send it to <a href="${esc2(this._imagesRepoUrl())}" target="_blank" rel="noopener">the images repository</a>.</p>`)}`;
    box.querySelectorAll("details.ssec").forEach((d) => d.addEventListener("toggle", () => { open[d.dataset.sec] = d.open; }));
    const msgEl = box.querySelector("#smsg"), nameOf = (id) => (byId[id] ? byId[id].name : id);
    const msg = (t, bad) => { msgEl.className = bad ? "err" : "h"; msgEl.textContent = t; };
    const lock = (on) => box.querySelectorAll("button, input").forEach((b) => (b.disabled = on));
    const refresh = async () => { this._lib = await this._hass.callWS({ type: "avatar_weather_card/images_list" }).catch(() => this._lib); await this._renderSets(box); if (this._tab === "settings") { this._updateSpecial(); this._updateResult(); } };
    const run = async (text, fn, done) => {
      lock(true); msg(text);
      try { const r = await fn(); await refresh(); if (done) this._renderSetsMsg(box, done(r)); }
      catch (e) { msg(e.message || "Failed", true); lock(false); }
    };

    // previews of the catalog sets: click to see it large; one that cannot be loaded is simply not shown
    box.querySelectorAll("[data-s-prev]").forEach((img) => {
      img.onerror = () => img.remove();
      img.onclick = () => this._showPreview(img);
      img.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); this._showPreview(img); } };
    });
    // active set
    box.querySelectorAll("[data-s-act]").forEach((r) => (r.onchange = () => run("Switching…", async () => {
      await this._hass.callWS({ type: "avatar_weather_card/set_activate", set_id: r.dataset.sAct });
      this._cfg = { ...this._cfg, sets: { active: r.dataset.sAct } };
    }, () => `“${nameOf(r.dataset.sAct)}” is now the active set: the Images tab edits it ✓`)));
    // rename / details
    box.querySelectorAll("[data-s-edit]").forEach((b) => (b.onclick = () => { this._setEdit = this._setEdit === b.dataset.sEdit ? null : b.dataset.sEdit; this._renderSets(box); }));
    box.querySelectorAll("[data-s-save]").forEach((b) => (b.onclick = () => {
      const f = { type: "avatar_weather_card/set_update", set_id: b.dataset.sSave };
      box.querySelectorAll("[data-s-f]").forEach((i) => { if (i.closest("[data-s-newform]") === null && i.closest("#s-newform") === null) f[i.dataset.sF] = i.value; });
      run("Saving…", () => this._hass.callWS(f), () => "Saved ✓");
    }));
    // new / duplicate / delete
    box.querySelector("#s-new").onclick = () => { const f = box.querySelector("#s-newform"); f.hidden = !f.hidden; if (!f.hidden) box.querySelector("#s-newform input").focus(); };
    box.querySelector("#s-cancel").onclick = () => { box.querySelector("#s-newform").hidden = true; };
    box.querySelector("#s-create").onclick = () => run("Creating…", () => this._hass.callWS({ type: "avatar_weather_card/set_create", name: box.querySelector("#s-newform input").value }),
      (r) => `Set “${r.name}” created (empty). Make it active, then add pictures in the Images tab ✓`);
    box.querySelectorAll("[data-s-dup]").forEach((b) => (b.onclick = () => run("Duplicating…", () => this._hass.callWS({ type: "avatar_weather_card/set_duplicate", set_id: b.dataset.sDup }),
      (r) => `Created “${r.name}” ✓`)));
    box.querySelectorAll("[data-s-del]").forEach((b) => (b.onclick = () => this._ask(msgEl,
      `Delete the set <b>${esc2(nameOf(b.dataset.sDel))}</b> and its ${byId[b.dataset.sDel].count} pictures for good? Make a backup first if you may want it back.`, "Delete it", "Keep it",
      (yes) => { if (yes) run("Deleting…", () => this._hass.callWS({ type: "avatar_weather_card/set_delete", set_id: b.dataset.sDel }), () => "Deleted ✓"); }, true)));
    // backup now
    box.querySelectorAll("[data-s-bk]").forEach((b) => (b.onclick = () => run("Backing up…", () => this._hass.callWS({ type: "avatar_weather_card/backup_create", set_id: b.dataset.sBk, name: `${nameOf(b.dataset.sBk)} ${new Date().toLocaleDateString()}` }),
      () => "Backup made ✓ (see Backups below)")));
    // downloads: the zips are not served as plain files, fetch them with the user's login and save them
    const download = async (url, filename) => {
      const r = await this._hass.fetchWithAuth(url);
      if (!r.ok) { let t = ""; try { t = (await r.json()).message || ""; } catch (e) { /* not json */ } throw new Error(t || `Download failed (HTTP ${r.status})`); }
      const blob = await r.blob(), a = document.createElement("a");
      a.href = URL.createObjectURL(blob); a.download = filename; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 20000);
    };
    box.querySelectorAll("[data-s-exp]").forEach((b) => (b.onclick = () => run("Preparing the zip…", () => download(`/api/avatar_weather_card/set/${encodeURIComponent(b.dataset.sExp)}/export`, `${b.dataset.sExp}.zip`),
      () => { const x = byId[b.dataset.sExp]; return `Downloaded ${b.dataset.sExp}.zip ✓${x.license && x.author ? "" : " — before sharing it, fill in author and licence in Rename / details."}`; })));
    box.querySelectorAll("[data-s-bdl]").forEach((b) => (b.onclick = () => run("Preparing the download…", () => download(`/api/avatar_weather_card/backup/${encodeURIComponent(b.dataset.sBdl)}`, `avatar-weather-backup-${b.dataset.sBdl}.zip`), () => "Downloaded ✓")));
    box.querySelectorAll("[data-s-bd]").forEach((b) => (b.onclick = () => { if (confirm("Delete this backup? This cannot be undone.")) run("Deleting…", () => this._hass.callWS({ type: "avatar_weather_card/backup_delete", backup_id: b.dataset.sBd }), () => "Backup deleted ✓"); }));
    // restore = pictures AND prompts of the backup. A set that already exists (same set, or same name) is overwritten, after a confirmation
    const sameName = (n) => sets.find((x) => String(x.name || "").trim().toLowerCase() === String(n || "").trim().toLowerCase());
    const restoreAsk = (b, asNew) => {
      const bko = (Array.isArray(bk) ? bk : bk.backups || []).find((k) => k.id === (asNew ? b.dataset.sBrn : b.dataset.sBr)) || {};
      const x = asNew ? sameName(bko.name || bko.set_name) : byId[b.dataset.set];
      const restore = () => run("Restoring…", () => this._hass.callWS({ type: "avatar_weather_card/backup_restore", backup_id: asNew ? b.dataset.sBrn : b.dataset.sBr, backup_first: false, as_new: asNew }),
        (r) => `Restored ${r.count} pictures and the prompts into the set “${nameOf(r.set) === r.set ? r.set : nameOf(r.set)}” ✓${r.overwritten || !r.new ? "" : " — pick it with the radio button to use it."}`);
      if (!x) return restore();
      this._ask(msgEl, `A set named <b>“${esc2(x.name)}”</b> already exists (${x.count} pictures). Restoring will <b>overwrite it: its pictures and prompts will be lost</b>. Continue?`, "Overwrite it", "Don't overwrite", (yes) => { if (yes) restore(); }, true);
    };
    box.querySelectorAll("[data-s-brn]").forEach((b) => (b.onclick = () => restoreAsk(b, true)));
    box.querySelectorAll("[data-s-br]").forEach((b) => (b.onclick = () => restoreAsk(b, false)));

    // installing (catalog, uploaded zip): a new set; when the id is taken, ask before replacing that set
    // pictures that were not installed because their name matches no cell: usually an event this installation does not have (Settings → special days)
    const unknownNote = (r) => !r.unknown_count ? "" : ` ⚠ ${r.unknown_count} picture${r.unknown_count > 1 ? "s were" : " was"} NOT installed: their names match no weather cell, music cell or special day of this installation (${r.unknown.slice(0, 8).join(", ")}${r.unknown_count > 8 ? ", …" : ""}). If they belong to a special day, add a special day with that id (for example xmas or newyear) in the Settings tab and install the set again.`;
    const install = (call, label, existing) => {
      const attempt = async (replace, backup) => {
        lock(true); msg(replace && backup ? "Backing up and installing… (can take a minute)" : "Installing… (can take a minute)");
        try {
          const r = await call(replace, backup);
          await refresh(); this._renderSetsMsg(box, `Installed “${r.name || r.id}”: ${r.count} pictures${r.skipped ? ` (${r.skipped} files skipped)` : ""}${r.backup ? ", the old pictures are saved in a backup" : ""} ✓ — pick it with the radio button to edit it, or choose it in a card.${unknownNote(r)}`, !!r.unknown_count);
        } catch (e) {
          lock(false);
          if (e && (e.code === "exists" || e.exists)) return askReplace(e.exists || e.message);
          msg(e.message || "Failed", true);
        }
      };
      const askReplace = (id) => {
        const x = byId[id];
        this._ask(msgEl, `You already have the set <b>${esc2(x ? x.name : id)}</b>${x ? ` (${x.count} pictures)` : ""}. Updating it <b>replaces its pictures</b> with the ones of ${esc2(label)} (your other sets are not touched). Do you want to make a backup of it first?`,
          "Back up, then update", "Update without a backup", (backup) => attempt(true, backup));
      };
      if (existing) askReplace(existing); else attempt(false, false);
    };
    box.querySelectorAll("[data-s-si]").forEach((b) => (b.onclick = () => install((replace, backup) => this._hass.callWS({ type: "avatar_weather_card/series_install", series_id: b.dataset.sSi, replace, backup }), `“${b.dataset.name}”`, byId[b.dataset.sSi] ? b.dataset.sSi : null)));
    box.querySelector("#s-imp").onclick = () => box.querySelector("#s-file").click();
    box.querySelector("#s-file").onchange = (ev) => {
      const f = ev.target.files[0]; ev.target.value = "";
      if (!f) return;
      install(async (replace, backup) => {
        const fd = new FormData(); fd.append("replace", replace ? "1" : "0"); fd.append("backup", backup ? "1" : "0"); fd.append("file", f);
        const r = await this._hass.fetchWithAuth("/api/avatar_weather_card/set_import", { method: "POST", body: fd });
        const j = await r.json().catch(() => ({}));
        if (r.status === 409 || j.error === "exists") { const e = new Error(j.message || "exists"); e.code = "exists"; e.exists = j.set; throw e; }
        if (!r.ok) throw new Error(j.message || `Upload failed (HTTP ${r.status})`);
        return j;
      }, `the file ${f.name}`, null);
    };
  }

  // Shows a message under the sets list (after the list has been redrawn).
  _renderSetsMsg(box, text, warn) {
    const el = box.querySelector("#smsg");
    if (el) { el.className = warn ? "err" : "h"; el.textContent = text; }
  }

  // Where finished sets are sent to be shared (the images repository).
  _imagesRepoUrl() { return "https://github.com/carlosteiner/avatar-weather-card-images"; }

  async _renderImages() {
    const r = this.shadowRoot, body = r.getElementById("body");
    let lib = { slots: {} };
    try { lib = await this._hass.callWS({ type: "avatar_weather_card/images_list" }); } catch (e) { /* keep empty */ }
    this._lib = lib;
    const pr = await this._prompts();
    const st = (this._iv = this._iv || { sel: null, open: null, mode: {} });
    if (!st.open) { try { st.open = JSON.parse(localStorage.getItem("awc_img_open") || "{}"); } catch (e) { st.open = {}; } }
    const saveOpen = () => { try { localStorage.setItem("awc_img_open", JSON.stringify(st.open)); } catch (e) { /* private mode */ } };
    const slots = lib.slots || {}, all = Object.keys(slots).sort();
    const events = this._cfg.special_days.map((d) => d.id).filter(Boolean);
    const sel = createSelector({ events: Object.fromEntries(events.map((e) => [e, ["01-01", "01-01"]])) });
    const extra = this._cfg.options.extra_moments || [], MOM = momentsInUse(extra), MOMLAB = momLabels(extra);
    const foldMoment = createSelector({ extraMoments: extra }).foldMoment;   // a time of day that is off -> the section it lives in
    const cellOn = (t, k, m) => plaus(t, k, m);   // weekend cells = the same cells as the weekdays
    const NA = `<td class="q-na"></td>`;
    const SECTIONS = [
      ...MOM.map((m) => ({ key: m, title: MOMLAB[m], kind: "band", m })),
      ...(events.length ? [{ key: "events", title: "Special days", kind: "events" }] : []),
      { key: "music", title: "Music", kind: "music" },
    ];
    const INTRO = {
      events: "One picture per special day and time of day: <code>&lt;day&gt;_&lt;moment&gt;</code>. The weather is ignored on these days. The built-in prompts have scenes for halloween, xmas and newyear: for other days write the scene yourself (or let an AI write it, Prompts tab).",
      music: "Seated pictures for when music plays: <code>music_&lt;temp&gt;_&lt;moment&gt;</code>, with only three temperatures: cold (also chilly), mild, hot (also warm). Alternatives <code>_2</code>, <code>_3</code> are rotated. Their prompt uses the music pose (Prompts tab).",
    };
    const parsedAll = all.map((n) => sel.parse(n)).filter(Boolean);
    const secOf = (p) => (p.event ? "events" : p.music ? "music" : (p.moment === "any" || p.moment === "day") ? "day" : foldMoment(p.moment));
    const bySec = {}; parsedAll.forEach((p) => (bySec[secOf(p)] = bySec[secOf(p)] || []).push(p));
    const baseSet = new Set(all.map((n) => n.replace(/_\d+$/, "")));
    const src = (n) => `${IMAGE_API}/${lib.set ? encodeURIComponent(lib.set) + "/" : ""}${esc(n)}.webp?v=${(slots[n] || {}).v || 0}`;
    const exact = (nm) => all.filter((k) => k.replace(/_\d+$/, "") === nm);
    const WORDS = ["exact", "good", "fallback", "weak fallback"];
    const quality = (c, ideal, wk) => {   // thresholds of the coverage grid
      let sc = c.score;
      if (!wk) return sc === 0 ? 0 : sc <= 0.8 ? 1 : sc <= 2 ? 2 : 3;
      if (c.name.replace(/_\d+$/, "") === ideal) return 0;   // an alternate (_2, _3) of the cell is the cell itself
      if (c.name.endsWith("_weekend")) sc += 0.5;
      return sc <= 0.8 ? 1 : sc <= 2 ? 2 : 3;
    };
    const pick = (nm, music) => {
      const p = sel.parse(nm); if (!p || !all.length) return null;
      return sel.choose(slots, { event: p.event || null, temp: p.temp, hum: p.hum, sky: p.sky, moment: p.moment, weekend: p.weekend }, !!music, "");
    };
    const cellFor = (nm, wk, music) => {
      const c = pick(nm, music);
      if (!c) return { q: 4, name: null, info: `${nm} → nothing to fall back on` };
      const q = quality(c, nm, wk);
      return { q, name: c.name, info: `${nm} → ${c.name} (${WORDS[q]})` };
    };
    const td = (nm, wk, music) => {
      const c = cellFor(nm, wk, music);
      return `<td class="q${c.q}"><button type="button" class="cell" data-n="${esc(nm)}" data-pic="${esc(c.name || "")}" data-q="${c.q}" data-info="${esc(c.info)}" aria-label="${esc(c.info)}"></button></td>`;
    };
    const gridFor = (s) => {
      const wk = st.mode[s.key] === "w";
      if (s.kind === "events") {
        return `<table class="covt"><thead><tr><th></th>${MOM.map((m) => `<th>${MOMLAB[m]}</th>`).join("")}</tr></thead><tbody>${events.map((e) => `<tr><th>${esc(e)}</th>${MOM.map((m) => { const nm = `${e}_${m}`, ok = baseSet.has(nm); return `<td class="q${ok ? 0 : 4}"><button type="button" class="cell" data-n="${esc(nm)}" data-pic="${ok ? esc(exact(nm)[0]) : ""}" data-q="${ok ? 0 : 4}" data-info="${esc(nm + (ok ? " → done" : " → missing"))}" aria-label="${esc(nm)}"></button></td>`; }).join("")}</tr>`).join("")}</tbody></table>`;
      }
      if (s.kind === "music") {
        return `<table class="covt"><thead><tr><th></th>${MOM.map((m) => `<th>${MOMLAB[m]}</th>`).join("")}</tr></thead><tbody>${MUSIC_TEMPS.map((t) => `<tr><th>${t}</th>${MOM.map((m) => td(`music_${t}_${m}${wk ? "_weekend" : ""}`, wk, true)).join("")}</tr>`).join("")}</tbody></table>`;
      }
      return `<table class="covt"><thead><tr><th></th>${SKIES.map((k) => `<th>${k}</th>`).join("")}</tr></thead><tbody>${TEMPS.map((t) => `<tr><th>${t}</th>${SKIES.map((k) => !cellOn(t, k, s.m) ? NA : td(nameOf(t, k, s.m, wk), wk, false)).join("")}</tr>`).join("")}</tbody></table>`;
    };
    const doneOf = (s) => {   // cells (weekday + weekend) that have a picture of their own
      if (s.kind === "events") return [events.length * MOM.length, events.reduce((a, e) => a + MOM.filter((m) => baseSet.has(`${e}_${m}`)).length, 0)];
      if (s.kind === "music") { let n = 0, d = 0; for (const t of MUSIC_TEMPS) for (const m of MOM) for (const wk of [false, true]) { n++; if (baseSet.has(`music_${t}_${m}${wk ? "_weekend" : ""}`)) d++; } return [n, d]; }
      let n = 0, d = 0;
      for (const t of TEMPS) for (const k of SKIES) for (const wk of [false, true]) { if (!cellOn(t, k, s.m)) continue; n++; if (baseSet.has(nameOf(t, k, s.m, wk))) d++; }
      return [n, d];
    };
    const TEMPLAB = { freezing: "freezing", cold: "cold", chilly: "chilly", mild: "mild", warm: "warm", hot: "hot", heatwave: "heatwave" };
    const listFor = (s) => (bySec[s.key] || []).sort((a, b) => (a.name < b.name ? -1 : 1)).map((p) => {
      const what = p.music ? `music · ${p.temp} · ${p.moment}` : p.event ? `${p.event} · ${p.moment}` : `${TEMPLAB[p.temp] || p.temp}${p.hum !== "any" ? " " + p.hum : ""} · ${p.sky} · ${p.moment}`;
      return `<li class="slot"><div class="thumb"><img class="shot" data-asrc="${src(p.name)}" alt=""></div>
        <div class="meta"><code class="sid">${esc(p.name)}</code><p class="cond">${esc(what)}${p.weekend ? " · weekend" : ""}</p></div>
        <span class="chip c-done">Done</span><button class="s" data-pick="${esc(p.base)}" data-sec="${s.key}">Open</button><button class="s" data-del="${esc(p.name)}">Delete</button></li>`;
    }).join("");
    const secHtml = (s) => {
      const [tot, done] = doneOf(s), open = !!st.open[s.key], wk = st.mode[s.key] === "w";
      let inner = "";
      if (open) {
        inner = `<details class="cov" open><summary>What comes out, by ${s.kind === "events" ? "day and time" : s.kind === "music" ? "temperature and time" : "temperature and weather"} ${info("this table", `<p>Tap a cell to see what comes out and to add or replace its picture.</p><ul><li><b>exact</b>: the cell has its own picture</li><li><b>good</b>, <b>fallback</b>, <b>weak fallback</b>: the closest picture is used, from very similar to quite different</li><li><b>nothing</b>: there is no picture to show</li></ul>`)}</summary>
            ${s.kind === "events" ? "" : `<div class="covmode"><button type="button" data-mode="d" data-sec="${s.key}" aria-pressed="${!wk}">Weekdays</button><button type="button" data-mode="w" data-sec="${s.key}" aria-pressed="${wk}">Weekend</button></div>`}
            <div class="covlegend"><span><i class="q0"></i>exact</span><span><i class="q1"></i>good</span><span><i class="q2"></i>fallback</span><span><i class="q3"></i>weak fallback</span><span><i class="q4"></i>nothing</span></div>
            <div class="covwrap">${gridFor(s)}</div><p class="covinfo">Tap a cell.</p>
            <div class="covpanel" data-sec="${s.key}" ${st.sel && st.sel.sec === s.key ? "" : "hidden"}></div></details>
          <ul class="slots">${listFor(s) || `<li class="h" style="list-style:none">No pictures yet.</li>`}</ul>`;
      }
      return `<section class="group"><header class="ghead"><h3><button type="button" class="gtog" data-sec="${s.key}" aria-expanded="${open}">${esc(s.title)}</button></h3>${info(s.title, INTRO[s.key] || "Pictures for this time of day. Where a cell has no picture of its own, the closest one is used.")}<span class="gcount">${done} / ${tot}</span></header>${open ? `<div class="gbody">${inner}</div>` : ""}</section>`;
    };
    const totalCells = SECTIONS.reduce((a, s) => a + doneOf(s)[0], 0), totalDone = SECTIONS.reduce((a, s) => a + doneOf(s)[1], 0);
    body.innerHTML = `
      <h2>Images of the set “${esc(lib.set_name || lib.set || "")}” ${info("images", `<p>This is the active set. To work on another one, or to install, rename, back up or share sets, go to <b>Settings</b>, <i>Picture sets</i>.</p><p><b>To see a prompt:</b> tap a cell. It is ready to copy into your image generator, and you can edit the cell's own scene there. ${pr.custom ? "This set has its own prompt file." : "This set uses the built-in prompts."}</p>`)}</h2>
      <p class="h"><b>${totalDone}</b> of ${totalCells} cells have their own picture ${info("cells", `Weekdays and weekend together, ${all.length} pictures in all. The other cells use the closest picture.`)}<br>
        <b>Drop or paste (Ctrl+V)</b> pictures on a cell or anywhere on this page ${info("adding pictures", `<p>Pictures are named automatically after the selected cell. A second picture for the same cell becomes an alternative (<code>_2</code>, <code>_3</code>…).</p><p>A file already named like a cell (<code>mild_rain_afternoon.png</code>) keeps its name and replaces that picture.</p>`)}</p>
      <div class="log" id="ilog"></div>
      ${SECTIONS.map(secHtml).join("")}`;
    const log = r.getElementById("ilog"), say = (t, bad) => { const d = document.createElement("div"); d.textContent = t; if (bad) d.className = "err"; log.appendChild(d); };

    // ---- upload: the name comes from the cell (dropped on it, or the selected one) unless the file is already named like a slot
    const taken = new Set(all);
    const freeName = (nm) => { if (!taken.has(nm)) return nm; let k = 2; while (taken.has(`${nm}_${k}`)) k++; return `${nm}_${k}`; };
    // ---- pictures on a plain background: cut here (the same function as the editor below), the original is kept on the server
    const decode = async (blob) => {
      const bmp = await createImageBitmap(blob), c = document.createElement("canvas"); c.width = bmp.width; c.height = bmp.height;
      const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(bmp, 0, 0);
      return { w: c.width, h: c.height, canvas: c, data: x.getImageData(0, 0, c.width, c.height).data };
    };
    const pngOf = (data, w, h) => new Promise((ok) => { const c = document.createElement("canvas"); c.width = w; c.height = h; c.getContext("2d").putImageData(new ImageData(data, w, h), 0, 0); c.toBlob(ok, "image/png"); });
    const prepare = async (f) => {         // null: the picture is already transparent and goes up as it is
      const px = await decode(f);
      if (!isOpaque(px.data)) return null;
      const det = detectColor(px.data, px.w, px.h);
      if (det.plain < 0.85) throw new Error("the background is not one plain colour: remove it first (or use a picture with a transparent background)");
      const res = cutBackground(px.data, px.w, px.h, det.color, 45, 3, [], 1);
      return { blob: await pngOf(res.data, px.w, px.h), params: { color: hex(det.color), tol: 45, hole: 3, feather: 1 }, ground: res.ground };
    };
    const send = async (files, cellName, secKey) => {
      files = files.filter((f) => /^image\/(png|webp)$/.test(f.type));
      if (!files.length) { say("Only PNG or WebP pictures (transparent, or with a plain background that is removed automatically).", true); return; }
      let done = 0, last = null;
      for (const f of files) {
        const base = f.name.replace(/\.(png|webp)$/i, "").trim().toLowerCase();
        const own = !cellName && sel.parse(base) ? base : null;
        const cellN = cellName || (own ? null : (st.sel && st.sel.nm));
        if (!own && !cellN) { say(`${f.name}: select a cell first (or name the file after a slot, e.g. mild_rain_afternoon.png).`, true); continue; }
        const name = own || freeName(cellN);
        const fd = new FormData(); fd.append("name", name); if (lib.set) fd.append("set", lib.set);
        const row = document.createElement("div"); row.textContent = `${f.name} → ${name} …`; log.appendChild(row);
        try {
          const pre = await prepare(f);
          if (pre) { fd.append("file", pre.blob, `${name}.png`); fd.append("original", f); fd.append("params", JSON.stringify(pre.params)); if (pre.ground) say(`${f.name}: the ground reaches both sides of the picture, so it will not be centred: crop it to a small patch under the feet.`, true); } else fd.append("file", f);
          const resp = await fetch("/api/avatar_weather_card/upload", { method: "POST", headers: { Authorization: `Bearer ${this._hass.auth.data.access_token}` }, body: fd });
          const j = await resp.json();
          if (resp.ok) { row.textContent = `${f.name} → ${name} ✓`; done++; taken.add(name); last = name.replace(/_\d+$/, ""); } else { row.textContent = `${f.name}: ${j.message}`; row.className = "err"; }
        } catch (e) { row.textContent = `${f.name}: ${e.message}`; row.className = "err"; }
      }
      if (done) {
        const p = sel.parse(last), sk = secKey || (p ? secOf(p) : null);
        if (sk) { st.open[sk] = true; saveOpen(); st.sel = { sec: sk, nm: last }; }
        this._renderImages();
      }
    };
    this._sendPictures = (files) => send(files, null, null);
    if (!this._pasteBound) {
      this._pasteBound = true;
      document.addEventListener("paste", (e) => {
        if (this._tab !== "images" || !this.isConnected || !this._sendPictures) return;
        const t = e.target; if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && !t.readOnly) return;
        const files = [...((e.clipboardData && e.clipboardData.files) || [])];
        if (files.some((f) => /^image\//.test(f.type))) { e.preventDefault(); this._sendPictures(files); }
      });
    }
    const dropTarget = (e) => e.target.closest && (e.target.closest(".cell") || e.target.closest(".celldrop"));
    body.ondragover = (e) => { e.preventDefault(); const t = dropTarget(e); r.querySelectorAll(".over").forEach((x) => x.classList.remove("over")); if (t) t.classList.add("over"); };
    body.ondragleave = (e) => { const t = dropTarget(e); if (t) t.classList.remove("over"); };
    body.ondrop = (e) => {
      e.preventDefault(); r.querySelectorAll(".over").forEach((x) => x.classList.remove("over"));
      const t = dropTarget(e), files = [...e.dataTransfer.files];
      if (t) send(files, t.dataset.n || (st.sel && st.sel.nm), t.closest("[data-sec]") ? t.closest("[data-sec]").dataset.sec : null); else send(files, null, null);
    };

    // ---- background editor: original and result side by side, colour / tolerance / gap size / protected circles, saved as a new transparent picture
    const openBg = async (n, hostEl, done) => {
      const host = hostEl || r.querySelector("#bged"); if (!host) return;
      host.innerHTML = `<p class="h">Loading…</p>`;
      let orig;
      try {
        const resp = await fetch(`/api/avatar_weather_card/original?set=${encodeURIComponent(lib.set || "")}&name=${encodeURIComponent(n)}`, { headers: { Authorization: `Bearer ${this._hass.auth.data.access_token}` } });
        if (!resp.ok) throw new Error((await resp.json()).message || `HTTP ${resp.status}`);
        orig = await resp.blob();
      } catch (e) { host.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
      const px = await decode(orig), saved = (slots[n] || {}).bg || {}, det = detectColor(px.data, px.w, px.h);
      let col = rgb(saved.color) || det.color, tol = Number.isFinite(saved.tol) ? saved.tol : 45, hole = Number.isFinite(saved.hole) ? saved.hole : 3, feather = Number.isFinite(saved.feather) ? Math.max(0, Math.min(4, saved.feather)) : 1, last = null, timer = null;
      // protected shapes [cx, cy, rx, ry, angle] (ellipses; a circle has rx = ry) in picture pixels: nothing inside them is removed. `pending` is the one being drawn.
      const keep = (Array.isArray(saved.keep) ? saved.keep : []).filter((c) => Array.isArray(c) && c.length >= 3 && c.length <= 5 && c.every(Number.isFinite)).map((c) => shape(c));
      const erase = (Array.isArray(saved.erase) ? saved.erase : []).filter((st) => Array.isArray(st) && st.length >= 3 && st.length % 2 === 1 && st.every(Number.isFinite)).map((st) => st.slice());   // eraser strokes [size, x0, y0, x1, y1, ...]
      let eraseSize = 1;
      let sel = -1, edit = null;   // the selected shape and the handle being dragged
      let base = null, dirty = true, pending = null, keyHeld = false, buttonOn = false, eraseKey = false, eraseBtn = false, stroke = null, swallow = false, frame = 0;
      const checker = "repeating-conic-gradient(#8883 0 25%, transparent 0 50%) 50%/14px 14px";
      host.innerHTML = `<div style="margin:10px 0;padding:10px 12px;border:1px solid var(--divider-color);border-radius:10px">
        <b>Background of <code>${esc(n)}</code></b>
        <div style="display:flex;gap:18px;flex-wrap:wrap;align-items:flex-start;margin:8px 0">
        <div id="bgl" style="display:flex;gap:14px;flex:0 0 auto">
          <div><div class="h">Original ${info("original", "Click the picture to pick the background colour.")}</div><div class="bgv" style="overflow:hidden;border-radius:6px;line-height:0;touch-action:none"><canvas id="bgo" style="display:block;cursor:crosshair"></canvas></div></div>
          <div><div class="h">Result</div><div class="bgv" style="overflow:hidden;border-radius:6px;line-height:0;touch-action:none"><canvas id="bgr" style="display:block"></canvas></div></div>
        </div>
        <div id="bgside" style="flex:1 1 280px;min-width:260px;max-width:420px">
        <p style="margin:6px 0">Preview background <span id="bgbgs"></span> ${info("preview background", "Only for looking at the result: the picture stays transparent.")}</p>
        <p style="margin:6px 0">Zoom <button class="s" id="bgzo" type="button" title="Zoom out">\u2212</button> <button class="s" id="bgz1" type="button" title="Back to the whole picture" style="min-width:56px">100%</button> <button class="s" id="bgzi" type="button" title="Zoom in">+</button> ${info("zoom", "Mouse wheel or pinch to zoom, drag to move. Both pictures move together.")}</p>
        <p style="margin:6px 0">Colour <input type="color" id="bgc"> <code id="bgch"></code> <button class="s" id="bgauto" type="button">Detect</button> ${info("colour", "The background colour to remove. <b>Detect</b> finds it by itself; you can also click it in the original picture.")}</p>
        <p style="margin:6px 0">Tolerance <input type="range" id="bgt" min="0" max="100" style="vertical-align:middle;width:160px"> <b id="bgtv"></b> ${info("tolerance", "How close to the colour still counts as background. Higher removes more.")}</p>
        <p style="margin:6px 0">Gap size <input type="range" id="bgh" min="0" max="100" style="vertical-align:middle;width:160px"> <b id="bghv"></b> ${info("gap size", "How wide a closed gap (between the legs or arms) must be to be removed. 0 = all.")}</p>
        <p style="margin:6px 0">Edge softness <input type="range" id="bgf" min="0" max="4" step="1" style="vertical-align:middle;width:160px"> <b id="bgfv"></b> ${info("edge softness", "The edge is cut all or nothing, then softened by this many pixels. 0 = hard edge.")}</p>
        <p style="margin:6px 0">Protect <button class="s" id="bgkb" type="button" aria-pressed="false">Protect area</button> <button class="s" id="bgkp" type="button" title="Finds the ellipse of the base she stands on">Automatic base</button> <button class="s" id="bgku" type="button">Undo last</button> <button class="s" id="bgkc" type="button">Remove all</button> <b id="bgkn"></b> ${info("protect", `<p>Nothing inside a protected shape is removed, background included.</p><ul><li><b>Draw:</b> press <i>Protect area</i> and drag from the centre outwards. Or hold P, click the centre, move, click again. Esc cancels.</li><li><b>Move:</b> drag the dot in the middle.</li><li><b>Resize:</b> drag the squares at the sides.</li><li><b>Turn:</b> drag the round handle above (Shift = steps of 15°).</li><li><b>Remove:</b> press Delete.</li></ul><p><b>Automatic base</b> finds the base the character stands on.</p>`)}</p>
        <p style="margin:6px 0">Eraser <button class="s" id="bgeb" type="button" aria-pressed="false">Erase pixels</button> size <input type="range" id="bges" min="1" max="12" step="1" value="1" style="vertical-align:middle;width:120px"> <b id="bgesv">1</b> px <button class="s" id="bgeu" type="button">Undo last</button> <button class="s" id="bgec" type="button">Remove all</button> <b id="bgen"></b> ${info("eraser", "Makes single pixels transparent: press <i>Erase pixels</i> (or hold F) and click or drag. Inside a protected area nothing is erased. Zoom in to be precise.")}</p>
        <p class="err" id="bgwarn" hidden>The ground reaches both sides of the picture: it will not be centred. Crop it to a small patch under the feet.</p>
        <p style="margin:8px 0 0"><button id="bgsave" type="button">Save</button> <button class="s" id="bgclose" type="button">Close</button><span id="bgmsg" style="margin-left:10px"></span></p></div></div></div>`;
      const q = (id) => host.querySelector("#" + id), co = q("bgo"), cr = q("bgr");
      co.width = cr.width = px.w; co.height = cr.height = px.h; co.getContext("2d").drawImage(px.canvas, 0, 0);
      // the pictures use the room of the window: as big as fits, both side by side
      const fit = () => {
        const hw = host.clientWidth, side = hw >= 900 ? 320 : 0, availW = Math.max(200, (hw - side - 60) / 2), availH = Math.max(240, window.innerHeight * 0.8), f = Math.min(availW / px.w, availH / px.h);
        for (const c of [co, cr]) { c.style.width = Math.round(px.w * f) + "px"; c.style.height = Math.round(px.h * f) + "px"; }
      };
      // what the result is shown on: the checkerboard or a plain colour (to see the edges against red, green, ...)
      const BGS = [["check", "Checkerboard", checker], ["white", "White", "#fff"], ["black", "Black", "#000"], ["red", "Red", "#e5252a"], ["green", "Green", "#18c26a"], ["blue", "Blue", "#2b6cff"], ["pink", "Pink", "#ff2bd6"]];
      let bgMode = "check"; try { bgMode = localStorage.getItem("awc_bg_prev") || "check"; } catch (_) { /* private mode */ }
      if (!BGS.some((b) => b[0] === bgMode)) bgMode = "check";
      const showBg = () => {
        cr.style.background = BGS.find((b) => b[0] === bgMode)[2];
        for (const b of q("bgbgs").children) { b.setAttribute("aria-pressed", String(b.dataset.m === bgMode)); b.classList.toggle("s", b.dataset.m !== bgMode); }
      };
      q("bgbgs").innerHTML = BGS.map((b) => `<button class="s" type="button" data-m="${b[0]}" aria-pressed="false">${b[1]}</button>`).join(" ");
      q("bgbgs").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; bgMode = b.dataset.m; try { localStorage.setItem("awc_bg_prev", bgMode); } catch (_) { /* ignore */ } showBg(); };
      const draw = () => {
        q("bgc").value = hex(col); q("bgch").textContent = hex(col); q("bgt").value = tol; q("bgtv").textContent = tol; q("bgh").value = hole; q("bghv").textContent = hole; q("bgf").value = feather; q("bgfv").textContent = feather;
        clearTimeout(timer); dirty = true;
        timer = setTimeout(() => { compute(); paint(); }, 40);
      };
      // the cut is slow, the shapes are fast: the cut is kept in `base` and the shapes are put on a copy of it
      const compute = () => { base = cutBackground(px.data, px.w, px.h, col, tol, hole, [], 0); dirty = false; };
      const paint = () => {
        cancelAnimationFrame(frame); frame = 0;
        if (!base) return;
        const circles = pending && pending.r >= 1 ? [...keep, [pending.cx, pending.cy, pending.r, pending.r, 0]] : keep;
        const data = base.data.slice();
        eraseStrokes(data, px.w, px.h, stroke ? [...erase, stroke] : erase);
        keepShapes(data, px.data, px.w, px.h, circles);          // the protected shapes win over the eraser: what is inside them always stays
        featherEdge(data, px.w, px.h, feather);          // phase 2 comes last, so the protected shapes get a soft edge too
        last = { data, ground: circles.length ? groundOnBothSides(data, px.w, px.h) : base.ground };
        cr.getContext("2d").putImageData(new ImageData(last.data, px.w, px.h), 0, 0); q("bgwarn").hidden = !last.ground;
        outline();
      };
      const paintSoon = () => { if (!frame) frame = requestAnimationFrame(paint); };
      // zoom: one shared state for both pictures, so the original and the result always show the same part
      const bz = { s: 1, x: 0, y: 0 }, vps = [...host.querySelectorAll(".bgv")], cvs = [co, cr]; let dragged = false;
      const bzApply = () => {
        const w = cr.offsetWidth, h = cr.offsetHeight;
        if (bz.s <= 1.001) { bz.s = 1; bz.x = 0; bz.y = 0; } else { const mx = (w * bz.s - w) / 2, my = (h * bz.s - h) / 2; bz.x = Math.max(-mx, Math.min(mx, bz.x)); bz.y = Math.max(-my, Math.min(my, bz.y)); }
        cvs.forEach((c) => { c.style.transformOrigin = "center"; c.style.transform = bz.s === 1 ? "" : `translate(${bz.x}px, ${bz.y}px) scale(${bz.s})`; });
        q("bgz1").textContent = Math.round(bz.s * 100) + "%";
        outline();
      };
      // the outlines of the shapes and their handles: one drawing over each picture, moved and zoomed with it. On the result they show only while protecting.
      const erasing = () => eraseKey || eraseBtn;
      const protecting = () => !erasing() && (keyHeld || buttonOn);
      const unit = (c) => (c.offsetWidth ? px.w / (c.offsetWidth * bz.s) : 1);   // picture pixels in one screen pixel
      // move (middle), x / y (the four sides), rot (above the shape)
      const handlePoints = (q) => {
        const a = q[4] || 0, ca = Math.cos(a), sa = Math.sin(a), off = 26 * unit(cr);
        const R = (dx, dy, k) => [q[0] + dx * ca - dy * sa, q[1] + dx * sa + dy * ca, k];
        return [R(-q[2], 0, "x"), R(q[2], 0, "x"), R(0, -q[3], "y"), R(0, q[3], "y"), R(0, 0, "move"), R(0, -q[3] - off, "rot")];
      };
      const outline = () => {
        const list = pending ? [...keep, [pending.cx, pending.cy, Math.max(1, pending.r), Math.max(1, pending.r), 0]] : keep;
        overlays.forEach((svg, i) => {
          const c = cvs[i], u = unit(c);
          Object.assign(svg.style, { left: c.offsetLeft + "px", top: c.offsetTop + "px", width: c.offsetWidth + "px", height: c.offsetHeight + "px", transformOrigin: "center", transform: c.style.transform });
          const ring = (qq, colour, dash) => `<ellipse cx="${qq[0]}" cy="${qq[1]}" rx="${qq[2]}" ry="${qq[3]}" fill="none" stroke="${colour}" stroke-width="${(dash ? 1.5 : 3) / bz.s}" ${qq[4] ? `transform="rotate(${qq[4] * 180 / Math.PI} ${qq[0]} ${qq[1]})"` : ""} ${dash ? `stroke-dasharray="${5 / bz.s} ${4 / bz.s}"` : ""} vector-effect="non-scaling-stroke"/>`;
          const handles = (qq, n) => {
            const h = 5 * u, fill = n === sel ? "#e0007a" : "#fff", edge = n === sel ? "#fff" : "#e0007a", sw = 1.5 * u;
            return handlePoints(qq).map(([x, y, k]) => k === "rot"
              ? `<line x1="${qq[0]}" y1="${qq[1]}" x2="${x}" y2="${y}" stroke="#e0007a" stroke-width="${sw}" stroke-dasharray="${3 * u} ${3 * u}" opacity=".7"/><circle cx="${x}" cy="${y}" r="${h * 1.3}" fill="${fill}" stroke="${edge}" stroke-width="${sw}"/><path d="M${x - h * .6} ${y + h * .2}a${h * .6} ${h * .6} 0 1 1 ${h * 1.2} 0" fill="none" stroke="${edge}" stroke-width="${sw * .8}"/>`
              : k === "move" ? `<circle cx="${x}" cy="${y}" r="${h}" fill="${fill}" stroke="${edge}" stroke-width="${sw}"/>`
              : `<rect x="${x - h}" y="${y - h}" width="${2 * h}" height="${2 * h}" fill="${fill}" stroke="${edge}" stroke-width="${sw}"/>`).join("");
          };
          svg.innerHTML = i === 0 || protecting() || pending || edit ? list.map((qq, n) => ring(qq, "#fff", false) + ring(qq, "#e0007a", true) + (n < keep.length ? handles(qq, n) : "")).join("") : "";
        });
        q("bgkn").textContent = keep.length ? `${keep.length} ${keep.length === 1 ? "shape" : "shapes"}` : "";
        q("bgku").disabled = q("bgkc").disabled = !keep.length;
      };
      const mode = () => {
        q("bgkb").classList.toggle("s", !buttonOn); q("bgkb").setAttribute("aria-pressed", String(buttonOn));
        q("bgeb").classList.toggle("s", !eraseBtn); q("bgeb").setAttribute("aria-pressed", String(eraseBtn));
        cr.style.cursor = co.style.cursor = protecting() || erasing() ? "crosshair" : "";
        q("bgen").textContent = erase.length ? `${erase.length} ${erase.length === 1 ? "stroke" : "strokes"}` : ""; q("bgeu").disabled = q("bgec").disabled = !erase.length;
        outline();
      };
      // a shape: the first press sets the centre; the radius follows the pointer until the drag ends or until a second click (a circle: the handles make it an ellipse)
      const inPicture = (e, c) => { const b = c.getBoundingClientRect(); return [(e.clientX - b.left) * px.w / b.width, (e.clientY - b.top) * px.h / b.height]; };
      const radiusTo = (e) => { const [x, y] = inPicture(e, pending.canvas); pending.r = Math.hypot(x - pending.cx, y - pending.cy); };
      const finishCircle = () => { if (pending.r >= 2 && keep.length < 100) { const r = Math.round(pending.r); keep.push([Math.round(pending.cx), Math.round(pending.cy), r, r, 0]); sel = keep.length - 1; } pending = null; paint(); };
      const cancelCircle = () => { pending = null; paint(); };
      // what is under the pointer: a handle (always), or the inside of a shape (while protecting)
      const hit = (e, vp) => {
        const canvas = vp.querySelector("canvas");
        if (vps.indexOf(vp) !== 0 && !protecting()) return null;      // on the result the shapes show only while protecting
        const [x, y] = inPicture(e, canvas), tol = (e.pointerType === "touch" ? 18 : 9) * unit(canvas);
        let best = null, bd = tol;
        for (let i = keep.length - 1; i >= 0; i--) for (const [hx, hy, kind] of handlePoints(keep[i])) {
          const d = Math.hypot(x - hx, y - hy); if (d < bd) { bd = d; best = { i, kind, canvas, p: [x, y] }; }
        }
        if (best || !protecting()) return best;
        for (let i = keep.length - 1; i >= 0; i--) {
          const [cx, cy, rx, ry, an] = keep[i], ex = x - cx, ey = y - cy, u = (ex * Math.cos(an) + ey * Math.sin(an)) / rx, v = (-ex * Math.sin(an) + ey * Math.cos(an)) / ry;
          if (u * u + v * v <= 1) return { i, kind: "move", canvas, p: [x, y] };
        }
        return null;
      };
      const editTo = (e) => {
        const [x, y] = inPicture(e, edit.canvas), s0 = keep[edit.i], a = s0[4] || 0, ex = x - s0[0], ey = y - s0[1];
        if (edit.kind === "move") { s0[0] = edit.start[0] + x - edit.p[0]; s0[1] = edit.start[1] + y - edit.p[1]; }
        else if (edit.kind === "rot") { let an = Math.atan2(ey, ex) + Math.PI / 2; if (e.shiftKey) an = Math.round(an / (Math.PI / 12)) * Math.PI / 12; s0[4] = Math.abs(an) < 0.01 ? 0 : an; }
        else if (edit.kind === "x") s0[2] = Math.max(2, Math.abs(ex * Math.cos(a) + ey * Math.sin(a)));
        else s0[3] = Math.max(2, Math.abs(-ex * Math.sin(a) + ey * Math.cos(a)));
      };
      const removeSel = () => { if (sel < 0 || sel >= keep.length) return false; keep.splice(sel, 1); sel = -1; edit = null; paint(); return true; };
      const circleDown = (e, vp) => {
        if (edit) {
          if (e.pointerType === "touch" && e.pointerId !== edit.pid) { ptr.set(edit.pid, { x: edit.x, y: edit.y, x0: edit.x, y0: edit.y }); edit = null; paint(); return false; }
          return true;
        }
        if (!pending && e.button === 0) {
          const h = hit(e, vp);
          if (h) {
            edit = { ...h, start: keep[h.i].slice(), pid: e.pointerId, x: e.clientX, y: e.clientY }; sel = h.i;
            try { vp.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
            paintSoon(); return true;
          }
        }
        if (pending && pending.down && e.pointerType === "touch" && e.pointerId !== pending.pid) {   // a second finger: it is a pinch, not a shape
          ptr.set(pending.pid, { x: pending.x, y: pending.y, x0: pending.x, y0: pending.y }); cancelCircle(); return false;
        }
        if (e.button !== 0 || (!pending && !protecting())) return false;
        const canvas = vp.querySelector("canvas");
        if (!pending) { const [cx, cy] = inPicture(e, canvas); pending = { cx, cy, r: 0, canvas, first: true, sx: e.clientX, sy: e.clientY }; }
        else { pending.first = false; radiusTo(e); }
        Object.assign(pending, { down: true, pid: e.pointerId, x: e.clientX, y: e.clientY });
        try { vp.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
        paintSoon(); return true;
      };
      const circleMove = (e) => {
        if (edit) { if (e.pointerId === edit.pid) { edit.x = e.clientX; edit.y = e.clientY; editTo(e); paintSoon(); } return true; }
        if (!pending) return false;
        if (pending.down && e.pointerId !== pending.pid) return true;
        pending.x = e.clientX; pending.y = e.clientY; radiusTo(e); paintSoon(); return true;
      };
      const circleUp = (e) => {
        if (edit) { if (e.pointerId !== edit.pid) return false; if (e.type !== "pointercancel") editTo(e); edit = null; paint(); return true; }
        if (!pending || !pending.down || e.pointerId !== pending.pid) return false;
        pending.down = false;
        if (e.type === "pointercancel") { cancelCircle(); return true; }
        radiusTo(e);
        if (!pending.first || Math.hypot(e.clientX - pending.sx, e.clientY - pending.sy) > 4) finishCircle();   // otherwise: wait for the second click
        return true;
      };
      // the base she stands on: an ellipse found from the lowest part of the figure (not added twice)
      const autoBase = () => {
        const e = detectPedestal(px.data, px.w, px.h, col), m = q("bgmsg"); m.className = "";
        if (!e) { m.className = "err"; m.textContent = "No base found: draw it by hand."; return; }
        m.textContent = "";
        if (!keep.some((k) => Math.abs(k[0] - e[0]) < 15 && Math.abs(k[1] - e[1]) < 25 && Math.abs(k[2] - e[2]) < 30) && keep.length < 100) keep.push(e);
        sel = keep.length - 1; edit = null; pending = null; paint();
      };
      const bzAt = (f, cx, cy, vp) => {
        const b = vp.getBoundingClientRect(), px = cx - (b.left + b.width / 2), py = cy - (b.top + b.height / 2), s2 = Math.max(1, Math.min(10, bz.s * f)), k = s2 / bz.s;
        bz.x = px - (px - bz.x) * k; bz.y = py - (py - bz.y) * k; bz.s = s2; bzApply();
      };
      const bzMid = (f) => { const b = vps[0].getBoundingClientRect(); bzAt(f, b.left + b.width / 2, b.top + b.height / 2, vps[0]); };
      q("bgzi").onclick = () => bzMid(1.5); q("bgzo").onclick = () => bzMid(1 / 1.5); q("bgz1").onclick = () => { bz.s = 1; bzApply(); };
      const ptr = new Map(); let pinch = 0;
      const overlays = vps.map((vp) => {
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("viewBox", `0 0 ${px.w} ${px.h}`); svg.setAttribute("preserveAspectRatio", "none"); svg.setAttribute("aria-hidden", "true");
        svg.style.cssText = "position:absolute;pointer-events:none;overflow:visible";
        vp.style.position = "relative"; vp.appendChild(svg); return svg;
      });
      vps.forEach((vp) => {
        vp.addEventListener("wheel", (e) => { e.preventDefault(); bzAt(e.deltaY < 0 ? 1.25 : 1 / 1.25, e.clientX, e.clientY, vp); }, { passive: false });
        vp.addEventListener("pointerdown", (e) => {
          if (erasing() && e.button === 0 && !stroke) {     // the eraser: one stroke per press, every point is a pixel of the picture
            const [x, y] = inPicture(e, vp.querySelector("canvas")), X = Math.max(0, Math.min(px.w - 1, Math.floor(x))), Y = Math.max(0, Math.min(px.h - 1, Math.floor(y)));
            stroke = [eraseSize, X, Y]; stroke.pid = e.pointerId; swallow = true; try { vp.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
            paintSoon(); return;
          }
          swallow = circleDown(e, vp); if (swallow) return; ptr.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY }); dragged = false; if (ptr.size === 2) { const [a, b] = [...ptr.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); } });
        vp.addEventListener("pointermove", (e) => {
          if (stroke) {
            if (e.pointerId === stroke.pid && stroke.length < 2001) {
              const [x, y] = inPicture(e, vp.querySelector("canvas")), X = Math.max(0, Math.min(px.w - 1, Math.floor(x))), Y = Math.max(0, Math.min(px.h - 1, Math.floor(y)));
              if (X !== stroke[stroke.length - 2] || Y !== stroke[stroke.length - 1]) { stroke.push(X, Y); paintSoon(); }
            }
            return;
          }
          if (circleMove(e)) return;
          if (!pending && !ptr.size) { const h = hit(e, vp); vp.style.cursor = h ? { move: "move", x: "ew-resize", y: "ns-resize", rot: "grab" }[h.kind] : protecting() ? "crosshair" : ""; }
          const o = ptr.get(e.pointerId); if (!o) return;
          if (ptr.size === 2) { o.x = e.clientX; o.y = e.clientY; const [a, b] = [...ptr.values()], d = Math.hypot(a.x - b.x, a.y - b.y); if (pinch) bzAt(d / pinch, (a.x + b.x) / 2, (a.y + b.y) / 2, vp); pinch = d; dragged = true; return; }
          const dx = e.clientX - o.x, dy = e.clientY - o.y; o.x = e.clientX; o.y = e.clientY;
          if (Math.hypot(e.clientX - o.x0, e.clientY - o.y0) > 4) dragged = true;
          if (bz.s > 1 && dragged) { bz.x += dx; bz.y += dy; bzApply(); try { vp.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ } }
        });
        const up = (e) => {
          if (stroke) { if (e.pointerId === stroke.pid && erase.length < 2000) { erase.push(stroke.slice()); } if (e.pointerId === stroke.pid) { stroke = null; mode(); paint(); } return; }
          if (circleUp(e)) return; ptr.delete(e.pointerId); pinch = 0; setTimeout(() => { dragged = false; }, 0); };
        vp.addEventListener("pointerup", up); vp.addEventListener("pointercancel", up);
      });
      q("bgc").oninput = (e) => { col = rgb(e.target.value) || col; draw(); };
      q("bgt").oninput = (e) => { tol = +e.target.value; draw(); };
      q("bgh").oninput = (e) => { hole = +e.target.value; draw(); };
      q("bgf").oninput = (e) => { feather = +e.target.value; draw(); };
      q("bgauto").onclick = () => { col = det.color; draw(); };
      q("bgkb").onclick = () => { buttonOn = !buttonOn; if (buttonOn) eraseBtn = false; if (!buttonOn) pending = null; mode(); paint(); };
      q("bgeb").onclick = () => { eraseBtn = !eraseBtn; if (eraseBtn) { buttonOn = false; pending = null; } mode(); paint(); };
      q("bges").oninput = (e) => { eraseSize = +e.target.value; q("bgesv").textContent = eraseSize; };
      q("bgeu").onclick = () => { erase.pop(); mode(); paint(); };
      q("bgec").onclick = () => { erase.length = 0; mode(); paint(); };
      q("bgku").onclick = () => { keep.pop(); sel = -1; edit = null; cancelCircle(); };
      q("bgkc").onclick = () => { keep.length = 0; sel = -1; edit = null; cancelCircle(); };
      q("bgkp").onclick = autoBase;
      // the P key and Esc: listened on the window while this editor is on screen
      const keys = new AbortController(), box = host.firstElementChild;
      const onScreen = () => { if (!box.isConnected) { keys.abort(); return false; } return box.getClientRects().length > 0; };
      window.addEventListener("keydown", (e) => {
        if (!onScreen()) return;
        if (e.key === "Escape" && pending) { e.preventDefault(); e.stopPropagation(); cancelCircle(); return; }
        if ((e.key === "Delete" || e.key === "Backspace") && sel >= 0 && !e.ctrlKey && !e.metaKey && !e.altKey) {
          const t = e.composedPath()[0];
          if (!(t && (t.tagName === "TEXTAREA" || (t.tagName === "INPUT" && !/^(range|color|radio|checkbox|button|file)$/.test(t.type)))) && removeSel()) e.preventDefault();
          return;
        }
        if ((e.key !== "p" && e.key !== "P" && e.key !== "f" && e.key !== "F") || e.ctrlKey || e.metaKey || e.altKey) return;
        const t = e.composedPath()[0];
        if (t && (t.tagName === "TEXTAREA" || (t.tagName === "INPUT" && !/^(range|color|radio|checkbox|button|file)$/.test(t.type)))) return;
        if (e.key === "f" || e.key === "F") { if (!eraseKey) { eraseKey = true; mode(); } return; }
        if (!keyHeld) { keyHeld = true; mode(); }
      }, { signal: keys.signal });
      const release = () => { if (keyHeld || eraseKey) { keyHeld = false; eraseKey = false; mode(); } };
      window.addEventListener("keyup", (e) => { if (onScreen() && (e.key === "p" || e.key === "P" || e.key === "f" || e.key === "F")) release(); }, { signal: keys.signal });
      window.addEventListener("blur", () => { if (onScreen()) release(); }, { signal: keys.signal });
      window.addEventListener("resize", () => { if (onScreen()) { fit(); bzApply(); } }, { signal: keys.signal });
      co.onclick = (e) => { if (swallow || dragged) return; const b = co.getBoundingClientRect(), x = Math.min(px.w - 1, Math.max(0, Math.floor((e.clientX - b.left) * px.w / b.width))), y = Math.min(px.h - 1, Math.max(0, Math.floor((e.clientY - b.top) * px.h / b.height))), i = (y * px.w + x) * 4; col = [px.data[i], px.data[i + 1], px.data[i + 2]]; draw(); };
      q("bgclose").onclick = () => { clearTimeout(timer); keys.abort(); host.innerHTML = ""; if (done) done("close"); };
      q("bgsave").onclick = async () => {
        const m = q("bgmsg"); m.className = ""; m.textContent = "Saving…";
        try {
          clearTimeout(timer); pending = null; edit = null;      // a shape not finished yet is not saved
          if (dirty) compute();
          paint();
          const fd = new FormData(); fd.append("name", n); if (lib.set) fd.append("set", lib.set);
          fd.append("file", await pngOf(last.data, px.w, px.h), `${n}.png`); fd.append("original", orig); fd.append("params", JSON.stringify({ color: hex(col), tol, hole, feather, keep, erase }));
          const resp = await fetch("/api/avatar_weather_card/upload", { method: "POST", headers: { Authorization: `Bearer ${this._hass.auth.data.access_token}` }, body: fd });
          const j = await resp.json(); if (!resp.ok) throw new Error(j.message || `HTTP ${resp.status}`);
          this._renderImages();
          if (done) { clearTimeout(timer); keys.abort(); host.innerHTML = ""; done("saved"); }
        } catch (e) { m.className = "err"; m.textContent = e.message || "Error"; }
      };
      fit(); showBg();
      mode();
      draw();
      requestAnimationFrame(fit);   // the pop-up may only get its width after this
    };

    this._openBgIn = openBg;   // used by the picture pop-up

    // ---- the panel of the selected cell
    const showPanel = () => {
      r.querySelectorAll(".covpanel").forEach((p) => { p.hidden = true; p.innerHTML = ""; });
      r.querySelectorAll(".cell.sel").forEach((c) => c.classList.remove("sel"));
      if (!st.sel) return;
      const box = r.querySelector(`.covpanel[data-sec="${st.sel.sec}"]`); if (!box) return;
      const nm = st.sel.nm, s = SECTIONS.find((x) => x.key === st.sel.sec) || {};
      const cellBtn = box.closest(".group").querySelector(`.cell[data-n="${nm}"]`);
      if (cellBtn) cellBtn.classList.add("sel");
      const ex = exact(nm), c = ex.length ? null : cellFor(nm, /_weekend$/.test(nm), s.kind === "music");
      const pics = ex.length
        ? `<div style="display:flex;gap:12px;flex-wrap:wrap">${ex.map((n) => `<div class="card" style="width:150px"><img style="height:210px" data-asrc="${src(n)}"><div>${esc(n)}</div><button class="s" data-del="${esc(n)}">Delete</button>${(slots[n] || {}).orig ? `<button class="s" data-bg="${esc(n)}">Background…</button>` : ""}</div>`).join("")}</div><div id="bged"></div>`
        : `<p class="h"><span class="err">No picture of its own yet.</span> ${c && c.name ? `Today this cell shows <code>${esc(c.name)}</code> (${WORDS[c.q]}).` : "There is no other picture to fall back on."}</p>${c && c.name ? `<img style="height:150px;opacity:.6" src="${src(c.name)}">` : ""}`;
      const scene = sceneOf(pr.p, nm), full = assemble(pr.p, nm);
      const prompt = `<h4 style="margin:14px 0 4px">Scene of this picture ${info("scene", `What happens in this one picture: clothes, what each hand holds, light, mood${s.kind === "music" ? "" : ", the ground under the feet"}. The shared sections (Prompts tab) are added in front of it.`)}</h4>
          <textarea id="iscene" rows="6" placeholder="No scene yet for ${esc(nm)}: write one here.">${esc(scene)}</textarea>
          <p><button class="s" id="isave">Save scene</button><span id="ismsg" style="margin-left:10px"></span></p>
          <h4 style="margin:14px 0 4px">The whole prompt</h4>
          <p><button id="icopy" ${full ? "" : "disabled"}>Copy prompt</button> <button class="s" id="ipeek">Show / hide</button><span id="imsg" style="margin-left:10px"></span></p>
          <textarea id="itext" readonly hidden style="min-height:220px">${esc(full)}</textarea>`;
      box.hidden = false;
      box.innerHTML = `<div style="padding:12px 14px;border-radius:10px;background:var(--card-background-color);margin-top:8px"><div><b><code>${esc(nm)}</code></b></div>${pics}
        <div class="drop celldrop" data-n="${esc(nm)}" style="padding:14px">Drop or paste (Ctrl+V) the picture for this cell: it will be saved as <code>${esc(freeName(nm))}</code></div>${prompt}</div>`;
      const m = box.querySelector("#imsg"), t = box.querySelector("#itext");
      box.querySelector("#icopy").onclick = async () => { try { await navigator.clipboard.writeText(t.value); m.textContent = "Copied ✓"; } catch (e) { t.hidden = false; t.select(); m.textContent = "Press Ctrl+C"; } };
      box.querySelector("#ipeek").onclick = () => { t.hidden = !t.hidden; };
      box.querySelector("#isave").onclick = async () => {
        const sm = box.querySelector("#ismsg"), q = parsePrompts(pr.text), k = baseName(nm), v = box.querySelector("#iscene").value.trim();
        if (v) { if (!(k in q.scenes)) q.order.push(k); q.scenes[k] = v; } else { delete q.scenes[k]; q.order = q.order.filter((x) => x !== k); }
        try { await this._savePrompts(serializePrompts(q)); this._renderImages(); } catch (e) { sm.className = "err"; sm.textContent = e.message || "Error"; }
      };
    };
    showPanel();

    // ---- clicks: open/close a section, weekday/weekend, select a cell, open or delete a picture
    body.onclick = async (e) => {
      const t = e.target.closest("button"); if (!t) return;
      if (t.classList.contains("gtog")) { st.open[t.dataset.sec] = !st.open[t.dataset.sec]; saveOpen(); this._renderImages(); return; }
      if (t.dataset.mode) { st.mode[t.dataset.sec] = t.dataset.mode; if (st.sel && st.sel.sec === t.dataset.sec) st.sel = null; this._renderImages(); return; }
      if (t.classList.contains("cell")) {
        const info = t.closest(".covwrap").parentElement.querySelector(".covinfo"); if (info) info.textContent = t.dataset.info;
        st.sel = { sec: t.closest("details").parentElement.parentElement.querySelector(".gtog").dataset.sec, nm: t.dataset.n }; showPanel(); return;
      }
      if (t.dataset.pick) { st.sel = { sec: t.dataset.sec, nm: t.dataset.pick }; showPanel(); const b = r.querySelector(`.covpanel[data-sec="${t.dataset.sec}"]`); if (b) b.scrollIntoView({ block: "center", behavior: "smooth" }); return; }
      if (t.dataset.bg) { openBg(t.dataset.bg); return; }
      if (t.dataset.del) {
        if (!confirm(`Delete ${t.dataset.del}?`)) return;
        await this._hass.callWS({ type: "avatar_weather_card/image_delete", name: t.dataset.del, set: lib.set || "" });
        this._renderImages();
      }
    };
  }

  _renderSettings() {
    const c = this._cfg, xm = c.options.extra_moments || [];
    this._psecOpen = this._psecOpen || {};   // the sections are closed by default; one the user opened stays open across redraws
    const nx = (x) => cellNames(c.special_days.map((d) => d.id).filter(Boolean), x).length;
    const weather = this._ids("weather"), cals = this._ids("calendar");
    const name = (e) => `${esc(this._hass.states[e]?.attributes.friendly_name || e)} <small>${esc(e)}</small>`;
    this.shadowRoot.getElementById("body").innerHTML = `
        <details class="psec" data-psec="sets" ${this._psecOpen['sets'] ? "open" : ""}><summary><h2>Picture sets</h2> ${info("picture sets", "The characters: choose the active one, install more, back up and share.")}</summary>
        <div id="sets"><p class="h">Loading…</p></div>
        </details>

        <details class="psec" data-psec="weather" ${this._psecOpen['weather'] ? "open" : ""}><summary><h2>Weather sources</h2> ${info("weather sources", `<p>Tick the weather entities to use and give each a <b>weight</b>.</p><p>Temperature, humidity and wind are averaged with these weights. The sky condition is the one with the highest total weight.</p>`)}</summary>
        <table id="wt"><tr><td></td><td><small>entity</small></td><td><small>now</small></td><td><small>weight</small></td></tr>
        ${weather.map((e) => { const src = c.weather_sources.find((x) => x.entity === e); const st = this._hass.states[e]; const a = st.attributes || {};
          return `<tr><td><input type="checkbox" data-w="${esc(e)}" ${src ? "checked" : ""}></td><td>${name(e)}</td>
            <td><small>${esc(st.state)}${a.temperature != null ? ", " + esc(a.temperature) + "°" : ""}</small></td>
            <td><input type="number" min="0" max="100" step="0.5" data-wt="${esc(e)}" value="${src ? src.weight : 1}" style="width:70px" ${src ? "" : "disabled"}></td></tr>`; }).join("")}
        </table>
        ${weather.length ? "" : "<p class='h'>No weather entities found.</p>"}
        <div id="result" style="margin-top:12px;padding:12px 14px;border-radius:10px;background:var(--card-background-color)"></div>
        </details>

        <details class="psec" data-psec="holidays" ${this._psecOpen['holidays'] ? "open" : ""}><summary><h2>Public holidays</h2> ${info("public holidays", "On holidays the avatar uses the weekend look.")}</summary>
        <p>Holiday calendar ${info("holiday calendar", "A calendar made by the “Holiday” integration of Home Assistant (Settings → Devices &amp; services).")}</p>
        <select id="cal"><option value="">— none —</option>${cals.map((e) => `<option value="${esc(e)}" ${c.holiday_calendar === e ? "selected" : ""}>${esc(this._hass.states[e]?.attributes.friendly_name || e)} (${esc(e)})</option>`).join("")}</select>
        <div id="hol" style="margin-top:8px"></div>
        <p style="margin-top:12px">Extra holidays ${info("extra holidays", `<p>Local feasts that are not in the calendar, one per line, month first:</p><ul><li><code>06-24</code>: 24 June, every year</li><li><code>2027-06-24</code>: only that year</li></ul>`)}</p>
        <textarea id="extra">${esc(c.extra_holidays.join("\n"))}</textarea>
        <div id="extrainfo" class="h" style="margin-top:4px"></div>
        </details>

        <details class="psec" data-psec="special" ${this._psecOpen['special'] ? "open" : ""}><summary><h2>Special days</h2> ${info("special days", "Days with pictures of their own (a birthday, Halloween…). The weather is ignored on these days. When two overlap, the first one in the list wins: move it with the arrows.")}</summary>
        <table id="sd"><tr><td><small>name</small>${info("name", `<p>The first part of the picture names: <code>birthday</code> → <code>birthday_morning</code>.</p><p>Only lowercase letters, numbers and _ are possible. Anything else is converted automatically.</p>`)}</td><td><small>start</small>${info("start", `<p>Month first, then day: <code>12-24</code> is 24 December, every year.</p><p>You can add a time: <code>12-24 18:00</code>.</p>`)}</td><td><small>end</small>${info("end", `<p>The last day, written like the start: <code>12-26</code>. For a single day write the same date.</p><p>You can add a time: <code>12-26 12:00</code>.</p>`)}</td><td></td><td><small>pictures</small>${info("pictures", "How many pictures this day has in the active set. Add them in the <b>Images</b> tab.")}</td></tr>
          ${c.special_days.map((d, i) => `<tr><td><input data-k="id" data-i="${i}" value="${esc(d.id)}" size="14"></td><td><input data-k="start" data-i="${i}" value="${esc(d.start)}" size="12"></td><td><input data-k="end" data-i="${i}" value="${esc(d.end)}" size="12"></td><td><button class="s" data-up="${i}" ${i === 0 ? "disabled" : ""} title="Move up">▲</button> <button class="s" data-down="${i}" ${i === c.special_days.length - 1 ? "disabled" : ""} title="Move down">▼</button> <button class="s" data-del="${i}">✕</button></td><td class="sdinfo" data-i="${i}"></td></tr>`).join("")}
        </table>
        <div id="sdwarn" style="margin:6px 0"></div>
        <p><button class="s" id="add">+ Add special day</button></p>
        </details>

        <details class="psec" data-psec="thresholds" ${this._psecOpen['thresholds'] ? "open" : ""}><summary><h2>Thresholds and options</h2> ${info("thresholds and options", `<p>These decide which picture is wanted.</p><ul><li><b>Temperature:</b> five bands, which pick the outfit. The music pictures use only three: cold (with chilly), mild, hot (with warm).</li><li><b>Sky:</b> clear, cloudy, rain or snow. Fog and wind count as cloudy, storms and hail as rain, sleet and snowstorms as snow.</li><li><b>Humidity</b> does not change the picture.</li></ul>`)}</summary>
        <table id="tb" style="width:auto">
          ${(() => {
            const T = c.options.temp_bands;
            const bands = [["hot", "hot (incl. heatwave)"], ["warm", "warm"], ["mild", "mild"], ["chilly", "chilly"], [null, "cold (incl. freezing)"]];
            // From the hottest down: a band row, then the threshold that separates it from the next colder band.
            return bands.map(([k, lbl], i) => `<tr><td class="bn" data-band="${i}" style="padding:6px 18px 6px 0"><b>${lbl}</b> <small class="rng"></small></td><td></td></tr>` +
              (k ? `<tr><td style="text-align:right;padding-right:10px;opacity:.7">threshold</td><td><input type="number" step="0.5" style="width:70px" data-tb="${k}" value="${T[k]}"> °C</td></tr>` : "")).join("");
          })()}
        </table>
        <p style="margin:10px 0 2px">
        <label><input type="checkbox" data-op="weekend_looks" ${c.options.weekend_looks ? "checked" : ""}> Weekend look on weekends and holidays ${info("weekend look", "Uses the pictures made for the weekend (<code>_weekend</code>). When off, the weekday pictures are used every day.")}</label>
        <label>Change alternative pictures every <input type="number" min="1" max="1440" style="width:64px" data-op="rotate_minutes" value="${c.options.rotate_minutes}"> minutes ${info("alternative pictures", "When a cell has more than one picture (<code>_2</code>, <code>_3</code>…) they are shown in turn.")}</label></p>
        </details>

        <details class="psec" data-psec="times" ${this._psecOpen['times'] ? "open" : ""}><summary><h2>Times of day</h2> ${info("times of day", "Which pictures are used at which hour. Five times of day are always used, three more are optional. The coloured bar at the bottom shows the result.")}</summary>
        <p>Sun entity <select data-opsel="sun_entity">${this._ids("sun").map((e) => `<option value="${esc(e)}" ${c.options.sun_entity === e ? "selected" : ""}>${esc(e)}</option>`).join("") || `<option value="sun.sun">sun.sun</option>`}</select>
          ${info("sun entity", "Where sunrise and sunset come from. If it is missing, the first sun.* entity is used.")}</p>
        <p><b>Optional times of day</b> ${info("optional times of day", `<p>When one is off, the time of day before it covers it.</p><p>Each one adds ${nx(["midday"]) - nx([])} pictures (weekdays, weekend, music and special days). You can add only some of them: where one is missing the closest picture is used.</p><p>The built-in prompts have a scene for each of them. A set with its own prompt file needs them added (Images tab, or let an AI write them, Prompts tab).</p>`)}</p>
        <label><input type="checkbox" data-xm="midday" ${xm.includes("midday") ? "checked" : ""}> Midday ${info("midday", "When off, it is part of the morning.")}</label>
        <label><input type="checkbox" data-xm="goldenhour" ${xm.includes("goldenhour") ? "checked" : ""}> Sunset, from
          <input type="number" min="10" max="180" style="width:64px" data-op="golden_minutes" value="${c.options.golden_minutes}"> min before ${info("sunset", "The golden hour: from these minutes before the sunset until the evening starts. The “Sunset” time below only shows today's start. When off, it is part of the afternoon.")}</label>
        <label><input type="checkbox" data-xm="lateevening" ${xm.includes("lateevening") ? "checked" : ""}> Late evening ${info("late evening", "It must start before the night. When off, it is part of the evening.")}</label>
        <p class="h" id="xmcount"></p>
        <label><input type="checkbox" data-op="follow_dawn" ${c.options.follow_dawn ? "checked" : ""}> Morning starts at sunrise +
          <input type="number" min="-120" max="240" style="width:64px" data-op="dawn_offset" value="${c.options.dawn_offset}"> min ${info("morning at sunrise", "Minutes after the sunrise; a negative number means before. The “Morning” time below then only shows today's start. Untick it to set the time by hand.")}</label>
        <label><input type="checkbox" data-op="follow_dusk" ${c.options.follow_dusk ? "checked" : ""}> Evening starts at sunset +
          <input type="number" min="-120" max="240" style="width:64px" data-op="dusk_offset" value="${c.options.dusk_offset}"> min ${info("evening at sunset", "Minutes after the sunset; a negative number means before. The “Evening” time below then only shows today's start. Untick it to set the time by hand.")}</label>
        <p style="margin-top:12px"><b>Start times</b> ${info("start times", "When each time of day starts. The night can start before or after midnight.")}</p>
        <table><tr><td></td><td><small>weekdays</small></td><td class="fc" ${c.options.free_moments_enabled ? "" : "hidden"}><small>weekends and holidays</small></td></tr>
          ${["EARLYMORNING", "MORNING", "MIDDAY", "AFTERNOON", "GOLDENHOUR", "EVENING", "LATEEVENING", "NIGHT"].map((k) => `<tr data-row="${k.toLowerCase()}"><td></td><td><input type="time" ${k === "GOLDENHOUR" ? "data-gh disabled" : `data-mo="${k}" value="${c.options.moments[k]}"`}></td><td class="fc" ${c.options.free_moments_enabled ? "" : "hidden"}><input type="time" ${k === "GOLDENHOUR" ? "data-gh disabled" : `data-mf="${k}" value="${c.options.moments_free[k]}"`}></td></tr>`).join("")}</table>
        <label><input type="checkbox" data-op="free_moments_enabled" ${c.options.free_moments_enabled ? "checked" : ""}> Different times on weekends and holidays</label>
        <div id="timeline" style="margin-top:10px"></div>
        </details>
        <p style="margin-top:28px"><button id="save">Save</button><span id="msg"></span></p>`;
    const r = this.shadowRoot;
    r.querySelectorAll("details.psec").forEach((d) => d.addEventListener("toggle", () => { this._psecOpen[d.dataset.psec] = d.open; }));
    r.getElementById("add").onclick = () => { this._collect(); this._cfg.special_days.push({ id: "", start: "", end: "" }); this._render(); };
    r.querySelectorAll("[data-del]").forEach((b) => (b.onclick = () => { this._collect(); this._cfg.special_days.splice(+b.dataset.del, 1); this._render(); }));
    const move = (i, j) => this._keepScroll(() => { this._collect(); const a = this._cfg.special_days; [a[i], a[j]] = [a[j], a[i]]; this._render(); });
    r.querySelectorAll("[data-up]").forEach((b) => (b.onclick = () => move(+b.dataset.up, +b.dataset.up - 1)));
    r.querySelectorAll("[data-down]").forEach((b) => (b.onclick = () => move(+b.dataset.down, +b.dataset.down + 1)));
    r.getElementById("save").onclick = () => this._save();
    r.querySelectorAll("[data-w]").forEach((x) => (x.onchange = () => { r.querySelector(`[data-wt="${x.dataset.w}"]`).disabled = !x.checked; this._updateResult(); }));
    r.querySelectorAll("[data-wt]").forEach((x) => (x.oninput = () => this._updateResult()));
    r.getElementById("cal").onchange = () => { this._updateResult(); this._updateHolidays(); };
    r.getElementById("extra").oninput = () => { this._updateResult(); this._updateExtra(); };
    r.querySelectorAll("#sd input").forEach((x) => x.addEventListener("input", () => { this._collect(); this._updateSpecial(); }));
    r.querySelectorAll('#sd input[data-k="id"]').forEach((x) => x.addEventListener("change", () => this._fixDayIds()));
    r.querySelectorAll("[data-tb],[data-mo],[data-mf],[data-op],[data-opsel],[data-xm]").forEach((x) => x.addEventListener("input", () => {
      if (x.dataset.xm === "midday" && x.checked) this._startMidday();
      if (x.dataset.op === "free_moments_enabled") r.querySelectorAll(".fc").forEach((m) => (m.hidden = !x.checked));
      this._syncMorning(); this._collect(); this._syncMoments(); this._updateResult(); this._updateTimeline(); this._updateRanges();
    }));
    this._updateResult(); this._updateHolidays(); this._updateExtra(); this._syncMoments(); this._syncMorning(); this._updateSpecial(); this._updateTimeline(); this._updateRanges();
    this._renderSets(r.getElementById("sets"));
    this._hass.callWS({ type: "avatar_weather_card/images_list" }).then((l) => { this._lib = l; this._updateSpecial(); this._updateResult(); }).catch(() => {});
  }

  // The sun entity: the configured one, else the first sun.* that exists.
  _sun() {
    const st = this._hass.states, id = this._cfg.options.sun_entity;
    return st[id] || st[Object.keys(st).find((k) => k.startsWith("sun."))] || null;
  }

  _selOpts() {
    const o = this._cfg.options;
    return { windKmh: o.wind_kmh, humidPct: o.humid_pct, weekendLooks: o.weekend_looks, moments: o.moments,
      tempBands: o.temp_bands, followDawn: o.follow_dawn, dawnOffset: o.dawn_offset, followDusk: o.follow_dusk, duskOffset: o.dusk_offset, freeMoments: o.free_moments_enabled ? o.moments_free : null, extraMoments: o.extra_moments };
  }

  // The rows, the labels and the note that depend on which optional times of day are on.
  _syncMoments() {
    const r = this.shadowRoot, xm = this._cfg.options.extra_moments || [], lab = momLabels(xm), used = momentsInUse(xm);
    r.querySelectorAll("[data-row]").forEach((tr) => { tr.hidden = !used.includes(tr.dataset.row); tr.firstElementChild.textContent = lab[tr.dataset.row]; });
    const events = this._cfg.special_days.map((d) => d.id).filter(Boolean), n = (x) => cellNames(events, x).length;
    r.getElementById("xmcount").textContent = `Pictures for a complete set: ${n(xm)}`;
  }

  // Midday was off, so its time is only a placeholder: start it at 12:00, or halfway when that is not between morning and afternoon.
  _startMidday() {
    const r = this.shadowRoot, mins = (v) => { const m = /^(\d\d):(\d\d)$/.exec(v || ""); return m ? +m[1] * 60 + +m[2] : null; };
    for (const a of ["data-mo", "data-mf"]) {
      const at = (k) => r.querySelector(`[${a}="${k}"]`), from = mins(at("MORNING").value), to = mins(at("AFTERNOON").value), cur = mins(at("MIDDAY").value);
      if (from == null || to == null || (cur > from && cur < to - 1)) continue;
      const t = from < 720 && 720 < to ? 720 : Math.round((from + to) / 2);
      at("MIDDAY").value = String(Math.floor(t / 60)).padStart(2, "0") + ":" + String(t % 60).padStart(2, "0");
    }
  }

  // "Morning starts at sunrise": the Morning inputs show today's start (read-only); otherwise the saved time, editable.
  _syncMorning() {
    const r = this.shadowRoot, o = this._cfg.options;
    const follow = r.querySelector('[data-op="follow_dawn"]')?.checked;
    const off = parseFloat(r.querySelector('[data-op="dawn_offset"]')?.value) || 0;
    const rise = sunriseMinutes(this._sun());
    const mins = (v) => { const m = /^(\d\d):(\d\d)$/.exec(v || ""); return m ? +m[1] * 60 + +m[2] : null; };
    const hh = (m) => String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
    [["data-mo", o.moments], ["data-mf", o.moments_free]].forEach(([attr, saved]) => {
      const inp = r.querySelector(`[${attr}="MORNING"]`); if (!inp) return;
      if (follow && rise != null) {
        const early = mins(r.querySelector(`[${attr}="EARLYMORNING"]`).value), aft = mins(r.querySelector(`[${attr}="AFTERNOON"]`).value), mid = r.querySelector('[data-xm="midday"]')?.checked ? mins(r.querySelector(`[${attr}="MIDDAY"]`).value) : aft != null ? aft - 1 : null;
        let t = rise + off;
        if (early != null) t = Math.max(early + 30, t);
        if (mid != null) t = Math.min(mid - 30, t);
        inp.value = hh(Math.max(0, Math.min(1439, Math.round(t)))); inp.disabled = true;
        inp.title = "Follows the sunrise (see the checkbox above)";
      } else { if (inp.disabled) inp.value = saved.MORNING; inp.disabled = false; inp.title = ""; }   // back to the saved time only when it was following the sun: never overwrite what is being typed
    });
    // "Evening starts at sunset": the Evening inputs show today's start (sunset + delay, same limits as the picker); otherwise the saved time.
    const followDusk = r.querySelector('[data-op="follow_dusk"]')?.checked, doff = parseFloat(r.querySelector('[data-op="dusk_offset"]')?.value) || 0;
    const sset = sunsetMinutes(this._sun());
    [["data-mo", o.moments], ["data-mf", o.moments_free]].forEach(([attr, saved]) => {
      const inp = r.querySelector(`[${attr}="EVENING"]`); if (!inp) return;
      if (followDusk && sset != null) {
        const aft = mins(r.querySelector(`[${attr}="AFTERNOON"]`)?.value), late = mins(r.querySelector('[data-xm="lateevening"]')?.checked ? r.querySelector(`[${attr}="LATEEVENING"]`).value : saved.LATEEVENING);
        let t = sset + doff;
        if (aft != null) t = Math.max(aft + 30, t);
        if (late != null) t = Math.min(late - 30, t);
        inp.value = hh(Math.max(0, Math.min(1439, Math.round(t)))); inp.disabled = true;
        inp.title = "Follows the sunset (see the checkbox above)";
      } else { if (inp.disabled) inp.value = saved.EVENING; inp.disabled = false; inp.title = ""; }
    });
    // The sunset (golden hour) has no time to set: its inputs only show today's start, empty when the evening has already begun by then.
    const gm = parseFloat(r.querySelector('[data-op="golden_minutes"]')?.value);
    r.querySelectorAll("[data-gh]").forEach((inp, i) => {
      const eve = mins(r.querySelector(`[${i ? "data-mf" : "data-mo"}="EVENING"]`)?.value), t = sset != null && isFinite(gm) ? sset - gm : null;
      inp.value = t != null && t >= 0 && (eve == null || t < eve) ? hh(Math.round(t)) : "";
      inp.title = inp.value ? "Follows the sunset (see the minutes above)" : "Not used today: the evening starts first";
    });
  }

  // Re-render without jumping back to the top of the page.
  _keepScroll(fn) {
    let el = this, saved = [];
    while (el) { if (el.scrollTop) saved.push([el, el.scrollTop]); el = el.parentElement || (el.getRootNode() && el.getRootNode().host) || null; }
    fn();
    saved.forEach(([e, t]) => { e.scrollTop = t; });
  }

  _fmtDate(d) { return d.toLocaleDateString(this._hass.locale?.language || undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" }); }

  // Next holidays from the Holiday calendar (next 12 months).
  async _updateHolidays() {
    const box = this.shadowRoot.getElementById("hol"); if (!box) return;
    const cal = this.shadowRoot.getElementById("cal").value;
    if (!cal) { box.innerHTML = ""; return; }
    box.innerHTML = "<small>Loading…</small>";
    try {
      const a = new Date(); a.setHours(0, 0, 0, 0); const b = new Date(a); b.setFullYear(b.getFullYear() + 1);
      const ev = await this._hass.callApi("GET", `calendars/${cal}?start=${a.toISOString()}&end=${b.toISOString()}`);
      const list = ev.map((e) => ({ d: new Date((e.start.date || e.start.dateTime.slice(0, 10)) + "T00:00:00"), n: e.summary }))
        .sort((x, y) => x.d - y.d);
      box.innerHTML = list.length
        ? `<small>Next holidays from this calendar (${list.length} in the next 12 months):</small><table>${list.slice(0, 8).map((x) => `<tr><td>${esc(this._fmtDate(x.d))}</td><td>${esc(x.n)}</td></tr>`).join("")}</table>`
        : "<small class='err'>This calendar returns no holidays in the next 12 months.</small>";
    } catch (e) { box.innerHTML = `<small class="err">Cannot read the calendar: ${esc(e.message || e)}</small>`; }
  }

  // Extra holidays: validate and show the next occurrence.
  _updateExtra() {
    const box = this.shadowRoot.getElementById("extrainfo"); if (!box) return;
    const now = new Date(); now.setHours(0, 0, 0, 0);
    box.innerHTML = this._cfg.extra_holidays.map((t) => {
      const m = /^(?:(\d{4})-)?(\d{2})-(\d{2})$/.exec(t);
      if (!m) return `<div class="err">${esc(t)}: invalid (use MM-DD or YYYY-MM-DD)</div>`;
      let d = new Date(m[1] ? +m[1] : now.getFullYear(), +m[2] - 1, +m[3]);
      if (d.getMonth() !== +m[2] - 1) return `<div class="err">${esc(t)}: not a real date</div>`;
      if (!m[1] && d < now) d = new Date(now.getFullYear() + 1, +m[2] - 1, +m[3]);
      return `<div>${esc(t)} → ${m[1] && d < now ? "<span class='err'>already past</span>" : esc(this._fmtDate(d))}</div>`;
    }).join("");
  }

  // Special days: picture counts per id, and overlaps between ranges.
  _updateSpecial() {
    const r = this.shadowRoot, rows = this._cfg.special_days, slots = (this._lib && this._lib.slots) || {};
    const days = (d) => {   // day-of-year set (leap year 2024) of a "MM-DD[ HH:MM]" range
      const mk = (t) => { const m = /^(\d{2})-(\d{2})/.exec(t); return m ? Date.UTC(2024, +m[1] - 1, +m[2]) / 864e5 : null; };
      const a = mk(d.start), b = mk(d.end); if (a == null || b == null) return null;
      const set = new Set(), y0 = Date.UTC(2024, 0, 1) / 864e5;
      let x = a; for (let i = 0; i < 400; i++) { set.add(x - y0); if (x === b) break; x = x + 1 > y0 + 365 ? y0 : x + 1; }
      return set;
    };
    r.querySelectorAll(".sdinfo").forEach((td) => {
      const d = rows[+td.dataset.i]; if (!d) return;
      const n = Object.keys(slots).filter((k) => d.id && k.startsWith(d.id + "_")).length;
      td.innerHTML = !d.id ? "" : n ? `<small>${n}</small>` : "<small class='err'>none</small>";
    });
    const warns = [], ids = rows.map((d) => d.id), sets = rows.map(days);
    rows.forEach((d, i) => { if (d.id && ids.indexOf(d.id) !== i) warns.push(`<span class="err">Duplicate name “${esc(d.id)}”.</span>`); });
    for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) {
      const A = sets[i], B = sets[j]; if (!A || !B) continue;
      const common = [...A].filter((x) => B.has(x)).length; if (!common) continue;
      const aInB = common === A.size, bInA = common === B.size;
      if (bInA && !aInB) warns.push(`<span class="err">“${esc(rows[j].id)}” falls inside “${esc(rows[i].id)}” but is listed after it: “${esc(rows[i].id)}” wins. Move “${esc(rows[j].id)}” above.</span>`);
      else if (!aInB && !bInA) warns.push(`<span class="err">“${esc(rows[i].id)}” and “${esc(rows[j].id)}” partly overlap: the first one listed wins on the shared days.</span>`);
      else warns.push(`<small>“${esc(rows[i].id)}” and “${esc(rows[j].id)}” cover the same days: “${esc(rows[i].id)}” wins.</small>`);
    }
    r.getElementById("sdwarn").innerHTML = warns.map((w) => `<div>${w}</div>`).join("");
  }

  // Range text next to each temperature band, from the thresholds.
  _updateRanges() {
    const r = this.shadowRoot, g = (k) => parseFloat(r.querySelector(`[data-tb="${k}"]`)?.value);
    const t = ["hot", "warm", "mild", "chilly"].map(g);
    const txt = [`${t[0]}° and above`, `${t[1]}° to ${t[0]}°`, `${t[2]}° to ${t[1]}°`, `${t[3]}° to ${t[2]}°`, `below ${t[3]}°`];
    r.querySelectorAll("[data-band]").forEach((td) => { td.querySelector(".rng").textContent = "  " + txt[+td.dataset.band]; });
  }

  // Coloured strips of a day: which moment of the day applies at each time (real sunset and sunrise).
  _updateTimeline() {
    const box = this.shadowRoot.getElementById("timeline"); if (!box) return;
    const c = this._cfg, o = c.options, sun = this._sun(), a = (sun && sun.attributes) || {};
    const tod = (iso) => { const d = new Date(iso); return isFinite(d) ? d.getHours() * 60 + d.getMinutes() : null; };
    const rise = tod(a.next_rising), set = tod(a.next_setting);
    const now = new Date(), base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const COL = { night: "#1f2a52", earlymorning: "#8a6fb0", morning: "#e6b84d", midday: "#f7e58a", afternoon: "#e69a3a", goldenhour: "#e0703a", evening: "#8a4b7c", lateevening: "#5a3a86" };
    const hh = (m) => { m = m % 1440; return String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0"); };
    const strip = (label, free) => {
      // free day: a Sunday (the day before is free too, so the night shown is the free one), plain weekday: a Monday
      const day = new Date(base); day.setDate(day.getDate() + ((free ? 0 : 1) - day.getDay() + 7) % 7);
      const sel = createSelector({ ...this._selOpts(), freeMoments: free && o.free_moments_enabled ? o.moments_free : null });
      const segs = []; let prev = null;
      for (let m = 0; m < 1440; m += 5) {
        const d = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, m);
        const isDay = rise != null && set != null ? (set > rise ? m >= rise && m < set : m >= rise || m < set) : m >= 420 && m < 1200;
        const solar = isDay && set != null && ((set - m + 1440) % 1440) < o.golden_minutes ? "sunset" : null;
        const k = sel.foldMoment(sel.momentOf({ isDay, solar, sunrise: rise, sunset: set }, d));
        if (prev && prev.k === k) prev.e = m + 5; else segs.push((prev = { k, s: m, e: m + 5 }));
      }
      return `<div style="margin-top:8px"><small>${label}</small></div>
        <div style="display:flex;height:26px;border-radius:6px;overflow:hidden;margin:4px 0">${segs.map((x) => `<div title="${x.k} ${hh(x.s)}–${hh(x.e)}" style="flex:${x.e - x.s};background:${COL[x.k] || "#888"}"></div>`).join("")}</div>
        <small>${segs.map((x) => `${hh(x.s)} ${x.k}`).join(" · ")}</small>`;
    };
    const head = `<small>Sunrise ${rise != null ? hh(rise) : "n/a"}, sunset ${set != null ? hh(set) : "n/a"} (today/tomorrow, from ${esc(sun ? sun.entity_id : "no sun entity")}).</small>`;
    box.innerHTML = head + strip("Weekday", false) + (o.free_moments_enabled ? strip("Weekend / holiday", true) : "");
  }

  // Live result: aggregated weather and the picture it would use right now.
  _updateResult() {
    const r = this.shadowRoot, box = r.getElementById("result");
    if (!box || !this._hass) return;
    this._collect();
    const c = this._cfg, h = this._hass;
    const agg = aggregateWeather(c.weather_sources, h.states);
    if (!c.weather_sources.length || !agg.used.length) { box.innerHTML = "<small>Select at least one weather entity (weight &gt; 0) to see the result.</small>"; return; }
    const now = new Date(), sun = this._sun();
    const events = {}; c.special_days.forEach((d) => { if (d.id && d.start && d.end) events[d.id] = [d.start, d.end]; });
    const holidays = [...c.extra_holidays];
    const cal = c.holiday_calendar && h.states[c.holiday_calendar];
    if (cal && cal.state === "on") { const p = (n) => (n < 10 ? "0" : "") + n; holidays.push(`${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`); }
    const sel = createSelector({ ...this._selOpts(), events, holidays });
    const slots = (this._lib && this._lib.slots) || {};
    const state = { condition: agg.condition, temp: agg.temp, humidity: agg.humidity, wind: agg.wind,
      isDay: sun ? sun.state === "above_horizon" : now.getHours() >= 7 && now.getHours() < 20, solar: solarMoment(sun, Date.now(), c.options.golden_minutes), sunrise: sunriseMinutes(sun), sunset: sunsetMinutes(sun) };
    const want = sel.want(slots, state, now);
    const f = (v, u, d = 1) => (v == null ? "–" : v.toFixed(d) + u);
    const res = Object.keys(slots).length ? sel.choose(slots, want, false, String(Math.floor(now.getTime() / 3600000))) : null;
    const wi = sel.want(slots, state, now, false);   // the configured special day counts even if it has no pictures yet
    const ideal = wi.event ? `${wi.event}_${wi.moment}` : `${want.temp}_${want.sky}_${want.moment}${want.weekend ? "_weekend" : ""}`;
    const rp = res && sel.parse(res.name);
    const same = !!rp && (rp.event ? rp.event === wi.event && rp.moment === want.moment
      : rp.temp === want.temp && rp.sky === want.sky && rp.moment === want.moment && rp.weekend === want.weekend);
    const noEvPics = wi.event && !want.event;
    const src = res ? `${IMAGE_API}/${this._lib && this._lib.set ? encodeURIComponent(this._lib.set) + "/" : ""}${encodeURIComponent(res.name)}.webp?v=${(slots[res.name] || {}).v || 0}` : "";
    this._showResult(box, src, `
      <div><b>Weather now</b> — temperature ${f(agg.temp, "°C")} · humidity ${f(agg.humidity, "%", 0)} · wind ${f(agg.wind, " km/h", 0)} · sky: ${esc(agg.condition)}</div>
      <div style="margin-top:6px"><b>Ideal picture:</b> <code>${esc(ideal)}</code></div>
      <div style="margin-top:4px"><b>Selected picture:</b> ${res ? `<code>${esc(res.name)}</code> ${same ? "<small>(exact match)</small>" : `<small>(closest available, distance ${res.score.toFixed(1)})</small>`}${noEvPics ? `<div><small class="err">Today is the special day “${esc(wi.event)}” but it has no pictures yet: upload ${esc(wi.event)}_${esc(wi.moment)} (Images tab). Meanwhile the normal pictures are used.</small></div>` : ""}` : "<small>none: no pictures uploaded yet (Images tab)</small>"}</div>
      <div style="clear:both"></div>`);
  }

  // Home Assistant calls this on every state change of any entity. The picture stays in the page and only what changed is written:
  // a new <img> each time would be empty until its picture is loaded again, which shows as flickering. When the picture does
  // change, only its address is replaced, so the old one stays on screen until the new one is ready.
  _showResult(box, src, html) {
    let body = box.querySelector("[data-result-text]");
    if (!body) {
      box.innerHTML = "<div data-result-text></div>";
      body = box.firstElementChild;
    }
    let img = box.querySelector("img[data-result-img]");
    if (!src) { if (img) img.remove(); }
    else if (!img) {
      img = document.createElement("img");
      img.dataset.resultImg = ""; img.alt = "";
      img.style.cssText = "height:170px;float:right;margin-left:12px;border-radius:8px;background:repeating-conic-gradient(#8883 0 25%, transparent 0 50%) 50%/14px 14px";
      img.dataset.asrc = src;
      box.insertBefore(img, body);
    } else if (img.dataset.asrc !== src) img.dataset.asrc = src;
    if (body._html !== html) { body.innerHTML = html; body._html = html; }
  }

  _collect() {
    const r = this.shadowRoot, c = this._cfg;
    c.weather_sources = [...r.querySelectorAll("[data-w]")].filter((x) => x.checked).map((x) => {
      const w = parseFloat(r.querySelector(`[data-wt="${x.dataset.w}"]`).value);
      return { entity: x.dataset.w, weight: isFinite(w) ? w : 1 };
    });
    c.holiday_calendar = r.getElementById("cal").value;
    c.extra_holidays = r.getElementById("extra").value.split("\n").map((s) => s.trim()).filter(Boolean);
    r.querySelectorAll("#sd input").forEach((x) => { c.special_days[+x.dataset.i][x.dataset.k] = x.value.trim(); });
    const o = c.options, num = (v, d) => { const n = parseFloat(v); return isFinite(n) ? n : d; };
    r.querySelectorAll("[data-tb]").forEach((x) => { o.temp_bands[x.dataset.tb] = num(x.value, o.temp_bands[x.dataset.tb]); });
    const follow = r.querySelector('[data-op="follow_dawn"]')?.checked;   // while following the dawn the Morning inputs only display today's time
    const followD = r.querySelector('[data-op="follow_dusk"]')?.checked;   // likewise the Evening inputs while following the sunset
    r.querySelectorAll("[data-mo]").forEach((x) => { if (/^\d\d:\d\d$/.test(x.value) && !(follow && x.dataset.mo === "MORNING") && !(followD && x.dataset.mo === "EVENING")) o.moments[x.dataset.mo] = x.value; });
    r.querySelectorAll("[data-mf]").forEach((x) => { if (/^\d\d:\d\d$/.test(x.value) && !(follow && x.dataset.mf === "MORNING") && !(followD && x.dataset.mf === "EVENING")) o.moments_free[x.dataset.mf] = x.value; });
    r.querySelectorAll("[data-opsel]").forEach((x) => { o[x.dataset.opsel] = x.value; });
    r.querySelectorAll("[data-op]").forEach((x) => { o[x.dataset.op] = x.type === "checkbox" ? x.checked : num(x.value, o[x.dataset.op]); });
    // Values the settings page no longer shows but the backend still checks (heatwave/cold thresholds, midday): kept consistent with the visible ones.
    const hm2 = (v) => { const m = /^(\d\d):(\d\d)$/.exec(v || ""); return m ? +m[1] * 60 + +m[2] : null; };
    const t2s = (m) => String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
    o.temp_bands.heatwave = o.temp_bands.hot + 6; o.temp_bands.cold = o.temp_bands.chilly - 8;
    o.extra_moments = [...r.querySelectorAll("[data-xm]")].filter((x) => x.checked).map((x) => x.dataset.xm);
    [o.moments, o.moments_free].forEach((mo) => {
      const a = hm2(mo.AFTERNOON), e = hm2(mo.EVENING);
      if (!o.extra_moments.includes("midday") && a != null && a > 1) mo.MIDDAY = t2s(a - 1);
      if (!o.extra_moments.includes("lateevening") && e != null) mo.LATEEVENING = t2s(Math.min(1439, Math.max(1320, e + 1)));   // 22:00, or later when the evening starts later
    });
    o.dry_pct = o.humid_pct;   // the backend still stores a dry threshold: keep it equal (no separate dry level any more)
  }

  async _save() {
    this._collect(); this._fixDayIds();
    const msg = this.shadowRoot.getElementById("msg");
    try {
      this._cfg = await this._hass.callWS({ type: "avatar_weather_card/config_set", config: this._cfg });
      msg.className = ""; msg.textContent = "Saved ✓";
    } catch (e) {
      msg.className = "err"; msg.textContent = e.message || "Error";
    }
  }
}
customElements.define("avatar-weather-panel", AvatarWeatherPanel);
