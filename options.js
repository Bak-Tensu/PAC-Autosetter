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
document.getElementById("save").addEventListener("click", saveOptions);
document.getElementById("generate-now").addEventListener("click", generatePACInOptions);
document.getElementById("btn-export").addEventListener("click", exportOptions);
document.getElementById("btn-import").addEventListener("click", () => {
  document.getElementById("file-import").click();
});
document.getElementById("file-import").addEventListener("change", importOptions);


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


// =================================================
// Storage logic & management
// =================================================

// Retrieve config from storage, or assign defaults if not found
// Note : the defaults are no longer written here. getConfig() and DEFAULTS live in config.js (loaded before this file),
// shared with the background, so the page and the background can never disagree on a default value.
async function restoreOptions() {
  const { mode, desired_name, domains, auto_mode, proxy_list, proxy_direct_host, proxy_direct_port } = await getConfig(); // Defaults already applied
  const { last_updated } = await browser.storage.local.get("last_updated"); // Not a setting, so not part of getConfig()

  document.getElementById(mode).checked = true;
  document.getElementById("proxListURL").value = proxy_list;
  document.getElementById("proxyName").value = desired_name;
  const ta = document.getElementById("domains") ;
  ta.value = domains.join("\n"); // Split into 2 lines because "ta" needs to be defined for autoResizeTextArea after.
  document.getElementById("autoMode").checked = auto_mode;
  document.getElementById("proxyHost").value = proxy_direct_host;
  document.getElementById("proxyPort").value = proxy_direct_port;
  document.getElementById("refreshMinutes").textContent = REFRESH_MINUTES; // Label number comes from config.js, so it always matches the alarm

  // Show current Automatic Mode status based on mode
  // Note : auto_mode now comes from getConfig() too, so a fresh install shows "Automatic", matching the ticked checkbox
  // (it used to show "Manual" because the raw stored value was still undefined).
  const statusEl = document.getElementById("currentStatus");
  if (mode === "mode2") {
    statusEl.textContent = "N/A (Direct proxy mode)";
  } else {
    statusEl.textContent = auto_mode ? "Automatic" : "Manual";
  }
  document.getElementById("lastUpdated").textContent = last_updated || "Never";

  applyModeUI(mode); // Apply UI visibility based on mode
  autoResizeTextArea(ta); // Resize "Domains to Proxy" text area to fit content
  updateDomainCount(); // Update domain count display

}

// Check the form, store config in storage, then retrieve the status from Auto Mode and shortly display a short confirmation
// If a value is invalid, a red message explains why and NOTHING is saved (the previous settings stay as they were).
async function saveOptions() {
  const feedback = document.getElementById("manualUpdateFeedback");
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
    feedback.textContent = "Not saved: " + err.message;
    feedback.style.color = "red";
    return; // Stop here: nothing is written to storage
  }
  feedback.textContent = ""; // Clear a previous error message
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

  const statusEl = document.getElementById("currentStatus"); // Show current Automatic Mode status based on mode
  if (mode === "mode2") {
    statusEl.textContent = "N/A (Direct proxy mode)";
  } else {
    statusEl.textContent = auto_mode ? "Automatic" : "Manual";
  }
  document.getElementById("status").style.color = "green";
  document.getElementById("status").textContent = "Saved!";
  setTimeout(() => location.reload(), 800);
}


// =================================================
// PAC generation from Options Page
// =================================================

// Manually create a PAC URI
async function generatePACInOptions() {
  const statusDiv = document.getElementById("manualUpdateFeedback");
  statusDiv.textContent = "Updating PAC...";
  statusDiv.style.color = "black";
  console.log("Manual update launched from options.")

  try {
    const bg = await browser.runtime.getBackgroundPage();
    await bg.updatePAC(); // Separated so that if this throws, it will be caught here
    statusDiv.textContent = "PAC updated successfully!";
    statusDiv.style.color = "green";
  } catch (err) {
    console.error("PAC update from options page failed:", err);
    statusDiv.textContent = "PAC update failed. See console.";
    statusDiv.style.color = "red";
    alert("Failed to regenerate PAC. See console for details.");
  }

  // We clear the status after 5 seconds then immediately reload to update the status' state
  setTimeout(() => { 
    statusDiv.textContent = "";
    location.reload();
  }, 5000);
};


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
    a.download = "PAC-extension-config.json"; // Rename as you like
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);

    URL.revokeObjectURL(url);
  } catch (err) {
    console.error("Export failed:", err);
    alert("Failed to export settings. See console for details.");
  }
}

// Import config from a local file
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
    alert("Import failed: the file is not valid JSON.");
    return;
  }

  // Check every field with the same rules as Save (validateImport() is in config.js), then write everything at once.
  // If one field is wrong, the message names it and NOTHING is imported (your current settings stay untouched).
  try {
    const settings = validateImport(data); // Also checks the version (2)
    await browser.storage.local.set(settings);

    alert("Settings imported successfully!");
    location.reload(); // Reload to refresh the UI
  } catch (err) {
    console.error("Failed to import settings:", err);
    alert("Import failed: " + err.message);
  }
}