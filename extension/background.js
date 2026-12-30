"use strict";

// Opens the previewed picture in a new tab, or saves it, when the user asks for it on the page.
// Does nothing else and keeps no record.
chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (!sender.tab) return;
    if (typeof message?.open === "string" && /^(blob:)?https?:\/\//i.test(message.open)) {
        const { id, index, windowId } = sender.tab; // the same window, so a private one stays private
        chrome.tabs.create({ url: message.open, windowId, index: index + 1, openerTabId: id });
    } else if (typeof message?.save === "string" && /^https?:\/\//i.test(message.save)) {
        // The browser would list a download from a private window with the normal ones.
        if (sender.tab.incognito) reply("not possible in a private window");
        else save(message.save).then(reply, () => reply("could not be saved"));
        return true; // the reply comes later
    }
});

async function save(url) {
    const id = await chrome.downloads.download({ url, filename: fileName(url), conflictAction: "uniquify" });
    return new Promise(resolve => {
        const check = async () => {
            const [item] = await chrome.downloads.search({ id });
            if (item?.state === "in_progress") return;
            chrome.downloads.onChanged.removeListener(check);
            resolve(item?.state === "complete" ? "saved" : "could not be saved");
        };
        chrome.downloads.onChanged.addListener(check);
        check();
    });
}

// Always the name of a picture or video, whatever name the website asks for.
function fileName(address) {
    const url = new URL(address);
    let last = url.pathname.split("/").pop();
    try { last = decodeURIComponent(last); } catch { /* keep it as it is */ }
    const [, name, ending] = /^(.*?)(?:\.(jpe?g|png|gif|webp|avif|bmp|svg|mp4|webm))?$/is.exec(last);
    const format = /^(jpe?g|png|gif|webp|avif)$/i.exec(url.searchParams.get("format") ?? "")?.[0];
    const clean = name.replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 80);
    return `${clean || "picture"}.${(ending || format || "jpg").toLowerCase()}`;
}
