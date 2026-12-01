import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import vm from 'node:vm';

const read = path => fs.readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')
  .replace(/^import[\s\S]*?from ['"][^'"]+['"];\s*/gm, '')
  .replaceAll('export const ', 'const ');
const context = vm.createContext({
  Date, Math, Map, Set, Intl, Number, String, Error, TypeError, RangeError, Array, TIMELINE_START_MINUTES: 7 * 60,
});
vm.runInContext([
  read('domain/taskSessionModel.js'),
  read('domain/tomorrowPlan.js'),
  read('domain/timeReview.js'),
  `globalThis.api = { buildDaySummary, buildWeekSummary, groupDayByCategory, buildEstimateLearning, describeLearning, describeLearningShort,
    describeHighlight, describeDone, sessionDayOf, reviewDayOf, weekStartOf, formatDayLabel, formatWeekLabel,
    formatWeekdayShort };`,
].join('\n'), context);
const { api } = context;
const plain = value => JSON.parse(JSON.stringify(value));

const at = (day, time) => {
  const [y, m, d] = day.split('-').map(Number);
  const [h, min] = time.split(':').map(Number);
  return new Date(y, m - 1, d, h, min).toISOString();
};
const session = (id, taskId, day, start, end, extra = {}) =>
  ({ id, taskId, startedAt: at(day, start), endedAt: end === null ? null : at(day, end), deletedAt: null, ...extra });
const task = (id, date, startTime, extra = {}) =>
  ({ id, title: id, date, startTime, durationMinutes: 30, status: 'completed', categoryId: 'study', ...extra });

const day = '2026-12-01';
const now = at('2026-12-01', '20:00');

test('day: what was done, with real time when tracked and planned time otherwise', () => {
  const summary = api.buildDaySummary({
    tasks: [
      task('Go', day, '09:00', { durationMinutes: 60 }),
      task('Loiça', day, '08:00', { durationMinutes: 15, categoryId: 'home' }),
      task('Banco', day, '11:00', { status: 'pending' }),
      task('Desistida', day, '12:00', { status: 'abandoned' }),
      task('Ontem', '2026-11-30', '09:00'),
    ],
    sessions: [
      session('a', 'Go', day, '09:05', '10:25'),
      session('x', 'Go', day, '13:00', '14:00', { deletedAt: at(day, '15:00') }),
    ],
    day, now,
  });
  assert.deepEqual(plain(summary.done.map(item => [item.task.title, item.minutes, item.approx])), [
    ['Loiça', 15, true], ['Go', 80, false],
  ]);
  assert.deepEqual(plain(summary.worked), []);
  assert.equal(summary.minutes, 95);
  assert.equal(summary.approx, true);
});

test('day: progress on unfinished tasks also counts, never what is missing', () => {
  const summary = api.buildDaySummary({
    tasks: [task('Tese', '2026-12-05', '10:00', { status: 'pending' }), task('Banco', day, '11:00', { status: 'pending' })],
    sessions: [session('s', 'Tese', day, '15:00', '15:50'), session('n', 'Tese', '2026-12-02', '01:00', '01:10')],
    day, now,
  });
  assert.equal(summary.done.length, 0);
  assert.deepEqual(plain(summary.worked.map(item => [item.task.title, item.minutes])), [['Tese', 60]]);
});

test('week: tasks done per day, categories with approximate time and positive highlights', () => {
  const week = '2026-11-30';
  const summary = api.buildWeekSummary({
    tasks: [
      task('a', '2026-11-30', '09:00'),
      task('b', '2026-11-30', '10:00'),
      task('c', '2026-11-30', '11:00', { categoryId: 'home', durationMinutes: 20 }),
      task('d', '2026-12-01', '09:00'),
      task('e', '2026-12-02', '09:00', { status: 'pending' }),
      task('f', '2026-12-03', '09:00'),
      task('old', '2026-11-24', '09:00'),
    ],
    sessions: [session('s', 'a', '2026-11-30', '09:00', '10:15')],
    weekStart: week, today: '2026-12-03', now,
  });
  assert.deepEqual(plain(summary.days.map(item => [item.day, item.done, item.future, item.today])), [
    ['2026-11-30', 3, false, false], ['2026-12-01', 1, false, false], ['2026-12-02', 0, false, false],
    ['2026-12-03', 1, false, true], ['2026-12-04', 0, true, false], ['2026-12-05', 0, true, false],
    ['2026-12-06', 0, true, false],
  ]);
  assert.equal(summary.doneCount, 5);
  assert.deepEqual(plain(summary.categories), [
    { categoryId: 'study', done: 4, minutes: 165, approx: true },
    { categoryId: 'home', done: 1, minutes: 20, approx: true },
  ]);
  assert.deepEqual(plain(summary.highlights.map(item => api.describeHighlight(item))), [
    'Mais 4 do que na semana anterior.',
    'Fizeste tarefas em 3 dias.',
    'O teu dia com mais tarefas feitas foi segunda: 3.',
  ]);
  assert.equal(summary.highlight.kind, 'more');
});

test('week: no comparison or highlight when it would feel bad', () => {
  const summary = api.buildWeekSummary({
    tasks: [
      task('a', '2026-11-23', '09:00'), task('b', '2026-11-24', '09:00'), task('c', '2026-11-25', '09:00'),
      task('d', '2026-12-01', '09:00'),
    ],
    sessions: [], weekStart: '2026-11-30', today: '2026-12-01', now,
  });
  assert.equal(summary.doneCount, 1);
  assert.deepEqual(plain(summary.highlights), []);
  const single = api.buildWeekSummary({
    tasks: [task('a', '2026-12-01', '09:00'), task('b', '2026-12-01', '10:00')],
    sessions: [], weekStart: '2026-11-30', today: '2026-12-01', now,
  });
  assert.deepEqual(plain(single.highlights), []);
  assert.equal(single.highlight, null);
  assert.equal(api.describeDone(1), 'Fizeste 1 tarefa');
  assert.equal(api.describeDone(7), 'Fizeste 7 tarefas');
});

test('learning needs three completed samples and a real difference; phrased as advice', () => {
  const tasks = [];
  const sessions = [];
  for (const [index, date] of ['2026-11-20', '2026-11-24', '2026-11-28'].entries()) {
    tasks.push(task(`s${index}`, date, '09:00'));
    sessions.push(session(`s${index}`, `s${index}`, date, '09:00', '10:00'));
    tasks.push(task(`h${index}`, date, '12:00', { categoryId: 'home' }));
    sessions.push(session(`h${index}`, `h${index}`, date, '12:00', '12:32'));
  }
  tasks.push(task('r1', '2026-11-28', '15:00', { categoryId: 'read' }));
  sessions.push(session('r1', 'r1', '2026-11-28', '15:00', '17:00'));
  tasks.push(task('old', '2026-10-01', '09:00'));
  sessions.push(session('old', 'old', '2026-10-01', '09:00', '15:00'));

  const learning = api.buildEstimateLearning({ tasks, sessions, untilDay: '2026-11-30', now });
  assert.deepEqual(plain(learning.map(item => [item.categoryId, item.samples, item.ratio])), [['study', 3, 2]]);
  assert.equal(api.describeLearning(learning[0], 'Estudo'),
    'Estudo costuma levar 2× o tempo que pões. Vale a pena dar-lhe mais espaço.');
  assert.match(api.describeLearning({ ratio: 0.5, samples: 4 }, 'Casa'), /mais depressa do que pensas \(50% do tempo\)/);
});

test('days and labels', () => {
  assert.equal(api.sessionDayOf(session('n', 't', '2026-12-02', '01:30', '02:00')), day);
  assert.equal(api.weekStartOf('2026-12-06'), '2026-11-30');
  assert.equal(api.formatDayLabel(day, day), 'Hoje');
  assert.equal(api.formatDayLabel('2026-11-30', day), 'Ontem');
  assert.match(api.formatDayLabel('2026-11-28', day), /^Sábado, 28 de novembro/);
  assert.equal(api.formatWeekLabel('2026-11-30', day), 'Esta semana');
  assert.equal(api.formatWeekLabel('2026-11-23', day), 'Semana passada');
  assert.equal(api.formatWeekdayShort('2026-11-30'), 'Seg');
});

test('day: a task closed late counts on its planned day; without a date, on the day it was completed', () => {
  const tasks = [
    task('Fechada hoje', '2026-11-30', '18:00', { completedAt: at(day, '09:00') }),
    task('Sem data', null, null, { completedAt: at(day, '10:00') }),
    task('Sem data de madrugada', null, null, { completedAt: at('2026-12-02', '01:00') }),
  ];
  assert.equal(api.reviewDayOf(tasks[0]), '2026-11-30');
  const summary = api.buildDaySummary({ tasks, sessions: [], day, now });
  assert.deepEqual(plain(summary.done.map(item => item.task.title)), ['Sem data', 'Sem data de madrugada']);
});

test('day: time worked on other days is not counted again on the day it was done', () => {
  const tasks = [task('Tese', day, '09:00', { durationMinutes: 120 })];
  const sessions = [session('a', 'Tese', '2026-11-30', '15:00', '16:00'), session('b', 'Tese', day, '09:00', '09:40')];
  const today = api.buildDaySummary({ tasks, sessions, day, now });
  assert.deepEqual(plain(today.done.map(item => [item.minutes, item.approx])), [[40, false]]);
  const yesterday = api.buildDaySummary({ tasks, sessions, day: '2026-11-30', now });
  assert.deepEqual(plain(yesterday.worked.map(item => [item.task.title, item.minutes])), [['Tese', 60]]);
});

test('learning has a short form for the planner rows', () => {
  assert.equal(api.describeLearningShort({ ratio: 1.5 }), 'Costuma demorar mais (1,5×)');
  assert.equal(api.describeLearningShort({ ratio: 0.7 }), 'Costuma demorar menos (70%)');
});

test('day: grouped by category, done first, progress in the same group', () => {
  const summary = api.buildDaySummary({
    tasks: [
      task('Go', day, '09:00', { durationMinutes: 60 }),
      task('Loiça', day, '08:00', { durationMinutes: 15, categoryId: 'home' }),
      task('Roupa', day, '10:00', { durationMinutes: 20, categoryId: 'home' }),
      task('Tese', '2026-12-05', '10:00', { status: 'pending' }),
    ],
    sessions: [session('a', 'Go', day, '09:00', '09:50'), session('t', 'Tese', day, '15:00', '15:30')],
    day, now,
  });
  const groups = api.groupDayByCategory(summary);
  assert.deepEqual(plain(groups.map(group => [group.categoryId, group.done, group.minutes, group.approx,
    group.items.map(item => [item.task.title, item.done])])), [
    ['home', 2, 35, true, [['Loiça', true], ['Roupa', true]]],
    ['study', 1, 80, false, [['Go', true], ['Tese', false]]],
  ]);
});
