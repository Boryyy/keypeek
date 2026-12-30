"use strict";

const $ = id => document.getElementById(id);

async function currentSite() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    try {
        return await chrome.tabs.sendMessage(tab.id, "site", { frameId: 0 });
    } catch {
        return null; // browser pages, the extension store, or a tab opened before KeyPeek was installed
    }
}

function describe(key) {
    $("how").textContent = `Hold ${key === "Control" ? "Ctrl" : key} over a picture to see it larger. Let go to close it, or right-click to open it in a new tab. While it is open, turn the mouse wheel to zoom and press ← or → for the next photo, or S to save it.`;
}

(async () => {
    const settings = await chrome.storage.local.get(DEFAULT_SETTINGS);
    $("key").value = settings.key;
    $("delay").value = settings.delay;
    describe(settings.key);

    $("key").addEventListener("change", () => {
        chrome.storage.local.set({ key: $("key").value });
        describe($("key").value);
    });
    $("delay").addEventListener("change", () => chrome.storage.local.set({ delay: Number($("delay").value) }));

    const site = await currentSite();
    if (!site) {
        $("siteLabel").textContent = "Not available on this page. If it is a normal website, reload it.";
        return;
    }
    $("siteLabel").textContent = `On for ${site}`;
    $("site").disabled = false;
    $("site").checked = !settings.offSites.includes(site);
    $("site").addEventListener("change", async () => {
        const { offSites } = await chrome.storage.local.get(DEFAULT_SETTINGS);
        const others = offSites.filter(s => s !== site);
        chrome.storage.local.set({ offSites: $("site").checked ? others : [...others, site] });
    });
})();
