import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../src/domain/dayPeriods.js', import.meta.url), 'utf8')
  .replace(/^import[\s\S]*?from ['"][^'"]+['"];\s*/gm, '')
  .replaceAll('export const ', 'const ');
const context = vm.createContext({ Math, String, Number, Array, DAY_MINUTES: 1440, TIMELINE_START_MINUTES: 420 });
vm.runInContext(`${source}\nglobalThis.api = { DEFAULT_DAY_PERIODS, periodSpans, periodIndexAt, periodCountdown, formatClock, changePeriodStart, renamePeriod, serializeDayPeriods, normalizeDayPeriods, isDefaultDayPeriods };`, context);
const { api } = context;
const plain = value => JSON.parse(JSON.stringify(value));
const at = (h, m = 0) => h * 60 + m;

test('periods cover the timeline day from 07:00, the night wraps past midnight', () => {
  const spans = api.periodSpans();
  assert.deepEqual(plain(spans.map(span => [span.key, span.from, span.to])), [
    ['early', 0, 120], ['morning', 120, 300], ['lunch', 300, 420],
    ['afternoon', 420, 660], ['evening', 660, 960], ['rest', 960, 1440],
  ]);
  assert.equal(api.periodIndexAt(at(7)), 0);
  assert.equal(api.periodIndexAt(at(13, 59)), 2);
  assert.equal(api.periodIndexAt(at(23, 30)), 5);
  assert.equal(api.periodIndexAt(at(3)), 5);
  assert.equal(api.periodIndexAt(at(6, 59)), 5);
  assert.equal(api.formatClock(spans[5].end), '07:00');
});

test('countdown of the current period, also across midnight', () => {
  const afternoon = api.periodCountdown(at(15));
  assert.equal(afternoon.period.name, 'Tarde');
  assert.deepEqual([afternoon.elapsed, afternoon.remaining, afternoon.fraction], [60, 180, 0.25]);
  const night = api.periodCountdown(at(1));
  assert.equal(night.period.key, 'rest');
  assert.deepEqual([night.elapsed, night.remaining], [120, 360]);
  assert.equal(api.periodCountdown(at(9)).period.key, 'morning');
  assert.equal(api.periodCountdown(at(8, 59)).remaining, 1);
});

test('configuration: starts must follow the day order and keep 30 minutes per period', () => {
  const base = api.DEFAULT_DAY_PERIODS;
  assert.equal(api.changePeriodStart(base, 0, at(8)).error, 'O dia começa sempre às 07:00.');
  assert.equal(api.changePeriodStart(base, 2, at(8)).error, 'Almoço tem de começar depois de Manhã.');
  assert.match(api.changePeriodStart(base, 1, at(7, 15)).error, /30 minutos/);
  const later = api.changePeriodStart(base, 5, at(1)).periods;
  assert.deepEqual(plain(api.periodSpans(later).slice(4).map(span => [span.from, span.to])), [[660, 1080], [1080, 1440]]);
  assert.equal(api.periodIndexAt(at(0, 30), later), 4);
  assert.equal(api.changePeriodStart(base, 5, at(6, 45)).error, 'Cada período precisa de pelo menos 30 minutos.');
});

test('configuration: names, storage round trip and invalid storage falls back to the default', () => {
  const renamed = api.renamePeriod(api.DEFAULT_DAY_PERIODS, 3, '  Trabalho   focado ');
  assert.equal(renamed[3].name, 'Trabalho focado');
  assert.equal(api.renamePeriod(renamed, 3, '   ')[3].name, 'Tarde');
  const stored = JSON.parse(JSON.stringify(api.serializeDayPeriods(renamed)));
  const restored = api.normalizeDayPeriods(stored);
  assert.equal(restored[3].name, 'Trabalho focado');
  assert.equal(restored[3].icon, 'briefcase-outline');
  assert.equal(api.isDefaultDayPeriods(restored), false);
  assert.equal(api.normalizeDayPeriods([{ start: 900 }]), api.DEFAULT_DAY_PERIODS);
  const broken = stored.map((item, index) => (index === 2 ? { ...item, start: 8 * 60 } : item));
  assert.equal(api.normalizeDayPeriods(broken), api.DEFAULT_DAY_PERIODS);
});
