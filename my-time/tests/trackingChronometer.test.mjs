import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const inline = (path) => fs.readFileSync(new URL(path, import.meta.url), 'utf8')
  .replace(/^import[\s\S]*?from ['"][^'"]+['"];\s*/gm, '').replaceAll('export const ', 'const ');
const { getTaskDurationMs, formatChronometerDuration, chronometer } = new Function(
  `${inline('../src/domain/taskSessionModel.js')}
   ${inline('../src/utils/taskSessionHistory.js')}
   ${inline('../src/utils/trackingChronometer.js')}
   return { getTaskDurationMs, formatChronometerDuration,
     chronometer: { getRemainingEstimateFraction, formatEstimate } };`,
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

test('remaining estimate bar decreases from full to empty and clamps after overrun', () => {
  const remaining = chronometer.getRemainingEstimateFraction;
  assert.equal(remaining(0, 90), 1);
  assert.equal(remaining(45 * 60 * 1000, 90), 0.5);
  assert.equal(remaining(90 * 60 * 1000, 90), 0);
  assert.equal(remaining(120 * 60 * 1000, 90), 0);
  assert.equal(remaining(11 * 1000, 0), null);
  assert.equal(remaining(11 * 1000, undefined), null);
});

test('estimate label reads like the active bar copy', () => {
  assert.equal(chronometer.formatEstimate(90), '1h 30m');
  assert.equal(chronometer.formatEstimate(120), '2h');
  assert.equal(chronometer.formatEstimate(45), '45 min');
});
