import { expect, test, type Page } from '@playwright/test';

declare global {
  interface Window {
    editor: {
      project: {
        layers: {
          kind: string;
          x: number;
          y: number;
          text: string;
          start: number;
          end: number;
          rotation: number;
          name: string;
          asset: string;
          media: object | null;
        }[];
        aspect: string;
      };
      time: number;
      playing: boolean;
      setTime(t: number): void;
    };
  }
}

const layers = (page: Page) =>
  page.evaluate(() => window.editor.project.layers);

/** The middle of a layer on screen. */
async function centreOf(page: Page, i: number) {
  const box = (await page.locator('.frame').boundingBox())!;
  const { x, y, w } = await page.evaluate((i) => {
    const l = window.editor.project.layers[i];
    const fw = window.editor.project.aspect === '16:9' ? 1920 : 1080;
    return { x: l.x, y: l.y, w: fw };
  }, i);
  const k = box.width / w;
  return { x: box.x + x * k, y: box.y + y * k };
}

test.beforeEach(async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('canvas.view')).toBeVisible();
  await page.waitForFunction(() => !!window.editor);
});

test('starts with a title on a green 16:9 frame', async ({ page }) => {
  await expect(page).toHaveTitle('Untitled - Overlay Maker');
  await expect(page.getByLabel('Frame shape')).toHaveValue('16:9');
  await expect(page.getByLabel('Key colour', { exact: true })).toHaveValue(
    '#00ff00',
  );
  expect(await layers(page)).toHaveLength(1);
  await expect(page.locator('.tl-name')).toHaveText(['Text']);
  // The frame is drawn green.
  await expect
    .poll(() =>
      page.evaluate(() =>
        Array.from(
          document
            .querySelector('canvas')!
            .getContext('2d')!
            .getImageData(2, 2, 1, 1).data,
        ),
      ),
    )
    .toEqual([0, 255, 0, 255]);
});

test('edit the title’s words, move it, and undo', async ({ page }) => {
  const c = await centreOf(page, 0);
  await page.mouse.dblclick(c.x, c.y);
  await expect(page.getByLabel('Words')).toBeFocused();
  await page.keyboard.type('Episode 12');
  expect((await layers(page))[0].text).toBe('Episode 12');

  await page.locator('.timeline').click({ position: { x: 5, y: 5 } }); // finish typing
  const before = (await layers(page))[0];
  await page.mouse.move(c.x, c.y);
  await page.mouse.down();
  await page.mouse.move(c.x + 40, c.y - 120, { steps: 5 });
  await page.mouse.up();
  const after = (await layers(page))[0];
  expect(after.y).toBeLessThan(before.y - 100);

  await page.getByRole('button', { name: 'Undo' }).click();
  expect((await layers(page))[0].y).toBeCloseTo(before.y);
  await page.getByRole('button', { name: 'Redo' }).click();
  expect((await layers(page))[0].y).toBeCloseTo(after.y);
});

test('add shapes, then turn, restack and delete them', async ({ page }) => {
  for (const name of ['Box', 'Circle', 'Line', 'Arrow'])
    await page.locator('.tools').getByRole('button', { name }).click();
  expect((await layers(page)).map((l) => l.kind)).toEqual([
    'text',
    'rect',
    'ellipse',
    'line',
    'arrow',
  ]);
  await expect(page.locator('.tl-name')).toHaveText([
    'Arrow',
    'Line',
    'Circle',
    'Box',
    'Text',
  ]);

  await page.getByLabel('Turn').fill('45');
  expect((await layers(page))[4].rotation).toBe(45);

  await page.getByRole('button', { name: 'Send backward' }).click();
  expect((await layers(page)).map((l) => l.kind)).toEqual([
    'text',
    'rect',
    'ellipse',
    'arrow',
    'line',
  ]);

  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  expect(await layers(page)).toHaveLength(4);
  await expect(page.locator('.panel')).toHaveText('Nothing selected');
});

test('timing: drag a layer’s end on the timeline', async ({ page }) => {
  const clip = page.locator('.clip').first();
  await expect(clip.locator('.clip-len')).toHaveText('5.0 s');
  const box = (await clip.boundingBox())!;
  await page.mouse.move(box.x + box.width - 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height / 2, {
    steps: 5,
  });
  await page.mouse.up();
  const l = (await layers(page))[0];
  expect(l.end).toBeGreaterThan(2.5);
  expect(l.end).toBeLessThan(3.5);
  await expect(page.getByLabel('Ends')).toHaveValue(String(l.end));
  // The bar's length, after its name, follows the trim.
  await expect(clip.locator('.clip-len')).toHaveText(
    `${(l.end - l.start).toFixed(1)} s`,
  );
});

test('timing: a clip can’t be stretched past the end of its file', async ({
  page,
}) => {
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page
      .locator('.tools')
      .getByRole('button', { name: 'Video', exact: true })
      .click(),
  ]);
  await chooser.setFiles('e2e/fixtures/frames.mp4'); // 3 s, in a 5 s video
  const video = () =>
    page.evaluate(() =>
      window.editor.project.layers.find((l) => l.kind === 'video')!,
    );
  await expect.poll(async () => (await video()).end).toBeCloseTo(3);
  const clip = page.locator('.clip.k-video');

  // Drag its end to the far right: it stops where the file does.
  const box = (await clip.boundingBox())!;
  const ruler = (await page.locator('.tl-ruler').boundingBox())!;
  await page.mouse.move(box.x + box.width - 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(ruler.x + ruler.width - 2, box.y + box.height / 2, {
    steps: 5,
  });
  await page.mouse.up();
  expect((await video()).end).toBeCloseTo(3);

  // Nor can it be typed longer.
  await page.getByLabel('Ends').fill('4.5');
  await page.getByLabel('Ends').press('Enter');
  expect((await video()).end).toBeCloseTo(3);

  // Shortened, it can grow back to the file's end, but no further.
  await page.getByLabel('Ends').fill('2');
  await page.getByLabel('Ends').press('Enter');
  expect((await video()).end).toBe(2);
  await page.getByLabel('Ends').fill('5');
  await page.getByLabel('Ends').press('Enter');
  expect((await video()).end).toBeCloseTo(3);
});

test('Pause stops playing, even with a slow click on its icon', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Play' }).click();
  const pause = page.getByRole('button', { name: 'Pause' });
  await expect(pause).toBeVisible();
  // Press on the icon, let several frames play, then let go: one slow click.
  const b = (await pause.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(150);
  await page.mouse.up();
  // Checked at once: waiting would also pass when the video simply plays to its end.
  expect(await page.evaluate(() => window.editor.playing)).toBe(false);
  const t = await page.evaluate(() => window.editor.time);
  expect(t).toBeLessThan(2);
  await page.waitForTimeout(150);
  expect(await page.evaluate(() => window.editor.time)).toBe(t);
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
});

test('the frame changes shape', async ({ page }) => {
  await page.getByLabel('Frame shape').selectOption('9:16');
  await expect
    .poll(async () => {
      const b = (await page.locator('.frame').boundingBox())!;
      return Math.round((b.width / b.height) * 100) / 100;
    })
    .toBe(0.56);
});

test('work is still there after reloading', async ({ page }) => {
  await page.locator('.tools').getByRole('button', { name: 'Box' }).click();
  await page.getByLabel('Project name').fill('Canoe intro');
  await page.waitForTimeout(700); // saves settle
  await page.reload();
  await page.waitForFunction(() => !!window.editor);
  await expect(page.getByLabel('Project name')).toHaveValue('Canoe intro');
  expect((await layers(page)).map((l) => l.kind)).toEqual(['text', 'rect']);
});

test('projects: start a new one and switch back', async ({ page }) => {
  await page.getByLabel('Project name').fill('First');
  await page.getByRole('button', { name: 'Projects' }).click();
  await page.getByRole('button', { name: 'New project' }).click();
  await expect(page.getByLabel('Project name')).toHaveValue('Untitled');
  await page.getByRole('button', { name: 'Projects' }).click();
  await expect(page.locator('.projects li')).toHaveCount(2);
  await page.locator('.project-open', { hasText: 'First' }).click();
  await expect(page.getByLabel('Project name')).toHaveValue('First');
});

test('projects: deleting the only one leaves a blank one', async ({ page }) => {
  await page.getByLabel('Project name').fill('Only');
  await page.locator('.tools').getByRole('button', { name: 'Box' }).click();
  await page.getByRole('button', { name: 'Projects' }).click();
  // Answered from a handler, not after the click: the question can open before the click has
  // finished, and the click can't finish while it's open. It's answered after the save that
  // the Box was waiting for would have run, which once wrote the project back once deleted.
  let asked = '';
  page.once('dialog', (d) => {
    asked = d.message();
    setTimeout(() => void d.accept(), 600);
  });
  await page.getByRole('button', { name: 'Delete Only' }).click();
  await expect
    .poll(() => asked)
    .toContain('A blank project will take its place.');
  await expect(page.locator('.projects li')).toHaveCount(1);
  await expect(page.locator('.projects li')).not.toContainText('Only');
  await expect(page.getByLabel('Project name')).toHaveValue('Untitled');
  expect((await layers(page)).map((l) => l.kind)).toEqual(['text']);

  // And it stays deleted.
  await page.waitForTimeout(500);
  await page.reload();
  await page.getByRole('button', { name: 'Projects' }).click();
  await expect(page.locator('.projects li')).toHaveCount(1);
  await expect(page.locator('.projects li')).not.toContainText('Only');
});

test('images can be added', async ({ page }) => {
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.locator('.tools').getByRole('button', { name: 'Image' }).click(),
  ]);
  await chooser.setFiles('e2e/fixtures/logo.svg');
  await expect(page.locator('.tl-name').first()).toHaveText('logo');
  const l = (await layers(page))[1] as unknown as { w: number; h: number };
  expect(l.w / l.h).toBeCloseTo(2, 1);
});

test('export a still image', async ({ page }) => {
  await page.getByRole('button', { name: 'Export' }).click();
  await expect(page.getByRole('dialog')).toContainText('PNG, 1920 × 1080');
  const [png] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('[data-action=png]').click(),
  ]);
  expect(png.suggestedFilename()).toBe('Untitled.png');
  const [clear] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('[data-action=png-clear]').click(),
  ]);
  expect(clear.suggestedFilename()).toBe('Untitled-clear.png');
});

test('export a video', async ({ page }) => {
  const canEncode = await page.evaluate(async () => {
    if (typeof VideoEncoder === 'undefined') return false;
    const r = await VideoEncoder.isConfigSupported({
      codec: 'avc1.42e028',
      width: 1920,
      height: 1080,
      avc: { format: 'avc' },
    }).catch(() => ({ supported: false }));
    return !!r.supported;
  });
  await page.getByLabel('Length in seconds').fill('1');
  await page.getByLabel('Length in seconds').press('Enter');
  await page.getByRole('button', { name: 'Export' }).click();
  if (!canEncode) {
    // Test browsers without an H.264 encoder (on Linux) say so instead.
    await page.locator('[data-action=video]').click();
    await expect(page.locator('.status')).toContainText('can’t make MP4');
    return;
  }
  const [mp4] = await Promise.all([
    page.waitForEvent('download', { timeout: 60_000 }),
    page.locator('[data-action=video]').click(),
  ]);
  expect(mp4.suggestedFilename()).toBe('Untitled.mp4');
  await expect(page.locator('.status')).toHaveText('Saved to Downloads.');
});

test('templates: add one, move it as a group, then ungroup', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Templates' }).click();
  await expect(page.locator('.tpl')).toHaveCount(16);
  await page.locator('[data-template=place-left]').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // It replaces the untouched starting title.
  await expect(page.locator('.tl-name')).toHaveText([
    'Region',
    'Place',
    'Stripe',
    'Bar',
  ]);
  await expect(page.getByLabel('Words')).toHaveValue('Lake of Two Rivers');

  const before = await layers(page);
  const c = await centreOf(page, 2);
  await page.mouse.move(c.x, c.y);
  await page.mouse.down();
  await page.mouse.move(c.x + 60, c.y - 80, { steps: 5 });
  await page.mouse.up();
  const after = await layers(page);
  const dx = after[0].x - before[0].x;
  const dy = after[0].y - before[0].y;
  expect(dx).toBeGreaterThan(50);
  for (let i = 1; i < 4; i++) {
    expect(after[i].x - before[i].x).toBeCloseTo(dx, 0);
    expect(after[i].y - before[i].y).toBeCloseTo(dy, 0);
  }

  await page.getByRole('button', { name: 'Ungroup' }).click();
  await page.mouse.move(c.x + 60, c.y - 80);
  await page.mouse.down();
  await page.mouse.move(c.x + 160, c.y - 80, { steps: 5 });
  await page.mouse.up();
  const apart = await layers(page);
  expect(apart[2].x - after[2].x).toBeGreaterThan(50);
  expect(apart[0].x).toBe(after[0].x);
});

test('templates: a box follows its words, until ungrouped', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Templates' }).click();
  await page.locator('[data-template=place-left]').click();
  const bar = () =>
    page.evaluate(() => {
      const b = window.editor.project.layers.find(
        (l) => (l as unknown as { name: string }).name === 'Bar',
      ) as unknown as { x: number; w: number };
      return { left: b.x - b.w / 2, w: b.w };
    });
  const before = await bar();
  await page.getByLabel('Words').fill('Lake of Two Rivers and Beyond');
  await expect.poll(async () => (await bar()).w).toBeGreaterThan(before.w);
  expect((await bar()).left).toBeCloseTo(before.left);
  await page.getByLabel('Words').fill('Big Lake');
  await expect.poll(async () => (await bar()).w).toBeLessThan(before.w);

  await page.getByRole('button', { name: 'Ungroup' }).click();
  const apart = await bar();
  await page.getByLabel('Words').fill('A much, much longer place name now');
  await page.waitForTimeout(100);
  expect(await bar()).toEqual(apart);
});

test('a template over work asks: add on top, replace, or new project', async ({
  page,
}) => {
  const pick = async (how: string) => {
    await page.getByRole('button', { name: 'Templates' }).click();
    await page.locator('[data-template=portage]').click();
    const ask = page.getByRole('dialog', { name: 'This video has layers' });
    await expect(ask).toBeVisible();
    await ask.getByRole('button', { name: how }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  };
  const kinds = async () => (await layers(page)).map((l) => l.kind);

  await page.locator('.tools').getByRole('button', { name: 'Box' }).click();
  await pick('Add on top');
  await expect.poll(kinds).toEqual(['text', 'rect', 'rect', 'text', 'text']);

  await pick('Replace');
  await expect.poll(kinds).toEqual(['rect', 'text', 'text']);
  // Undo brings the work back.
  await page.getByRole('button', { name: 'Undo' }).click();
  expect(await kinds()).toEqual(['text', 'rect', 'rect', 'text', 'text']);

  const first = await page.evaluate(
    () => (window.editor.project as unknown as { id: string }).id,
  );
  await pick('New project');
  await expect
    .poll(() =>
      page.evaluate(
        () => (window.editor.project as unknown as { id: string }).id,
      ),
    )
    .not.toBe(first);
  await expect.poll(kinds).toEqual(['rect', 'text', 'text']);
  await page.getByRole('button', { name: 'Projects' }).click();
  await expect(page.locator('.projects li')).toHaveCount(2);
});

/**
 * Whether this test browser can show the test clip's frames. Linux test browsers either
 * can't play H.264 or play it as blank frames.
 */
async function canPlay(page: Page) {
  const input = await page.evaluateHandle(() => {
    const i = document.createElement('input');
    i.type = 'file';
    return i;
  });
  await input.setInputFiles('e2e/fixtures/frames.mp4');
  return input.evaluate(async (i) => {
    const video = document.createElement('video');
    if (video.canPlayType('video/mp4; codecs="avc1.42E01E"') === '')
      return false;
    video.muted = true;
    video.src = URL.createObjectURL(i.files![0]);
    const shown = await new Promise<boolean>((done) => {
      video.onerror = () => done(false);
      video.onloadeddata = () => (video.currentTime = 1.001);
      video.onseeked = () => done(true);
      setTimeout(() => done(false), 5000);
    });
    if (!shown) return false;
    // Frame 30 shows some of its squares white.
    const c = document.createElement('canvas');
    c.width = 640;
    c.height = 100;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(video, 0, 0);
    const px = ctx.getImageData(0, 0, 640, 100).data;
    for (let k = 0; k < px.length; k += 4) if (px[k] > 200) return true;
    return false;
  });
}

test('grid: a quadrant layout makes four empty cells in a group', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Grid' }).click();
  await page.getByLabel('Background').selectOption('#000000');
  await page.locator('[data-layout=quad]').click();
  const cells = await page.evaluate(() =>
    window.editor.project.layers.map((l) => ({
      kind: l.kind,
      group: (l as unknown as { group: string }).group,
    })),
  );
  expect(cells).toHaveLength(4);
  expect(cells.every((c) => c.kind === 'video')).toBe(true);
  expect(new Set(cells.map((c) => c.group)).size).toBe(1);
  await expect(page.getByLabel('Key colour', { exact: true })).toHaveValue(
    'custom',
  );
  await expect(page.locator('.panel')).toContainText('No video');
});

test('grid: a cell takes a still photo as well as a clip', async ({ page }) => {
  await page.getByRole('button', { name: 'Grid' }).click();
  await page.locator('[data-layout=quad]').click();
  await expect(page.locator('.panel')).toContainText('No video or photo');
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.locator('.panel').getByRole('button', { name: 'Choose…' }).click(),
  ]);
  await chooser.setFiles('e2e/fixtures/tile.png');
  await expect(page.locator('.panel')).toContainText('Still photo');
  // A photo has no moment in a clip to pick.
  await expect(page.getByLabel('Starts in clip')).toHaveCount(0);
  await expect(page.getByLabel('Zoom')).toBeVisible();
  const cells = await page.evaluate(() =>
    window.editor.project.layers.map((l) => ({
      kind: l.kind,
      name: l.name,
      still: !l.media && !!l.asset,
    })),
  );
  expect(cells.filter((c) => c.still)).toEqual([
    { kind: 'video', name: 'tile', still: true },
  ]);
  // Clips chosen from the toolbar fill the cells still empty, not the photo's.
  const [more] = await Promise.all([
    page.waitForEvent('filechooser'),
    page
      .locator('.tools')
      .getByRole('button', { name: 'Video', exact: true })
      .click(),
  ]);
  await more.setFiles(['e2e/fixtures/tile.png', 'e2e/fixtures/tile.png']);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window.editor.project.layers.filter((l) => !l.media && !!l.asset)
            .length,
      ),
    )
    .toBe(3);
  expect(await page.evaluate(() => window.editor.project.layers.length)).toBe(
    4,
  );
});

test('grid: three by three makes nine cells, named in order', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Grid' }).click();
  await page.getByLabel('Labels').selectOption('on');
  await page.locator('[data-layout=nine]').click();
  const layers = await page.evaluate(() =>
    window.editor.project.layers.map((l) => l.text || l.kind),
  );
  expect(layers.filter((k) => k === 'video')).toHaveLength(9);
  expect(layers.filter((k) => k !== 'video')).toEqual(
    Array.from({ length: 9 }, (_, i) => `Clip ${i + 1}`),
  );
});

test('grid: labels come as words grouped with the clips', async ({ page }) => {
  await page.getByRole('button', { name: 'Grid' }).click();
  await page.getByLabel('Background').selectOption('#ffffff');
  await page.getByLabel('Labels').selectOption('under');
  await page.locator('[data-layout=quad]').click();
  const layers = await page.evaluate(() =>
    window.editor.project.layers.map((l) => ({
      kind: l.kind,
      text: l.text,
      group: (l as unknown as { group: string }).group,
    })),
  );
  expect(layers.map((l) => l.kind)).toEqual([
    'video',
    'video',
    'video',
    'video',
    'text',
    'text',
    'text',
    'text',
  ]);
  expect(layers.slice(4).map((l) => l.text)).toEqual([
    'Clip 1',
    'Clip 2',
    'Clip 3',
    'Clip 4',
  ]);
  expect(new Set(layers.map((l) => l.group)).size).toBe(1);

  await page.getByRole('button', { name: 'Grid' }).click();
  await page.getByLabel('Labels').selectOption('title');
  await page.locator('[data-layout=side]').click();
  await page.getByRole('button', { name: 'Replace' }).click();
  const kinds = await page.evaluate(() =>
    window.editor.project.layers.map((l) => l.text || l.kind),
  );
  expect(kinds).toEqual(['video', 'video', 'Title']);
});

test('grid: four clips, each from its own point, export frame for frame', async ({
  page,
}) => {
  test.skip(!(await canPlay(page)), 'This test browser can’t show H.264.');
  await page.getByRole('button', { name: 'Grid' }).click();
  await page.locator('[data-layout=quad]').click();
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page
      .locator('.tools')
      .getByRole('button', { name: 'Video', exact: true })
      .click(),
  ]);
  const clip = 'e2e/fixtures/frames.mp4';
  await chooser.setFiles([clip, clip, clip, clip]);
  await page.waitForFunction(
    () =>
      window.editor.project.layers.filter(
        (l) => (l as unknown as { media: unknown }).media,
      ).length === 4,
  );
  // The 3-second clips fit in the 5-second video, so it stays that long.
  await expect(page.getByLabel('Length in seconds')).toHaveValue('5');
  await expect(page.locator('.panel')).toContainText(
    'frames.mp4 · 640×360 · 3.0 s',
  );

  // Start each cell 0, 10, 20 and 40 frames in, and keep the video to a second.
  await page.evaluate(() => {
    const vs = window.editor.project.layers as unknown as {
      clipIn: number;
      end: number;
    }[];
    [0, 10, 20, 40].forEach((f, i) => (vs[i].clipIn = f / 30));
    for (const v of vs) v.end = 1;
    (
      window.editor as unknown as { project: { duration: number } }
    ).project.duration = 1;
  });
  await page.getByLabel('Starts in clip').first().focus();
  await page.getByRole('button', { name: 'On a frame' }).click();
  await page.getByRole('button', { name: 'Back a frame' }).click();

  const canEncode = await page.evaluate(async () => {
    if (typeof VideoEncoder === 'undefined') return false;
    const r = await VideoEncoder.isConfigSupported({
      codec: 'avc1.42e028',
      width: 1920,
      height: 1080,
      avc: { format: 'avc' },
    }).catch(() => ({ supported: false }));
    return !!r.supported;
  });
  test.skip(!canEncode, 'This test browser has no H.264 encoder.');
  await page.getByRole('button', { name: 'Export' }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 60_000 }),
    page.locator('[data-action=video]').click(),
  ]);
  const path = await download.path();
  expect(path).toBeTruthy();

  // Check the frames in each quadrant: each test clip frame shows its number in binary as
  // seven black or white squares.
  const bytes = await download.createReadStream().then(
    (s) =>
      new Promise<number[]>((resolve) => {
        const out: number[] = [];
        s.on('data', (c: Uint8Array) => {
          for (const b of c) out.push(b);
        });
        s.on('end', () => resolve(out));
      }),
  );
  const seen = await page.evaluate(async (data) => {
    const v = document.createElement('video');
    v.muted = true;
    v.src = URL.createObjectURL(
      new Blob([Uint8Array.from(data)], { type: 'video/mp4' }),
    );
    await new Promise((r) => (v.onloadeddata = r));
    const c = document.createElement('canvas');
    c.width = 1920;
    c.height = 1080;
    const x = c.getContext('2d', { willReadFrequently: true })!;
    const k = 942 / 640;
    const which = (left: number, top: number) => {
      let n = 0;
      for (let bit = 0; bit < 7; bit++) {
        const [r, g, b] = x.getImageData(
          Math.round(left + (50 + bit * 80) * k),
          Math.round(top + 47.3 * k),
          1,
          1,
        ).data;
        if (r + g + b > 384) n |= 1 << bit;
      }
      return n;
    };
    const rows: number[][] = [];
    for (const f of [0, 1, 15, 29]) {
      v.currentTime = (f + 0.5) / 30;
      await new Promise((r) => (v.onseeked = r));
      x.drawImage(v, 0, 0, 1920, 1080);
      rows.push([
        which(12, 12),
        which(966, 12),
        which(12, 546),
        which(966, 546),
      ]);
    }
    return rows;
  }, bytes);
  expect(seen).toEqual([0, 1, 15, 29].map((f) => [f, f + 10, f + 20, f + 40]));
});

test('grid: clips are still there after reloading', async ({ page }) => {
  test.skip(!(await canPlay(page)), 'This test browser can’t show H.264.');
  // Test browsers run private sessions, and WebKit's have no private file storage.
  const storage = await page.evaluate(() =>
    navigator.storage.getDirectory().then(
      () => true,
      () => false,
    ),
  );
  test.skip(!storage, 'This test browser has no private file storage.');
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page
      .locator('.tools')
      .getByRole('button', { name: 'Video', exact: true })
      .click(),
  ]);
  await chooser.setFiles('e2e/fixtures/frames.mp4');
  await expect(page.locator('.panel')).toContainText('frames.mp4');
  await page.waitForTimeout(700);
  await page.reload();
  await page.waitForFunction(() => !!window.editor);
  await page.locator('.name-btn', { hasText: 'frames' }).click();
  await expect(page.locator('.panel')).toContainText('frames.mp4 · 640×360');
  await expect(page.locator('.panel')).not.toContainText('Missing');
});

test('a short window keeps everything above the timeline', async ({ page }) => {
  await page.setViewportSize({ width: 1290, height: 740 });
  await page.getByRole('button', { name: 'Grid' }).click();
  await page.getByLabel('Labels').selectOption('under');
  await page.locator('[data-layout=quad]').click();
  const top = await page
    .locator('.timeline')
    .evaluate((e) => e.getBoundingClientRect().top);
  for (const s of ['.tools', '.stage', '.panel']) {
    const bottom = await page
      .locator(s)
      .evaluate((e) => e.getBoundingClientRect().bottom);
    expect(bottom).toBeLessThanOrEqual(top + 0.5);
  }
  await expect(
    page.locator('.tools').getByRole('button', { name: 'Video', exact: true }),
  ).toBeInViewport();
});

test('share and about', async ({ page }) => {
  // Without a share sheet, Share offers a link to copy and an email.
  await page.evaluate(() =>
    Reflect.deleteProperty(Navigator.prototype, 'share'),
  );
  await page.getByRole('button', { name: 'Share' }).click();
  const share = page.getByRole('dialog', { name: 'Share' });
  await expect(
    share.getByRole('link', { name: 'Send an email' }),
  ).toHaveAttribute('href', /^mailto:\?subject=/);
  await share.getByRole('button', { name: 'Close' }).click();

  await page.getByRole('button', { name: 'About' }).click();
  const about = page.getByRole('dialog', { name: 'About Overlay Maker' });
  await expect(about.getByRole('heading', { name: 'Privacy' })).toBeVisible();
  await expect(
    about.getByRole('link', { name: 'Email feedback' }),
  ).toBeVisible();
});

test('route: paste coordinates, then load a GPX track', async ({ page }) => {
  await page.locator('.tools').getByRole('button', { name: 'Route' }).click();
  // A route fills the frame, so it takes the sample title's place.
  expect((await layers(page)).map((l) => l.kind)).toEqual(['route']);
  await expect(page.locator('.panel')).toContainText('No route');

  await page.getByRole('button', { name: 'Paste coordinates…' }).click();
  const paste = page.getByRole('dialog', { name: 'Paste a route' });
  await paste.getByLabel('Coordinates').fill('[[44.92, -93.30], [44.93]]');
  await paste.getByRole('button', { name: 'Use' }).click();
  await expect(paste.getByRole('status')).toContainText('pair up');
  await paste
    .getByLabel('Coordinates')
    .fill('[\n[44.928,-93.303],\n[44.930,-93.300],\n[44.935,-93.296]\n]');
  await paste.getByRole('button', { name: 'Use' }).click();
  await expect(paste).toHaveCount(0);
  await expect(page.locator('.panel')).toContainText('3 points · 1.0 km');

  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'Load GPX…' }).click(),
  ]);
  await chooser.setFiles('e2e/fixtures/paddle.gpx');
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue(
    'Test Lake Paddling',
  );
  await expect(page.locator('.panel')).toContainText('5 points · 3.1 km');
  await page.getByLabel('Pacing').selectOption('time');
  await page.getByRole('combobox', { name: /^Distance/ }).selectOption('mi');
  await expect(page.getByLabel('Waypoint names')).toBeChecked();
  await expect(page.locator('.panel')).toContainText('1.9 mi');
});

test('route: a street map under the route, credited', async ({ page }) => {
  // Stand-in tiles, so the test doesn't use OpenStreetMap's servers.
  let tiles = 0;
  await page.route('https://tile.openstreetmap.org/**', (r) => {
    tiles++;
    return r.fulfill({ path: 'e2e/fixtures/tile.png' });
  });
  await page.locator('.tools').getByRole('button', { name: 'Route' }).click();
  await page.getByRole('button', { name: 'Paste coordinates…' }).click();
  await page.getByLabel('Coordinates').fill('[[47.90,-91.90],[47.95,-91.85]]');
  await page.getByRole('button', { name: 'Use' }).click();
  await page.getByRole('combobox', { name: /^Map/ }).selectOption('streets');
  await page.waitForFunction(() => {
    const l = window.editor.project.layers[0] as unknown as {
      mapOf: string;
      asset: string;
    };
    return l.mapOf === 'streets' && !!l.asset;
  });
  expect(tiles).toBeGreaterThan(0);
  expect(tiles).toBeLessThanOrEqual(48);
  await expect(page.getByRole('button', { name: 'Refresh map' })).toBeEnabled();

  // When the tiles can't be had, it says so.
  await page.unroute('https://tile.openstreetmap.org/**');
  await page.route('https://tile.openstreetmap.org/**', (r) => r.abort());
  await page.getByRole('button', { name: 'Refresh map' }).click();
  await expect(page.locator('.panel')).toContainText('Couldn’t load the map');
});
