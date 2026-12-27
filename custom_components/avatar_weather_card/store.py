"""Global configuration storage (one per installation)."""
from __future__ import annotations

import re
from copy import deepcopy

from homeassistant.core import HomeAssistant
from homeassistant.helpers.storage import Store

from .const import DOMAIN

STORAGE_VERSION = 1
DATE_RE = re.compile(r"^(\d{4}-)?\d{2}-\d{2}( \d{2}:\d{2})?$")
TIME_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")
NAME_RE = re.compile(r"^[a-z0-9_]{1,32}$")

EXTRA_MOMENTS = ("midday", "goldenhour", "lateevening")

DEFAULTS = {
    "weather_sources": [],
    "options": {
        "wind_kmh": 25,
        "humid_pct": 65,
        "weekend_looks": True,
        "rotate_minutes": 60,
        "moments": {"EARLYMORNING": "05:00", "MORNING": "08:30", "MIDDAY": "12:00",
                    "AFTERNOON": "15:00", "EVENING": "18:00", "LATEEVENING": "22:00", "NIGHT": "01:00"},
        "free_moments_enabled": False,   # different times on weekends and holidays
        "moments_free": {"EARLYMORNING": "05:00", "MORNING": "08:30", "MIDDAY": "12:00",
                         "AFTERNOON": "15:00", "EVENING": "18:00", "LATEEVENING": "22:00", "NIGHT": "01:00"},
        "follow_dawn": False,            # morning starts at sunrise (+ offset) instead of the fixed time
        "dawn_offset": 0,
        "follow_dusk": True,             # evening starts at sunset (+ offset) instead of the fixed EVENING time
        "dusk_offset": 0,                # evening begins this many minutes after the real sunset (negative = before)
        "golden_minutes": 60,            # golden hour = this many minutes before sunset
        "extra_moments": [],             # optional times of day with pictures of their own: midday, goldenhour, lateevening
        "sun_entity": "sun.sun",
        "temp_bands": {"heatwave": 35, "hot": 29, "warm": 23, "mild": 17, "chilly": 10, "cold": 2},
    },
    "holiday_calendar": "",
    "extra_holidays": [],
    "special_days": [
        {"id": "halloween", "start": "10-31", "end": "10-31"},
        {"id": "xmas", "start": "12-25", "end": "12-25"},
        {"id": "newyear", "start": "12-31", "end": "12-31"},
    ],
    "sets": {"active": "default"},   # the picture set edited in the Images tab (the cards use it unless they name another one)
    "series": {"catalog_url": ""},   # where the list of picture series comes from; empty = the default one
}


def validate(cfg: dict) -> dict:
    """Return a cleaned copy of cfg or raise ValueError."""
    out = deepcopy(DEFAULTS)
    src = cfg.get("weather_sources")
    if src is None:  # migrate v0.1 {weather_entities: [ids]}
        src = [{"entity": e, "weight": 1} for e in cfg.get("weather_entities", [])]
    if not isinstance(src, list):
        raise ValueError("weather_sources must be a list")
    clean, seen = [], set()
    for s_ in src:
        e, w = s_.get("entity", ""), s_.get("weight", 1)
        if not (isinstance(e, str) and e.startswith("weather.")) or e in seen:
            raise ValueError(f"invalid weather source: {s_}")
        if isinstance(w, bool) or not isinstance(w, (int, float)) or not 0 <= w <= 100:
            raise ValueError("weight must be a number between 0 and 100")
        seen.add(e)
        clean.append({"entity": e, "weight": w})
    out["weather_sources"] = clean
    op = cfg.get("options", {})
    if not isinstance(op, dict):
        raise ValueError("options must be an object")
    for k, lo, hi in (("wind_kmh", 1, 200), ("humid_pct", 1, 101)):
        v = op.get(k, DEFAULTS["options"][k])
        if isinstance(v, bool) or not isinstance(v, (int, float)) or not lo <= v <= hi:
            raise ValueError(f"{k} out of range")
        out["options"][k] = v
    out["options"].pop("dry_pct", None)   # no dry level any more (2026-11-02)
    out["options"]["weekend_looks"] = bool(op.get("weekend_looks", True))
    rm = op.get("rotate_minutes", 60)
    if isinstance(rm, bool) or not isinstance(rm, (int, float)) or not 1 <= rm <= 1440:
        raise ValueError("rotate_minutes out of range")
    out["options"]["rotate_minutes"] = rm
    for key, label in (("moments", "moments"), ("moments_free", "moments_free")):
        mo = op.get(key, {} if key == "moments" else None)
        if mo is None:   # free-day times default to the weekday ones
            mo = out["options"]["moments"]
        if not isinstance(mo, dict):
            raise ValueError(f"{label} must be an object")
        for k, dflt in DEFAULTS["options"]["moments"].items():
            v = mo.get(k, dflt)
            if not isinstance(v, str) or not TIME_RE.match(v):
                raise ValueError(f"{label} {k}: use HH:MM")
            out["options"][key][k] = v
        m = {k: int(v[:2]) * 60 + int(v[3:]) for k, v in out["options"][key].items()}
        # When the evening follows the sunset its fixed time is not used (nor shown), so it does not have to be in order.
        before = "AFTERNOON" if op.get("follow_dusk", True) else "EVENING"
        order = ["EARLYMORNING", "MORNING", "MIDDAY", "AFTERNOON"] + (["EVENING"] if before == "EVENING" else []) + ["LATEEVENING"]
        if any(m[a] >= m[b] for a, b in zip(order, order[1:])):
            raise ValueError(f"{label} must be in order: early morning < morning < midday < afternoon < evening < late evening")
        # The night starts after midnight (before the early morning) or before midnight (after the evening).
        if not (m["NIGHT"] < m["EARLYMORNING"] or m["NIGHT"] > m[before]):
            raise ValueError(f"{label}: the night must start after the {before.lower()} or, past midnight, before the early morning")
    xm = op.get("extra_moments", [])
    if not isinstance(xm, list) or any(x not in EXTRA_MOMENTS for x in xm):
        raise ValueError("extra_moments: only " + ", ".join(EXTRA_MOMENTS))
    out["options"]["extra_moments"] = [x for x in EXTRA_MOMENTS if x in xm]
    out["options"]["free_moments_enabled"] = bool(op.get("free_moments_enabled", False))
    out["options"]["follow_dawn"] = bool(op.get("follow_dawn", False))
    out["options"]["follow_dusk"] = bool(op.get("follow_dusk", True))
    for k, lo, hi in (("dawn_offset", -120, 240), ("dusk_offset", -120, 240), ("golden_minutes", 10, 180)):
        v = op.get(k, DEFAULTS["options"][k])
        if isinstance(v, bool) or not isinstance(v, (int, float)) or not lo <= v <= hi:
            raise ValueError(f"{k}: number between {lo} and {hi}")
        out["options"][k] = v
    se = op.get("sun_entity", "sun.sun")
    if not isinstance(se, str) or not re.match(r"^sun\.[a-z0-9_]+$", se):
        raise ValueError("sun_entity must be a sun.* entity id")
    out["options"]["sun_entity"] = se
    tb = op.get("temp_bands", {})
    if not isinstance(tb, dict):
        raise ValueError("temp_bands must be an object")
    for k, dflt in DEFAULTS["options"]["temp_bands"].items():
        v = tb.get(k, dflt)
        if isinstance(v, bool) or not isinstance(v, (int, float)) or not -50 <= v <= 60:
            raise ValueError(f"temp band {k}: number between -50 and 60")
        out["options"]["temp_bands"][k] = v
    t = out["options"]["temp_bands"]
    if not (t["heatwave"] > t["hot"] > t["warm"] > t["mild"] > t["chilly"] > t["cold"]):
        raise ValueError("temperature thresholds must decrease: heatwave > hot > warm > mild > chilly > cold")
    # "avatar" (notes, wardrobe, colours, activities, prompt parts) was dropped in 0.3: the prompts are now one file per set
    cal = cfg.get("holiday_calendar", "")
    if cal and not (isinstance(cal, str) and cal.startswith("calendar.")):
        raise ValueError("holiday_calendar must be a calendar.* id")
    out["holiday_calendar"] = cal
    eh = cfg.get("extra_holidays", [])
    if not isinstance(eh, list) or not all(isinstance(d, str) and re.match(r"^(\d{4}-)?\d{2}-\d{2}$", d) for d in eh):
        raise ValueError("extra_holidays must be MM-DD or YYYY-MM-DD strings")
    out["extra_holidays"] = eh
    sd = cfg.get("special_days", [])
    if not isinstance(sd, list):
        raise ValueError("special_days must be a list")
    days, seen = [], set()
    for n, d in enumerate(sd, 1):
        i, s, e = d.get("id", ""), d.get("start", ""), d.get("end", "")
        if not i:
            raise ValueError(f"Special day {n}: the name is missing")
        if not NAME_RE.match(i):
            raise ValueError(f"Special day \u201c{i}\u201d: the name can only have lowercase letters (a-z), numbers and _, up to 32 characters")
        if i in seen:
            raise ValueError(f"Special day \u201c{i}\u201d: this name is used twice")
        for label, v in (("start", s), ("end", e)):
            if not DATE_RE.match(v):
                raise ValueError(f"Special day \u201c{i}\u201d: the {label} must be month-day, like 12-24 or 12-24 18:00")
        seen.add(i)
        days.append({"id": i, "start": s, "end": e})
    out["special_days"] = days
    se = cfg.get("series", {})
    if not isinstance(se, dict):
        raise ValueError("series must be an object")
    url = se.get("catalog_url", "")
    if url and not (isinstance(url, str) and re.match(r"^https://\S{4,280}$", url)):
        raise ValueError("series.catalog_url must be an https address")
    out["series"] = {"catalog_url": url}   # an old "active" list from earlier versions is dropped
    st = cfg.get("sets", {})
    active = st.get("active", "default") if isinstance(st, dict) else "default"
    if not (isinstance(active, str) and re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,39}", active)):
        raise ValueError("sets.active must be a set id")
    out["sets"] = {"active": active}
    return out


class ConfigStore:
    def __init__(self, hass: HomeAssistant) -> None:
        self._store = Store(hass, STORAGE_VERSION, DOMAIN)
        self.config = deepcopy(DEFAULTS)

    async def async_load(self) -> None:
        data = await self._store.async_load()
        if data:
            try:
                self.config = validate(data)
            except ValueError:
                self.config = deepcopy(DEFAULTS)

    @property
    def active_set(self) -> str:
        return self.config["sets"]["active"]

    async def async_set_active(self, sid: str) -> None:
        self.config = validate({**self.config, "sets": {"active": sid}})
        await self._store.async_save(self.config)

    async def async_save(self, cfg: dict) -> dict:
        # the active set is changed only by async_set_active: a panel saving its (maybe stale) copy of the settings must not undo it
        self.config = validate({**cfg, "sets": self.config["sets"]})
        await self._store.async_save(self.config)
        return self.config
