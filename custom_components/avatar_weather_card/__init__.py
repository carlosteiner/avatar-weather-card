"""Avatar Weather Card - skeleton: registers an admin panel in the sidebar."""
from __future__ import annotations

import logging
import shutil
from pathlib import Path

from homeassistant.components import frontend, panel_custom
from homeassistant.components.http import StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant

from . import websocket_api as ws
from .const import DOMAIN, PANEL_URL, STATIC_URL
from .sets import SetLibrary
from .store import ConfigStore
from .views import BackupDownloadView, OriginalView, PictureView, SetExportView, SetImportView, UploadView

_LOGGER = logging.getLogger(__name__)
# Cache-busting token for the frontend files (panel, card and the modules they import): change it whenever a frontend file changes,
# and the same token in the import lines of avatar-weather-card.js and avatar-weather-panel.js.
VERSION = "0.3.15-5"


async def _ensure_active(hass: HomeAssistant, store, sets: SetLibrary) -> None:
    """The active set must exist: a fresh installation gets an empty "default" set, a lost one falls back to the first set."""
    if await hass.async_add_executor_job(sets.exists, store.active_set):
        return
    ids = await hass.async_add_executor_job(sets.ids)
    if not ids:
        await hass.async_add_executor_job(lambda: sets.create("My pictures", sid="default"))
        ids = ["default"]
    await store.async_set_active(ids[0])


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    data = hass.data.setdefault(DOMAIN, {})
    if "store" not in data:
        data["store"] = ConfigStore(hass)
        await data["store"].async_load()
        root = Path(hass.config.path("avatar_weather_card"))
        sets = SetLibrary(root)
        await hass.async_add_executor_job(sets.setup)
        data["sets"] = sets
        await _ensure_active(hass, data["store"], sets)
        # only now: a dashboard reconnecting while Home Assistant starts must not reach a command before the sets are there
        ws.async_register(hass)
        # older versions kept an optional reference picture here: it is gone, and so is any copy still on disk
        await hass.async_add_executor_job(lambda: shutil.rmtree(root / "reference", ignore_errors=True))
        hass.http.register_view(UploadView(hass))
        hass.http.register_view(OriginalView(hass))
        hass.http.register_view(PictureView(hass))
        hass.http.register_view(BackupDownloadView(hass))
        hass.http.register_view(SetExportView(hass))
        hass.http.register_view(SetImportView(hass))
    if not data.get("static"):
        await hass.http.async_register_static_paths(
            [StaticPathConfig(STATIC_URL, str(Path(__file__).parent / "frontend"), False)]
        )
        data["static"] = True
        # the Lovelace card: loaded on every dashboard, no resource to add by hand
        frontend.add_extra_js_url(hass, f"{STATIC_URL}/avatar-weather-card.js?v={VERSION}")
    await panel_custom.async_register_panel(
        hass,
        webcomponent_name="avatar-weather-panel",
        frontend_url_path=PANEL_URL,
        module_url=f"{STATIC_URL}/avatar-weather-panel.js?v={VERSION}",
        sidebar_title="Avatar Weather",
        sidebar_icon="mdi:weather-partly-cloudy",
        require_admin=True,
        config={},
    )
    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    frontend.async_remove_panel(hass, PANEL_URL)
    return True
