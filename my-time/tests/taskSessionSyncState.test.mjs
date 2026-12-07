import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import vm from 'node:vm';

const modelSource = fs.readFileSync(new URL('../src/domain/taskSessionModel.js', import.meta.url), 'utf8');
const repoSource = fs.readFileSync(new URL('../src/repositories/localTaskSessionRepository.js', import.meta.url), 'utf8');
const stored = new Map();
const AsyncStorage = {
  getItem: async (key) => stored.get(key) ?? null,
  setItem: async (key, value) => stored.set(key, value),
  removeItem: async (key) => stored.delete(key),
};
const context = vm.createContext({ Date, Error, TypeError, RangeError, JSON, AsyncStorage, encodeURIComponent, console });
vm.runInContext(modelSource.replaceAll('export const ', 'const ') +
  '\nglobalThis.normalizeTaskSession = normalizeTaskSession;', context);
vm.runInContext(repoSource.replace(/^import .*;\s*$/gm, '').replaceAll('export const ', 'const ') +
  '\nglobalThis.api = { loadSessions, saveSessions, setTaskSessionRepositoryUser, claimSessionOwner, loadSessionSyncState, confirmSyncedSession, confirmDeletedSession, mergeRemoteSessions, updateStoredSession, deleteStoredSession, TASK_SESSION_STORAGE_INFO };', context);
const api = context.api;
const open = { id: 's1', taskId: 't1', startedAt: '2026-11-15T14:00:00Z', endedAt: null };
const closed = { ...open, startedAt: '2026-11-15T14:00:00.000Z', endedAt: '2026-11-15T14:20:00Z' };

const selectUser1 = () => api.setTaskSessionRepositoryUser('user1');

test('apaga sessões antigas sem dono e não as atribui à conta', async () => {
  stored.clear();
  stored.set(api.TASK_SESSION_STORAGE_INFO.legacyKey, JSON.stringify([open]));
  selectUser1();
  await Promise.resolve();
  assert.equal(stored.has(api.TASK_SESSION_STORAGE_INFO.legacyKey), false);
  assert.equal((await api.loadSessions()).length, 0);
});

test('não apaga um novo fecho durante confirmação de envio antigo', async () => {
  stored.clear();
  selectUser1();
  await api.saveSessions([open]);
  const old = (await api.loadSessions())[0];
  await api.saveSessions([closed]);
  await api.confirmSyncedSession(old);
  const state = await api.loadSessionSyncState();
  assert.equal(state.pendingIds[0], 's1');
  assert.equal(state.sessions[0].endedAt, '2026-11-15T14:20:00.000Z');
  await api.confirmSyncedSession(state.sessions[0]);
  assert.equal((await api.loadSessionSyncState()).pendingIds.length, 0);
});

test('recupera sessões remotas sem perder alterações locais por enviar', async () => {
  stored.clear();
  selectUser1();
  await api.saveSessions([open]);
  await api.mergeRemoteSessions([{ ...open, id: 's2', taskId: 't2', endedAt: '2026-11-15T14:15:00Z' }]);
  const state = await api.loadSessionSyncState();
  assert.equal(state.sessions.length, 2);
  assert.equal(state.pendingIds.length, 1);
  assert.equal(state.pendingIds[0], 's1');
});

test('não reabre sessões terminadas com dados remotos antigos', async () => {
  stored.clear();
  selectUser1();
  await api.saveSessions([closed]);
  await api.mergeRemoteSessions([open]);
  const state = await api.loadSessionSyncState();
  assert.equal(state.sessions[0].endedAt, '2026-11-15T14:20:00.000Z');
});

test('reconcilia sessões remotas terminadas mesmo com início local pendente', async () => {
  stored.clear();
  selectUser1();
  await api.saveSessions([open]);
  await api.mergeRemoteSessions([closed]);
  const state = await api.loadSessionSyncState();
  assert.equal(state.sessions[0].endedAt, '2026-11-15T14:20:00.000Z');
  assert.equal(state.pendingIds.length, 0);
});

test('bloqueia associação de sessões a outra conta', async () => {
  stored.clear();
  selectUser1();
  await api.saveSessions([open]);
  await api.claimSessionOwner('user1');
  await assert.rejects(api.claimSessionOwner('user2'), /outra conta/);
  assert.equal((await api.loadSessions()).length, 1);
});

test('permite editar sessões terminadas sem alterar o planeamento e protege a correção pendente', async () => {
  stored.clear();
  selectUser1();
  await api.saveSessions([closed, {
    ...open, id: 's2', startedAt: '2026-11-15T14:30:00Z', endedAt: '2026-11-15T14:40:00Z',
  }]);
  const original = (await api.loadSessions())[0];
  const now = '2026-11-15T14:55:00Z';
  await assert.rejects(api.updateStoredSession('s1', 't1', {
    ...original, endedAt: '2026-11-15T14:00:00Z',
  }, now), /posterior/);
  await assert.rejects(api.updateStoredSession('s1', 't1', {
    ...original, endedAt: '2026-11-15T16:00:00Z',
  }, now), /futuro/);
  await assert.rejects(api.updateStoredSession('s1', 't1', {
    ...original, endedAt: '2026-11-15T14:31:00Z',
  }, now), /sobrepõe-se/);
  await assert.rejects(api.updateStoredSession('s1', 'outra', original, now), /disponível/);
  await api.updateStoredSession('s1', 't1', {
    ...original, endedAt: '2026-11-15T14:30:00Z',
  }, now);
  await api.confirmSyncedSession(original);
  await api.mergeRemoteSessions([original]);
  const state = await api.loadSessionSyncState();
  assert.equal(state.sessions[0].endedAt, '2026-11-15T14:30:00.000Z');
  assert.equal(state.pendingIds.includes('s1'), true);
});

test('Stop durante uma pausa recuperada conserva as sessões e limpa a pausa', async () => {
  stored.clear();
  selectUser1();
  await api.saveSessions([open]);
  await api.saveSessions([closed], 'user1', { pauseTaskId: 't1' });
  assert.equal((await api.loadSessionSyncState()).pausedTaskId, 't1');
  await api.saveSessions([], 'user1', { finishTaskId: 'outra' });
  assert.equal((await api.loadSessionSyncState()).pausedTaskId, 't1');
  await api.saveSessions([], 'user1', { finishTaskId: 't1' });
  const state = await api.loadSessionSyncState();
  assert.equal(state.pausedTaskId, null);
  assert.equal(state.sessions.length, 1);
  assert.equal(state.sessions[0].endedAt, '2026-11-15T14:20:00.000Z');
});

test('uma eliminação offline persiste, vence a leitura antiga e é removida da fila após confirmação', async () => {
  stored.clear();
  selectUser1();
  await api.saveSessions([open]);
  await assert.rejects(api.deleteStoredSession('s1', 't1'), /em curso/);
  await api.saveSessions([closed], 'user1', { pauseTaskId: 't1' });
  const original = (await api.loadSessions())[0];
  await api.deleteStoredSession('s1', 't1');
  await api.confirmSyncedSession(original);
  await api.mergeRemoteSessions([original]);
  const state = await api.loadSessionSyncState();
  assert.equal(state.sessions.length, 0);
  assert.equal(state.pendingIds.length, 0);
  assert.equal(state.pausedTaskId, null);
  assert.equal(state.pendingDeletes[0], 's1');
  await api.confirmDeletedSession('s1');
  assert.equal((await api.loadSessionSyncState()).pendingDeletes.length, 0);
});

test('uma leitura completa aplica alterações de outro dispositivo e conserva registos locais pendentes', async () => {
  stored.clear();
  selectUser1();
  const updated = { ...closed, id: 'updated' };
  const removed = { ...closed, id: 'removed' };
  await api.mergeRemoteSessions([updated, removed]);
  await api.saveSessions([{ ...closed, id: 'local' }]);
  await api.mergeRemoteSessions([{ ...updated, endedAt: '2026-11-15T14:30:00Z' }]);
  const state = await api.loadSessionSyncState();
  assert.deepEqual(Array.from(state.sessions, ({ id }) => id), ['updated', 'local']);
  assert.equal(state.sessions[0].endedAt, '2026-11-15T14:30:00.000Z');
});

test('sessões apagadas pela versão anterior (deletedAt) passam para a fila de eliminações', async () => {
  stored.clear();
  selectUser1();
  const key = api.TASK_SESSION_STORAGE_INFO.keyPrefix + 'user1';
  const gone = { id: 'gone', taskId: 't1', startedAt: '2026-11-15T10:00:00.000Z', endedAt: '2026-11-15T10:30:00.000Z', deletedAt: '2026-11-15T11:00:00.000Z' };
  const kept = { id: 'kept', taskId: 't1', startedAt: '2026-11-15T12:00:00.000Z', endedAt: '2026-11-15T12:30:00.000Z' };
  stored.set(key, JSON.stringify({ schemaVersion: 3, ownerId: 'user1', sessions: [gone, kept], pendingIds: ['gone'] }));
  const state = await api.loadSessionSyncState();
  assert.equal(JSON.stringify(state.sessions.map((item) => item.id)), JSON.stringify(['kept']));
  assert.equal(JSON.stringify(state.pendingIds), JSON.stringify([]));
  assert.equal(JSON.stringify(state.pendingDeletes), JSON.stringify(['gone']));
  await api.mergeRemoteSessions([gone, kept].map(({ deletedAt, ...item }) => item));
  assert.equal(JSON.stringify((await api.loadSessions()).map((item) => item.id)), JSON.stringify(['kept']));
});
