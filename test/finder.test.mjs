import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const dir = new URL("../extension/", import.meta.url);
const read = name => fs.readFileSync(new URL(name, dir), "utf8");
const Finder = new Function(read("finder.js") + "\nreturn Finder;")();
const first = address => Finder.larger(address)[0];
const urls = (found, page = "https://site.example/a/") => Finder.candidates(found, page).map(c => c.url);

test("larger versions on known sites", () => {
    for (const [small, large] of [
        ["https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Cat.jpg/250px-Cat.jpg", "https://upload.wikimedia.org/wikipedia/commons/a/ab/Cat.jpg"],
        ["https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/Cat.jpg/250px-Cat.jpg", "https://upload.wikimedia.org/wikipedia/commons/a/ab/Cat.jpg"],
        ["https://i.imgur.com/AbCdEfG_d.webp?maxwidth=520", "https://i.imgur.com/AbCdEfG.jpg"],
        ["https://www.bing.com/images/search?view=detailV2&mediaurl=https%3A%2F%2Fx.example%2Fcat.jpg", "https://x.example/cat.jpg"],
        ["https://th.bing.com/th/id/OIP.abc?w=200&h=150&c=7", "https://th.bing.com/th/id/OIP.abc"],
        ["https://i.ytimg.com/vi/abcdefghijk/mqdefault.jpg?x=1", "https://i.ytimg.com/vi/abcdefghijk/maxresdefault.jpg"],
        ["https://www.youtube.com/watch?v=abcdefghijk&t=1", "https://i.ytimg.com/vi/abcdefghijk/maxresdefault.jpg"],
        ["https://pbs.twimg.com/media/Abc?format=jpg&name=small", "https://pbs.twimg.com/media/Abc?format=jpg&name=orig"],
        ["https://preview.redd.it/some-title-v0-abc123.jpg?width=640&s=1", "https://i.redd.it/abc123.jpg"],
        ["https://i.imgur.com/AbCdEfGm.jpg", "https://i.imgur.com/AbCdEfG.jpg"],
        ["https://live.staticflickr.com/65535/123_abc_m.jpg", "https://live.staticflickr.com/65535/123_abc_b.jpg"],
        ["https://m.media-amazon.com/images/I/71abc+D._AC_UL320_.jpg", "https://m.media-amazon.com/images/I/71abc+D.jpg"],
        ["https://i.ebayimg.com/images/g/abc/s-l225.webp", "https://i.ebayimg.com/images/g/abc/s-l1600.webp"],
        ["https://i.pinimg.com/236x/a/b/c.jpg", "https://i.pinimg.com/originals/a/b/c.jpg"],
        ["https://lh3.googleusercontent.com/abc=w200-h200", "https://lh3.googleusercontent.com/abc=s0"],
        ["https://www.reddit.com/media?url=https%3A%2F%2Fi.redd.it%2Fabc.jpg", "https://i.redd.it/abc.jpg"],
        ["https://i.etsystatic.com/1/r/il/a/2/il_340x270.2_x.jpg", "https://i.etsystatic.com/1/r/il/a/2/il_fullxfull.2_x.jpg"],
    ]) assert.equal(first(small), large);
});

test("Facebook, X and Google", () => {
    assert.equal(first("https://scontent.x.fna.fbcdn.net/v/a_n.jpg?stp=c1.0_dst-jpg_tt6&cstp=mx9x9&ctp=s160x160&_nc_cat=1&oh=00_A%2Bb&oe=6B"), "https://scontent.x.fna.fbcdn.net/v/a_n.jpg?stp=c1.0_dst-jpg_tt6&cstp=mx9x9&_nc_cat=1&oh=00_A%2Bb&oe=6B");
    assert.equal(first("https://pbs.twimg.com/profile_images/1/ab_400x400.jpg"), "https://pbs.twimg.com/profile_images/1/ab.jpg");
    assert.equal(first("https://pbs.twimg.com/media/Abc.jpg:small"), "https://pbs.twimg.com/media/Abc.jpg:orig");
    assert.equal(first("https://www.google.co.uk/imgres?imgurl=https%3A%2F%2Fx.example%2Fa.jpg&h=1"), "https://x.example/a.jpg");
    assert.deepEqual(Finder.larger("https://www.google.evil.example/imgres?imgurl=https://x.example/a.jpg"), []);
    const data = String.raw`x=[1,"idA",["https://encrypted-tbn0.gstatic.com/images?q\u003d1",10,20],["https://x.example/a.jpg?w\u003d9",900,800],0],[1,"idB",["https://t.example/b",1,2],["https://x.example/b.jpg",9,8]]`;
    assert.equal(Finder.googleOriginal(data, "idA"), "https://x.example/a.jpg?w=9");
    assert.equal(Finder.googleOriginal(data, "idB"), "https://x.example/b.jpg");
    assert.equal(Finder.googleOriginal(data, "id"), null);
});

test("look-alike hosts are not treated as known sites", () => {
    for (const a of ["https://i.imgur.com.evil.example/AbCdEfGm.jpg", "https://evilyoutube.com/watch?v=abcdefghijk"]) assert.deepEqual(Finder.larger(a), []);
});

test("guesses on unknown sites", () => {
    for (const [small, large] of [
        ["https://blog.example/wp-content/uploads/2026/01/dog-300x200.jpg", "https://blog.example/wp-content/uploads/2026/01/dog.jpg"],
        ["https://shop.example/cdn/shop/files/shoe_300x300_crop_center@2x.jpg?v=12", "https://shop.example/cdn/shop/files/shoe.jpg?v=12"],
        ["https://cdn.shopify.com/s/files/1/shoe_300x.jpg?v=12", "https://cdn.shopify.com/s/files/1/shoe.jpg?v=12"],
        ["https://shop.example/cdn/shop/files/shoe.jpg?v=12&width=300&crop=center", "https://shop.example/cdn/shop/files/shoe.jpg?v=12"],
        ["https://site.example/_next/image?url=%2Fimg%2Fa.png&w=640&q=75", "https://site.example/img/a.png"],
        ["https://site.example/cdn-cgi/image/width=300,quality=75/img/a.png", "https://site.example/img/a.png"],
        ["https://site.example/cdn-cgi/image/width=300/https://pics.example/a.png", "https://pics.example/a.png"],
        ["https://res.cloudinary.com/demo/image/upload/w_300,c_fill/f_auto/v1/cat.jpg", "https://res.cloudinary.com/demo/image/upload/v1/cat.jpg"],
        ["https://res.cloudinary.com/brand/images/c_lfill,w_720/f_auto,q_auto/v17/Blog/a.png", "https://res.cloudinary.com/brand/images/v17/Blog/a.png"],
        ["https://static.wixstatic.com/media/a~mv2.jpg/v1/fill/w_300,h_200,al_c/a~mv2.jpg", "https://static.wixstatic.com/media/a~mv2.jpg"],
        ["https://ae01.alicdn.com/kf/S1.jpg_220x220q75.jpg_.webp", "https://ae01.alicdn.com/kf/S1.jpg"],
        ["https://images.squarespace-cdn.com/content/a.jpg?format=300w", "https://images.squarespace-cdn.com/content/a.jpg?format=2500w"],
    ]) assert.equal(Finder.guesses(small)[0], large, small);
    for (const a of ["https://x.example/photo.jpg", "https://x.example/photo.jpg?v=3", "https://x.example/w_12/photo.jpg"]) assert.deepEqual(Finder.guesses(a), [], a);
});

test("guesses are made for pictures on the page, never for links, and stay out of the local network", () => {
    assert.deepEqual(urls({ link: "https://x.example/page?w=1&url=https://y.example/a" }), []);
    assert.deepEqual(urls({ src: "https://x.example/_next/image?url=http%3A%2F%2F192.168.1.1%2Fa.png&w=9" }).filter(u => u.startsWith("http://192")), []);
    assert.ok(urls({ src: "https://x.example/a_300x.jpg?w=1", srcsets: ["https://x.example/b.jpg?w=1 1x"], hints: ["/c.jpg?w=3", "/d.jpg?w=3"] }).length <= 9);
});

test("pictures a page keeps in memory", () => {
    const src = "blob:https://chat.example/0b9e-1";
    assert.deepEqual(urls({ src }, "https://chat.example/"), [src]);
    assert.deepEqual(urls({ link: src }, "https://chat.example/"), []);
    for (const bad of ["blob:null/1", "data:text/html,x", "javascript:x"]) assert.deepEqual(urls({ src: bad }), [], bad);
});

test("saved files always get the name of a picture", () => {
    const chrome = { runtime: { onMessage: { addListener() {} } } };
    const fileName = new Function("chrome", read("background.js") + ";return fileName")(chrome);
    for (const [url, name] of [
        ["https://x.example/a/photo.JPG?w=1", "photo.jpg"], ["https://x.example/media/AbC?format=png&name=orig", "AbC.png"],
        ["https://x.example/setup.exe", "setup-exe.jpg"], ["https://x.example/a.exe?format=exe", "a-exe.jpg"], ["https://x.example/a.png.exe", "a-png-exe.jpg"],
        ["https://x.example/..%2F..%2Fevil.lnk", "evil-lnk.jpg"], ["https://x.example/..%5Cb.png", "b.png"], ["https://x.example/%E0%A4%A", "E0-A4-A.jpg"],
        ["https://x.example/", "picture.jpg"], ["https://x.example/.png", "picture.png"], ["https://x.example/fot%C3%AB%0Ab.webp", "fotë-b.webp"], ["https://x.example/clip.mp4", "clip-mp4.jpg"],
    ]) assert.equal(fileName(url), name, url);
    assert.ok(fileName("https://x.example/" + "a".repeat(5000)).length < 90);
});

test("addresses kept in page attributes", () => {
    for (const [n, v, ok] of [["data-zoom-image", "/a/big.jpg?v=1", true], ["data-large_image", "https://x.example/a.png", true], ["data-lazy-src", "/a.jpg", true], ["data-src", "/a.jpg", true], ["data-srcfoo", "/a.jpg", false], ["data-full", "1", false], ["data-zoom", "/logout", false], ["title", "/a.jpg", false], ["data-original", "javascript:a.jpg", false]]) assert.equal(Finder.hint(n, v), ok, n + v);
});

test("srcset", () => {
    assert.equal(Finder.widest("a.jpg 100w, b.jpg 900w, c.jpg 300w"), "b.jpg");
    assert.equal(Finder.widest("a.jpg, b.jpg 2x"), "b.jpg");
    assert.equal(Finder.widest("https://x.example/w_1,h_2/a.jpg 1x, https://x.example/w_2,h_4/a.jpg 2x"), "https://x.example/w_2,h_4/a.jpg");
    assert.equal(Finder.widest("a.jpg 1x,b.jpg 2x"), "b.jpg");
    assert.equal(Finder.widest(""), null);
    assert.equal(Finder.widest(" , ,"), null);
});

test("addresses made to be slow do not freeze the page", () => {
    const start = performance.now();
    for (const text of ["a".repeat(2e5) + " b", ",".repeat(2e5) + " b", "a" + ",".repeat(2e5) + "b", "a" + " ".repeat(2e5) + "b"]) Finder.widest(text);
    urls({ link: "https://upload.wikimedia.org/a" + "/thumb/a.jpg".repeat(2e4) + "//", src: "https://x.example/a" + "?url=/a".repeat(3e4) });
    urls({ src: "https://x.example/a" + "?url=/a".repeat(1100) });
    assert.ok(performance.now() - start < 1000);
});

test("only pictures and videos behind links, only http(s)", () => {
    assert.deepEqual(urls({ link: "https://x.example/p.png" }), ["https://x.example/p.png"]);
    assert.deepEqual(Finder.candidates({ link: "https://x.example/p.mp4" }, "https://site.example/"), [{ url: "https://x.example/p.mp4", video: true }]);
    for (const link of ["https://x.example/logout", "https://x.example/logout?p.png", "javascript:a.png", "data:image/png,a.png", "file:///c:/a.png", "https://en.wikipedia.org/wiki/File:Cat.jpg"])
        assert.deepEqual(urls({ link }), [], link);
});

test("links on a public page cannot reach the local network", () => {
    for (const link of ["http://192.168.1.1/a.png", "http://localhost/a.png", "http://router/a.png", "http://nas.local/a.png", "http://localhost./a.png", "http://router./a.png", "http://[::1]/a.png", "http://2130706433/a.png", "https://www.bing.com/images/search?mediaurl=http://192.168.1.1/a.png"])
        assert.deepEqual(urls({ link }), [], link);
    assert.deepEqual(urls({ link: "/a.png" }, "http://localhost/"), ["http://localhost/a.png"]);
});

test("store rules: two permissions, no code from strings, no requests of its own", () => {
    const manifest = JSON.parse(read("manifest.json"));
    assert.equal(manifest.manifest_version, 3);
    assert.deepEqual(manifest.permissions, ["storage", "downloads"]);
    for (const key of ["host_permissions", "optional_permissions", "optional_host_permissions", "content_security_policy", "externally_connectable", "web_accessible_resources", "update_url"])
        assert.equal(manifest[key], undefined, key);
    assert.deepEqual(manifest.background, { service_worker: "background.js" });
    assert.ok(manifest.description.length <= 132 && manifest.name.length <= 75);
    for (const name of fs.readdirSync(dir).filter(n => /\.(js|html|css)$/.test(n))) {
        assert.doesNotMatch(read(name), /\beval\b|new Function|\bFunction\(|innerHTML|document\.write|\bimport\(|\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource|document\.cookie|(src|href)="https?:/, name);
    }
});

test("webp copies", () => {
    const x = "https://x.example/";
    for (const [small, large] of [
        ["a-300x200.jpg.webp", ["a.jpg", "a.jpg.webp"]], ["a-300x200.webp", ["a.webp", "a.jpg", "a.png"]], ["a-300x200.png.avif", ["a.png", "a.png.avif"]],
        ["a.jpg@300w_200h_1c.webp", ["a.jpg"]], ["a.jpg!300x200.webp", ["a.jpg"]], ["a.jpg?x-oss-process=image/resize,w_300/format,webp", ["a.jpg"]],
        ["a.jpg?imageView2/2/w/300/format/webp", ["a.jpg"]], ["a.jpg_220x220.jpg_.webp", ["a.jpg"]], ["a.webp", []], ["a.jpg.webp", []], ["a@b/c.jpg", []],
    ]) assert.deepEqual(Finder.guesses(x + small, x), large.map(a => x + a), small);
    const photo = "https://pbs.twimg.com/media/Ab1?format=";
    assert.deepEqual(Finder.larger(photo + "webp&name=small", x), ["jpg&name=orig", "png&name=orig", "webp&name=large"].map(a => photo + a));
    assert.deepEqual(Finder.larger(photo + "jpg&name=small", x), ["jpg&name=orig", "jpg&name=large"].map(a => photo + a));
});

test("GIFs", () => {
    const first = (found, page = "https://site.example/") => Finder.candidates(found, page)[0];
    for (const [small, large] of [
        ["https://media3.giphy.com/media/v1.Y2lk_x-9/AbC123/200w.webp?cid=1", "https://media3.giphy.com/media/v1.Y2lk_x-9/AbC123/giphy.gif"],
        ["https://media.giphy.com/media/AbC123/giphy.webp", "https://media.giphy.com/media/AbC123/giphy.gif"],
        ["https://media.tenor.com/t4OMYU8KycwAAAAM/cat-meme.gif", "https://media.tenor.com/t4OMYU8KycwAAAAC/cat-meme.gif"],
        ["https://media1.tenor.com/m/t4OMYU8KycwAAAA1/cat.webp", "https://media1.tenor.com/m/t4OMYU8KycwAAAAC/cat.gif"],
        ["https://i.imgur.com/AbCdEfG.webp?tb", "https://i.imgur.com/AbCdEfG.gif"],
        ["https://i.imgur.com/AbCdEfG.gifv", "https://i.imgur.com/AbCdEfG.gif"],
    ]) assert.deepEqual(first({ src: small }), { url: large, video: false });
    assert.deepEqual(first({ src: "https://pbs.twimg.com/tweet_video_thumb/Ab_C-1.jpg" }), { url: "https://video.twimg.com/tweet_video/Ab_C-1.mp4", video: true });

    // shown by the page as a video: the GIF itself if there is one, else the video, else its still picture
    assert.deepEqual(first({ clip: "https://preview.redd.it/abc1.gif?format=mp4&s=1" }), { url: "https://i.redd.it/abc1.gif", video: false });
    assert.deepEqual(Finder.candidates({ clip: "/a.mp4", src: "/a.png" }, "https://site.example/"),
        [{ url: "https://site.example/a.mp4", video: true }, { url: "https://site.example/a.png", video: false }]);
    assert.deepEqual(first({ clip: "blob:https://site.example/1" }), { url: "blob:https://site.example/1", video: true });
    assert.equal(Finder.candidates({ clip: "http://192.168.1.1/a.mp4" }, "https://site.example/").length, 0);

    assert.ok(Finder.isGif("https://x.example/a.GIF?b=1") && !Finder.isGif("https://x.example/a.png?b=.gif"));
    assert.ok(Finder.isPlaceholder("https://x.example/a.gif", 1, 1));
});
