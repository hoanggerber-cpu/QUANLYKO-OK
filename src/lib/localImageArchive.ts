// Store original bytes before publishing a small customer-facing preview.
// The browser fallback is IndexedDB; the desktop build additionally writes to disk.
type Invoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;
export const desktopInvoke = (): Invoke | undefined =>
  (window as Window & { __TAURI__?: { core?: { invoke?: Invoke } } }).__TAURI__?.core?.invoke;

export async function imageDigest(blob: Blob): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
}

function openArchive(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('petshirt-original-archive', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('originals');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function archiveOriginal(blob: Blob): Promise<string> {
  if (!blob.size || !blob.type.startsWith('image/')) throw new Error('Ảnh gốc không hợp lệ.');
  const hash = await imageDigest(blob);
  const invoke = desktopInvoke();
  if (invoke) {
    const encoded = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1]);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
    await invoke('archive_original', { hash, mime: blob.type, encoded });
  } else {
    const db = await openArchive();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('originals', 'readwrite');
        tx.objectStore('originals').put(blob, hash);
        tx.oncomplete = () => resolve();
        tx.onabort = tx.onerror = () => reject(tx.error);
      });
    } finally { db.close(); }
  }
  return hash;
}

// Keep original transparency/animation in the local archive. The preview may be static.
export async function makeCustomerPreview(original: Blob): Promise<Blob> {
  if (original.size <= 100 * 1024 && /^(image\/jpeg|image\/png|image\/webp)$/.test(original.type)) return original;
  const url = URL.createObjectURL(original);
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('Không tạo được ảnh xem trước; ảnh gốc vẫn được giữ.'));
      image.src = url;
    });
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx || !image.naturalWidth || !image.naturalHeight) throw new Error('Không đọc được kích thước ảnh.');
    let best: Blob | undefined;
    for (const maxSide of [1600, 1200, 900, 720]) {
      const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.82, 0.68, 0.54]) {
        let candidate = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', quality));
        if (!candidate || candidate.type !== 'image/webp') {
          // Older WebKit may not encode WebP; use a white background for JPEG preview.
          ctx.globalCompositeOperation = 'destination-over';
          ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.globalCompositeOperation = 'source-over';
          candidate = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
        }
        if (candidate && (!best || candidate.size < best.size)) best = candidate;
        if (candidate && candidate.size <= 160 * 1024) return candidate;
      }
    }
    if (!best) throw new Error('Không tạo được ảnh xem trước.');
    return original.size < best.size && /^(image\/jpeg|image\/png|image\/webp)$/.test(original.type) ? original : best;
  } finally { URL.revokeObjectURL(url); }
}

let lastSnapshot = '';
let snapshotRunning = false;
/** Native recovery mirror; not the authoritative ledger yet. No auth tokens are copied. */
export async function mirrorDesktopLedger(): Promise<void> {
  const invoke = desktopInvoke();
  if (!invoke || snapshotRunning) return;
  const data: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key?.startsWith('petshirt_admin_') && !key.includes('backup_')) data[key] = localStorage.getItem(key) || '';
  }
  if (!Object.keys(data).length) return;
  const snapshot = JSON.stringify(data);
  if (snapshot === lastSnapshot) return;
  snapshotRunning = true;
  try {
    await invoke('mirror_ledger', { snapshot });
    lastSnapshot = snapshot;
  } finally { snapshotRunning = false; }
}
