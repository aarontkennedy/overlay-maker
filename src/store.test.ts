import { afterEach, describe, expect, it } from 'vitest';
import { newLayer, newProject } from './model';
import {
  close,
  deleteProject,
  lastProjectId,
  listProjects,
  loadAsset,
  loadProject,
  saveAsset,
  saveProject,
} from './store';

afterEach(async () => {
  await close();
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase('overlay-maker');
    req.onsuccess = () => resolve();
  });
});

describe('the store', () => {
  it('saves and loads projects, remembering the last one', async () => {
    const p = newProject('One');
    await saveProject(p);
    expect(lastProjectId()).toBe(p.id);
    expect(await loadProject(p.id)).toEqual(p);
    expect(await loadProject('missing')).toBeUndefined();
  });

  it('lists projects, the most recently changed first', async () => {
    await saveProject({ ...newProject('Old'), updated: 1 });
    await saveProject({ ...newProject('New'), updated: 2 });
    expect((await listProjects()).map((p) => p.name)).toEqual(['New', 'Old']);
  });

  it('keeps images, and deletes them with the last project that uses them', async () => {
    const a = newProject('A');
    const b = newProject('B');
    const img = { ...newLayer('image', a), asset: 'pic' };
    a.layers.push(img);
    b.layers.push({ ...img });
    await saveProject(a);
    await saveProject(b);
    await saveAsset('pic', new Blob(['x'], { type: 'image/png' }));
    await saveAsset('orphan', new Blob(['y']));
    const pic = await loadAsset('pic');
    expect(pic?.type).toBe('image/png');
    expect(await pic?.text()).toBe('x');

    await deleteProject(a.id);
    expect(await loadAsset('pic')).toBeDefined();
    expect(await loadAsset('orphan')).toBeUndefined();
    expect(lastProjectId()).toBe(b.id);

    await deleteProject(b.id);
    expect(await loadAsset('pic')).toBeUndefined();
    expect(lastProjectId()).toBeNull();
    expect(await listProjects()).toEqual([]);
  });
});
