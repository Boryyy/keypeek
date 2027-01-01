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
    let timer = 0; // not 0 while waiting for the key to be held long enough
    let over = null; // element under the pointer
    let target = null; // element being previewed
    let run = 0; // number of the current preview, so that late loads are dropped
    let loading = false; // a larger version is on its way, and nothing but the key or a click stops it
    let preview = null, ring = null; // see layer()
    let shownUrl = null; // address of the picture on screen
    let current = null; // that picture: { media, width, height, most }, with its size before zooming
    let zoom = 1;
    let pinned = false; // it catches the mouse: after zooming, changing photo or leaving the small picture
    let album = [], at = 0; // photos of the same post or gallery, and which one is open
    let rightClick = false; // the last press of the right button was meant for KeyPeek, not for the page
    let opening = null; // address to open when that button is released
    let wanted = false; // right-clicked while it was loading: opens in a tab once it is there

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
        } else if (shownUrl && album.length > 1 && /^Arrow(Left|Right)$/.test(event.key)) {
            event.preventDefault();
            event.stopImmediatePropagation();
            step(event.key === "ArrowRight" ? 1 : -1);
        } else if (shownUrl && event.key.toLowerCase() === "s") {
            event.preventDefault(); // Ctrl+S would save the whole page
            event.stopImmediatePropagation();
            if (!event.repeat) save(shownUrl);
        } else if (state === "holding") {
            stop("cancelled"); // a shortcut such as Ctrl+C
        }
    }, false);
    listen("keyup", event => {
        if (event.key === settings.key) stop("idle");
    });
    listen("mousemove", event => {
        [x, y] = [event.clientX, event.clientY];
        const before = over;
        over = event.composedPath()[0];
        // The key may be pressed or released while another frame has the keyboard.
        if (!event[FLAGS[settings.key]]) {
            if (state !== "idle") stop("idle");
        } else if (state === "idle" && !event.buttons && onlyOurKey(event)) {
            start();
        } else if (state !== "holding" || loading && !current) {
            return; // once it is loading, it opens wherever the pointer goes
        } else if (current) {
            leave();
            place();
        } else if (!(target && inside(target)) && !(timer && over === before)) {
            hide();
            start();
        }
    });
    // Also when the pointer jumps onto an embedded frame, which then gets the mouse instead of this page.
    listen("mouseover", event => {
        if (!current || pinned) return;
        [x, y] = [event.clientX, event.clientY];
        leave();
    });
    // A right click while a picture is loading or open opens it in a new tab. The page hears nothing
    // of that click, because many sites have a menu of their own.
    listen("pointerdown", event => {
        rightClick = isOurs(event);
        if (rightClick) event.stopImmediatePropagation();
    });
    listen("mousedown", event => {
        rightClick = isOurs(event);
        opening = rightClick ? address() : null;
        if (rightClick) {
            event.preventDefault();
            event.stopImmediatePropagation();
        } else if (state === "holding") {
            stop("cancelled");
        }
    }, false);
    for (const type of ["pointerup", "mouseup", "auxclick"]) {
        listen(type, event => {
            if (rightClick && event.button === 2) event.stopImmediatePropagation();
        });
    }
    listen("contextmenu", event => {
        if (!rightClick || event.button !== 2) return; // (the menu key has no button)
        event.preventDefault();
        event.stopImmediatePropagation();
        openTab();
    }, false);

    // (runtime.id is gone in tabs opened before KeyPeek was updated)
    function isOurs(event) {
        return event.button === 2 && Boolean(loading || current) && Boolean(chrome.runtime?.id);
    }

    // Of the picture on screen. A copy of a playing video has none.
    function address() {
        return current && !current.media.srcObject ? shownUrl : null;
    }

    function openTab() {
        const url = opening || address();
        opening = null;
        wanted = !url && loading && !current; // then as soon as it is there
        if (url) {
            stop("cancelled");
            chrome.runtime.sendMessage({ open: url }).catch(() => {});
        } else if (current) {
            note("this video cannot be opened in a tab");
        }
    }

    listen("wheel", () => state === "holding" && !loading && !current && stop("cancelled"));
    listen("blur", event => event.target === window && stop("idle"));
    document.addEventListener("mouseleave", () => {
        // It stays, as long as this page will hear that the key is released.
        if ((loading || current) && document.hasFocus()) return;
        [x, y] = [-1, -1];
        stop("idle");
    });

    // The picture stays when the pointer leaves the small one, and then nothing below it reacts.
    // Before that a click still reaches the page, so that Ctrl + click on a link keeps working.
    function leave() {
        if (!pinned && !(target && inside(target))) pin();
    }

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
            for (const image of part.querySelectorAll("img, video")) {
                if (!isPicture(image) || !inside(image) || !visible(image)) continue;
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

    // Many sites show a GIF as a short video without sound, which plays over and over or is started by the page.
    function isPicture(element) {
        if (element.localName !== "video") return element.localName === "img";
        if (element.controls || element.duration > 60) return false;
        if (element.getBoundingClientRect().width > innerWidth * 0.9) return false; // page decoration
        const started = element.played.length > 0;
        const noSound = started && element.webkitAudioDecodedByteCount === 0;
        if (element.loop) return element.muted || noSound;
        // normal videos are often in memory too, and those have sound
        return noSound || element.muted && (started || element.autoplay) && !element.currentSrc.startsWith("blob:");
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
        const images = near.filter(isPicture);
        const image = images.find(visible) || untouchable(top) || images[0];
        if (image) return { ...describe(image, link), original };
        for (const element of near.slice(0, 4)) {
            const shown = element.getBoundingClientRect();
            if (shown.width * shown.height > innerWidth * innerHeight / 2) continue; // page decoration
            // the picture can be one of several layers, or in an image-set() with a copy in another format
            const m = /url\("((?:blob:)?https?:[^"]+)"\)/.exec(getComputedStyle(element).backgroundImage);
            if (m) return { element, shown, link: link?.href, background: m[1] };
        }
        return link ? { element: link, link: link.href } : null;
    }

    function describe(image, link) {
        const sources = image.parentElement?.localName === "picture" ? image.parentElement.querySelectorAll("source[srcset]") : [];
        return {
            element: image,
            shown: image.getBoundingClientRect(),
            link: link?.href,
            hints: [image, image.parentElement, link].filter(Boolean)
                .flatMap(e => Array.from(e.attributes)).filter(a => Finder.hint(a.name, a.value)).map(a => a.value).slice(0, 4),
            clip: image.localName === "video" ? image.currentSrc : "",
            src: image.localName === "video" ? image.poster : image.currentSrc || image.src,
            srcsets: [image.srcset, ...Array.from(sources, s => s.srcset)],
        };
    }

    // The photos that belong together with this one: those of about the same size in the same post,
    // or else in the closest part of the page that has more than one.
    function findAlbum(found) {
        const image = found.element;
        if (image.localName !== "img") return [found];
        const size = found.shown.width * found.shown.height;
        const similar = other => {
            if (other === image) return true;
            const r = other.getBoundingClientRect(), ratio = r.width * r.height / size;
            return r.width >= 60 && r.height >= 60 && ratio > 1 / 5 && ratio < 5;
        };
        const photosIn = part => {
            const seen = new Set([candidates(found)[0]?.url]), list = [];
            for (const other of Array.from(part.querySelectorAll("img")).filter(similar).slice(0, 100)) {
                const photo = other === image ? found : describe(other, other.closest("a[href]"));
                const best = candidates(photo)[0]?.url;
                if (other !== image && (!best || seen.has(best))) continue; // the same photo twice
                seen.add(best);
                list.push(photo);
            }
            return list;
        };

        let list = [found];
        const post = image.closest("article, [role=article]");
        if (post) {
            list = photosIn(post);
        } else {
            let part = image;
            for (let i = 0; i < 15; i++) {
                part = part.parentElement || part.getRootNode().host;
                if (!part || part === document.body || part === document.documentElement) break;
                // once there are some, only a slightly larger part can still be the same gallery
                if (list.length > 1 && part.getBoundingClientRect().height > innerHeight) break;
                const more = photosIn(part);
                if (more.length > list.length) list = more;
            }
        }
        // in reading order: rows from top to bottom, each from left to right
        return list.sort(({ shown: a }, { shown: b }) => {
            const overlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
            return overlap > Math.min(a.height, b.height) / 2 ? a.left - b.left : a.top - b.top;
        });
    }

    function candidates(found) {
        return Finder.candidates(found, location.href.startsWith("http") ? location.href : document.baseURI);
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
        timer = 0;
        const found = find();
        if (!found) return;
        album = [found];
        at = 0;
        if (await open(found) === false && target && !inside(target)) {
            target = null; // nothing larger, and the pointer has moved on: try what is there now
            start();
        }
    }

    // Shows the next (1) or previous (-1) photo of the album.
    async function step(by) {
        at = (at + by + album.length) % album.length;
        const photo = album[at];
        pin();
        ring?.host.remove();
        note("…");
        photo.original ??= googleOriginal(photo.element);
        // whatever its size on the page, so without "shown"
        if (await open({ ...photo, shown: null }, true) === false) note("could not be opened");
    }

    // Resolves to false if there was nothing to show.
    async function open(found, stepping = false) {
        const list = candidates(found);
        const mine = ++run;
        if (!list.length) return false;

        if (!stepping) {
            target = found.element;
            loading = true;
            window.addEventListener("wheel", onWheel, { capture: true, passive: false });
        }
        const line = stepping ? null : drawRing(found.shown || target.getBoundingClientRect());
        const attempts = [];
        let best = list.length; // position in the list of the picture on screen
        const attempt = async i => {
            const media = await load(list[i], () => mine !== run || i > best, list[i].url === found.clip && found.element);
            if (!media) return;
            if (mine === run && i < best && show(media, list[i], found.shown, best < list.length)) best = i;
            else release(media);
            if (best < list.length && mine === run) ring?.host.remove();
        };
        for (let i = 0; i < list.length && mine === run && i < best; i++) {
            attempts.push(attempt(i));
            await Promise.race([attempts[i], new Promise(resolve => setTimeout(resolve, PATIENCE))]);
        }
        await Promise.all(attempts);
        if (mine !== run) return true;
        loading = wanted = false;
        if (best < list.length) return true;
        if (!current) window.removeEventListener("wheel", onWheel, { capture: true });
        if (line) endRing(line);
        return false;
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
        media.srcObject?.getTracks().forEach(track => track.stop());
        media.srcObject = null;
        media.removeAttribute("src");
        if (media.localName === "video") media.load();
    }

    // playing: the video on the page with this address. Some can be loaded only once, and then
    // the preview shows what that one is playing.
    function load({ url, video }, dropped, playing) {
        return new Promise(resolve => {
            const media = document.createElement(video ? "video" : "img");
            let done = false;
            const finish = ok => {
                if (done) return;
                done = true;
                clearInterval(watch);
                if (!ok) release(media);
                resolve(ok ? media : null);
            };
            const began = Date.now();
            const watch = setInterval(() => {
                if (dropped() || Date.now() - began > LOAD_TIMEOUT) finish(false);
                else if (media.naturalWidth && Finder.isGif(url)) finish(true); // it can play while it loads
            }, 100);
            media.addEventListener(video ? "loadeddata" : "load", () => finish(!dropped()));
            media.addEventListener("error", () => {
                if (!playing || media.srcObject || done) return finish(false);
                try { media.srcObject = playing.captureStream(); } catch { finish(false); } // protected
            });
            if (video) {
                media.muted = media.loop = media.autoplay = true;
            } else {
                media.referrerPolicy = "no-referrer";
            }
            media.src = url;
        });
    }

    // Returns false if this picture would be no larger than what is already on the page.
    // better: it replaces a smaller version of the same picture.
    function show(media, { url, video }, shown, better) {
        const width = video ? media.videoWidth : media.naturalWidth || 800; // some SVGs have no size
        const height = video ? media.videoHeight : media.naturalHeight || 600;
        if (!width || !height || Finder.isPlaceholder(url, width, height)) return false;
        const vector = /\.svg$/i.test(new URL(url).pathname);
        // GIFs are small, and pages usually show them at full size already, so they may open at twice that.
        const animated = Finder.isGif(url) || url === album[at].clip;
        const fit = Math.min((innerWidth - 24) / width, (innerHeight - 24) / height, vector ? Infinity : animated ? 2 : 1);
        // A tall picture in a wide box is narrower than the box. What counts is the real size: a photo that
        // already fills the window can have a much larger original, to see as a whole or to zoom into.
        if (shown && width * Math.max(fit, 1) < Math.min(shown.width, shown.height * width / height) * 1.1) return false;

        if (!preview) {
            preview = layer("inset:0!important;overflow:hidden!important");
            preview.label = document.createElement("div");
            preview.label.style.cssText = "position:fixed;bottom:16px;left:50%;transform:translateX(-50%);padding:4px 12px;" +
                "border-radius:99px;background:#000c;color:#fff;font:14px/1.4 system-ui,sans-serif";
        }
        const { host, box, label } = preview;
        media.style.cssText = "position:absolute;border-radius:6px;background:#fff;box-shadow:0 0 0 1px #0004,0 8px 40px #000a";
        const old = current;
        current = { media, width: width * fit, height: height * fit, most: Math.max(4, 2 / fit) };
        zoom = better ? Math.max(1, old.width * zoom / current.width) : 1; // a better version keeps its size on screen
        place();
        if (old) release(old.media);
        box.replaceChildren(media, label);
        if (!host.isConnected) {
            album = findAlbum(album[0]);
            at = Math.max(0, album.findIndex(photo => photo.element === target));
            document.documentElement.append(host);
            host.showPopover();
            leave(); // the pointer may have moved on while it was loading
        }
        shownUrl = url;
        note(pinned || album.length < 2 ? "" : "← →");
        if (video) media.play().catch(() => {});
        if (wanted) openTab();
        return true;
    }

    // Size and position of the picture. A zoomed one follows the pointer: the pointer at the left
    // edge of the window shows the left edge of the picture.
    function place() {
        if (!current) return;
        const width = current.width * zoom, height = current.height * zoom;
        const start = (size, room, pointer) => (room - size) / 2 +
            Math.max(0, size + 24 - room) * (0.5 - Math.min(Math.max(pointer / room, 0), 1));
        const { style } = current.media;
        style.width = `${width}px`;
        style.height = `${height}px`;
        style.left = `${start(width, innerWidth, x)}px`;
        style.top = `${start(height, innerHeight, y)}px`;
    }

    // Only listening while a picture is loading or open, so that normal scrolling is never slowed down.
    function onWheel(event) {
        if (!event.isTrusted) return;
        event.preventDefault(); // Ctrl + wheel would zoom the whole page
        event.stopImmediatePropagation();
        if (!current) return;
        const lines = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 33 : 1;
        const turn = (event.deltaY || event.deltaX) * lines; // with Shift held it arrives as deltaX
        zoom = Math.min(Math.max(zoom * Math.exp(-turn / 500), 1), current.most);
        pin();
        place();
    }

    async function save(url) {
        let result = "saved";
        if (current.media.localName === "video") {
            result = "only pictures can be saved";
        } else if (url.startsWith("blob:")) {
            // only this page can read it; the browser adds the right ending to the name
            const link = document.createElement("a");
            link.href = url;
            link.download = "picture";
            link.click();
        } else {
            note("saving…");
            try {
                result = await chrome.runtime.sendMessage({ save: url });
            } catch {
                result = "refresh this page to save"; // KeyPeek was updated while it was open
            }
        }
        if (shownUrl === url) note(result);
    }

    // From now on the picture also catches the mouse, so that nothing below it reacts.
    function pin() {
        pinned = true;
        preview.host.style.setProperty("pointer-events", "auto", "important");
    }

    // The line of text below the picture: which photo of an album this is, and what is going on.
    function note(text) {
        const parts = [album.length > 1 && `${at + 1} / ${album.length}`, text].filter(Boolean);
        preview.label.hidden = !parts.length;
        preview.label.textContent = parts.join("  ");
    }

    function hide() {
        run++;
        target = null;
        shownUrl = null;
        ring?.host.remove();
        pinned = loading = wanted = false;
        window.removeEventListener("wheel", onWheel, { capture: true });
        if (current) {
            release(current.media);
            current = null;
            preview.box.replaceChildren();
            preview.host.style.setProperty("pointer-events", "none", "important");
            preview.host.remove();
        }
    }
})();
