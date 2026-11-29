import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import vm from 'node:vm';

const read = path => fs.readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
const strip = source => source.replace(/^import[\s\S]*?from ['"][^'"]+['"];\s*/gm, '').replaceAll('export const ', 'const ');
const context = vm.createContext({
  Date, Promise, Math, Error, TypeError, RangeError, Map, Set, JSON, Intl,
  loadSessions: async () => [], saveSessions: async sessions => sessions, getTaskSessionRepositoryUser: () => undefined,
});
vm.runInContext(strip(read('domain/taskSessionModel.js')) + `
globalThis.model = { normalizeTaskSession, editTaskSessionTimes, deleteTaskSession, findOverlappingSession,
  getTaskDurationMs, getSessionDurationMs, createTaskSession, stopTaskSession, isSessionDeleted, roundTimestampToMinuteMs };
Object.assign(globalThis, globalThis.model);`, context);
vm.runInContext(strip(read('services/taskExecutionService.js')) +
  '\nglobalThis.createTaskExecutionService = createTaskExecutionService;', context);
vm.runInContext(strip(read('utils/taskSessionHistory.js')) +
  '\nglobalThis.history = { buildTaskSessionHistory, sessionTimesFromInput, sessionTimeInput };', context);
const { model, history } = context;

const closed = (id, taskId, start, end) => ({ id, taskId, startedAt: start, endedAt: end });

const build = (initial) => {
  let saved = initial.map(x => ({ ...x }));
  const service = context.createTaskExecutionService({
    load: async () => saved.map(x => ({ ...x })),
    save: async sessions => { saved = sessions.map(x => ({ ...x })); return saved; },
    now: () => '2026-11-15T18:00:00.000Z',
    getUser: () => 'user',
  });
  return { service, saved: () => saved };
};

test('edits the times of a finished session and rejects invalid ones', async () => {
  const { service, saved } = build([
    closed('a', 't1', '2026-11-15T10:00:00.000Z', '2026-11-15T10:30:00.000Z'),
    closed('b', 't2', '2026-11-15T11:00:00.000Z', '2026-11-15T12:00:00.000Z'),
  ]);
  await service.updateSessionTimes('a', { startedAt: '2026-11-15T09:40:00.000Z', endedAt: '2026-11-15T10:50:00.000Z' });
  assert.equal(saved()[0].startedAt, '2026-11-15T09:40:00.000Z');
  assert.equal(await service.getTrackedDurationMs('t1'), 70 * 60_000);

  await assert.rejects(service.updateSessionTimes('a', {
    startedAt: '2026-11-15T10:00:00.000Z', endedAt: '2026-11-15T11:30:00.000Z',
  }), /sobrepõe/);
  await assert.rejects(service.updateSessionTimes('a', {
    startedAt: '2026-11-15T17:00:00.000Z', endedAt: '2026-11-15T19:00:00.000Z',
  }), /futuro/);
  await assert.rejects(service.updateSessionTimes('a', {
    startedAt: '2026-11-15T10:00:00.000Z', endedAt: '2026-11-15T10:00:00.000Z',
  }), /um minuto/);
  assert.equal(saved()[0].endedAt, '2026-11-15T10:50:00.000Z');
});

test('a running session must be finished before it is edited or deleted', async () => {
  const { service } = build([{ id: 'a', taskId: 't1', startedAt: '2026-11-15T17:00:00.000Z', endedAt: null }]);
  await assert.rejects(service.updateSessionTimes('a', {
    startedAt: '2026-11-15T16:00:00.000Z', endedAt: '2026-11-15T17:00:00.000Z',
  }), /Termina a sessão/);
  await assert.rejects(service.deleteSession('a'), /Termina a sessão/);
});

test('deleting keeps a tombstone that no longer counts anywhere', async () => {
  const { service, saved } = build([
    closed('a', 't1', '2026-11-15T10:00:00.000Z', '2026-11-15T10:30:00.000Z'),
    closed('b', 't1', '2026-11-15T11:00:00.000Z', '2026-11-15T11:15:00.000Z'),
  ]);
  await service.deleteSession('a');
  assert.equal(saved().length, 2);
  assert.equal(saved()[0].deletedAt, '2026-11-15T18:00:00.000Z');
  assert.equal(await service.getTrackedDurationMs('t1'), 15 * 60_000);
  assert.deepEqual((await service.getTaskSessions('t1')).map(item => item.id), ['b']);
  await assert.rejects(service.deleteSession('a'), /já não existe/);
  // O espaço da sessão apagada fica livre para outra correção.
  await service.updateSessionTimes('b', { startedAt: '2026-11-15T10:00:00.000Z', endedAt: '2026-11-15T11:15:00.000Z' });
  const built = history.buildTaskSessionHistory(saved(), 't1', '2026-11-15T18:00:00.000Z');
  assert.equal(built.totalMinutes, 75);
  assert.equal(built.sessions.length, 1);
});

test('time inputs stay on the session day and cross midnight when the end is earlier', () => {
  const session = { startedAt: new Date(2026, 10, 15, 23, 10).toISOString() };
  const sameDay = history.sessionTimesFromInput(session, '22:00', '23:30');
  assert.equal(new Date(sameDay.startedAt).getHours(), 22);
  assert.equal(new Date(sameDay.endedAt).getDate(), 15);
  const crossing = history.sessionTimesFromInput(session, '23:10', '00:20');
  assert.equal(new Date(crossing.endedAt).getDate(), 16);
  assert.equal(Date.parse(crossing.endedAt) - Date.parse(crossing.startedAt), 70 * 60_000);
});

test('old sessions without deletedAt are still read', () => {
  const normalized = model.normalizeTaskSession(closed('a', 't', '2026-11-15T10:00:00Z', '2026-11-15T10:30:00Z'));
  assert.equal(normalized.deletedAt, null);
});
