// =================================================
// Constants & Defaults
// =================================================
// Constants and defaults moved to config.js (shared with the options page, loaded before this file):
//  - REFRESH_MINUTES, DEBUG, DEFAULTS
//  - the old PROXY_LIST_URL, DEFAULT_CONFIG and DEFAULT_DOMAINS were replaced by DEFAULTS.


// =================================================
// Helper functions
// =================================================

// getConfig() moved to config.js too, so that the options page uses exactly the same defaults.

// Downloads the proxy list (Mode 1) and returns it as an array of servers.
// Each step has its own clear error message, which ends up in the console (and later in the toolbar badge tooltip).
async function fetchProxyList(proxy_list) {
  const res = await fetch(proxy_list);
  if (!res.ok) throw new Error(`Failed to fetch proxy list: ${res.status} ${res.statusText}`);

  // Read the body as text first, then parse it ourselves, so a non-JSON answer (e.g. an HTML error page) gives a useful message.
  // Note : the Content-Type header is deliberately NOT checked: many servers send JSON as "text/plain",
  // and a strict check could reject a list that works fine.
  const text = await res.text();
  let list;
  try {
    list = JSON.parse(text);
  } catch (err) {
    throw new Error(`Proxy list is not valid JSON (starts with: ${text.slice(0, 80)})`); // First 80 characters, to recognize what came back
  }

  // The list must be an array (of servers). Otherwise .find() below would fail with an obscure "find is not a function".
  if (!Array.isArray(list)) {
    throw new Error("Proxy list is valid JSON, but not a list of servers (expected an array).");
  }
  return list;
}

// Generate PAC script based on selected proxy and domains (used by Modes 1 and 2)
// Note : Discarding testing of strict mode as too many sites break. Find another solution to implement strict and loose modes later.
// Maybe on a domain basis.
// Note : subdomains are matched by host.endsWith("." + domain): "x.com" also covers "www.x.com", "a.b.x.com"...
// so no wildcard syntax ("*.x.com") is needed in the domain list.
// Safety : the PAC is JavaScript code built as text. Data must never be pasted into it as raw text:
// a value containing a quote (") could close the string and change the code. JSON.stringify() turns a value
// into a correctly quoted and escaped JavaScript literal, so whatever it contains, it stays data.
// (The domains were already embedded this way; host and port now are too, on top of being validated before.)
function generatePAC(proxy, domains) {
  const target = JSON.stringify(`SOCKS5 ${proxy.host}:${proxy.port}`); // e.g. "SOCKS5 1.2.3.4:1080", quotes included
  return `function FindProxyForURL(url, host) {
    const domains = ${JSON.stringify(domains)};
    for (let i = 0; i < domains.length; i++) {
      if (host === domains[i] || host.endsWith("." + domains[i])) {
        return ${target};
      }
    }
    return "DIRECT";
  }`;
}


// =================================================
// Main PAC update logic
// =================================================

// Main function to update PAC settings based on current Mode
async function updatePAC() {
  // While paused (toolbar right-click menu), nothing is applied. This check is outside the try block on purpose:
  // being paused is not a failure, so it must not turn the badge red nor be saved as "last_error".
  if (await isPaused()) { // isPaused() is in config.js
    throw new Error("The proxy is paused. Right-click the toolbar icon > Resume proxy.");
  }

  try {
    const { mode, desired_name, domains, proxy_list, proxy_direct_host, proxy_direct_port } = await getConfig();

    console.log("Updating PAC in", mode);

    let proxy;
    if (mode === "mode1") {
      // === MODE 1: Fetch proxy list and select by name ===
      // Check the settings first: with an empty URL, fetch("") would download the extension's own page and fail obscurely.
      if (!proxy_list || !desired_name) {
        throw new Error("Proxy list URL or desired proxy name missing (Mode 1)");
      }
      const proxyList = await fetchProxyList(proxy_list);
      const entry = proxyList.find(p => p && p.name === desired_name); // "p &&" skips null entries instead of crashing

      if (!entry) {
        throw new Error(`Proxy named '${desired_name}' not found`);
      }
      proxy = validateProxyEntry(entry); // config.js: checks host and port, returns a clean { host, port }

    } else if (mode === "mode2") {
      // === MODE 2: Direct proxy (host + port) ===
      // Values were already checked on Save/Import, but are checked again here (cheap, and protects against
      // older or hand-modified storage). validateHost/validatePort (config.js) also reject empty values.
      try {
        proxy = {
          host: validateHost(proxy_direct_host),
          port: validatePort(proxy_direct_port) // Returns a Number
        };
      } catch (err) {
        throw new Error(`Direct proxy (Mode 2): ${err.message}`);
      }

    } else {
      throw new Error(`Unknown mode: ${mode}`);
    }

    // Mode-agnostic PAC generation
    const pacScript = generatePAC(proxy, domains);
    const pacDataURI = "data:," + encodeURIComponent(pacScript);
    // Note : Firefox only lets an extension change the proxy settings if it is allowed to run in private windows
    // (about:addons > this extension > "Run in Private Windows: Allow"). Without it, this call fails,
    // and the reason appears in the toolbar badge tooltip and on the options page.
    await browser.proxy.settings.set({
      value: {
        proxyType: "autoConfig",
        autoConfigUrl: pacDataURI
      },
      scope: "regular" // Ensures it applies at the right level (non-incognito)
    });

    const now = new Date().toLocaleString();
    await browser.storage.local.set({ last_updated: now, last_error: "" }); // "" = no error: the options page hides its error line

    console.log("PAC updated successfully at", now);
    if (DEBUG) { // Debug switch defined in config.js (false by default, to keep the console readable)
      console.log("PAC script (machine readable):\n", pacDataURI);      // For debug only
      console.log("PAC script (human-readable):\n", pacScript);         // For debug only
    }
    setStatusBadge(true, now); // Green "OK" for a few seconds

  } catch (err) {
    console.error("PAC update failed:", err);
    // Keep the reason for the options page and the badge tooltip. The previous PAC (if any) stays active:
    // proxy.settings.set() was not reached, so a failure never removes a working proxy.
    await browser.storage.local.set({ last_error: err.message });
    setStatusBadge(false, err.message); // Red "!" until the next successful update
    throw err; // Important: let callers (ie. when updatePAC is called from the options page) see the failure
  }
}


// =================================================
// Toolbar badge (status feedback)
// =================================================

// Shows the result of the last PAC update on the toolbar icon, the lightest possible feedback (no popup, no notification):
//  - success : green "OK" badge for BADGE_OK_SECONDS, then nothing, so the icon stays clean the rest of the time;
//  - failure : red "!" badge that stays until the next successful update.
// The icon's tooltip (title, shown when hovering) gives the detail: last update time, or the failure reason.
const BADGE_OK_SECONDS = 3;
let badgeTimer = null; // Pending clearing of the green "OK", cancelled if another update happens meanwhile

function setStatusBadge(ok, detail) {
  clearTimeout(badgeTimer);
  if (ok) {
    browser.browserAction.setBadgeBackgroundColor({ color: "#080" }); // Green
    browser.browserAction.setBadgeText({ text: "OK" });
    browser.browserAction.setTitle({ title: `Refresh PAC manually (last update: ${detail})` });
    badgeTimer = setTimeout(() => browser.browserAction.setBadgeText({ text: "" }), BADGE_OK_SECONDS * 1000); // "" removes the badge
  } else {
    browser.browserAction.setBadgeBackgroundColor({ color: "#c00" }); // Red
    browser.browserAction.setBadgeText({ text: "!" });
    browser.browserAction.setTitle({ title: `PAC update failed: ${detail}\n(click to retry)` });
  }
}


// =================================================
// Alarms
// =================================================

// Creating listener to react immediately to either Mode 1/2 OR Automatic mode toggle (after saving changes)
// Needed to not having to relaunch browser after a change
browser.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && (changes.auto_mode || changes.mode)) {
    console.log("Mode (1/2) or Automatic Mode (On/Off) changed, reconfiguring alarms...");
    setupAlarmBasedOnAutoMode();
  }
});

// Setup or clear alarms based on current mode and automatic renewal setting
// Note : no alarm at all while the proxy is paused (it is set up again on Resume).
async function setupAlarmBasedOnAutoMode() {
  const { mode, auto_mode } = await getConfig();
  await browser.alarms.clearAll(); // Also removes a pending "auto-pac-retry"
  if (mode === "mode1" && auto_mode && !(await isPaused())) {
    browser.alarms.create("auto-pac", { periodInMinutes: REFRESH_MINUTES }); // REFRESH_MINUTES is defined in config.js
  }
}

// Retry after a failed automatic refresh (Mode 1): instead of waiting a full REFRESH_MINUTES period,
// try again RETRY_DELAY_MINUTES later, at most MAX_RETRIES times in a row, then wait for the normal cycle.
// Typical case: the network is not ready yet after waking up from sleep. The limit avoids hammering a server that is down.
const RETRY_DELAY_MINUTES = 2;
const MAX_RETRIES = 2;
let retriesDone = 0; // Reset after each success (the background page stays loaded in MV2, so a variable is enough)

// Periodic PAC update if Alarm "auto-pac" is set (ie. Mode 1 + Automatic mode enabled),
// or a retry if the one-shot alarm "auto-pac-retry" was set after a failure.
browser.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === "auto-pac") {
    console.log(`Ding! ${REFRESH_MINUTES} minutes passed. Updating PAC in 10 seconds.`); // Template string (backticks) so the log always matches the real period
    retriesDone = 0; // A new normal cycle starts: retries are allowed again
    setTimeout(automaticRefresh, 10000); // Short delay so that it does not immediately fails after waking up from sleep.
  } else if (alarm.name === "auto-pac-retry") {
    console.log(`Retry ${retriesDone} of ${MAX_RETRIES} after a failed automatic refresh...`);
    automaticRefresh();
  }
});

// Automatic refresh (alarms only): runs updatePAC() and schedules a retry if it fails.
// The error itself is already reported by updatePAC() (console, badge, options page), so it is not re-thrown here.
async function automaticRefresh() {
  try {
    await updatePAC();
    retriesDone = 0;
  } catch (err) {
    const { mode, auto_mode } = await getConfig();
    // The settings may have changed in the meantime, or the proxy may have been paused
    // (e.g. paused during the 10-second delay before an automatic refresh): no retry in those cases.
    const stillAutomatic = mode === "mode1" && auto_mode && !(await isPaused());
    if (stillAutomatic && retriesDone < MAX_RETRIES) {
      retriesDone++;
      browser.alarms.create("auto-pac-retry", { delayInMinutes: RETRY_DELAY_MINUTES }); // One-shot alarm (no period)
      console.log(`Automatic refresh failed, retry ${retriesDone} of ${MAX_RETRIES} in ${RETRY_DELAY_MINUTES} minutes.`);
    }
  }
}


// =================================================
// Messages from the options page
// =================================================

// The options page asks the background to refresh the PAC by sending a message, instead of reaching into
// the background page directly (the old browser.runtime.getBackgroundPage() + bg.updatePAC()).
// Message format (keep in sync with sendBackgroundMessage() in options.js):
//   request : { action: "updatePAC" }
//   answer  : { ok: true }  or  { ok: false, error: "readable message" }
// Returning a Promise from the listener makes Firefox wait for it and send its result back as the answer.
// Errors are turned into { ok: false, error } on purpose: a plain object always travels back intact.
browser.runtime.onMessage.addListener((message) => {
  if (message && message.action === "updatePAC") {
    console.log("Updating PAC from the options page...");
    return updatePAC().then(
      () => ({ ok: true }),
      (err) => ({ ok: false, error: err.message })
    );
  }
  // Any other message: return nothing, so Firefox knows this listener does not answer it
});


// =================================================
// UI & Menus
// =================================================

// Manual PAC update trigger from the Toolbar Icon
browser.browserAction.onClicked.addListener(() => {
  console.log("Updating PAC from the Toolbar Icon...");
  updatePAC().catch(() => {}); // The failure is already shown by the badge (and logged): ".catch" only avoids an "Uncaught (in promise)" error
});

// Create the "Options" menu when right-clicking on the Toolbar Icon.
// Note : menu items now have an "id", so they can be changed later with browser.menus.update().
browser.menus.create({
    id: "options",
    title: "Options",
    contexts: ["browser_action"],
    onclick: function () {
        browser.runtime.openOptionsPage();
    },
});

// Create the "Pause proxy / Resume proxy" menu item (same right-click menu).
// Its title is switched by applyPausedLook() to always show the action that a click will do.
browser.menus.create({
    id: "toggle-pause",
    title: "Pause proxy",
    contexts: ["browser_action"],
    onclick: function () {
        togglePause();
    },
});


// =================================================
// Pause / Resume
// =================================================

// Pausing gives control of the proxy back to Firefox, without disabling the extension: handy to check quickly
// whether a site problem comes from the proxy. The state is stored ("paused" in storage), so it survives restarts.
// Note : proxy.settings.clear() restores Firefox's OWN proxy setting (Settings > Network Settings), it does not
// force "No proxy". Disabling the extension in about:addons has the same effect.
async function togglePause() {
  if (await isPaused()) {
    await resumeProxy();
  } else {
    await pauseProxy();
  }
}

async function pauseProxy() {
  console.log("Pausing the proxy...");
  await browser.storage.local.set({ paused: true });
  await browser.proxy.settings.clear({}); // Give the proxy setting back to Firefox
  await browser.alarms.clearAll();        // No automatic refresh (nor pending retry) while paused
  applyPausedLook(true);
}

async function resumeProxy() {
  console.log("Resuming the proxy...");
  await browser.storage.local.set({ paused: false });
  applyPausedLook(false);
  await setupAlarmBasedOnAutoMode();      // Automatic refresh again if Mode 1 + Automatic
  updatePAC().catch(() => {});            // Re-apply the PAC now. A failure is shown by the badge, like a toolbar click
}

// Switches the toolbar icon, tooltip, badge and menu title between the paused and normal looks.
//  - paused : grey icon (icons/icon-paused.svg), grey "OFF" badge, menu shows "Resume proxy";
//  - normal : blue icon, no badge (the next update shows OK or !), menu shows "Pause proxy".
function applyPausedLook(paused) {
  clearTimeout(badgeTimer); // Cancel a pending clearing of the green "OK" badge (see setStatusBadge)
  browser.browserAction.setIcon({ path: paused ? "icons/icon-paused.svg" : "icons/icon.svg" });
  browser.browserAction.setBadgeBackgroundColor({ color: "#666" }); // Grey (only visible with "OFF")
  browser.browserAction.setBadgeText({ text: paused ? "OFF" : "" });
  browser.browserAction.setTitle({ title: paused ? "Proxy paused (right-click > Resume proxy)" : "Refresh PAC manually" });
  browser.menus.update("toggle-pause", { title: paused ? "Resume proxy" : "Pause proxy" });
}


// =================================================
// Initialization
// =================================================

// Initial setup (on installation, browser startup or enabling). Skip at first install or when no config yet.
// Note : Function is async, but gets launched without awaiting it because there are () at the end.
(async function initializeExtension () {
  // Paused before the browser was closed: stay paused (grey icon, no PAC applied, no alarm).
  if (await isPaused()) {
    console.log("Proxy paused: initial PAC setup skipped (right-click the toolbar icon > Resume proxy).");
    applyPausedLook(true);
    await setupAlarmBasedOnAutoMode(); // Clears any leftover alarm
    return;
  }

  const config = await getConfig();

  const hasMode1Config =
    config.mode === "mode1" &&
    config.proxy_list &&
    config.desired_name;

  const hasMode2Config =
    config.mode === "mode2" &&
    config.proxy_direct_host &&
    config.proxy_direct_port;

  if (hasMode1Config || hasMode2Config) {
    try {
      await updatePAC();
    } catch (e) {
      console.warn("Initial PAC setup failed:", e.message);
    }
  } else {
    console.log("Initial PAC setup skipped: no valid proxy configuration yet.");
  }

  await setupAlarmBasedOnAutoMode();
})();
