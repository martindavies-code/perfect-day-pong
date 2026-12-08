/**
 * Proves complete localStorage and Google Drive appDataFolder isolation between
 * original Perfect Day Pong (pdp_* / perfect-day-pong-save.json) and
 * Perfect Day Pong 3D (pdp3d_* / perfect-day-pong-3d-save.json).
 */
import assert from 'node:assert/strict';
import { CLOUD_SAVE_FILENAME } from '../config.js';
import { createDefaultSave } from '../logic.js';
import {
  STORAGE_KEYS,
  getOrCreateDeviceId,
  loadLocalSave,
  saveLocalSave,
  createBackupSnapshot,
  saveCloudSyncMeta,
  loadCloudSyncMeta,
  saveRunSnapshot,
  loadRunSnapshot,
  clearRunSnapshot,
  resetProgress,
} from '../storage.js';
import {
  DIAG_STORAGE_KEYS,
  diagError,
  diagMatchSummary,
  _diagClearMatchesForTest,
} from '../diagnostics.js';
import { createCloudManager } from '../cloud.js';

// 1. Key names must be strictly distinct from original Perfect Day Pong keys.
assert.equal(CLOUD_SAVE_FILENAME, 'perfect-day-pong-3d-save.json');
assert.notEqual(CLOUD_SAVE_FILENAME, 'perfect-day-pong-save.json');

const ORIG_KEYS = {
  save: 'pdp_save_v1',
  backups: 'pdp_save_backups_v1',
  device: 'pdp_device_id_v1',
  syncMeta: 'pdp_cloud_sync_meta_v1',
  run: 'pdp_run_v1',
  diagErrors: 'pdp-diagnostics-errors',
  diagMatches: 'pdp-diagnostics-matches',
};

for (const [name, key] of Object.entries(STORAGE_KEYS)) {
  assert.ok(key.startsWith('pdp3d_'), `STORAGE_KEYS.${name} must use pdp3d_ prefix`);
  assert.ok(!Object.values(ORIG_KEYS).includes(key));
}
for (const [name, key] of Object.entries(DIAG_STORAGE_KEYS)) {
  assert.ok(key.startsWith('pdp3d-'), `DIAG_STORAGE_KEYS.${name} must use pdp3d- prefix`);
  assert.ok(!Object.values(ORIG_KEYS).includes(key));
}

// 2. Pre-populate mock localStorage with original Perfect Day Pong sentinel data.
const origSaveSentinel = JSON.stringify({
  ...createDefaultSave('orig-device-id'),
  revision: 42,
  totalEarned: 9999,
  stats: { runsPlayed: 17, runsWon: 9, louReedWins: 3 },
});
const origBackupsSentinel = JSON.stringify([{ backedUpAt: '2026-01-01T00:00:00Z', reason: 'orig', doc: { totalEarned: 8888 } }]);
const origDeviceSentinel = 'orig-device-id';
const origSyncMetaSentinel = JSON.stringify({ fileId: 'orig-file-id', lastSyncedRevision: 42, lastSyncedRemoteVersion: 'orig-md5' });
const origRunSentinel = JSON.stringify({
  seed: 'ORIG-SEED',
  matchIndex: 5,
  lives: 2,
  status: 'playing',
  currentOpponentId: 'lou_reed',
  pickups: {},
  usedOpponents: ['sheona_white'],
  upgradeLevels: {},
});
const origDiagErrorsSentinel = JSON.stringify([{ i: 1, msg: 'orig error' }]);
const origDiagMatchesSentinel = JSON.stringify([{ t: 1, oppId: 'orig_opp', outcome: 'won' }]);

const store = new Map([
  [ORIG_KEYS.save, origSaveSentinel],
  [ORIG_KEYS.backups, origBackupsSentinel],
  [ORIG_KEYS.device, origDeviceSentinel],
  [ORIG_KEYS.syncMeta, origSyncMetaSentinel],
  [ORIG_KEYS.run, origRunSentinel],
  [ORIG_KEYS.diagErrors, origDiagErrorsSentinel],
  [ORIG_KEYS.diagMatches, origDiagMatchesSentinel],
]);

const localStorageMock = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { store.set(k, String(v)); },
  removeItem: (k) => { store.delete(k); },
};

const prevWindow = globalThis.window;
const prevLs = globalThis.localStorage;
const prevFetch = globalThis.fetch;

globalThis.localStorage = localStorageMock;
globalThis.window = {
  localStorage: localStorageMock,
  google: {
    accounts: {
      oauth2: {
        initTokenClient: (opts) => ({
          requestAccessToken: () => opts.callback({ access_token: 'mock-token-only', expires_in: 3600 }),
        }),
      },
    },
  },
};

// Mock Google Drive appDataFolder containing ONLY the original game's cloud file.
const driveFiles = new Map([
  ['perfect-day-pong-save.json', {
    id: 'orig-drive-file',
    name: 'perfect-day-pong-save.json',
    md5Checksum: 'orig-cloud-v1',
    content: { ...createDefaultSave('orig-cloud'), revision: 99, totalEarned: 7777 },
  }],
]);
const queriedNames = [];

globalThis.fetch = async (url, opts = {}) => {
  const s = String(url);
  if (s.includes('drive/v3/files') && (!opts.method || opts.method === 'GET')) {
    if (s.includes('alt=media')) {
      const id = decodeURIComponent(s.split('/files/')[1].split('?')[0]);
      const match = [...driveFiles.values()].find((f) => f.id === id);
      return new Response(JSON.stringify(match.content), { status: 200 });
    }
    const qMatch = decodeURIComponent(s).match(/name='([^']+)'/);
    const reqName = qMatch ? qMatch[1] : '';
    queriedNames.push(reqName);
    const hit = driveFiles.get(reqName);
    return new Response(JSON.stringify({
      files: hit ? [{ id: hit.id, name: hit.name, md5Checksum: hit.md5Checksum }] : [],
    }), { status: 200 });
  }
  if (s.includes('upload/drive/v3/files')) {
    const rawBody = String(opts.body || '');
    const metaJson = rawBody.split('application/json; charset=UTF-8\r\n\r\n')[1].split('\r\n--')[0];
    const docJson = rawBody.split('Content-Type: application/json\r\n\r\n')[1].split('\r\n--')[0];
    const meta = JSON.parse(metaJson);
    const doc = JSON.parse(docJson);
    const id = 'pdp3d-drive-file';
    driveFiles.set(meta.name, { id, name: meta.name, md5Checksum: 'pdp3d-v1', content: doc });
    return new Response(JSON.stringify({ id, md5Checksum: 'pdp3d-v1' }), { status: 200 });
  }
  throw new Error('Unexpected fetch URL: ' + s);
};

try {
  // 3. Exercise all PDP3D localStorage & run snapshot operations.
  const devId = getOrCreateDeviceId();
  assert.notEqual(devId, origDeviceSentinel, 'PDP3D must generate its own deviceId');

  const initial = loadLocalSave();
  assert.equal(initial.save.totalEarned, 0, 'PDP3D starts fresh without reading pdp_save_v1');
  assert.equal(loadRunSnapshot(), null, 'PDP3D must not resume original pdp_run_v1 snapshot');

  const modifiedSave = { ...initial.save, totalEarned: 250, revision: 3 };
  assert.equal(saveLocalSave(modifiedSave), true);
  createBackupSnapshot(modifiedSave, 'test-isolation');
  saveCloudSyncMeta({ fileId: 'pdp3d-meta', lastSyncedRevision: 3, lastSyncedRemoteVersion: 'pdp3d-v1' });
  assert.equal(loadCloudSyncMeta().fileId, 'pdp3d-meta');

  const pdp3dRun = {
    seed: 'PDP3D-SEED',
    matchIndex: 1,
    lives: 3,
    status: 'playing',
    currentOpponentId: 'evan_dando',
    pickups: {},
    usedOpponents: [],
    upgradeLevels: {},
  };
  assert.equal(saveRunSnapshot(pdp3dRun), true);
  assert.equal(loadRunSnapshot()?.seed, 'PDP3D-SEED');
  clearRunSnapshot();
  assert.equal(loadRunSnapshot(), null);

  _diagClearMatchesForTest();
  diagError('test', 'pdp3d error');
  diagMatchSummary({ t: 2, oppId: 'evan_dando', outcome: 'won', durationSec: 15, rallyLens: [2] });

  // 4. Exercise cloud upload under shared Drive mock: must query & write ONLY perfect-day-pong-3d-save.json.
  const cloud = createCloudManager();
  assert.equal((await cloud.signInFromClick()).ok, true);
  const uploadRes = await cloud.syncBeforeUpload(modifiedSave);
  assert.equal(uploadRes.action, 'uploaded_initial', 'PDP3D does not see original cloud file so uploads its own initial save');
  assert.deepEqual(queriedNames, ['perfect-day-pong-3d-save.json']);
  assert.equal(driveFiles.get('perfect-day-pong-save.json')?.content?.totalEarned, 7777, 'Original Drive file untouched');
  assert.equal(driveFiles.get('perfect-day-pong-3d-save.json')?.content?.totalEarned, 250, 'PDP3D Drive file stores 3D save');

  // 5. Reset progress in PDP3D and confirm original keys remain byte-for-byte untouched.
  resetProgress(modifiedSave);
  assert.equal(store.get(ORIG_KEYS.save), origSaveSentinel, 'Original save untouched');
  assert.equal(store.get(ORIG_KEYS.backups), origBackupsSentinel, 'Original backups untouched');
  assert.equal(store.get(ORIG_KEYS.device), origDeviceSentinel, 'Original deviceId untouched');
  assert.equal(store.get(ORIG_KEYS.syncMeta), origSyncMetaSentinel, 'Original sync meta untouched');
  assert.equal(store.get(ORIG_KEYS.run), origRunSentinel, 'Original run snapshot untouched');
  assert.equal(store.get(ORIG_KEYS.diagErrors), origDiagErrorsSentinel, 'Original diag errors untouched');
  assert.equal(store.get(ORIG_KEYS.diagMatches), origDiagMatchesSentinel, 'Original diag matches untouched');

  // Also confirm PDP3D save is stored under pdp3d_save_v1.
  assert.ok(store.has('pdp3d_save_v1'));
  console.log('Save & Cloud namespace isolation verified: 0 cross-reads, 0 overwrites between pdp_* and pdp3d_*.');
} finally {
  _diagClearMatchesForTest();
  globalThis.window = prevWindow;
  globalThis.localStorage = prevLs;
  globalThis.fetch = prevFetch;
}
