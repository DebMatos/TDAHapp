import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../src/domain/tomorrowPlan.js', import.meta.url), 'utf8')
  .replace(/^import[\s\S]*?from ['"][^'"]+['"];\s*/gm, '')
  .replaceAll('export const ', 'const ');
const context = vm.createContext({ Date, Math, Map, Intl, Number, String, TIMELINE_START_MINUTES: 7 * 60 });
vm.runInContext(source + `
globalThis.api = { buildTomorrowProposal, findProposalOverlaps, timelineTodayKey, timelineDayOf,
  shiftDateKey, proposalSize, describeTargetDay, formatTargetDay, describeSourceDay, isPlanApplied };`, context);
const { api } = context;

const task = (id, date, startTime, extra = {}) => ({
  id, title: id, date, startTime, durationMinutes: 30, status: 'pending', ...extra,
});

// Terça 2026-12-01 planeada a partir de segunda 2026-11-30.
const today = '2026-11-30';
const target = '2026-12-01';

test('copies the same weekday of last week and keeps times', () => {
  const proposal = api.buildTomorrowProposal({
    tasks: [
      task('Ginásio', '2026-11-24', '08:00', { status: 'completed' }),
      task('Estudar Go', '2026-11-24', '21:00'),
      task('Abandonada', '2026-11-24', '10:00', { status: 'abandoned' }),
      task('Outro dia', '2026-11-25', '09:00'),
    ],
    targetDay: target, todayDay: today,
  });
  assert.equal(proposal.weekDay, '2026-11-24');
  assert.deepEqual(proposal.weekCopies.map(item => [item.title, item.date, item.startTime, item.selected]), [
    ['Ginásio', target, '08:00', true],
    ['Estudar Go', target, '21:00', true],
  ]);
});

test('uses the real duration only for completed tasks with tracked time', () => {
  const proposal = api.buildTomorrowProposal({
    tasks: [
      task('Feita', '2026-11-24', '08:00', { status: 'completed' }),
      task('Pendente', '2026-11-24', '09:00'),
      task('Pouco', '2026-11-24', '10:00', { status: 'completed' }),
    ],
    targetDay: target, todayDay: today,
    trackedMinutes: new Map([['Feita', 47], ['Pendente', 80], ['Pouco', 2]]),
  });
  assert.deepEqual(proposal.weekCopies.map(item => [item.title, item.durationMinutes, item.realMinutes]), [
    ['Feita', 45, 45], ['Pendente', 30, null], ['Pouco', 30, null],
  ]);
});

test('lists pending tasks of today separately and unselected', () => {
  const proposal = api.buildTomorrowProposal({
    tasks: [
      task('Ginásio', '2026-11-24', '08:00'),
      task('ginásio', today, '18:00'),
      task('Ligar ao banco', today, '11:00'),
      task('Feita hoje', today, '12:00', { status: 'completed' }),
    ],
    targetDay: target, todayDay: today,
  });
  assert.deepEqual(proposal.leftover.map(item => [item.title, item.date, item.selected, item.repeats, item.kind]), [
    ['Ligar ao banco', target, false, false, 'move'],
    ['ginásio', target, false, true, 'move'],
  ]);
});

test('skips anything already planned for the target day', () => {
  const proposal = api.buildTomorrowProposal({
    tasks: [
      task('Ginásio', '2026-11-24', '08:00'),
      task('Ler', today, '22:00'),
      task('GINÁSIO', target, '19:00'),
      task('Ler', target, '23:00'),
    ],
    targetDay: target, todayDay: today,
  });
  assert.equal(api.proposalSize(proposal), 0);
  assert.equal(proposal.alreadyPlanned.length, 2);
  // Continuam visíveis, ligadas à tarefa que já está no dia, e não vêm marcadas.
  assert.deepEqual(proposal.weekCopies.map(item => [item.title, item.planned?.startTime, item.selected]), [['Ginásio', '19:00', false]]);
  assert.deepEqual(proposal.leftover.map(item => [item.title, item.planned?.startTime]), [['Ler', '23:00']]);
  assert.deepEqual(proposal.otherPlanned, []);
  assert.equal(api.isPlanApplied(proposal), true);
});

test('the timeline day starts at 07:00, also when copying after midnight', () => {
  assert.equal(api.timelineDayOf(task('x', '2026-11-25', '01:30')), '2026-11-24');
  assert.equal(api.timelineTodayKey(new Date(2026, 10, 30, 6, 59)), '2026-11-29');
  assert.equal(api.timelineTodayKey(new Date(2026, 10, 30, 7, 0)), today);
  const proposal = api.buildTomorrowProposal({
    tasks: [task('Noite', '2026-11-25', '01:30'), task('Tarde', today, '02:00')],
    targetDay: target, todayDay: today,
  });
  // Terça às 01:30 da timeline é quarta no calendário.
  assert.deepEqual(proposal.weekCopies.map(item => [item.date, item.startTime]), [['2026-12-02', '01:30']]);
  assert.deepEqual(proposal.leftover.map(item => item.date), []);
  const late = api.buildTomorrowProposal({
    tasks: [task('Tarde', '2026-12-01', '02:00')],
    targetDay: target, todayDay: today,
  });
  assert.deepEqual(late.leftover.map(item => item.date), ['2026-12-02']);
});

test('month boundaries and overlaps', () => {
  assert.equal(api.shiftDateKey('2026-03-01', -7), '2026-02-22');
  const proposal = api.buildTomorrowProposal({
    tasks: [
      task('A', '2026-11-24', '09:00', { durationMinutes: 60 }),
      task('B', '2026-11-24', '09:30'),
      task('C', '2026-11-24', '11:00'),
      task('Marcada', target, '11:15'),
    ],
    targetDay: target, todayDay: today,
  });
  const overlaps = api.findProposalOverlaps(proposal.weekCopies, proposal.alreadyPlanned);
  assert.equal(overlaps.get('week:A'), 'B');
  assert.equal(overlaps.get('week:B'), 'A');
  assert.equal(overlaps.get('week:C'), 'Marcada');
});

test('describes the target day', () => {
  assert.match(api.describeTargetDay(target, today), /^Amanhã, terça-feira/);
});

test('formats the target date without repeating the relative day', () => {
  assert.match(api.formatTargetDay(target), /^Terça-feira, \d+ de /);
});

test('combines last week and the previous day; pending tasks of today only move', () => {
  const proposal = api.buildTomorrowProposal({
    tasks: [
      task('Semana', '2026-11-24', '08:00'),
      task('semana', today, '08:30', { status: 'completed' }),
      task('Feita hoje', today, '09:00', { status: 'completed' }),
      task('Por fazer', today, '11:00'),
      task('Desistida', today, '12:00', { status: 'abandoned' }),
      task('Extra', target, '20:00'),
    ],
    targetDay: target, todayDay: today,
  });
  assert.equal(proposal.dayBefore, today);
  assert.deepEqual(proposal.weekCopies.map(item => [item.title, item.selected]), [['Semana', true]]);
  assert.deepEqual(proposal.dayCopies.map(item => [item.title, item.date, item.kind, item.selected, item.repeats]), [
    ['semana', target, 'copy', false, true],
    ['Feita hoje', target, 'copy', false, false],
  ]);
  assert.deepEqual(proposal.leftover.map(item => [item.title, item.repeats]), [['Por fazer', false]]);
  assert.deepEqual(proposal.otherPlanned.map(task => task.title), ['Extra']);
  assert.equal(api.isPlanApplied(proposal), false);
  assert.equal(api.proposalSize(proposal), 2);
  assert.equal(api.describeSourceDay(proposal.dayBefore, today), 'Hoje');
  assert.equal(api.describeSourceDay('2026-11-29', today), 'Ontem');
});
