// =================================================
// Event Listeners
// =================================================

document.addEventListener("DOMContentLoaded", restoreOptions); // Load saved config (from storage) when options page is opened
document.addEventListener("DOMContentLoaded", () => {
  const ta = document.getElementById("domains");
  if (!ta) return;
  ta.addEventListener("input", () => autoResizeTextArea(ta)); //Auto-resize the "Domains" text area as user types
});
document.getElementById("domains").addEventListener("input", updateDomainCount);
document.getElementById("mode1").addEventListener("change", onModeChange);
document.getElementById("mode2").addEventListener("change", onModeChange);
document.getElementById("proxListURL").addEventListener("input", updateHttpWarning); // Show/hide the plain-HTTP note as you type
document.getElementById("save").addEventListener("click", saveOptions);
document.getElementById("refresh-pac").addEventListener("click", refreshPACInOptions);
document.getElementById("btn-export").addEventListener("click", exportOptions);
document.getElementById("btn-import").addEventListener("click", () => {
  document.getElementById("file-import").click();
});
document.getElementById("file-import").addEventListener("change", importOptions);

// Unsaved changes tracking : any edit in a settings field marks the form as "unsaved", which disables
// the "Refresh PAC" button (that button uses the SAVED settings, so it would silently ignore your edits).
// "input" fires on every keystroke / click; "change" is added for safety on radio buttons and checkboxes.
const SETTINGS_FIELDS = ["mode1", "mode2", "proxListURL", "proxyName", "autoMode", "proxyHost", "proxyPort", "domains"];
for (const id of SETTINGS_FIELDS) {
  const field = document.getElementById(id);
  field.addEventListener("input", () => setUnsavedChanges(true));
  field.addEventListener("change", () => setUnsavedChanges(true));
}

// Keep the status block up to date when the PAC is refreshed elsewhere while this page is open
// (toolbar icon, automatic refresh): the background writes "last_updated" (success) or "last_error" (failure) to storage,
// and "paused" when the proxy is paused or resumed from the toolbar right-click menu.
browser.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && (changes.last_updated || changes.last_error || changes.paused)) {
    refreshStatus();
  }
});


// =================================================
// Cosmetic & UI
// =================================================

// Auto-resizes the text area based on content. Called on input and after restoring options to fit the saved domains list.
function autoResizeTextArea(ta) {
  ta.style.height = "auto";
  ta.style.height = ta.scrollHeight + 5 + "px"; // Extra 5px for padding
}

// Shows or hide/disable Mode relevant fields
function onModeChange() {
  const mode = document.querySelector('input[name="mode"]:checked').value;
  applyModeUI(mode);
}
function applyModeUI(mode) {
  const mode1Fields = document.getElementById("mode1-fields");
  const mode2Fields = document.getElementById("mode2-fields");
  const autoModeCheckbox = document.getElementById("autoMode");

  if (mode === "mode1") {
    mode1Fields.style.display = "block";
    mode2Fields.style.display = "none";
    autoModeCheckbox.disabled = false;
  } else {
    mode1Fields.style.display = "none";
    mode2Fields.style.display = "block";
    autoModeCheckbox.disabled = true;
  }
}

// Updates the displayed count of domains as user types in the "Domains to Proxy" text area or when options are restored.
function updateDomainCount() {
  const domains = document.getElementById("domains").value
    .split("\n")
    .map(d => d.trim())
    .filter(Boolean);

  document.getElementById("domainCountNumber").textContent =
    domains.length;
}

// Shows a small grey note under the Proxy List URL when it starts with "http://" (plain HTTP, could be altered on the way).
// Deliberately discreet: a warning, not a block (many list providers only offer HTTP).
function updateHttpWarning() {
  const url = document.getElementById("proxListURL").value.trim();
  const isPlainHttp = url.toLowerCase().startsWith("http://");
  document.getElementById("httpWarning").style.display = isPlainHttp ? "block" : "none";
}

// Marks the form as having unsaved changes (true) or not (false), and enables/disables "Refresh PAC" accordingly.
// The tooltip (title) explains why the button is disabled.
let hasUnsavedChanges = false;
function setUnsavedChanges(flag) {
  hasUnsavedChanges = flag;
  const refreshButton = document.getElementById("refresh-pac");
  refreshButton.disabled = flag;
  refreshButton.title = flag
    ? "Save your changes first: this button uses the saved settings"
    : "Refresh the PAC with the saved settings (Mode 1: downloads the proxy list again)";
}

// Shows a message in the feedback line under the buttons.
// color : "green" (success), "red" (problem) or "black" (in progress).
// Success messages disappear after 5 seconds; errors stay until the next action, so you have time to read them.
let feedbackTimer = null;
function showFeedback(text, color) {
  const feedback = document.getElementById("manualUpdateFeedback");
  clearTimeout(feedbackTimer); // A new message cancels the pending clearing of the previous one
  feedback.textContent = text;
  feedback.style.color = color;
  if (color === "green") {
    feedbackTimer = setTimeout(() => { feedback.textContent = ""; }, 5000);
  }
}


// =================================================
// Storage logic & management
// =================================================

// Retrieve config from storage, or assign defaults if not found
// Note : the defaults are no longer written here. getConfig() and DEFAULTS live in config.js (loaded before this file),
// shared with the background, so the page and the background can never disagree on a default value.
// Also called after an Import, to show the imported settings without reloading the page.
async function restoreOptions() {
  const { mode, desired_name, domains, auto_mode, proxy_list, proxy_direct_host, proxy_direct_port } = await getConfig(); // Defaults already applied

  document.getElementById(mode).checked = true;
  document.getElementById("proxListURL").value = proxy_list;
  document.getElementById("proxyName").value = desired_name;
  const ta = document.getElementById("domains") ;
  ta.value = domains.join("\n"); // Split into 2 lines because "ta" needs to be defined for autoResizeTextArea after.
  document.getElementById("autoMode").checked = auto_mode;
  document.getElementById("proxyHost").value = proxy_direct_host;
  document.getElementById("proxyPort").value = proxy_direct_port;
  document.getElementById("refreshMinutes").textContent = REFRESH_MINUTES; // Label number comes from config.js, so it always matches the alarm

  applyModeUI(mode); // Apply UI visibility based on mode
  autoResizeTextArea(ta); // Resize "Domains to Proxy" text area to fit content
  updateDomainCount(); // Update domain count display
  updateHttpWarning(); // Show the plain-HTTP note if needed
  await refreshStatus(); // Fill the "Refresh Mode" and "Last PAC Update" lines
  setUnsavedChanges(false); // The form now shows exactly what is saved
}

// Fills the status block ("Refresh Mode", "Last PAC Update" and, after a failure, "Last Error") from storage.
// Called at page load, after Save, after Refresh, after Import, and when the PAC is refreshed elsewhere.
// Note : the status block is never overwritten as a whole any more (the old "Saved!" message replaced its content,
// deleting these two lines, which is why the page used to reload itself after saving).
async function refreshStatus() {
  const { mode, auto_mode } = await getConfig();
  // Not settings, so not part of getConfig(). Both are written by the background after each update (background.js, updatePAC).
  const { last_updated, last_error } = await browser.storage.local.get(["last_updated", "last_error"]);

  // Show current Automatic Mode status based on mode
  // Note : auto_mode comes from getConfig(), so a fresh install shows "Automatic", matching the ticked checkbox.
  const statusEl = document.getElementById("currentStatus");
  if (await isPaused()) { // isPaused() is in config.js. Paused wins over the mode: nothing is applied while paused
    statusEl.textContent = "Paused (right-click the toolbar icon > Resume proxy)";
  } else if (mode === "mode2") {
    statusEl.textContent = "N/A (Direct proxy mode)";
  } else {
    statusEl.textContent = auto_mode ? "Automatic" : "Manual";
  }
  document.getElementById("lastUpdated").textContent = last_updated || "Never";

  // Last error : the line only appears when the last update failed ("" or missing = the last update worked)
  document.getElementById("lastError").textContent = last_error || "";
  document.getElementById("lastErrorLine").style.display = last_error ? "block" : "none";
}

// Check the form, store config in storage, then refresh the PAC and show the result under the buttons.
// If a value is invalid, a red message explains why and NOTHING is saved (the previous settings stay as they were).
async function saveOptions() {
  const mode = document.querySelector('input[name="mode"]:checked')?.value || DEFAULTS.mode;
  const desired_name = document.getElementById("proxyName").value.trim();
  const auto_mode = document.getElementById("autoMode").checked;
  const proxy_list = document.getElementById("proxListURL").value.trim();

  // Domains : cleaned by normalizeDomains() (config.js): lowercase, pasted URLs reduced to the host, duplicates removed...
  // The cleaned list is written back into the text area, so you see exactly what is saved.
  const ta = document.getElementById("domains");
  const domains = normalizeDomains(ta.value);
  ta.value = domains.join("\n");
  autoResizeTextArea(ta);
  updateDomainCount();

  // Mode 2 host and port : required in Mode 2. In Mode 1 they are hidden and may stay empty,
  // but a non-empty value is still checked, so storage never holds a broken host or port (it used to store NaN).
  // validateHost() and validatePort() are in config.js: they return the cleaned value or throw an Error with a readable message.
  const hostInput = document.getElementById("proxyHost").value;
  const portInput = document.getElementById("proxyPort").value; // Note : a number field gives "" when its content is not a number
  let proxy_direct_host = "";
  let proxy_direct_port = "";
  try {
    if (hostInput.trim() !== "" || mode === "mode2") proxy_direct_host = validateHost(hostInput);
    if (portInput.trim() !== "" || mode === "mode2") proxy_direct_port = validatePort(portInput);
  } catch (err) {
    showFeedback("Not saved: " + err.message, "red");
    return; // Stop here: nothing is written to storage
  }
  document.getElementById("proxyHost").value = proxy_direct_host; // Show the cleaned host (e.g. "socks5://" removed)

  await browser.storage.local.set({
    desired_name,
    domains,
    auto_mode,
    proxy_list,
    mode,
    proxy_direct_host,
    proxy_direct_port
  });

  setUnsavedChanges(false); // Saved: "Refresh PAC" is usable again
  await refreshStatus(); // The Refresh Mode line may have changed (mode, Automatic Mode)
  await requestPACRefresh("Saved. "); // Then apply the new settings right away (no page reload)
}


// =================================================
// PAC refresh from Options Page
// =================================================

// Sends a message to the background (background.js, "Messages from the options page" section) and returns its answer.
// Message format: request { action: "..." }, answer { ok: true } or { ok: false, error: "..." }.
// If the background cannot be reached at all, sendMessage throws: this is turned into the same { ok: false, error } shape.
async function sendBackgroundMessage(message) {
  try {
    const answer = await browser.runtime.sendMessage(message);
    return answer || { ok: false, error: "No answer from the background script." };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// Asks the background to refresh the PAC, and shows progress then the result in the feedback line.
// prefix : text shown before the result, to say what happened first (e.g. "Saved. ", "Settings imported. ").
async function requestPACRefresh(prefix = "") {
  showFeedback(prefix + "Refreshing PAC...", "black");
  const answer = await sendBackgroundMessage({ action: "updatePAC" });

  if (answer.ok === true) {
    showFeedback(prefix + "PAC refreshed!", "green");
  } else {
    const reason = answer.error || "unknown error"; // Safety net: never show "undefined"
    console.error("PAC refresh from options page failed:", reason);
    showFeedback(prefix + "PAC refresh failed: " + reason, "red"); // The real reason, no need to open the console
  }
  await refreshStatus(); // "Last PAC Update" changes on success
}

// "Refresh PAC" button : re-applies the SAVED settings without saving anything.
// Mode 1: downloads the proxy list again (useful when your server's IP/port changed). Mode 2: re-applies the same proxy.
// Note : the button is disabled while the form has unsaved changes (see setUnsavedChanges), the check below is a safety net.
async function refreshPACInOptions() {
  if (hasUnsavedChanges) return;
  console.log("Manual update launched from options.");
  await requestPACRefresh();
}


// =================================================
// Importing / Exporting config
// =================================================

// Export config in a local file
async function exportOptions() {
  try {
    // First we grab everything we care about, with the shared defaults already applied (getConfig() is in config.js)
    // Note : the export now contains exactly what the extension uses, e.g. the default domain list when nothing was saved
    // (the old export wrote an empty list in that case, while the extension was actually using the default one).
    const { desired_name, domains, auto_mode, proxy_list, mode, proxy_direct_host, proxy_direct_port } = await getConfig();

    // Then we build the export object with versioning
    const exportData = {
      version: 2,
      desired_name,
      domains,
      auto_mode,
      proxy_list,
      mode,
      proxy_direct: {
        host: proxy_direct_host,
        port: proxy_direct_port
      }
    };

    // Then we convert to pretty JSON
    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);

    // Finally we trigger download
    const a = document.createElement("a");
    a.href = url;
    a.download = "PAC-Autosetter-config.json"; // Named after the extension (was "PAC-extension-config.json"). Rename as you like
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);

    URL.revokeObjectURL(url);
  } catch (err) {
    console.error("Export failed:", err);
    alert("Failed to export settings. See console for details.");
  }
}

// Import config from a local file, then show it and refresh the PAC (no page reload).
// Results and errors appear in the feedback line under the buttons, like Save.
async function importOptions(event) {
  const file = event.target.files[0];
  if (!file) return;

  event.target.value = ""; // Reset the file input, so choosing the same file again (after fixing it) triggers "change" again

  // Read the file as JSON
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch (err) {
    console.error("Failed to import settings:", err);
    showFeedback("Import failed: the file is not valid JSON.", "red");
    return;
  }

  // Check every field with the same rules as Save (validateImport() is in config.js), then write everything at once.
  // If one field is wrong, the message names it and NOTHING is imported (your current settings stay untouched).
  let settings;
  try {
    settings = validateImport(data); // Also checks the version (2)
  } catch (err) {
    console.error("Failed to import settings:", err);
    showFeedback("Import failed: " + err.message, "red");
    return;
  }
  await browser.storage.local.set(settings);

  await restoreOptions(); // Show the imported settings in the form (replaces the old page reload)
  await requestPACRefresh("Settings imported. "); // Apply them right away, like Save does
}
