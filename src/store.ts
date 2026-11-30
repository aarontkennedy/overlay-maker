// Projects and their images, kept in the browser (IndexedDB) so they're there next time.
import { upgrade, type Project } from './model';

const DB = 'overlay-maker';
const LAST = 'overlay-maker:last';

let opening: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('projects', { keyPath: 'id' });
      req.result.createObjectStore('assets');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return opening;
}

/** Closes the database, so tests can start afresh. */
export async function close(): Promise<void> {
  if (opening) (await opening).close();
  opening = null;
}

async function run<T>(
  store: 'projects' | 'assets',
  mode: IDBTransactionMode,
  fn: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const tx = (await db()).transaction(store, mode);
  const req = fn(tx.objectStore(store));
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = tx.onabort = () =>
      reject(tx.error ?? new Error('The browser couldn’t save.'));
  });
}

export async function saveProject(p: Project): Promise<void> {
  await run('projects', 'readwrite', (s) => s.put(structuredClone(p)));
  localStorage.setItem(LAST, p.id);
}

export async function loadProject(id: string): Promise<Project | undefined> {
  const p = await run<Project | undefined>('projects', 'readonly', (s) =>
    s.get(id),
  );
  return p && upgrade(p);
}

/** Every project, the most recently changed first. */
export async function listProjects(): Promise<Project[]> {
  const all = await run<Project[]>('projects', 'readonly', (s) => s.getAll());
  return all.map(upgrade).sort((a, b) => b.updated - a.updated);
}

/** Deletes a project, and any image no other project uses. */
export async function deleteProject(id: string): Promise<void> {
  await run('projects', 'readwrite', (s) => s.delete(id));
  if (localStorage.getItem(LAST) === id) localStorage.removeItem(LAST);
  const used = new Set(
    (await listProjects()).flatMap((p) => p.layers.map((l) => l.asset)),
  );
  const keys = await run<IDBValidKey[]>('assets', 'readonly', (s) =>
    s.getAllKeys(),
  );
  for (const k of keys)
    if (!used.has(String(k)))
      await run('assets', 'readwrite', (s) => s.delete(k));
}

export const lastProjectId = () => localStorage.getItem(LAST);

/** Images are kept as their bytes and type: not every browser can store a Blob itself. */
type Stored = { type: string; data: ArrayBuffer };

export async function saveAsset(id: string, blob: Blob): Promise<void> {
  const stored: Stored = { type: blob.type, data: await blob.arrayBuffer() };
  await run('assets', 'readwrite', (s) => s.put(stored, id));
}

export async function loadAsset(id: string): Promise<Blob | undefined> {
  const stored = await run<Stored | undefined>('assets', 'readonly', (s) =>
    s.get(id),
  );
  return stored && new Blob([stored.data], { type: stored.type });
}
