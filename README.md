# Overlay Maker

Make title overlays on a green screen, as a still image or an animated video, for iMovie and
other video editors. It runs in the browser (Chrome or Safari on a computer), keeps your
projects in the browser, and sends nothing anywhere.

## Using it

1. Choose the frame's shape (16:9, 9:16, 1:1, 4:5 or 4:3), its size (1080p or 4K) and the
   key colour (green, blue or your own).
2. Start from a template (titles, lower thirds, callouts, route maps and end cards for canoe trip
   videos), or add your own text, boxes, circles, lines, arrows and images. Drag them to move them, drag the
   handles to resize them, and drag the round handle to turn them. Hold Shift to snap the turn
   to 15°, and Alt to stop the middle snapping to the frame's centre lines. A template's
   layers move together, and its bars and boxes resize to fit as you change their words;
   Ungroup lets them move on their own. Picking a template or grid
   when the video already has layers asks whether to add it on top, replace the layers
   (undo brings them back) or start a new project with it.
3. On the timeline, drag a layer's bar to move it in time, or its ends to trim it. Give it an
   effect in and out: fade, slide, pop, grow, wipe or typewriter.
4. Export a PNG (on the key colour, or see-through) or an MP4 video on the key colour.

### Several clips at once

**Grid** lays out video cells: side by side, stacked, one big and two small, four quadrants,
three by three, or picture in picture, with a gap and a background colour. **Labels** adds words grouped with the
cells: a name on each clip, a caption under each, or a title across the top. Drop clips on the frame (or use
**Video**) to fill the empty cells in order, or drop one on a cell to put it there. For each
cell, **Starts in clip** (with a frame back or on) lines the clips up, and **Zoom** and **Pan**
choose the part that fills the cell. A cell can hold a still photo instead: choose one with
**Video** or the cell's **Choose…**, or drop it on the cell. Text and templates go on top as usual. The export is a
silent MP4: add sound or music in iMovie.

Exports are frame-exact: each clip's frames are decoded in order (WebCodecs), or sought one
by one where a browser can't decode a clip that way. Clips are kept in the browser's private
file storage, so they're there next time; if a browser can't keep one, its cell offers
**Find video…**.

### Route maps

**Route** draws a paddle route as it goes: the line grows to a moving dot, the rest of the
route shows faintly ahead, waypoints are named as they're reached, and the distance counts up
in kilometres or miles. Load a GPX file (Garmin Connect: the activity's settings, then
**Export to GPX**), drop one on the frame, or paste coordinates, latitude first:
`[[44.928, -93.303], [44.930, -93.300]]`. A GPX track with times can be paced by the clock,
with stops left out, rather than by distance. The route fits its box, north up: resize the box
for an inset, and give it a background colour or leave it on the key colour. Tracks stay on
the computer.

The **Maps** templates (a route inset in the lower right, and a day map under a title) start
with a sample route: load a GPX file or paste coordinates in its place.

**Map: Street map** puts OpenStreetMap's map under the route, credited in the corner. It's
fetched once for the area around the route and kept with the project, so exports work
offline; after resizing the box or changing the route, **Refresh map** fetches it again.

### In iMovie

Put the exported overlay above your clip in the timeline. In the video overlay settings,
choose **Green/Blue Screen**, and iMovie removes the key colour.

Keying removes colours close to the key too: the app marks any colour that's near it. Soft
shadows and glows don't key cleanly, which is why shadows here are hard-edged.

### Shortcuts

| Key                   | Does                      |
| --------------------- | ------------------------- |
| Space                 | Play or pause             |
| Delete                | Delete the selected layer |
| Cmd+D                 | Duplicate it              |
| Arrows (Shift for 10) | Nudge it                  |
| Cmd+Z, Shift+Cmd+Z    | Undo, redo                |
| Escape                | Select nothing            |
| Double-click text     | Edit its words            |

Images can also be dropped on the frame or pasted.

## Developing

```sh
npm install
npm run dev      # http://localhost:5173
npm run check    # what CI runs: types, licenses, unit tests, Playwright
npm run format   # Prettier
```

Pushing to `main` runs the tests and publishes the site to GitHub Pages.

- `src/model.ts`: projects and layers. `src/anim.ts`: transitions. `src/render.ts`: drawing.
- `src/exporter.ts` and `src/mp4.ts`: export. Video is drawn frame by frame and encoded with
  the browser's H.264 encoder (WebCodecs), then written into an MP4 by our own small writer,
  so no frame is ever dropped and there are no dependencies.
- `src/grid.ts`: layouts, and cropping a clip to fill a cell. `src/demux.ts`: reading an MP4
  or MOV's index (H.264 and HEVC, edit lists, turned phone clips). `src/ui/decoder.ts` and
  `src/ui/videos.ts`: decoding clips for export, playing them in the preview, and keeping them.
- `src/store.ts`: saving (IndexedDB). `src/ui/`: the editor.

See [docs/TESTING.md](docs/TESTING.md) and [docs/LEGAL.md](docs/LEGAL.md).
