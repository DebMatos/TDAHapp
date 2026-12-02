import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const source = fs.readFileSync(new URL('../src/domain/taskModel.js', import.meta.url), 'utf8');
const model = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
const now = '2026-12-01T10:00:00.000Z';

test('before tracking the plan moves freely; nothing is recorded at creation', () => {
  const task = model.createTask({ id: 't', title: 'Go', date: '2026-12-01', startTime: '09:00', durationMinutes: 60 }, { now });
  assert.equal(task.plannedAtStart, null);
  const moved = model.updateTask(task, { startTime: '14:00', durationMinutes: 90 }, { now });
  assert.equal(moved.plannedAtStart, null);
});

test('the plan at the first session is recorded once and never changed by edits', () => {
  const task = model.createTask({ id: 't', title: 'Go', date: '2026-12-01', startTime: '09:00', durationMinutes: 60 }, { now });
  const fixed = model.updateTask(task, { startTime: '10:00' }, { now });
  const started = model.recordPlannedAtStart(fixed);
  assert.deepEqual(started.plannedAtStart, { date: '2026-12-01', startTime: '10:00', durationMinutes: 60 });
  const moved = model.updateTask(started, { date: '2026-12-02', startTime: '15:00', plannedAtStart: { date: '2026-12-03', startTime: '08:00', durationMinutes: 5 } }, { now });
  assert.deepEqual(moved.plannedAtStart, started.plannedAtStart);
  assert.equal(model.recordPlannedAtStart(moved), moved);
});

test('unscheduled tasks have no plan to record; invalid stored values are dropped', () => {
  const task = model.createTask({ id: 't', title: 'Ideia' }, { now });
  assert.equal(model.recordPlannedAtStart(task), task);
  assert.equal(model.normalizeTask({ id: 'x', plannedAtStart: { date: 'ontem', startTime: '9h' } }).plannedAtStart, null);
});
