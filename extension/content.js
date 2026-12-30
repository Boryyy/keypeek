"use strict";

// Shows a larger version of the picture under the pointer while the chosen key is held.
// Until then it only remembers where the pointer is. It never reads what is typed.
(() => {
    const FLAGS = { Control: "ctrlKey", Alt: "altKey", Shift: "shiftKey" };
    const LOAD_TIMEOUT = 20000;
    const PATIENCE = 800; // then a smaller version is tried as well, to have something to show

    let settings = { ...DEFAULT_SETTINGS };
    let siteOff = true; // until the settings are loaded
    let x = -1, y = -1;
    let state = "idle"; // "idle", "holding", or "cancelled" (until the key is released)
    let timer = 0;
    let target = null; // element being previewed
    let run = 0; // number of the current preview, so that late loads are dropped
    let preview = null, ring = null; // see layer()
    let shownUrl = null; // address of the picture on screen
    let opening = null; // address to open when the right button is released

    const isTop = window === window.top;
    const origins = location.ancestorOrigins;
    let site = location.hostname;
    if (!isTop && origins?.length) {
        try { site = new URL(origins[origins.length - 1]).hostname; } catch { /* sandboxed page */ }
    }

    function applySettings(stored) {
        settings = { ...DEFAULT_SETTINGS, ...stored };
        siteOff = settings.offSites.includes(site);
        stop("idle");
    }

    chrome.storage.local.get(DEFAULT_SETTINGS).then(applySettings);
    chrome.storage.onChanged.addListener(changes => {
        const next = { ...settings };
        for (const name in changes) next[name] = changes[name].newValue ?? DEFAULT_SETTINGS[name];
        applySettings(next);
    });

    if (isTop) {
        // the toolbar pop-up asks which site it was opened on
        chrome.runtime.onMessage.addListener((message, sender, reply) => {
            if (message === "site") reply(site);
        });
    }

    // Only the chosen key, with no other modifier: AltGr, for example, is Ctrl+Alt.
    function onlyOurKey(event) {
        return Object.entries(FLAGS).every(([key, flag]) => event[flag] === (key === settings.key)) && !event.metaKey;
    }

    function start() {
        state = "holding";
        clearTimeout(timer);
        timer = setTimeout(peek, settings.delay);
    }

    function stop(next) {
        state = next;
        clearTimeout(timer);
        hide();
    }

    function listen(type, handler, passive = true) {
        window.addEventListener(type, event => {
            if (event.isTrusted && !siteOff) handler(event);
        }, { capture: true, passive });
    }

    listen("keydown", event => {
        if (event.key === settings.key) {
            if (state === "idle" && !event.repeat && onlyOurKey(event)) start();
        } else if (state === "holding") {
            stop("cancelled"); // a shortcut such as Ctrl+C
        }
    });
    listen("keyup", event => {
        if (event.key === settings.key) stop("idle");
    });
    listen("mousemove", event => {
        [x, y] = [event.clientX, event.clientY];
        // The key may be pressed or released while another frame has the keyboard.
        if (!event[FLAGS[settings.key]]) {
            if (state !== "idle") stop("idle");
        } else if (state === "idle" && !event.buttons && onlyOurKey(event)) {
            start();
        } else if (state === "holding" && !(target && inside(target))) {
            hide();
            start();
        }
    });
    // A right click while a picture is shown opens it in a new tab instead of the usual menu.
    listen("mousedown", event => {
        opening = null;
        // (runtime.id is gone in tabs opened before KeyPeek was updated)
        if (event.button === 2 && shownUrl && chrome.runtime?.id) {
            opening = shownUrl;
            event.preventDefault();
            event.stopImmediatePropagation();
        } else if (state === "holding") {
            stop("cancelled");
        }
    }, false);
    listen("contextmenu", event => {
        const url = opening;
        if (!url) return;
        opening = null;
        event.preventDefault();
        event.stopImmediatePropagation();
        stop("cancelled");
        chrome.runtime.sendMessage({ open: url }).catch(() => {});
    }, false);
    listen("wheel", () => state === "holding" && stop("cancelled"));
    listen("blur", event => event.target === window && stop("idle"));
    document.addEventListener("mouseleave", () => {
        [x, y] = [-1, -1];
        stop("idle");
    });

    function inside(element) {
        const r = element.getBoundingClientRect();
        return element.isConnected && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    }

    function elementsAt(root) {
        const list = root.elementsFromPoint(x, y);
        const inner = list[0]?.shadowRoot;
        return inner && inner !== root ? [...elementsAt(inner), ...list] : list;
    }

    // Some sites make pictures ignore the mouse, so they are not in the list of
    // elements at the pointer. Look for one in the closest parents, up to half the window in size.
    function untouchable(top) {
        for (const part of around(top)) {
            for (const image of part.getElementsByTagName("img")) {
                if (!inside(image) || !visible(image)) continue;
                if (image.closest("[inert]") || getComputedStyle(image).pointerEvents === "none") return image;
            }
        }
        return null;
    }

    // The element and its closest parents, as long as they are a small part of the page.
    function around(top) {
        const parts = [top];
        for (let part = top.parentElement; part && part !== document.body && parts.length < 9; part = part.parentElement) {
            const area = part.getBoundingClientRect();
            if (parts.length > 3 && area.width * area.height > innerWidth * innerHeight / 2) break;
            parts.push(part);
        }
        return parts;
    }

    function visible(element) {
        return element.checkVisibility({ visibilityProperty: true, opacityProperty: true });
    }

    function find() {
        if (x < 0) return null;
        const stack = [...new Set(elementsAt(document))].filter(e => e !== document.body && e !== document.documentElement);
        const top = stack[0];
        if (!top) return null;

        // Sites often lay a transparent cover over a picture, so look a little below the top
        // element, but only at things that belong to the same small part of the page.
        const part = around(top).at(-1);
        const near = stack.slice(0, 12).filter(e => part.contains(e) || e.contains(top));

        const original = googleOriginal(top);
        const link = near.map(e => e.closest("a[href]")).find(Boolean);
        const images = near.filter(e => e.localName === "img");
        const image = images.find(visible) || untouchable(top) || images[0];
        if (image) {
            const sources = image.parentElement?.localName === "picture" ? image.parentElement.querySelectorAll("source[srcset]") : [];
            return {
                original,
                element: image,
                shown: image.getBoundingClientRect(),
                link: link?.href,
                hints: [image, image.parentElement, link].filter(Boolean)
                    .flatMap(e => Array.from(e.attributes)).filter(a => Finder.hint(a.name, a.value)).map(a => a.value).slice(0, 4),
                src: image.currentSrc || image.src,
                srcsets: [image.srcset, ...Array.from(sources, s => s.srcset)],
            };
        }
        for (const element of near.slice(0, 4)) {
            const shown = element.getBoundingClientRect();
            if (shown.width * shown.height > innerWidth * innerHeight / 2) continue; // page decoration
            const m = /^url\("((?:blob:)?https?:[^"]+)"\)/.exec(getComputedStyle(element).backgroundImage);
            if (m) return { element, shown, link: link?.href, background: m[1] };
        }
        return link ? { element: link, link: link.href } : null;
    }

    // Google Images shows small copies; the address of the original is in the page's own data.
    function googleOriginal(element) {
        if (!Finder.GOOGLE.test(location.hostname)) return null;
        const id = element.closest("[data-docid]")?.dataset.docid;
        if (!id) return null;
        for (const script of document.scripts) {
            const url = Finder.googleOriginal(script.textContent, id);
            if (url) return url;
        }
        return null;
    }

    async function peek() {
        const found = find();
        if (!found) return;
        const list = Finder.candidates(found, location.href.startsWith("http") ? location.href : document.baseURI);
        if (!list.length) return;

        target = found.element;
        const mine = ++run;
        const line = drawRing(found.shown || target.getBoundingClientRect());
        const attempts = [];
        let best = list.length; // position in the list of the picture on screen
        const attempt = async i => {
            const media = await load(list[i], () => mine !== run || i > best);
            if (!media) return;
            if (mine === run && i < best && show(media, list[i], found.shown)) best = i;
            else release(media);
            if (best < list.length && mine === run) ring?.host.remove();
        };
        for (let i = 0; i < list.length && mine === run && i < best; i++) {
            attempts.push(attempt(i));
            await Promise.race([attempts[i], new Promise(resolve => setTimeout(resolve, PATIENCE))]);
        }
        await Promise.all(attempts);
        if (mine === run && best === list.length) endRing(line);
    }

    // An element of our own, drawn above everything else on the page.
    function layer(place) {
        const host = document.createElement("div");
        host.popover = "manual";
        host.style.cssText = "all:initial!important;position:fixed!important;pointer-events:none!important;" +
            "z-index:2147483647!important;" + place;
        return { host, box: host.attachShadow({ mode: "closed" }) }; // the page cannot look inside
    }

    // A line that runs around the picture while the larger one is loading.
    function drawRing(r) {
        const left = Math.max(r.left - 3, 0), top = Math.max(r.top - 3, 0);
        const width = Math.min(r.right + 3, innerWidth) - left, height = Math.min(r.bottom + 3, innerHeight) - top;
        ring?.host.remove();
        ring = layer(`left:${left}px!important;top:${top}px!important;width:${width}px!important;height:${height}px!important`);

        const make = (name, attributes) => {
            const element = document.createElementNS("http://www.w3.org/2000/svg", name);
            for (const key in attributes) element.setAttribute(key, attributes[key]);
            return element;
        };
        const svg = make("svg", { width, height, fill: "none", display: "block" });
        const shape = { x: 2, y: 2, width: Math.max(width - 4, 0), height: Math.max(height - 4, 0), rx: 5, pathLength: 100 };
        const track = make("rect", { ...shape, stroke: "#0009", "stroke-width": 4 });
        const line = make("rect", { ...shape, stroke: "#2dd4bf", "stroke-width": 3 });
        if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
            line.setAttribute("stroke-dasharray", "35 65");
            line.animate({ strokeDashoffset: [100, 0] }, { duration: 1000, iterations: Infinity });
        }
        svg.append(track, line);
        ring.box.append(svg);
        document.documentElement.append(ring.host);
        ring.host.showPopover();
        return line;
    }

    // Nothing larger was found: the line turns orange and fades away.
    function endRing(line) {
        const { host } = ring;
        line.getAnimations().forEach(a => a.cancel());
        line.removeAttribute("stroke-dasharray");
        line.setAttribute("stroke", "#fb923c");
        line.parentNode.animate({ opacity: [1, 1, 0] }, 900).finished.then(() => host.remove(), () => {});
    }

    // Stops the download. A video goes on loading until it is told to start over with nothing.
    function release(media) {
        media.removeAttribute("src");
        if (media.localName === "video") media.load();
    }

    function load({ url, video }, dropped) {
        return new Promise(resolve => {
            const media = document.createElement(video ? "video" : "img");
            const finish = ok => {
                clearInterval(watch);
                if (!ok) release(media);
                resolve(ok ? media : null);
            };
            const began = Date.now();
            const watch = setInterval(() => (dropped() || Date.now() - began > LOAD_TIMEOUT) && finish(false), 100);
            media.addEventListener(video ? "loadeddata" : "load", () => finish(!dropped()));
            media.addEventListener("error", () => finish(false));
            if (video) {
                media.muted = media.loop = media.autoplay = true;
            } else {
                media.referrerPolicy = "no-referrer";
            }
            media.src = url;
        });
    }

    // Returns false if this picture would be no larger than what is already on the page.
    function show(media, { url, video }, shown) {
        const width = video ? media.videoWidth : media.naturalWidth || 800; // some SVGs have no size
        const height = video ? media.videoHeight : media.naturalHeight || 600;
        if (!width || !height || Finder.isPlaceholder(url, width, height)) return false;
        const vector = /\.svg$/i.test(new URL(url).pathname);
        const fit = Math.min((innerWidth - 24) / width, (innerHeight - 24) / height, vector ? Infinity : 1);
        // A tall picture in a wide box is narrower than the box.
        if (shown && width * fit < Math.min(shown.width, shown.height * width / height) * 1.1) return false;

        preview ??= layer("inset:0!important;margin:auto!important;width:fit-content!important;height:fit-content!important");
        const { host, box } = preview;
        media.style.cssText = `display:block;width:${width * fit}px;height:${height * fit}px;border-radius:6px;` +
            "background:#fff;box-shadow:0 0 0 1px #0004,0 8px 40px #000a";
        box.replaceChildren(media);
        document.documentElement.append(host);
        host.showPopover();
        shownUrl = url;
        if (video) media.play().catch(() => {});
        return true;
    }

    function hide() {
        run++;
        target = null;
        shownUrl = null;
        ring?.host.remove();
        if (preview?.host.isConnected) {
            const { host, box } = preview;
            if (box.firstChild) release(box.firstChild);
            box.replaceChildren();
            host.remove();
        }
    }
})();
