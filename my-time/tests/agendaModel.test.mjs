import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const read = path => fs.readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
const date = await import(`data:text/javascript;base64,${Buffer.from(read('utils/date.js')).toString('base64')}`);
const timelineSource = read('utils/timelineDate.js')
  .replace(/import[\s\S]*?from '..\/constants\/timeline';/, 'const TIMELINE_START_HOUR = 7, TIMELINE_START_MINUTES = 420;');
const timeline = await import(`data:text/javascript;base64,${Buffer.from(timelineSource).toString('base64')}`);
const source = read('utils/agendaModel.js')
  .replace(/^import .*;$/gm, '')
  .replaceAll('export const ', 'const ');
const agenda = new Function('addDays', 'getDateKey', 'getTimelineDate',
  `${source}; return { dateFromKey, getAgendaTaskWindow, formatAgendaDayLabel, formatAgendaIndicator, getUpcomingAgendaSections, getAgendaTasksForDate };`)(
    date.addDays, date.getDateKey, timeline.getTimelineDate,
  );

const task = (id, dateValue, startTime, overrides = {}) => ({
  id,
  title: id,
  date: dateValue,
  startTime,
  durationMinutes: 30,
  status: 'pending',
  ...overrides,
});

test('filtra estados terminados e intervalos passados, preservando tarefas em curso', () => {
  const sections = agenda.getUpcomingAgendaSections([
    task('past', '2026-11-29', '09:00'),
    task('current', '2026-11-29', '10:45', { durationMinutes: 60 }),
    task('future', '2026-11-29', '12:00'),
    task('completed', '2026-11-29', '13:00', { status: 'completed' }),
    task('abandoned', '2026-11-29', '14:00', { status: 'abandoned' }),
  ], new Date(2026, 10, 29, 11, 0));

  assert.deepEqual(sections.flatMap(section => section.data.map(item => item.task.id)), ['current', 'future']);
  assert.equal(sections[0].data[0].indicator.label, 'Faltam 45 min');
  assert.equal(sections[0].data[0].indicator.emphasis, 'current');
  assert.equal(sections[0].data[1].indicator.label, 'Daqui a 1h');
  assert.equal(sections[0].data[1].indicator.emphasis, 'next');
});

test('ordena e agrupa pelo dia 07:00–07:00, incluindo tarefas depois da meia-noite', () => {
  const sections = agenda.getUpcomingAgendaSections([
    task('tomorrow-late', '2026-11-30', '08:00'),
    task('overnight', '2026-11-30', '01:00'),
    task('today', '2026-11-29', '23:00'),
  ], new Date(2026, 10, 29, 20, 0));

  assert.deepEqual(sections.map(section => [section.key, section.data.map(item => item.task.id)]), [
    ['2026-11-29', ['today', 'overnight']],
    ['2026-11-30', ['tomorrow-late']],
  ]);
  assert.equal(sections[0].title, 'Hoje');
  assert.equal(sections[1].title, 'Amanhã');
});

test('consulta por data inclui todos os estados e ordena cronologicamente', () => {
  const result = agenda.getAgendaTasksForDate([
    task('completed', '2026-11-30', '02:00', { status: 'completed' }),
    task('pending', '2026-11-29', '22:00'),
    task('abandoned', '2026-11-29', '21:00', { status: 'abandoned' }),
    task('other-day', '2026-11-30', '08:00'),
  ], '2026-11-29');

  assert.deepEqual(result.map(item => item.task.id), ['abandoned', 'pending', 'completed']);
});

test('calcula indicadores em minutos, horas e dias', () => {
  const now = new Date(2026, 10, 29, 10, 0);
  const window = (dateValue, startTime, durationMinutes = 30) =>
    agenda.getAgendaTaskWindow(task('indicator', dateValue, startTime, { durationMinutes }));

  assert.equal(agenda.formatAgendaIndicator(window('2026-11-29', '10:15'), now).label, 'Daqui a 15 min');
  assert.equal(agenda.formatAgendaIndicator(window('2026-11-29', '11:20'), now).label, 'Daqui a 1h 20m');
  assert.equal(agenda.formatAgendaIndicator(window('2026-12-01', '10:00'), now).label, 'Daqui a 2 dias');
  assert.equal(agenda.formatAgendaIndicator(window('2026-11-29', '09:50', 35), now).label, 'Faltam 25 min');
});

test('gera cabeçalhos portugueses estáveis para datas futuras', () => {
  assert.equal(
    agenda.formatAgendaDayLabel('2026-11-30', new Date(2026, 10, 28, 12, 0)),
    'Segunda-feira, 30 de novembro',
  );
});
