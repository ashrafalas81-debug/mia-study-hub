// ==================== CORE: UNIFIED INDEXEDDB STORAGE (ALL 5 TOOLS + FILES + OCR) ====================
const DB = "mia-translate-me-v15";
const VERSION = 1;

let dbp = null;
let useMemDb = false;
const memStores = {
  jobs: new Map(),
  files: new Map(),
  slides: new Map(),
  images: new Map(),
  cache: new Map()
};

let appContextGetter = () => ({ picked: null, current: null });
export function setPdfContextGetter(fn) {
  appContextGetter = typeof fn === "function" ? fn : () => ({ picked: null, current: null });
}

function getDb() {
  if (useMemDb) return Promise.resolve(null);
  dbp ||= new Promise(resolve => {
    try {
      const r = indexedDB.open(DB, VERSION);
      r.onupgradeneeded = () => {
        const d = r.result;
        for (const s of ["jobs", "files", "slides", "images", "cache"]) {
          if (!d.objectStoreNames.contains(s)) d.createObjectStore(s);
        }
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => { useMemDb = true; resolve(null); };
    } catch { useMemDb = true; resolve(null); }
  });
  return dbp;
}

async function tx(storeName, mode, fn, memFn) {
  const d = await getDb();
  if (!d) return memFn(memStores[storeName]);
  return new Promise((resolve, reject) => {
    const t = d.transaction(storeName, mode);
    const s = t.objectStore(storeName);
    let out;
    Promise.resolve(fn(s)).then(v => { out = v; });
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error("IndexedDB aborted"));
  });
}

const req = r => new Promise((res, rej) => {
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});

export const store = {
  async saveJob(job, lite = true) {
    const { pages, ...rest } = job;
    rest.updatedAt = Date.now();
    const rec = lite ? rest : { ...rest, pages };
    return tx("jobs", "readwrite", s => req(s.put(rec, job.id)), m => m.set(job.id, rec));
  },
  getJob: id => tx("jobs", "readonly", s => req(s.get(id)), m => m.get(id)),
  async listJobs() {
    const all = await tx("jobs", "readonly", s => req(s.getAll()), m => [...m.values()]);
    return all.sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
  },
  async putFile(id, fileOrBytes) {
    // Store Blob/File directly when possible (disk-backed in browsers, 0 JS heap clone!) with QuotaExceeded fallback
    try {
      return await tx("files", "readwrite", s => req(s.put(fileOrBytes, id)), m => m.set(id, fileOrBytes));
    } catch {
      memStores.files.set(id, fileOrBytes);
      return null;
    }
  },
  async getFile(id) {
    if (memStores.files.has(id)) return memStores.files.get(id);
    try { return await tx("files", "readonly", s => req(s.get(id)), m => m.get(id)); }
    catch { return memStores.files.get(id) || null; }
  },
  async putPages(id, pages) {
    try { return await tx("files", "readwrite", s => req(s.put(pages, "pages:" + id)), m => m.set("pages:" + id, pages)); }
    catch { memStores.files.set("pages:" + id, pages); return null; }
  },
  async getPages(id) {
    try { return (await tx("files", "readonly", s => req(s.get("pages:" + id)), m => m.get("pages:" + id))) || memStores.files.get("pages:" + id); }
    catch { return memStores.files.get("pages:" + id) || null; }
  },
  putSlide: (id, slide) => {
    const k = id + ":" + String(slide.n).padStart(4, "0");
    return tx("slides", "readwrite", s => req(s.put(slide, k)), m => m.set(k, slide)).catch(() => memStores.slides.set(k, slide));
  },
  getSlide: (id, n) => {
    const k = id + ":" + String(n).padStart(4, "0");
    return tx("slides", "readonly", s => req(s.get(k)), m => m.get(k));
  },
  async allSlides(id) {
    const range = IDBKeyRange.bound(id + ":", id + ":\uffff");
    return tx("slides", "readonly", s => req(s.getAll(range)), m => [...m.entries()].filter(([k]) => k.startsWith(id + ":")).sort((a, b) => a[0].localeCompare(b[0])).map(([, v]) => v));
  },
  async doneSlides(id) { return (await this.allSlides(id)).filter(s => s.done).map(s => s.n); },
  async putImage(id, n, img) {
    const rec = { bytes: img.jpeg || img.bytes, width: img.width, height: img.height };
    try {
      return await tx("images", "readwrite", s => req(s.put(rec, id + ":" + n)), m => m.set(id + ":" + n, rec));
    } catch {
      memStores.images.set(id + ":" + n, rec);
      return null;
    }
  },
  async getImage(id, n) {
    if (memStores.images.has(id + ":" + n)) return memStores.images.get(id + ":" + n);
    try { return await tx("images", "readonly", s => req(s.get(id + ":" + n)), m => m.get(id + ":" + n)); }
    catch { return memStores.images.get(id + ":" + n) || null; }
  },
  getCache: k => tx("cache", "readonly", s => req(s.get(k)), m => m.get(k)),
  putCache: (k, v) => tx("cache", "readwrite", s => req(s.put(v, k)), m => m.set(k, v)),
  async deleteJob(id) {
    const range = IDBKeyRange.bound(id + ":", id + ":\uffff");
    const delPrefix = m => { for (const k of [...m.keys()]) if (k.startsWith(id + ":")) m.delete(k); };
    delPrefix(memStores.slides); delPrefix(memStores.images);
    memStores.files.delete(id); memStores.files.delete("pages:" + id); memStores.jobs.delete(id);
    await tx("slides", "readwrite", s => req(s.delete(range)), delPrefix).catch(() => {});
    await tx("images", "readwrite", s => req(s.delete(range)), delPrefix).catch(() => {});
    await tx("files", "readwrite", s => req(s.delete(id)), m => m.delete(id)).catch(() => {});
    await tx("files", "readwrite", s => req(s.delete("pages:" + id)), m => m.delete("pages:" + id)).catch(() => {});
    await tx("jobs", "readwrite", s => req(s.delete(id)), m => m.delete(id)).catch(() => {});
  }
};

// Memory-Safe PDF Document Opener (Supports File, Blob, ArrayBuffer, or Uint8Array without RAM bloat)
export async function openJobPdfDoc(jobIdOpt = null) {
  if (!window.pdfjsLib) return null;
  const { picked, current } = appContextGetter();
  const targetId = jobIdOpt || picked?.id || current?.job?.id;
  let src = (picked && (!targetId || picked.id === targetId)) ? (picked.fileBlob || picked.bytes) : null;
  if (!src && targetId) src = await store.getFile(targetId);
  if (!src) return null;
  let dataBytes;
  if (src instanceof Blob) {
    dataBytes = new Uint8Array(await src.arrayBuffer());
  } else if (src instanceof Uint8Array) {
    dataBytes = src.slice();
  } else if (src instanceof ArrayBuffer) {
    dataBytes = new Uint8Array(src.slice(0));
  } else {
    return null;
  }
  return window.pdfjsLib.getDocument({
    data: dataBytes,
    disableAutoFetch: true,
    disableStream: false
  }).promise;
}
