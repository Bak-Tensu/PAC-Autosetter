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

async function fetchProxyList(proxy_list) {
  const res = await fetch(proxy_list);
  if (!res.ok) throw new Error(`Failed to fetch proxy list: ${res.status} ${res.statusText}`);
  return await res.json();
}

// Generate PAC script based on selected proxy and domains (used by Modes 1 and 2)
// Note : Discarding testing of strict mode as too many sites break. Find another solution to implement strict and loose modes later.
// Maybe on a domain basis.
function generatePAC(proxy, domains) {
  return `function FindProxyForURL(url, host) {
    const domains = ${JSON.stringify(domains)};
    for (let i = 0; i < domains.length; i++) {
      if (host === domains[i] || host.endsWith("." + domains[i])) {
        return "SOCKS5 ${proxy.host}:${proxy.port}";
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
  try {
    const { mode, desired_name, domains, proxy_list, proxy_direct_host, proxy_direct_port } = await getConfig();

    console.log("Updating PAC in", mode);

    let proxy;
    if (mode === "mode1") {
      // === MODE 1: Fetch proxy list and select by name ===
      const proxyList = await fetchProxyList(proxy_list);
      proxy = proxyList.find(p => p.name === desired_name);

      if (!proxy) {
        throw new Error(`Proxy named '${desired_name}' not found`);
      }

    } else if (mode === "mode2") {
      // === MODE 2: Direct proxy (host + port) ===
      if (!proxy_direct_host || !proxy_direct_port) {
        throw new Error("Direct proxy host or port missing (Mode 2)");
      }
    proxy = {
      host: proxy_direct_host,
      port: Number(proxy_direct_port) // Ensure port is a number.
    };

    } else {
      throw new Error(`Unknown mode: ${mode}`);
    }

    // Mode-agnostic PAC generation
    const pacScript = generatePAC(proxy, domains);
    const pacDataURI = "data:," + encodeURIComponent(pacScript);
    await browser.proxy.settings.set({
      value: {
        proxyType: "autoConfig",
        autoConfigUrl: pacDataURI
      },
      scope: "regular" // Ensures it applies at the right level (non-incognito)
    });

    const now = new Date().toLocaleString();
    await browser.storage.local.set({ last_updated: now });

    console.log("PAC updated successfully at", now);
    if (DEBUG) { // Debug switch defined in config.js (false by default, to keep the console readable)
      console.log("PAC script (machine readable):\n", pacDataURI);      // For debug only
      console.log("PAC script (human-readable):\n", pacScript);         // For debug only
    }

  } catch (err) {
    console.error("PAC update failed:", err);
    throw err; // Important: let callers (ie. when updatePAC is called from the options page) see the failure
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
async function setupAlarmBasedOnAutoMode() {
  const { mode, auto_mode } = await getConfig();
  await browser.alarms.clearAll();
  if (mode === "mode1" && auto_mode) {
    browser.alarms.create("auto-pac", { periodInMinutes: REFRESH_MINUTES }); // REFRESH_MINUTES is defined in config.js
  }
}

// Periodic PAC update if Alarm "auto-pac" is set (ie. Mode 1 + Automatic mode enabled)
browser.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === "auto-pac") {
    console.log(`Ding! ${REFRESH_MINUTES} minutes passed. Updating PAC in 10 seconds.`); // Template string (backticks) so the log always matches the real period
    setTimeout(updatePAC, 10000); // Short delay so that it does not immediately fails after waking up from sleep.
  }
});


// =================================================
// UI & Menus
// =================================================

// Manual PAC update trigger from the Toolbar Icon
browser.browserAction.onClicked.addListener(() => {
  console.log("Updating PAC from the Toolbar Icon...");
  updatePAC();
});

// Create the "Options" menu when right-clicking on the Toolbar Icon.
browser.menus.create({
    title: "Options",
    contexts: ["browser_action"],
    onclick: function () {
        browser.runtime.openOptionsPage();
    },
});


// =================================================
// Initialization
// =================================================

// Initial setup (on installation, browser startup or enabling). Skip at first install or when no config yet.
// Note : Function is async, but gets launched without awaiting it because there are () at the end.
(async function initializeExtension () {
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
