# Changelog

## [3.0.0] - 2026-12-28
### Added
- Toolbar badge: green "OK" for 3 seconds after a successful update, red "!" after a failure (reason in the icon tooltip).
- "Last Error" line on the options page, updated live.
- "Pause proxy / Resume proxy" in the toolbar icon right-click menu (grey icon and "OFF" badge while paused, survives restarts).
- New SVG icons (normal and paused), sharp at every size.
- Short retry (2 minutes, at most twice) after a failed automatic refresh.
- Small note under the proxy list URL when it uses plain HTTP.
- README: features, permissions and private windows sections. `.gitignore`.
- Installation.md: build, sign, web-ext.

### Changed
- New add-on ID `pac-autosetter@bak-tensu` and name "PAC-Autosetter": New ID, so export your settings from the old one, then import them.
- "Save Changes & Refresh PAC" now saves AND applies the PAC; "Generate URI Now" became "Refresh PAC" (uses the saved settings, disabled while there are unsaved changes).
- No more page reloads on the options page: results appear under the buttons.
- Host, port and domains are checked and cleaned on Save and Import (pasted URLs, uppercase, duplicates, out-of-range port...), with a clear message when something is wrong.
- Proxy list answers are checked (not JSON, not a list, invalid server), with clear error messages.
- Defaults and constants moved to a shared `config.js` (background and options page).
- Options page talks to the background by message instead of `getBackgroundPage()`.
- Export file renamed `PAC-Autosetter-config.json`. Export button green, Import button orange.
- Manifest: `browser_specific_settings` instead of the old `applications` key, homepage link to GitHub, and "no data collected" declaration (required by Mozilla for new add-ons).
- Minimum Firefox version: 142.0 (required for the `proxy` permission and the "no data collected" declaration).

### Fixed
- Host and port from the proxy list are embedded safely in the PAC script (a crafted list could change the PAC).
- Options page showed "Manual" on a fresh install while Automatic Mode was ticked.
- Saving could store an invalid port (NaN, 0, 70000...).
- Toolbar clicks left an "Uncaught (in promise)" error in the console after a failure.

### Removed
- Legacy constants `PROXY_LIST_URL`, `DEFAULT_CONFIG` and `DEFAULT_DOMAINS` (replaced by `DEFAULTS` in `config.js`).

### Notes
- Still Manifest V2, on purpose: Firefox keeps supporting it.
- Settings file format unchanged (version 2): files exported from 2.x import fine.

## [2.1.1] - 2026-02-14
### Added
- Domains counter.
- Checks whether a valid config exists before trying to initialize extension.

### Changed
- Minor UX Cosmetic enhancements
- Chore : Reorganize code a bit for easier readability.

### Notes
- Extension essentially stable as of now. Further changes should be tweaks.

## [2.0.1] - 2026-01-25
### Added
- Minor UI cosmetic enhancements

### Notes
- Maybe reorganize code a bit for easier readability later.

## [2.0.0] - 2026-01-23
### Added
- Core extension functionality: Second Mode (Mode 2) : Direct Proxy by Host:Port.
- New fields & buttons in Options for this mode.

### Changed
- Reorganized some code to target Mode 1 or Mode 2 use.

### Notes
- Cosmetic improvements needed, but use OK.


## [1.0.0] - 2025-08-23
### Added
- Core extension functionality: fetch list, select name, generate PAC file, inject into Firefox config as data stream.
- Options page with fields for name, List URL, domain list, and auto/manual mode.
- Field for a custom URL List.
- Export configuration to JSON file.
- Import configuration from JSON file.

### Notes
- First stable release. Main intended use ok.


## [0.8] - 2025-08-06
### Added
- Options page : Choose server to select (by Name) ; Choose domains to include in the URI
- Toggle Automatic or Manual mode
- Basic configuration persistence with `browser.storage.local`.

## [0.7] - 2025-08-05
- First working draft.
- All automated and hardcoded.
- No options page.
