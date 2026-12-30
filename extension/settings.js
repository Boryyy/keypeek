"use strict";

// Settings stay in this browser (chrome.storage.local).
const DEFAULT_SETTINGS = {
    key: "Control", // "Control", "Alt" or "Shift"
    delay: 200, // how long the key must be held, in milliseconds
    offSites: [], // host names where KeyPeek is switched off
};
