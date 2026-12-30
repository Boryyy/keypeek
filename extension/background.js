"use strict";

// Opens the previewed picture in a new tab, after a right click on it. Does nothing else.
chrome.runtime.onMessage.addListener((message, sender) => {
    if (!sender.tab || typeof message?.open !== "string" || !/^(blob:)?https?:\/\//i.test(message.open)) return;
    chrome.tabs.create({ url: message.open, index: sender.tab.index + 1, openerTabId: sender.tab.id });
});
