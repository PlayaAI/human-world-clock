# The Human World Clock

A world clock built around people. A globe or flat map floats in space with live day and night, your friends are pinned in their cities, and the list leads with who is good to call right now and who is up next.

![The Human World Clock](docs/screenshot.jpg)

## Run it

There is nothing to install or build. Serve the folder with any static server:

```sh
python3 -m http.server 8000
```

Then open <http://localhost:8000>. Opening `index.html` straight from disk won't work, because the page loads its map data with `fetch`.

## What it does

- **Eight Earths**: satellite, old chart, simple, classroom, relief, woodblock, knitted and 8-bit. You can get a new one every day.
- **Globe or flat**, with the real line between day and night.
- **Good to call now, up next, and later**, worked out from the hours you set for each friend. It doesn't know whether they are actually online.
- **Call buttons** for WhatsApp, phone, FaceTime or any video link.
- **A 24-hour slider** and a "Best moment" button that finds when the most people are free.

The people you see at first are made up. They disappear when you add your first friend.

## In 3D, on Apple Vision Pro

Open the page in Safari on the headset and choose **Enter 3D** at the top. The globe floats in front of you among the stars, with raised mountains and your friends' labels standing off the surface.

![The clock in 3D](docs/3d.jpg)

- **Look at the globe and pinch, then move your hand** to turn it. Pinch with both hands to make it bigger or smaller.
- **Look and tap your fingers together** to pick a friend, an Earth or a button. Drag the friends list to scroll it, and the bar below the globe to look ahead.
- Turn the Digital Crown or choose **Leave 3D** to come back.

It needs visionOS 2 or later and a page served over `https`. The button only appears where the browser offers immersive WebXR, so other headsets may work too, but it has only been tested in an emulator.

## Your data

Friends, photos and settings stay in your browser's local storage. There is no account, server or tracking, so clearing your browser data removes them. "Save friends to a file" gives you a copy, and "Load friends" brings it into another browser. That file is private, so don't commit it. A call button hands the number to the app you chose, and "Find on LinkedIn" searches for that friend's name on LinkedIn. Both only happen when you click.

## Show your own list to visitors

To put your friends on a site of your own, click "Save friends to a file", put the file next to `index.html` as `friends.json`, and add this to the `<head>`:

```html
<meta name="friends" content="friends.json">
```

Visitors who haven't added friends of their own will see yours. The file is public to anyone who can open the page, so leave out phone numbers and ask the people in it first.

## Add an Earth

Each Earth is one entry in `EARTHS` in `earths.js`: page colours, a function that paints a 2:1 world map on a canvas, and a few numbers for how night looks. Add yours, put a 120 by 120 picture at `img/thumb-<id>.png`, and it shows up in the picker.

| File | What it does |
| --- | --- |
| `earths.js` | The eight styles |
| `globe.js` | WebGL globe, and how it unrolls into a map |
| `app.js` | Friends, time zones, calling and the slider |
| `space.js` | The 3D version for headsets |

## License

MIT, © 2026 Playa AI. The imagery, map data, city list and fonts have their own terms, listed in [THIRD_PARTY.md](THIRD_PARTY.md).
