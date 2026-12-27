## Build the package (no install needed)

A Firefox package is a zip of the extension files, **without the parent folder**.
With 7-Zip for example, select only these, then add them to a `.zip`: `manifest.json`, `config.js`, `background.js`, `options.html`, `options.js`, `LICENSE` and the `icons` folder.
Avoid `Compress-Archive` in Windows PowerShell 5.1: some versions write paths with `\`, which Firefox rejects.

The `.zip` (and `.xpi`) files are ignored by git (see `.gitignore`).

## Sign the package (no install needed)

Regular Firefox only installs **signed** add-ons for good. Unsigned packages only stay installed in Developer Edition, Nightly or ESR, with `xpinstall.signatures.required` set to `false` in `about:config`.

Mozilla signs add-ons for free, without publishing them ("unlisted" / "On your own"):

1. Create a free Mozilla account, then go to the Add-on Developer Hub: <https://addons.mozilla.org/developers/>.
2. **Submit a New Add-on** > choose **On your own** (unlisted: signed, but not listed on addons.mozilla.org).
3. Upload the `.zip` built above. An automatic validation runs (the same checks as a linter): read its warnings.
4. If asked whether the code is generated, minified or bundled by a tool: answer **no** (these are the plain sources).
5. Unlisted add-ons are usually signed automatically within minutes. Download the signed `.xpi` from the version's page.
6. Install it: drag the `.xpi` onto a Firefox window, or `about:addons` > gear icon > *Install Add-on From File*.

Rules to remember:

- Every upload needs a **new version number** (`"version"` in `manifest.json`): a version number can never be reused.
- The add-on **ID** (`pac-autosetter@bak-tensu`) becomes tied to your account at the first upload. Do not change it afterwards (see *Changing the add-on ID* in [README.md](README.md#changing-the-add-on-id)).

## Optional: web-ext

[web-ext](https://github.com/mozilla/web-ext) is Mozilla's command-line tool for extensions. It is only a convenience: everything above works without it.

- It needs **Node.js** (separate install). The official *Windows Binary (.zip)* from <https://nodejs.org> is portable: unzip it anywhere, no installer, no admin rights.
- Install: `npm install --global web-ext` (or run it without installing: `npx web-ext ...`).
- Commands, from this folder:
  - `web-ext run --firefox=firefoxdeveloperedition`: starts a temporary Firefox profile with the extension, and reloads it at each file save;
  - `web-ext lint`: checks the manifest and the code for common mistakes;
  - `web-ext build`: makes the zip in `web-ext-artifacts/` (ignored by git);
  - `web-ext sign --channel=unlisted --api-key=... --api-secret=...`: uploads and signs, like the website above.
- The API key and secret come from the Developer Hub > *Tools* > **Manage API Keys**. Keep them secret: never write them in a file of this repository.