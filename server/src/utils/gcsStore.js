const EventEmitter = require('events');

// Ngăn cảnh báo MaxListenersExceededWarning từ teeny-request / @google-cloud/storage trên Node 22+
if (EventEmitter.defaultMaxListeners < 24) {
  EventEmitter.defaultMaxListeners = 24;
}

let StorageClass = null;
try {
  const { Storage } = require('@google-cloud/storage');
  StorageClass = Storage;
} catch (e) {
  // Chạy offline / không có package @google-cloud/storage
}

const GCS_BUCKET_NAME = process.env.GCS_BUCKET_NAME || 'zeno-solar-state-718053420093';

let sharedStorage = null;
function getBucket() {
  if (!StorageClass) return null;
  if (!sharedStorage) {
    sharedStorage = new StorageClass();
  }
  return sharedStorage.bucket(GCS_BUCKET_NAME);
}

function isEnabled() {
  if (!StorageClass) return false;
  if (process.env.NODE_ENV === 'test') return false;
  if (process.env.NODE_TEST_CONTEXT) return false;
  if (process.env.ZENO_TEST_DATA_DIR) return false;
  if (process.env.ZENO_DISABLE_GCS === '1') return false;
  return true;
}

const stateMap = new Map();
function getState(remotePath) {
  let st = stateMap.get(remotePath);
  if (!st) {
    st = {
      dirty: false,
      generation: null,
      timer: null,
      savingPromise: null,
      queuedGetData: null
    };
    stateMap.set(remotePath, st);
  }
  return st;
}

function markDirty(remotePath) {
  const st = getState(remotePath);
  st.dirty = true;
}

async function downloadJson(remotePath, { ignoreDirty = false } = {}) {
  if (!isEnabled()) return { loaded: false, skipped: true };
  const st = getState(remotePath);
  if (!ignoreDirty && (st.dirty || st.timer || st.savingPromise)) {
    return { loaded: false, dirtyConflict: true };
  }

  const bucket = getBucket();
  if (!bucket) return { loaded: false, skipped: true };
  const file = bucket.file(remotePath);

  const [exists] = await file.exists();
  if (!exists) return { loaded: false, notFound: true };

  const [meta] = await file.getMetadata().catch(() => [null]);
  if (!ignoreDirty && (st.dirty || st.timer || st.savingPromise)) {
    return { loaded: false, dirtyConflict: true };
  }

  const [contents] = await file.download({ validation: false });
  if (!ignoreDirty && (st.dirty || st.timer || st.savingPromise)) {
    return { loaded: false, dirtyConflict: true };
  }

  const parsed = JSON.parse(contents.toString('utf8'));
  if (meta && meta.generation) {
    st.generation = String(meta.generation);
  }
  return { loaded: true, data: parsed, generation: st.generation };
}

async function flushSave(remotePath, getDataFn, label = remotePath) {
  if (!isEnabled()) return;
  const st = getState(remotePath);
  if (st.savingPromise) {
    st.queuedGetData = getDataFn;
    return st.savingPromise;
  }

  const runLoop = async (initialFn) => {
    let currentFn = initialFn;
    while (currentFn) {
      st.queuedGetData = null;
      try {
        const bucket = getBucket();
        if (!bucket) break;
        const file = bucket.file(remotePath);
        const dataObj = currentFn();
        const content = JSON.stringify(dataObj, null, 2);
        await file.save(content, {
          contentType: 'application/json',
          resumable: false,
          validation: false,
          metadata: {
            cacheControl: 'no-cache, no-store, must-revalidate'
          }
        });
        const [meta] = await file.getMetadata().catch(() => [null]);
        if (meta && meta.generation) {
          st.generation = String(meta.generation);
        }
        console.log(`☁️ [CloudSync] Đã lưu ${label} lên Google Cloud Storage thành công!`);
      } catch (err) {
        console.warn(`⚠️ [CloudSync] Lỗi lưu ${label} lên GCS:`, err.message);
      }
      currentFn = st.queuedGetData;
    }
    if (!st.timer && !st.queuedGetData) {
      st.dirty = false;
    }
  };

  st.savingPromise = runLoop(getDataFn).finally(() => {
    st.savingPromise = null;
  });
  return st.savingPromise;
}

function scheduleSaveJson(remotePath, getDataFn, debounceMs = 800, label = remotePath) {
  const st = getState(remotePath);
  st.dirty = true;
  if (!isEnabled()) return;

  if (st.timer) clearTimeout(st.timer);
  st.timer = setTimeout(() => {
    st.timer = null;
    flushSave(remotePath, getDataFn, label);
  }, debounceMs);
  if (typeof st.timer.unref === 'function') {
    st.timer.unref();
  }
}

function startGenerationPoller(entries = [], intervalMs = 60000) {
  if (!isEnabled() || !Array.isArray(entries) || entries.length === 0) return null;
  let polling = false;
  const timer = setInterval(async () => {
    if (polling || !isEnabled()) return;
    polling = true;
    try {
      const bucket = getBucket();
      if (!bucket) return;
      for (const entry of entries) {
        const { remotePath, onRemoteUpdate } = entry || {};
        if (!remotePath || typeof onRemoteUpdate !== 'function') continue;
        const st = getState(remotePath);
        if (st.dirty || st.timer || st.savingPromise) continue;

        try {
          const file = bucket.file(remotePath);
          const [exists] = await file.exists();
          if (!exists) continue;
          const [meta] = await file.getMetadata();
          const remoteGen = meta?.generation ? String(meta.generation) : null;
          if (!remoteGen || remoteGen === st.generation) continue;
          if (st.dirty || st.timer || st.savingPromise) continue;

          const [contents] = await file.download({ validation: false });
          if (st.dirty || st.timer || st.savingPromise) continue;

          const parsed = JSON.parse(contents.toString('utf8'));
          st.generation = remoteGen;
          onRemoteUpdate(parsed);
        } catch (innerErr) {
          // Bỏ qua lỗi mạng tạm thời giữa các chu kỳ đồng bộ
        }
      }
    } finally {
      polling = false;
    }
  }, intervalMs);
  if (typeof timer.unref === 'function') {
    timer.unref();
  }
  return timer;
}

module.exports = {
  GCS_BUCKET_NAME,
  isEnabled,
  markDirty,
  downloadJson,
  flushSave,
  scheduleSaveJson,
  startGenerationPoller
};
