# KeyPeek

A small browser extension for Edge and Chrome. Hold **Ctrl** over a picture to see it larger. Let go and it closes.

It does nothing until you hold the key, so it stays out of your way while you work.

## How to use it

| Do this | What happens |
|---|---|
| Hold Ctrl over a picture or GIF, or a link to one | The larger picture opens on top of the page |
| Keep holding Ctrl | It stays open, even if you move the mouse or scroll |
| Let go of Ctrl | It closes |
| Right-click while it is open | The picture opens full size in a new tab |
| Press ← or → while it is open | The previous or next photo of the same post or gallery opens |
| Turn the mouse wheel while it is open | It zooms in or out. Move the mouse to look around |
| Press S while it is open | The picture is saved to your Downloads folder. Videos are not saved |
| Press another key or click | It closes, so shortcuts such as Ctrl+C keep working |

Once the line appears around the small picture, you can move the mouse away. The larger one still opens, and stays until
you let go of the key. To see another picture, let go and hold the key again.

While the larger picture is loading, a line runs around the small one. If the line turns orange and
fades away, nothing larger was found.

Click the KeyPeek button in the toolbar to:

- choose the key: Ctrl, Alt or Shift
- choose how long to hold it: no wait, 0.2, 0.5 or 1 second
- switch it off for the site you are on

## Install

1. Download this repository (**Code > Download ZIP**) and unzip it, or clone it.
2. Open `edge://extensions` or `chrome://extensions`.
3. Turn on **Developer mode**.
4. Click **Load unpacked** and choose the `extension` folder.
5. Refresh the tabs that were already open.

To update, get the new files, click **Reload** on KeyPeek, and refresh your tabs. Needs version 121 or newer.

## Where it works

**Sites with their own rule.** Many popular social, photo, video, search and shopping sites.

**All other sites.** KeyPeek tries the usual ways in which websites ask for a small picture, such as
`?width=300` or `photo-300x200.jpg`, and asks for the large one instead. This covers many online shops and blogs.

**GIFs.** They open up to twice their real size and play while they load. GIFs that a page shows as short silent
videos work too, but S cannot save those.

**Pictures a page keeps in memory** (`blob:` addresses). KeyPeek shows them at their full loaded size.

On real pages, pictures shown at 280 to 640 px opened at 1400 to 5574 px.

## Known limits

- Some websites have no larger version, or lock their picture addresses. Then nothing larger opens.
- Some of the site rules have not been confirmed on the live sites.
- A `blob:` picture opens at the size the page loaded, which can be smaller than the original.
- An album has only the photos the page has already loaded. On pages without separate posts, → may go to the next picture nearby.
- In a private window, S works only for `blob:` pictures. For others, right-click and save from the new tab.
- Links to MP4 and WebM videos open, but this was tested only with a test file, not on real sites.
- Websites change, so a rule can stop working.

## Privacy

- No tracking, ads, account or server. Nothing is sent to the developer.
- The larger picture is loaded from the website that hosts it, like any picture on a page. That website sees a normal picture request.
- Settings are saved only in your browser.
- No logs and no history. KeyPeek keeps no list of what you opened or saved. The browser itself keeps its normal download list.
- A saved file always gets the name of a picture, whatever name the website asks for.
- No code is downloaded from the internet.

The full text is in [PRIVACY.md](PRIVACY.md).

**Permissions.** `storage` saves your settings. `downloads` saves a picture when you press S. KeyPeek also runs on all websites, because pictures can be anywhere, but it acts only while you hold the key.

## How it works

1. You hold the key, and KeyPeek finds the picture under the pointer.
2. It works out a list of addresses for larger versions, best first.
3. It loads the first one. If that is slow, it also loads a smaller one to show in the meantime.
4. It shows a picture only if it is larger than the one already on the page. GIFs may be enlarged to twice their real size.

| File | What it does |
|---|---|
| `extension/manifest.json` | Name, version and permissions |
| `extension/content.js` | Watches the key, finds the picture and shows it |
| `extension/finder.js` | Works out the address of the larger picture |
| `extension/background.js` | Opens the picture in a new tab, or saves it |
| `extension/settings.js` | Default settings |
| `extension/popup.*` | The toolbar window |
| `test/finder.test.mjs` | Automatic tests |
| `STORE.md` | Texts for the Chrome Web Store form |

## For developers

Plain JavaScript, with no libraries and no build step.

```sh
# run the tests (needs Node.js)
node --test test/finder.test.mjs

# make the file for the Chrome Web Store (Windows)
mkdir build
tar -a -cf build/keypeek.zip -C extension manifest.json background.js settings.js finder.js content.js popup.html popup.css popup.js icons
```

To add a site, add a line to `SITES` in `extension/finder.js` and a test for it.

To stay within the Chrome Web Store rules, do not add code loaded from the internet, `eval`, tracking,
ads, unrelated features, or permissions that are not used.

## Versions

- **1.6.2** Right-click always goes to KeyPeek while a picture is loading or open, never to the page's own menu.
- **1.6.1** Opens more GIFs that are really videos, such as those started by the page.
- **1.6.0** The picture stays open until you let go of the key, also if you move or scroll while it loads. Better GIF support.
- **1.5.3** Opens photos that are already as large as the window on the page.
- **1.5.2** Finds the larger version of more WebP pictures, and of pictures drawn as a page background.
- **1.5.1** S saves pictures only, not videos. Clearer privacy text.
- **1.5.0** S saves the open picture.
- **1.4.0** Arrow keys for albums, mouse wheel to zoom.
- **1.3.1** Security check: videos stop downloading when you let go, the home network block is stricter, and very long addresses can no longer slow a page down.
- **1.3.0** Adds support for `blob:` pictures. A line runs around the picture while it loads.
- **1.2.0** Finds larger pictures on unknown sites. Shows a quick version first. Adds more site rules.
- **1.1.0** Right-click opens the picture in a new tab. Adds more site rules.
- **1.0.0** First version.
