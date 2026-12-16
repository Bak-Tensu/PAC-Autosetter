// =================================================
// Shared configuration (loaded by BOTH sides)
// =================================================
// This file is loaded first by:
//  - the background page (manifest.json: "background.scripts": ["config.js", "background.js"])
//  - the options page    (options.html: <script src="config.js"> before options.js)
// Top-level constants and functions declared here are visible in the script loaded after it,
// because classic (non-module) scripts of the same page share one global scope.
//
// Why a shared file: defaults and constants used to be written in several places
// (background.js AND options.js), and the two could disagree. Now there is one source.
//
// Rules for this file, so that it works on both sides:
//  - no DOM access (no document.getElementById...): the background page has no visible UI;
//  - no background-only APIs (proxy, alarms, browserAction...): only browser.storage is used here.


// =================================================
// Constants
// =================================================

// Automatic refresh period (Mode 1 + Automatic Mode only), in minutes.
// Used by the alarm in background.js, and shown in the options page label (filled in by options.js).
const REFRESH_MINUTES = 30;

// Debug switch: when true, background.js also logs the full generated PAC script
// (machine-readable data URI + human-readable code) after each update.
// Set it to true temporarily when you need to inspect the PAC, then back to false.
const DEBUG = false;

// Default value of every setting, used when nothing was saved yet (first install) or a value is missing.
// Note : this replaces the old constants PROXY_LIST_URL ("") and DEFAULT_CONFIG ({ desired_name: "" })
// from background.js (relics of the hardcoded prototype), and the default domain that was written
// both in background.js (DEFAULT_DOMAINS) and options.js.
const DEFAULTS = {
  mode: "mode1",                      // "mode1" (proxy list + name) or "mode2" (direct host + port)

  // Mode 1
  desired_name: "",                   // Name of the server to pick from the proxy list
  proxy_list: "",                     // URL of the proxy list (JSON)
  auto_mode: true,                    // Automatic refresh every REFRESH_MINUTES

  // Mode 2
  proxy_direct_host: "",
  proxy_direct_port: "",

  // Shared between modes
  domains: ["whatismyipaddress.com"]  // Handy default: shows which IP the proxied site sees
};


// =================================================
// Helper functions
// =================================================

// Gets current config from storage, applying DEFAULTS where a value is missing.
// Used by the background (PAC update, alarms, initialization) AND by the options page (restore, export),
// so both sides always agree on the defaults (e.g. Automatic Mode is ON when never saved).
async function getConfig() {
  const stored = await browser.storage.local.get(Object.keys(DEFAULTS)); // Only the keys we know about
  return {
    mode: stored.mode || DEFAULTS.mode,

    // Mode 1: First Mode with only desired_name, auto_mode, proxy_list
    desired_name: stored.desired_name || DEFAULTS.desired_name,
    proxy_list: stored.proxy_list || DEFAULTS.proxy_list,
    auto_mode: stored.auto_mode !== false, // Only an explicit "false" turns it off: undefined (never saved) means ON, like DEFAULTS.auto_mode

    // Mode 2: Second mode with direct proxy settings (host + port)
    // Note : "||" also turns a stored NaN (empty port field) into the default "".
    proxy_direct_host: stored.proxy_direct_host || DEFAULTS.proxy_direct_host,
    proxy_direct_port: stored.proxy_direct_port || DEFAULTS.proxy_direct_port,

    // Shared between modes
    domains: stored.domains || DEFAULTS.domains
  };
}
