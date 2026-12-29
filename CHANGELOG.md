# Changelog

## 0.3.17 (2026-12-29)
- **Clock:** new card option *Time format* (`clock_format`): automatic, 12 or 24 hours (issue #6). Automatic follows the user profile and now also respects *Use system settings*; before, the card followed the language in that case.
- **Clock:** AM/PM is written small next to the time and no longer wraps onto a second line; the hours in the forecast pop-up are short (*3 AM*) and no longer touch.
- **Card editor:** tidier, with collapsible sections (Clock, Weather, Avatar, Music, Extra sensors) and short labels. The explanations are in a small round **i** next to each setting, as in the panel.
- **Card editor:** new switch *Pop-up on tap*; before, changing anything in the editor removed `tap_popup: false` from the card.

## 0.3.16 (2026-12-27)
- **Special days:** a name with capital letters, spaces or accents (*Geburtstag*) could not be saved and the error did not say why (issue #5). The name is now converted automatically (*geburtstag*) and a pop-up tells you what changed; the errors say which day and which field is wrong.
- **Simpler panel:** the long explanations are gone from the page. A small round **i** next to the titles and settings shows them when you click it (Settings, Prompts, Images and the background editor).

## 0.3.15 (2026-12-22)
- Background editor: the protected areas are now **ellipses**. Drag the dot in the middle to move one, the squares at the sides to resize it (width and height separately), the round handle above to turn it (hold Shift for steps of 15°); Delete removes the selected one. Circles saved by 0.3.14 open as before.
- Background editor: the two pictures are as big as the window allows (they were a fixed 300 px high), the pop-up is wider and the controls sit to the right of the pictures (below them on a narrow window), so nothing needs scrolling. New *Preview background*: look at the result on the checkerboard, white, black, red, green, blue or pink (only a preview; the choice is remembered).
- Background editor: **Automatic base** finds the ellipse of the plinth or patch of ground she stands on and protects it, ready to be adjusted with the handles.
- Background removal now works in **two phases**: first all or nothing (a pixel close to the background colour goes, any other stays whole, so there are no half-transparent patches inside the figure), then the edge is softened by a few pixels. New **Edge softness** slider (0-4 px, default 1, 0 = hard edge); the defaults are now tolerance 45, gap size 3, saved with the picture; the same in the server-side cut of plain uploads.
- The server-side cut of plain uploads now follows the same gap-size rule as the editor (before, it used a fixed rule, so closed gaps such as the one under an armchair could stay grey until the picture was opened and saved in the editor).
- Background editor: an **eraser**, the opposite of protecting. Hold **F** (or press *Erase pixels*) and click or drag to make single pixels transparent; brush size 1-12 px, *Undo last* and *Remove all*. Protected areas win over it (nothing inside them is erased); it is saved with the picture.
- **Times of day:** the night can now start before midnight (for example 22:00); before, only times after midnight were accepted. The evening set by hand can also start after 22:00.
- **Optional times of day:** midday, sunset (golden hour) and late evening can be switched on in *Settings → Times of day*, each with pictures of its own. All off by default, so a complete set is still 195 pictures; where a picture is missing the closest one is used. The built-in prompts have a scene for every new picture (123), and the instructions for an AI explain these times and list the scenes missing in the set's file.

## 0.3.14 (2026-12-07)
- **Forecast:** tap the card to see the temperature of the next 24 hours as a chart (time, icon and value every 3 hours, chance of rain) and the next 7 days with a temperature range bar, the current temperature and the chance of rain. Nothing scrolls; a low card shows fewer days. Tap again to go back.
- **Music queue** (Sonos): tap the music view to see the queue, one line per song with title, artist and album, and tap a song to play it.
- New card option `tap_popup: false` turns both off.
- Spanish, Catalan, German and French: the new words are translated too.
- Music view: the clock now follows the 12/24-hour setting of your profile.
- Music view: the clock is sized by the height of the card (it no longer shrinks on narrow cards), and the avatar is at most 10% wider than the cover.
- Background editor: *protected areas*. Hold P, click the centre, move and click again (or press *Protect area* and drag, also on a touch screen) to draw circles in which nothing is removed, background included. *Undo last*, *Remove all*, Esc cancels the circle being drawn. The circles are saved with the picture's other background settings.
- Settings tab: every section is collapsible and closed by default. The titles of the picture-set lists say what is inside (active set, sets in the catalog and updates available, number of backups); a section you open stays open while you work in it. "Thresholds and times of day" is now called "Thresholds and options".

## 0.3.4 (2026-11-28)
- *Get more sets* shows a preview of every set that has one in the catalog (click to enlarge).
- Images tab: the *All day (generic)* section is gone. Pictures already named `<temp>_<sky>_day` are still used by the card, but are no longer listed in this tab.
- Settings tab: the picture of the current result no longer flickers (it was rebuilt at every state change in Home Assistant).
- A dashboard that reconnected while Home Assistant was starting could get an error (`KeyError: 'sets'` in the log): the commands are now registered only when the picture sets are loaded.
- Removed the `/config/avatar_weather_card/incoming/` folder and its list in the panel: *Import a zip…* does the same. The integration no longer creates or reads that folder; files already in it are left alone and can be deleted.

## 0.3.3
- **Security:** the pictures are no longer served as unauthenticated static paths. They come from an authenticated view (`/api/avatar_weather_card/image/<set>/<name>.webp`, any logged-in user); the card and the panel fetch them with the user's login and show them as blob URLs, so nobody who can merely reach Home Assistant (Nabu Casa, port forward) can read them.
- The optional *reference picture* (Prompts tab, Images tab "Copy reference image") is removed: it was not used by the card and is often a photo of a real person. A copy left on disk by an older version is deleted at the next start.
- Settings → Times of day: *Evening starts at sunset* (tick box) with a delay in minutes after the sunset (negative = before, 0 = at sunset, as before). In winter the sun sets early, so the evening picture can now be delayed; with the box unticked the *Evening* time is set by hand. The Evening time and the day strips show today's start.
- Background editor: a closed gap between the legs or arms is removed when it is thick enough (the *Gap size* setting, relative to the picture size), not when its area is large enough: a thin slit is kept, a wide opening goes.

## 0.3.2 (2026-11-21)
- Images tab: the "Drop pictures here" box is gone (drop on a cell and Ctrl+V still work).
- Picture pop-up: zoom (wheel, pinch, double click, − / + buttons, keys + - 0) with drag to move, a *Delete* button, and *Transparency…* that opens the background editor inside the pop-up.
- Background editor: zoom (wheel, pinch, buttons) and drag; the original and the result move together, and the colour can be picked on the zoomed picture.
- Images tab, Special days: the weekdays/weekend switch is gone (those pictures have no weekend variant).
- Picture sets can carry a figure size: optional `body` (300-3000, default 900) in `series.json`, kept by export and applied on install, so a set with smaller figures is shown as big as the others.

## 0.3.1 (2026-11-20)
First public version (beta).
- Home Assistant integration with an admin panel in the sidebar (settings, images, prompts).
- Lovelace card with a living sky background, the avatar for the current weather and time of day, clock, weather, tomorrow's forecast, extra sensors, music view with controls, visual editor.
- Picture selector: temperature, sky and moment of the day, weekends and holidays, special days, nearest-picture fallback.
- Several picture sets side by side (Settings tab → Picture sets): one is *active* (shown and edited in the Images tab), every card can use another one (`image_set` in the card's settings). Create, rename, duplicate, delete, export as a zip, import a zip.
- Install ready-made sets from a catalog (or a zip) as NEW sets: other sets are never touched; updating an existing set asks for an optional backup. `tools/make_series.py` builds one.
- Pictures on a plain background (a chroma key such as grey #808080, or any single colour) are accepted, from the panel and from a set zip. In the panel the cut is done in the browser: only the background connected to the edge goes, plus the closed gaps between legs and arms (grey-ish parts of the figure stay), with a soft edge and no halo. The picture as uploaded is kept (outside the served folder) together with its settings, and in the Images tab *Background…* opens an editor: original and result side by side, colour (picker or click on the picture), tolerance and gap size; *Save* stores the new transparent picture. Pictures that are already transparent are stored as they are. A background that is not one plain colour is refused; a ground that reaches both sides of the picture gets a warning. Originals are not part of exports, backups or catalog zips.
- Installing a set tells you when pictures were not installed because their name matches no cell or special day (for example `xmas_*` when the installation has no `xmas` day): a warning with the first names and what to do.
- Backups per set: back up now (with a name and a description), list, download, restore, delete.
- Existing installations: the old picture library becomes the set `default` automatically.
- Prompts from one plain-text file per picture set (shared STYLE, CHARACTER, POSE WEATHER, POSE MUSIC + one scene per picture), built-in prompts for every cell, download / load / reset, per-cell scene editing with a ready-to-copy prompt, and instructions for an AI chatbot to write a new file. The file is included in exports, backups and installs. This replaces the earlier prompt generator (wardrobe, colours, weekend activities, outfit editor, character notes), whose settings are dropped.
