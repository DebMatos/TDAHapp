import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const inline = (path) => fs.readFileSync(new URL(path, import.meta.url), 'utf8')
  .replace(/^import[\s\S]*?from ['"][^'"]+['"];\s*/gm, '').replaceAll('export const ', 'const ');
const { getTaskDurationMs, formatChronometerDuration } = new Function(
  `${inline('../src/domain/taskSessionModel.js')}
   ${inline('../src/utils/taskSessionHistory.js')}
   ${inline('../src/utils/trackingChronometer.js')}
   return { getTaskDurationMs, formatChronometerDuration };`,
)();

test('formats a live chronometer in hours beyond 60 minutes', () => {
  assert.equal(formatChronometerDuration(5_000), '00:05');
  assert.equal(formatChronometerDuration(3_600_000), '1h 00min');
  assert.equal(formatChronometerDuration((244 * 60 + 43) * 1000), '4h 04min 43s');
});

test('the live timer catches up when the JavaScript clock has not ticked in the background', () => {
  const sessions = [{
    id: 'active', taskId: 't1', startedAt: '2026-11-20T10:00:00.000Z', endedAt: null,
  }];
  assert.equal(getTaskDurationMs(sessions, 't1', '2026-11-20T10:00:10.000Z'), 10_000);
  assert.equal(getTaskDurationMs(sessions, 't1', '2026-11-20T14:04:43.000Z'), 14_683_000);
});
