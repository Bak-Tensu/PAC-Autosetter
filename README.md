# PAC-Autosetter

Applied form of the proof of concept from [Auto-HM-PAC-Gen](https://github.com/Bak-Tensu/Auto-HM-PAC-Gen).
An FF extension used to either :
 - Apply a PAC function (not file) automatically every 30 minutes according to a specified list, and on specified domains.
 - Use a specified `proxy:port` to apply a non-automatically renewed PAC function on the same specified domains.

Only the listed domains (and their subdomains) go through the SOCKS5 proxy; everything else stays direct.
Firefox only (Manifest V2).

To build, sign and install it: see [Installation.md](Installation.md).

## Features

- **Mode 1, proxy list & named server**: downloads a list of servers, picks the one you choose, and (optionally) refreshes it automatically every 30 minutes.
- **Mode 2, direct proxy**: a fixed `host` + `port`.
- **Domains to proxy**: one per line. Pasted URLs are cleaned automatically (`https://www.Example.com/page` becomes `www.example.com`).
- **Toolbar icon**: left-click refreshes the PAC. The badge shows the result: green `OK` for 3 seconds, or a red `!` (hover the icon to read the reason).
- **Right-click on the toolbar icon**: *Options*, and *Pause proxy / Resume proxy* (grey icon with `OFF` while paused).
- **Export / Import** of the settings as a JSON file.


## Permissions

What the extension asks for, and why:

| Permission | Why |
|---|---|
| `proxy` | To apply the PAC script (Firefox's proxy setting). |
| `alarms` | For the automatic refresh every 30 minutes (Mode 1), and the short retry after a failed refresh. |
| `storage` | To keep your settings, the last update time and the last error. |
| `menus` | For the right-click menu of the toolbar icon (*Options*, *Pause / Resume proxy*). |
| Access to all websites (`*://*/*`) | To download the proxy list (Mode 1) from whatever address **you** enter: every user may use a different list, on any website. The extension never reads the content of the pages you visit. |

### Run in Private Windows

Firefox only lets an extension control the proxy if it is allowed to run in private windows:
`about:addons` > PAC-Autosetter > **Run in Private Windows: Allow**.
Without it, applying the PAC fails: the toolbar badge shows a red `!`, and the reason appears in its tooltip and on the options page.

## Changing the add-on ID

Firefox identifies an add-on by its ID (`browser_specific_settings` > `gecko` > `id` in `manifest.json`). A new ID means a **new add-on** for Firefox: the settings of the old one are not carried over.
This happened in version 3.0.0 (`autopac@example.com` became `pac-autosetter@bak-tensu`).