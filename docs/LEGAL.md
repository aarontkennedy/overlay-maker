# Legal

Conservative guidelines, not legal advice.

- **Code**: only our own, plus dependencies with permissive licenses (`npm run licenses`
  checks them; `scripts/check-licenses.mjs` lists the allowed ones). Every dependency is a
  build or test tool: the app ships no third-party code.
- **Fonts**: the app offers fonts already on the computer and bundles none. Videos made
  with them are the user's own.
- **Names and art**: no product names or logos in the app. iMovie is named only in the
  README, to say how to use the exports.
- **Maps**: street maps are OpenStreetMap's standard tiles, used under its tile usage policy:
  a handful of tiles per map, fetched once and kept with the project (never prefetched in
  bulk), with "© OpenStreetMap contributors" drawn on every map.
- **Privacy**: projects, images, clips and routes stay in the browser (IndexedDB and private
  file storage). Nothing is uploaded; a street map asks OpenStreetMap for the tiles of its
  area.
