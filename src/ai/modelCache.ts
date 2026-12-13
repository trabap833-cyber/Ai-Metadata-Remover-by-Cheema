import type { AiModelId } from '../types/photo';
import { ONNX_MODELS, type OnnxModelSpec } from './modelRegistry';

const DB_NAME = 'ai-photo-cleaner-onnx-cache';
const DB_VERSION = 1;
const STORE_NAME = 'models';

interface CachedModelRecord {
  id: AiModelId;
  sha256: string;
  sizeBytes: number;
  bytes: ArrayBuffer;
  cachedAt: number;
}

function openModelDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB cache.'));
  });
}

async function readCachedRecord(id: AiModelId): Promise<CachedModelRecord | null> {
  try {
    const db = await openModelDb();
    try {
      return await new Promise<CachedModelRecord | null>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.get(id);
        req.onsuccess = () => resolve((req.result as CachedModelRecord | undefined) ?? null);
        req.onerror = () => reject(req.error);
      });
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

async function writeCachedRecord(record: CachedModelRecord): Promise<void> {
  try {
    const db = await openModelDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const req = store.put(record);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    } finally {
      db.close();
    }
  } catch {
    // Gracefully skip persisting if storage quota is full; inference can still proceed in RAM
  }
}

export async function listCachedModelIds(): Promise<AiModelId[]> {
  try {
    const db = await openModelDb();
    try {
      return await new Promise<AiModelId[]>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.getAllKeys();
        req.onsuccess = () => resolve((req.result as AiModelId[]) ?? []);
        req.onerror = () => reject(req.error);
      });
    } finally {
      db.close();
    }
  } catch {
    return [];
  }
}

export async function clearAllCachedModels(): Promise<void> {
  try {
    const db = await openModelDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const req = store.clear();
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    } finally {
      db.close();
    }
  } catch {
    // Ignore
  }
}

async function computeSha256Hex(buffer: ArrayBuffer): Promise<string> {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    return '';
  }
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export async function loadOrDownloadOnnxModel(
  modelId: AiModelId,
  onDownloadProgress?: (loadedBytes: number, totalBytes: number) => void
): Promise<{ bytes: Uint8Array; fromCache: boolean; spec: OnnxModelSpec }> {
  const spec = ONNX_MODELS[modelId];
  const cached = await readCachedRecord(modelId);

  if (cached && cached.sha256 === spec.sha256 && cached.bytes.byteLength === spec.sizeBytes) {
    return {
      bytes: new Uint8Array(cached.bytes),
      fromCache: true,
      spec,
    };
  }

  let response: Response;
  try {
    response = await fetch(spec.url, { mode: 'cors', cache: 'default' });
  } catch (err) {
    throw new Error(
      `Network error downloading ${spec.name}. Check your internet connection and try again. (${err instanceof Error ? err.message : 'fetch failed'})`
    );
  }

  if (!response.ok) {
    throw new Error(
      `Failed to download ${spec.name} (HTTP ${response.status}) from open-source model repository.`
    );
  }

  const contentLength = Number(response.headers.get('content-length') || spec.sizeBytes);
  const totalBytes = contentLength > 0 ? contentLength : spec.sizeBytes;

  let buffer: ArrayBuffer;
  if (response.body) {
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        received += value.byteLength;
        onDownloadProgress?.(received, totalBytes);
      }
    }

    const merged = new Uint8Array(received);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    buffer = merged.buffer;
  } else {
    buffer = await response.arrayBuffer();
    onDownloadProgress?.(buffer.byteLength, totalBytes);
  }

  // Verify cryptographic integrity if SubtleCrypto is available
  const actualHash = await computeSha256Hex(buffer);
  if (actualHash && actualHash !== spec.sha256) {
    throw new Error(
      `Integrity check failed for ${spec.name} (SHA-256 mismatch). Aborting unsafe model load.`
    );
  }

  await writeCachedRecord({
    id: modelId,
    sha256: spec.sha256,
    sizeBytes: buffer.byteLength,
    bytes: buffer,
    cachedAt: Date.now(),
  });

  return {
    bytes: new Uint8Array(buffer),
    fromCache: false,
    spec,
  };
}
