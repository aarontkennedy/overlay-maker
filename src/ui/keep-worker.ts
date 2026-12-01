// Copies a clip into the browser's private file storage, for browsers (Safari) that only let
// pages write there from a worker. Gets { id, file }; answers { ok }.

interface SyncHandle {
  write(buffer: Uint8Array, options: { at: number }): number;
  truncate(size: number): void;
  flush(): void;
  close(): void;
}

self.onmessage = async (e: MessageEvent<{ id: string; file: Blob }>) => {
  const { id, file } = e.data;
  try {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle('media', { create: true });
    const handle = await dir.getFileHandle(id, { create: true });
    const sync = (await (
      handle as unknown as { createSyncAccessHandle(): Promise<SyncHandle> }
    ).createSyncAccessHandle()) as SyncHandle;
    sync.truncate(0);
    const reader = file.stream().getReader();
    let at = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      at += sync.write(value, { at });
    }
    sync.flush();
    sync.close();
    self.postMessage({ ok: at === file.size });
  } catch {
    self.postMessage({ ok: false });
  }
};
