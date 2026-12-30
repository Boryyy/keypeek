"use strict";

// Opens the previewed picture in a new tab, after a right click on it. Does nothing else.
chrome.runtime.onMessage.addListener((message, sender) => {
    if (!sender.tab || typeof message?.open !== "string" || !/^(blob:)?https?:\/\//i.test(message.open)) return;
    const { id, index, windowId } = sender.tab; // the same window, so a private one stays private
    chrome.tabs.create({ url: message.open, windowId, index: index + 1, openerTabId: id });
});
