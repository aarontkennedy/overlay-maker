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
        }[];
        aspect: string;
      };
      time: number;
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
  await expect(page.locator('.tpl')).toHaveCount(14);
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

test('templates are added beside work already there', async ({ page }) => {
  await page.locator('.tools').getByRole('button', { name: 'Box' }).click();
  await page.getByRole('button', { name: 'Templates' }).click();
  await page.locator('[data-template=portage]').click();
  expect((await layers(page)).map((l) => l.kind)).toEqual([
    'text',
    'rect',
    'rect',
    'text',
    'text',
  ]);
});
