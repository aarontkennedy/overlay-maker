// The About box: what the app is, using it with iMovie, feedback, privacy, and copyright.
// Keep it in step with LICENSE and docs/LEGAL.md.

/** Copyright holder, as named in LICENSE. */
export const OWNER = 'aarontkennedy';
export const YEAR = 2026;
export const FEEDBACK_EMAIL = 'aarontkennedy@gmail.com';

export const ABOUT_HTML = `
  <p>Titles, lower thirds, callouts and side-by-side clips for your videos, made in the
  browser by ${OWNER}. No ads, no accounts and no tracking.</p>

  <h3>Using it in iMovie</h3>
  <ul>
    <li><b>Overlays:</b> put the exported MP4 or PNG above your clip, then choose
      <b>Green/Blue Screen</b> in the video overlay settings.</li>
    <li><b>Grids:</b> use the MP4 as an ordinary clip, then add your sound or music.</li>
  </ul>

  <h3>Feedback</h3>
  <p>Found a problem, or have an idea? Send an email.</p>
  <p><a class="btn" href="mailto:${FEEDBACK_EMAIL}?subject=Overlay%20Maker%20feedback">Email feedback</a></p>

  <h3>Privacy</h3>
  <p>Your projects, pictures, clips and routes stay in this browser on this computer. Nothing
  is uploaded or collected. If you put a street map under a route, the app asks
  OpenStreetMap for the map pictures of that area. The app's files are delivered by GitHub
  Pages, like any website.</p>

  <h3>Copyright</h3>
  <p>&copy; ${YEAR} ${OWNER}. All rights reserved. You're welcome to use the app, and what
  you make with it is yours. Its code and design may not be copied, changed or shared
  without permission.</p>
  <p>Street maps are &copy; OpenStreetMap contributors, and each one says so in its
  corner. Keep that credit showing in your video.</p>
  <p>The app is all its own code. The fonts it offers are the ones already on your
  computer. It's provided as is, without any warranty.</p>`;
