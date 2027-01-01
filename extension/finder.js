"use strict";

// Works out where the larger version of a picture is, only from addresses already on the page.
// Nothing here makes a request.
const Finder = (() => {
    const IMAGE = /\.(jpe?g|png|gif|webp|avif|bmp|svg)$/i;
    const VIDEO = /\.(mp4|webm)$/i;

    const GOOGLE = /^(www|images)\.google\.(com|[a-z]{2}|com?\.[a-z]{2})$/;

    // Each entry: host name pattern, function returning larger addresses (best first).
    const SITES = [
        [/^(upload|thumb)\.wikimedia\.org$/, u => {
            const m = /^(\/.+)\/thumb(\/.+\.(?:jpe?g|png|gif|webp|svg))\/[^/]+$/i.exec(u.pathname);
            return m && ["https://upload.wikimedia.org" + m[1] + m[2]];
        }],
        [/^i\d?\.ytimg\.com$/, u => {
            const m = /^\/vi(?:_webp)?\/([\w-]{11})\//.exec(u.pathname);
            return m && youtube(m[1]);
        }],
        [/^((www|m)\.)?youtube\.com$/, u => {
            const id = u.pathname === "/watch" ? u.searchParams.get("v") : /^\/shorts\/([^/]+)/.exec(u.pathname)?.[1];
            return /^[\w-]{11}$/.test(id ?? "") && youtube(id);
        }],
        [/^youtu\.be$/, u => /^\/[\w-]{11}$/.test(u.pathname) && youtube(u.pathname.slice(1))],
        [/^pbs\.twimg\.com$/, u => {
            // the still picture of a GIF, which is kept as a video
            const gif = /^\/tweet_video_thumb\/([\w-]+)/.exec(u.pathname);
            if (gif) return [`https://video.twimg.com/tweet_video/${gif[1]}.mp4`];
            if (u.searchParams.has("name")) {
                const format = u.searchParams.get("format");
                // the original is kept only in the format it was uploaded in, which is never webp
                const sizes = format === "webp" ? [["orig", "jpg"], ["orig", "png"], ["large", format]] : [["orig", format], ["large", format]];
                return sizes.map(([size, type]) => {
                    u.searchParams.set("name", size);
                    if (type) u.searchParams.set("format", type);
                    return u.href;
                });
            }
            return replacePath(u, /^(\/profile_images\/.+)_(?:normal|bigger|mini|x?\d+x\d+)(\.\w+)$/, "$1$2")
                || replacePath(u, /^(\/media\/[^:]+)(?::\w+)?$/, "$1:orig");
        }],
        [/\.fbcdn\.net$/, u => {
            if (!u.searchParams.has("ctp")) return null; // "ctp" asks for a smaller copy
            // the rest of the address is signed, so it must stay exactly as it is
            return [u.href.replace(/([?&])ctp=[^&]*&?/, "$1")];
        }],
        [GOOGLE, u => u.pathname === "/imgres" && u.searchParams.has("imgurl") ? [u.searchParams.get("imgurl")] : null],
        [/^preview\.redd\.it$/, u => {
            const m = /([a-z0-9]+\.(?:jpe?g|png|gif|webp))$/i.exec(u.pathname);
            return m && ["https://i.redd.it/" + m[1]];
        }],
        [/^(media\d*|i)\.giphy\.com$/, u => replacePath(u, /^(\/media\/(?:v1\.[^/]+\/)?\w+)\/[^/]+$/, "$1/giphy.gif")],
        // the last five letters of the id say which size and format it is
        [/^media\d*\.tenor\.com$/, u => replacePath(u, /^((?:\/m)?\/[\w-]{11})AAA[\w-]{2}\/([^/]+)\.\w+$/, "$1AAAAC/$2.gif")],
        [/^i\.imgur\.com$/, u => {
            const m = /^\/(\w{7})(?:[sbtmlh]|_d)?(\.\w+)$/.exec(u.pathname);
            if (!m) return null;
            // webp is always a copy, often without movement, and "?tb" marks those of GIFs;
            // the original comes whatever ending is asked for
            const ending = { ".webp": u.searchParams.has("tb") ? ".gif" : ".jpg", ".gifv": ".gif", ".mp4": ".gif" }[m[2]] || m[2];
            return [u.origin + "/" + m[1] + ending];
        }],
        [/^((www|m)\.)?imgur\.com$/, u => {
            const m = /^\/(\w{7})$/.exec(u.pathname);
            return m && ["https://i.imgur.com/" + m[1] + ".jpg"];
        }],
        [/^(www|old|new)\.reddit\.com$/, u => u.pathname === "/media" && u.searchParams.has("url") ? [u.searchParams.get("url")] : null],
        [/^www\.ikea\.com$/, u => {
            if (!u.pathname.includes("/images/") || !u.searchParams.has("f")) return null;
            u.searchParams.set("f", "xxxl");
            return [u.href];
        }],
        [/^i\.etsystatic\.com$/, u => replacePath(u, /\/il_\d+x(?:\d+|N)\./, "/il_fullxfull.")],
        [/(^|\.)staticflickr\.com$/, u => {
            const m = /^(\/.+\/\d+_[0-9a-f]+)(?:_[sqtmnwzc])?\.jpg$/.exec(u.pathname);
            return m && [u.origin + m[1] + "_b.jpg"];
        }],
        [/(^|\.)(media-amazon|ssl-images-amazon)\.com$/, u => {
            const m = /^(\/images\/[A-Z]\/[^/]+?)\._[^/]*_(\.\w+)$/.exec(u.pathname);
            return m && [u.origin + m[1] + m[2]];
        }],
        [/^www\.bing\.com$/, u => u.searchParams.has("mediaurl") ? [u.searchParams.get("mediaurl")] : bing(u)],
        [/^(th\.bing\.com|tse\d*\.mm\.bing\.net)$/, bing],
        [/^i\.ebayimg\.com$/, u => replacePath(u, /\/s-l\d+\./, "/s-l1600.")],
        [/^i\.pinimg\.com$/, u => {
            const m = /^\/\d+x(?:\d+)?(?:_\w+)?(\/.+)$/.exec(u.pathname);
            return m && [u.origin + "/originals" + m[1], u.origin + "/736x" + m[1]];
        }],
        [/\.googleusercontent\.com$|^yt3\.ggpht\.com$/, u => replacePath(u, /=[swh]\d[\w-]*$/, "=s0")],
        [/^avatars\.githubusercontent\.com$/, u => {
            u.searchParams.set("s", "460");
            return [u.href];
        }],
        [/^static-cdn\.jtvnw\.net$/, u => /^\/previews-ttv\//.test(u.pathname)
            ? replacePath(u, /-\d+x\d+(\.\w+)$/, "-1280x720$1")
            : replacePath(u, /(profile_image)-\d+x\d+(\.\w+)$/, "$1-300x300$2")],
        [/^ichef\.bbci\.co\.uk$/, u => replacePath(u, /^(\/(?:news|ace\/standard|ace\/ws))\/\d+\//, "$1/1024/")],
        [/^i\d\.wp\.com$/, u => u.search ? [u.origin + u.pathname] : null],
    ];

    function bing(u) {
        const id = u.searchParams.get("id");
        if (u.pathname === "/th" && id) return [`${u.origin}/th?id=${encodeURIComponent(id)}`];
        return u.pathname.startsWith("/th/id/") && u.search ? [u.origin + u.pathname] : null;
    }

    function youtube(id) {
        return ["maxresdefault", "hqdefault"].map(name => `https://i.ytimg.com/vi/${id}/${name}.jpg`);
    }

    function replacePath(u, from, to) {
        const path = u.pathname.replace(from, to);
        return path === u.pathname ? null : [u.origin + path];
    }

    function parse(address, base) {
        if (address.length > 8000) return null; // no real picture address is this long
        try {
            const u = new URL(address, base);
            return u.protocol === "https:" || u.protocol === "http:" ? u : null;
        } catch {
            return null;
        }
    }

    function larger(address, base) {
        const u = parse(address, base);
        if (!u) return [];
        for (const [host, find] of SITES) {
            if (host.test(u.hostname)) return find(new URL(u)) || [];
        }
        return [];
    }

    // For sites not listed above: the usual ways in which shops, blogs and picture services ask
    // for a small copy. A wrong guess does not load, and then the next address is tried.
    const SIZE = /^(w|h|width|height|wid|hei|imwidth|imheight|max-?(w|h|width|height)|min-?(w|h|width|height)|size|sz|resize|thumb|thumbnail|sw|sh|scale|dpr|x-oss-process|imageView2.*|imageMogr2.*)$/i;
    const SHAPE = /^(fit|crop|rect|q|qlt|quality|mode|c|zoom|cropx|cropy|gravity)$/i;
    const TYPES = "(\\.(?:jpe?g|png|gif|webp|avif))";
    const SMALL_PATHS = [
        // Cloudflare: /cdn-cgi/image/width=300/photo.jpg
        [/\/cdn-cgi\/image\/[^/]+\/(?!https?:)/, "/"],
        // Cloudinary: /image/upload/w_300,c_fill/v1/photo.jpg
        [/(\/(?:image|images)\/(?:(?:upload|private)\/)?)(?:(?:[a-z]{1,3}_[^/,]+)(?:,[a-z]{1,3}_[^/,]+)*\/)+/, "$1"],
        // Wix: /media/abc~mv2.jpg/v1/fill/w_300,h_200/photo.jpg
        [/(\/[^/]+\.\w+)\/v1\/(?:fill|fit|crop)\/.+$/, "$1"],
        // Picture services: photo.jpg@300w_200h.webp, photo.jpg!300x200.webp
        [new RegExp(TYPES + "[@!][^/]*$", "i"), "$1"],
        // AliExpress and others: photo.jpg_220x220.jpg_.webp
        [new RegExp(TYPES + "_\\d*x?\\d+.*$", "i"), "$1"],
        // Shopify, WordPress and others: photo_300x200_crop_center@2x.jpg, photo-300x200.jpg
        [new RegExp("[-_](?:\\d+x\\d*|x\\d+)(?:_crop_\\w+)?(?:@\\dx)?" + TYPES + "$", "i"), "$1"],
        [new RegExp("[-_.](?:thumb|thumbnail|small|medium|compact|grande|tn|preview)" + TYPES + "$", "i"), "$1"],
    ];

    function guesses(address, base) {
        const u = parse(address, base);
        if (!u || SITES.some(([host]) => host.test(u.hostname))) return [];

        // Resizers that carry the original address: /_next/image?url=...&w=300
        const inner = u.searchParams.get("url") || u.searchParams.get("src");
        if (inner && /^(https?:\/\/|\/)/.test(inner)) {
            const original = parse(inner, u.href);
            if (original) return [original.href, ...guesses(original.href, base)].slice(0, 3);
        }
        const wrapped = /\/(?:cdn-cgi\/image\/[^/]+|image\/fetch\/.*?)\/(https?:\/\/.+)$/.exec(u.href);
        if (wrapped) return [wrapped[1]];

        const list = [];
        const plain = new URL(u);
        const names = [...u.searchParams.keys()];
        const sized = names.some(n => SIZE.test(n));
        if (sized) names.filter(n => SIZE.test(n) || SHAPE.test(n)).forEach(n => plain.searchParams.delete(n));
        // Squarespace: ?format=300w
        if (/^\d+w$/.test(plain.searchParams.get("format") ?? "")) plain.searchParams.set("format", "2500w");
        // Many sites make webp copies of their pictures: photo-300x200.jpg.webp, or photo-300x200.webp
        // next to photo.jpg. There may be a large webp copy, or only the large original.
        const [, path, copy] = /^(.+\.(?:jpe?g|png|gif))(\.(?:webp|avif))$/i.exec(plain.pathname) || [null, plain.pathname, ""];
        const rule = SMALL_PATHS.find(([from]) => from.test(path));
        if (rule) {
            const large = path.replace(...rule);
            const paths = [large];
            if (copy) paths.push(large + copy);
            else if (/\.webp$/i.test(large)) paths.push(...[".jpg", ".png"].map(type => large.replace(/\.webp$/i, type)));
            list.push(...paths.map(p => plain.origin + p + plain.search));
        }
        if (plain.href !== u.href) list.push(plain.href);
        // Some services insist on a width.
        const width = names.find(n => /^(w|width|wid|imwidth|sw)$/i.test(n));
        if (width) {
            plain.searchParams.set(width, "2000");
            list.push(plain.href);
        }
        return list;
    }

    // Google result pages list each picture as "id",["small copy",h,w],["original",h,w].
    function googleOriginal(text, id) {
        const at = text.indexOf(JSON.stringify(id) + ",[");
        if (at < 0) return null;
        const pair = /^\s*,\s*\["(?:[^"\\]|\\.)*",\d+,\d+\]\s*,\s*\[("(?:[^"\\]|\\.)*"),\d+,\d+/.exec(text.slice(at + id.length + 2, at + 8000));
        try { return pair && JSON.parse(pair[1]); } catch { return null; }
    }

    // The widest (or densest) entry of a srcset attribute.
    function widest(srcset) {
        let best = null, size = 0;
        for (const m of (srcset || "").matchAll(/(\S+)(?:\s+([\d.]+)[wx](?=[\s,]|$))?/g)) {
            let address = m[1];
            while (address.startsWith(",")) address = address.slice(1);
            while (address.endsWith(",")) address = address.slice(0, -1);
            const n = Number(m[2] || 1);
            if (address && n > size) [best, size] = [address, n];
        }
        return best;
    }

    // Attributes in which shops and galleries keep the address of the large picture.
    function hint(name, value) {
        return /^data-(src$|.*(zoom|large|full|orig|hi-?res|big|master|pswp-src|lazy-src))/.test(name) && /^(https?:\/\/|\/)\S+$/.test(value) &&
            IMAGE.test(parse(value, "https://x.invalid/")?.pathname ?? "");
    }

    // Links on a public page must not lead into the user's own network.
    function isLocal(name) {
        const host = name.replace(/\.$/, ""); // "localhost." is localhost too
        return !host.includes(".") || /^[\d.]+$/.test(host) || /\.(local|localhost|internal|lan|home|arpa)$/.test(host);
    }

    // found: { original, link, clip, hints, src, srcsets, background }, all optional. Returns [{ url, video }], best first.
    function candidates(found, pageUrl) {
        const list = [];
        const add = (address, video) => {
            const u = address && parse(address, pageUrl);
            video ??= Boolean(u) && VIDEO.test(u.pathname);
            if (!u || list.some(c => c.url === u.href)) return;
            if (isLocal(u.hostname) && u.hostname !== new URL(pageUrl).hostname) return;
            list.push({ url: u.href, video });
        };

        add(found.original);
        const link = found.link && parse(found.link, pageUrl);
        if (found.clip) { // a GIF that the page shows as a video
            if (link && VIDEO.test(link.pathname)) add(link.href, true);
            larger(found.clip, pageUrl).forEach(a => add(a));
            if (/^blob:https?:/.test(found.clip)) list.push({ url: found.clip, video: true });
            else add(found.clip, true);
        }
        if (link) {
            larger(link.href).forEach(a => add(a));
            // Wikipedia-style "/wiki/File:x.jpg" is a page about the picture, not the picture
            if (IMAGE.test(link.pathname) && !/\/[^/]+:[^/]*$/.test(link.pathname)) add(link.href);
            else if (VIDEO.test(link.pathname)) add(link.href, true);
        }
        const sets = (found.srcsets || []).map(widest).filter(Boolean);
        const own = [...(found.hints || []), ...sets, found.src, found.background].filter(Boolean);
        for (const a of own) larger(a, pageUrl).forEach(b => add(b));
        const guessed = own.flatMap(a => guesses(a, pageUrl));
        [...new Set(guessed)].slice(0, 5).forEach(a => add(a));
        for (const a of own) {
            // a picture the page keeps in memory, often drawn smaller than it is
            if (/^blob:https?:/.test(a)) list.push({ url: a, video: false });
            else add(a);
        }
        return list;
    }

    function isGif(url) {
        return /\.gif$/i.test(new URL(url).pathname);
    }

    // Some sites answer with a single dot, and YouTube with a small grey picture, when the size asked for does not exist.
    function isPlaceholder(url, width, height) {
        return width < 3 || height < 3 || width === 120 && height === 90 && url.startsWith("https://i.ytimg.com/");
    }

    return { GOOGLE, googleOriginal, candidates, larger, guesses, hint, widest, isGif, isPlaceholder };
})();
