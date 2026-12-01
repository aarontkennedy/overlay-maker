# Testing

- `npm test`: Vitest (jsdom) with coverage; lines, branches, functions and statements must
  stay at 95% or more. Covers the model, transitions, geometry, drawing (against a recording
  stand-in for the canvas), the MP4 writer (by reading its boxes back), export (against a
  stand-in video encoder), saving and undo. The editor's pages (`src/ui/`) are covered by
  Playwright instead.
- `npm run test:e2e`: Playwright in desktop Chrome and desktop Safari (WebKit), against the
  production build: editing, moving, undo, the timeline, frame shapes, saving across a
  reload, projects, images, templates, grids of clips and both exports. Where the test browser has no H.264 encoder
  (Linux in CI), the video test checks the app says so instead.
- `e2e/fixtures/frames.mp4` is a 3-second test clip whose every frame shows its number in
  binary as black and white squares; the grid test exports four cells starting at different
  frames and reads the squares back to check every quadrant is the exact frame. Remake it
  with `e2e/fixtures/make-clip.mjs`. Tests that need H.264 skip in test browsers without it
  (Linux in CI) or show it as blank frames (Linux WebKit), and the reload test skips where the test browser has no private file
  storage (WebKit's private sessions).
- `npm run licenses`: every dependency's license is on the allowed list.
