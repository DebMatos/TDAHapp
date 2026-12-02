import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import vm from 'node:vm';

const read = path => fs.readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')
  .replace(/^import[\s\S]*?from ['"][^'"]+['"];\s*/gm, '')
  .replaceAll('export const ', 'const ');
const context = vm.createContext({ Date, Math, Map, Set, Number, String, Error, TypeError, RangeError, Array });
vm.runInContext([read('domain/taskSessionModel.js'), read('domain/sessionTimeline.js'),
  'globalThis.api = { buildSessionTimeline, positionIn };'].join('\n'), context);
const { api } = context;
const at = (day, time) => {
  const [y, m, d] = day.split('-').map(Number);
  const [h, min] = time.split(':').map(Number);
  return new Date(y, m - 1, d, h, min).toISOString();
};
const session = (id, day, start, end) => ({ id, startedAt: at(day, start), endedAt: end && at(day, end), deletedAt: null });
const hour = ms => new Date(ms).getHours();

test('no sessions, no chart', () => {
  assert.equal(api.buildSessionTimeline({ sessions: [], plan: { date: '2026-12-01', startTime: '09:00', durationMinutes: 60 } }).length, 0);
});

test('one day: scale fits plan and sessions, rounded to the hour; gaps stay gaps', () => {
  const [strip] = api.buildSessionTimeline({
    sessions: [session('b', '2026-12-01', '10:20', '10:50'), session('a', '2026-12-01', '09:10', '09:40')],
    plan: { date: '2026-12-01', startTime: '09:00', durationMinutes: 60 },
  });
  assert.equal(hour(strip.from), 9);
  assert.equal(hour(strip.to), 11);
  assert.deepEqual([...strip.sessions.map(item => item.id)], ['a', 'b']);
  assert.equal(api.positionIn(strip, strip.plan.start), 0);
  assert.equal(api.positionIn(strip, strip.plan.end), 0.5);
  assert.deepEqual([...strip.ticks.map(hour)], [9, 10, 11]);
});

test('without an original plan only the recorded row exists; running sessions end now', () => {
  const now = Date.parse(at('2026-12-01', '15:30'));
  const [strip] = api.buildSessionTimeline({ sessions: [session('r', '2026-12-01', '15:00', null)], plan: null, now });
  assert.equal(strip.plan, null);
  assert.equal(strip.sessions[0].running, true);
  assert.equal(strip.sessions[0].end, now);
  assert.equal(strip.to - strip.from, 2 * 60 * 60 * 1000);
});

test('plan and sessions on different days get one strip each', () => {
  const strips = api.buildSessionTimeline({
    sessions: [session('a', '2026-12-02', '18:00', '19:00')],
    plan: { date: '2026-12-01', startTime: '09:00', durationMinutes: 30 },
  });
  assert.deepEqual([...strips.map(strip => [strip.key, !!strip.plan, strip.sessions.length])], [
    ['2026-12-01', true, 0], ['2026-12-02', false, 1],
  ]);
});
