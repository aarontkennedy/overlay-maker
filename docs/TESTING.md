# Testing

- `npm test`: Vitest (jsdom) with coverage; lines, branches, functions and statements must
  stay at 95% or more. Covers the model, transitions, geometry, drawing (against a recording
  stand-in for the canvas), the MP4 writer (by reading its boxes back), export (against a
  stand-in video encoder), saving and undo. The editor's pages (`src/ui/`) are covered by
  Playwright instead.
- `npm run test:e2e`: Playwright in desktop Chrome and desktop Safari (WebKit), against the
  production build: editing, moving, undo, the timeline, frame shapes, saving across a
  reload, projects, images and both exports. Where the test browser has no H.264 encoder
  (Linux in CI), the video test checks the app says so instead.
- `npm run licenses`: every dependency's license is on the allowed list.
