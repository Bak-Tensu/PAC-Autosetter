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

// Tells whether the proxy is paused (toolbar right-click menu > Pause proxy).
// "paused" is a state, not a setting: it is not in DEFAULTS, and it is not exported or imported.
async function isPaused() {
  const { paused } = await browser.storage.local.get("paused");
  return paused === true; // Missing (never paused) means not paused
}


// =================================================
// Validation & normalization
// =================================================
// Shared checks, used by Save and Import on the options page, and by the background for the PAC (Mode 1 list entry, Mode 2 values).
// Convention : each validator returns the CLEANED value, or throws an Error whose message can be shown as-is to the user.
// The caller decides what to do with the error (e.g. show it in red and save nothing).

// Removes a leading "scheme://" (e.g. "socks5://", "https://") from a value pasted by the user.
// Note : the regular expression means: at the very start (^), a letter followed by letters/digits/+/./- then "://".
// The "i" flag makes it case-insensitive ("HTTPS://" is removed too).
function stripScheme(text) {
  return text.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "");
}

// Checks a proxy host (Mode 2 field, or a server of the proxy list) and returns it cleaned (trimmed, lowercase).
// Accepted : host names and IPv4 addresses, i.e. only letters, digits, dots and hyphens (IPv6 is out of scope).
// Why so strict : the host ends up inside the PAC script's return string ("SOCKS5 host:port").
// A pasted "socks5://" prefix, a ":1080" suffix or a space would silently produce a PAC that never works.
function validateHost(raw) {
  const host = stripScheme(String(raw ?? "").trim()); // "?? """ : treat null/undefined as an empty string
  if (!host) {
    throw new Error("Proxy host is empty.");
  }
  if (host.includes(":")) {
    throw new Error(`Proxy host "${host}" contains ":". The host must be given alone: the port goes separately (Port field in Mode 2).`);
  }
  if (!/^[a-z0-9.-]+$/i.test(host)) { // Whole value (^...$) made only of the allowed characters
    throw new Error(`Proxy host "${host}" may only contain letters, digits, dots and hyphens.`);
  }
  return host.toLowerCase();
}

// Checks a proxy port and returns it as a Number (1 to 65535).
// Accepts a number (from storage or an imported file) or a string (from the form field).
// Note : the HTML min/max attributes of the port field only give a visual hint, they do not block saving: this does.
function validatePort(raw) {
  const text = String(raw ?? "").trim();
  if (!text) {
    throw new Error("Proxy port is empty.");
  }
  if (!/^\d+$/.test(text)) { // Digits only: rejects "8080a", "80.5", "-1", "1e3"...
    throw new Error(`Proxy port "${text}" must be a whole number.`);
  }
  const port = Number(text);
  if (port < 1 || port > 65535) {
    throw new Error(`Proxy port ${port} is out of range (1 to 65535).`);
  }
  return port;
}

// Cleans the list of domains to proxy. Accepts the textarea content (one domain per line) or an array (import).
// Returns an array of clean, unique domains. Each line is:
//  1. trimmed and lowercased         -> Firefox gives FindProxyForURL a lowercase host, so "X.com" would never match
//  2. stripped of "scheme://"        -> a pasted URL like "https://www.x.com/home" becomes "www.x.com"
//  3. cut at the first "/"           -> removes the path
//  4. stripped of a ":port" suffix   -> the host given to the PAC has no port
//  5. stripped of a trailing "."     -> "x.com." (fully qualified form) becomes "x.com"
//  6. stripped of a leading "*."     -> wildcards are not needed: subdomains are already matched (see generatePAC)
// Empty lines and duplicates are dropped. "www." is kept as typed: "www.x.com" only matches that subdomain, on purpose.
function normalizeDomains(input) {
  const lines = Array.isArray(input) ? input : String(input ?? "").split("\n");
  const result = [];
  for (const line of lines) {
    let domain = stripScheme(String(line).trim().toLowerCase()); // Steps 1 and 2
    domain = domain.split("/")[0];          // Step 3 : keep what is before the first "/"
    domain = domain.replace(/:\d+$/, "");   // Step 4 : ":" followed by digits at the end
    domain = domain.replace(/\.$/, "");     // Step 5 : one dot at the end
    domain = domain.replace(/^\*\./, "");   // Step 6 : "*." at the start
    if (domain && !result.includes(domain)) {
      result.push(domain);
    }
  }
  return result;
}

// Checks the server chosen from the proxy list (Mode 1) and returns a clean { host, port } object.
// Why : the list is downloaded from the internet (possibly over plain HTTP), so its content must not be trusted.
// Its host and port end up inside the generated PAC script: a crafted value could otherwise change what the PAC does.
// The same rules as the Mode 2 fields are used (validateHost / validatePort above).
function validateProxyEntry(entry) {
  if (!entry || typeof entry !== "object") {
    throw new Error("The proxy list entry is not an object.");
  }
  try {
    return {
      host: validateHost(entry.host),
      port: validatePort(entry.port)
    };
  } catch (err) {
    throw new Error(`Proxy list entry '${entry.name}': ${err.message}`); // Name the server, keep the precise reason
  }
}

// Checks a settings object read from an exported JSON file, and returns the object to write to storage.
// Throws an Error naming the faulty field: in that case nothing is imported at all.
// Missing optional fields get their DEFAULTS value, like in getConfig().
function validateImport(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("The file does not contain a settings object.");
  }
  if (data.version !== 2) {
    throw new Error(`Unsupported config version: ${data.version}`);
  }

  // Small helper for the text fields: missing -> default, text -> trimmed, anything else -> error
  const text = (name) => {
    const value = data[name];
    if (value === undefined || value === null) return DEFAULTS[name];
    if (typeof value !== "string") throw new Error(`"${name}" must be a text.`);
    return value.trim();
  };

  const mode = data.mode ?? DEFAULTS.mode;
  if (mode !== "mode1" && mode !== "mode2") {
    throw new Error(`"mode" must be "mode1" or "mode2" (found ${JSON.stringify(data.mode)}).`);
  }

  const auto_mode = data.auto_mode ?? DEFAULTS.auto_mode;
  if (typeof auto_mode !== "boolean") {
    throw new Error(`"auto_mode" must be true or false (found ${JSON.stringify(data.auto_mode)}).`);
  }

  // Domains : a list of texts. A single text is accepted and wrapped into a list (common hand-editing mistake).
  let domains = data.domains ?? DEFAULTS.domains;
  if (typeof domains === "string") domains = [domains];
  if (!Array.isArray(domains) || !domains.every(d => typeof d === "string")) {
    throw new Error(`"domains" must be a list of texts, e.g. ["x.com", "y.org"].`);
  }

  // Mode 2 host and port : optional in Mode 1 (may be empty), required in Mode 2. When present, always checked.
  const host = data.proxy_direct?.host ?? "";
  const port = data.proxy_direct?.port ?? "";
  let proxy_direct_host = "";
  let proxy_direct_port = "";
  try {
    if (String(host).trim() !== "" || mode === "mode2") proxy_direct_host = validateHost(host);
    if (String(port).trim() !== "" || mode === "mode2") proxy_direct_port = validatePort(port);
  } catch (err) {
    throw new Error(`"proxy_direct": ${err.message}`); // Prefix with the field name, keep the precise reason
  }

  return {
    mode,
    desired_name: text("desired_name"),
    proxy_list: text("proxy_list"),
    auto_mode,
    proxy_direct_host,
    proxy_direct_port,
    domains: normalizeDomains(domains)
  };
}
