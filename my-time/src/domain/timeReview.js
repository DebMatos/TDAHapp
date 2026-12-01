// "O meu tempo": o que foi feito, por dia e por semana.
// Conta tarefas concluídas, não minutos. O tempo é um extra: usa o registo
// quando existe e, quando não existe, a duração prevista (marcado como "~").
// Nunca lista o que ficou por fazer.

import { getSessionDurationMs } from './taskSessionModel';
import { shiftDateKey, timelineDayOf } from './tomorrowPlan';
import { TIMELINE_START_MINUTES } from '../constants/timeline';

const MIN_SAMPLE_MINUTES = 5;
const MIN_SAMPLES = 3;
const LEARNING_WINDOW_DAYS = 28;
const NOTEWORTHY_RATIO = 0.2;

const twoDigits = (value) => String(value).padStart(2, '0');
const civilKeyOf = (date) => `${date.getFullYear()}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())}`;
const civilDateOf = (key) => {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day);
};

// Dia da timeline de um instante (antes das 07:00 conta o dia anterior).
const instantDayOf = (iso) => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const minutes = date.getHours() * 60 + date.getMinutes();
  const civil = civilKeyOf(date);
  return minutes < TIMELINE_START_MINUTES ? shiftDateKey(civil, -1) : civil;
};

// Dia da timeline em que uma sessão começou.
export const sessionDayOf = (session) => instantDayOf(session.startedAt);

// Dia a que uma tarefa feita pertence: o dia planeado (fechar tarde não a muda
// de dia); sem data marcada, o dia em que foi concluída.
export const reviewDayOf = (task) =>
  timelineDayOf(task) ?? (task.completedAt ? instantDayOf(task.completedAt) : null);

// Segunda-feira da semana a que o dia pertence.
export const weekStartOf = (day) => {
  const weekday = (civilDateOf(day).getDay() + 6) % 7;
  return shiftDateKey(day, -weekday);
};

const minutesOf = (ms) => Math.round(ms / 60_000);
const visible = (sessions) => sessions.filter((session) => !session.deletedAt);
const plannedOf = (task) => Math.max(0, Number(task.durationMinutes) || 0);

// Minutos registados por tarefa, no total e por dia.
const trackedIndex = (sessions, now) => {
  const total = new Map();
  const byDay = new Map();
  for (const session of visible(sessions)) {
    const minutes = minutesOf(getSessionDurationMs(session, now));
    total.set(session.taskId, (total.get(session.taskId) ?? 0) + minutes);
    const key = `${sessionDayOf(session)}|${session.taskId}`;
    byDay.set(key, (byDay.get(key) ?? 0) + minutes);
  }
  return { total, byDay };
};

// Tempo de uma tarefa feita: o registado, ou o previsto como aproximação
// (o registo não é obrigatório). Com `day`, só conta as sessões desse dia, para
// o tempo de dias diferentes nunca se somar duas vezes.
const doneTime = (task, tracked, day = null) => {
  const real = tracked.total.get(task.id) ?? 0;
  if (real === 0) return { minutes: plannedOf(task), approx: true };
  return { minutes: day ? tracked.byDay.get(`${day}|${task.id}`) ?? 0 : real, approx: false };
};

const doneOn = (tasks, day) => tasks.filter((task) => task.status === 'completed' && reviewDayOf(task) === day);

export const buildDaySummary = ({ tasks, sessions, day, now = new Date().toISOString() }) => {
  const tracked = trackedIndex(sessions, now);
  const done = doneOn(tasks, day)
    .map((task) => ({ task, ...doneTime(task, tracked, day) }))
    .sort((a, b) => String(a.task.startTime ?? '99').localeCompare(String(b.task.startTime ?? '99')));
  const doneIds = new Set(done.map((item) => item.task.id));
  // Também conta o que avançou sem ficar concluído: houve sessão nesse dia.
  const worked = tasks
    .filter((task) => !doneIds.has(task.id) && task.status !== 'abandoned')
    .map((task) => ({ task, minutes: tracked.byDay.get(`${day}|${task.id}`) ?? 0, approx: false }))
    .filter((item) => item.minutes > 0)
    .sort((a, b) => b.minutes - a.minutes);
  return {
    day,
    done,
    worked,
    minutes: [...done, ...worked].reduce((sum, item) => sum + item.minutes, 0),
    approx: done.some((item) => item.approx),
  };
};

// Vista Dia agrupada por categoria: o feito primeiro e, na mesma categoria, o que avançou.
// Ordem: mais tarefas feitas, depois mais tempo.
export const groupDayByCategory = (summary) => {
  const groups = new Map();
  const add = (item, done) => {
    const key = item.task.categoryId ?? 'inbox';
    const group = groups.get(key) ?? { categoryId: key, items: [], done: 0, minutes: 0, approx: false };
    group.items.push({ ...item, done });
    if (done) group.done += 1;
    group.minutes += item.minutes;
    group.approx ||= item.approx;
    groups.set(key, group);
  };
  summary.done.forEach((item) => add(item, true));
  summary.worked.forEach((item) => add(item, false));
  return [...groups.values()].sort((a, b) => b.done - a.done || b.minutes - a.minutes);
};

// Quanto as tarefas de cada categoria costumam demorar face ao previsto.
// Não aparece em "O meu tempo" (que só mostra o que foi feito); fica para
// o "Planear amanhã" poder sugerir durações mais realistas.
// Só tarefas concluídas, com tempo registado e duração prevista, nos últimos 28 dias.
export const buildEstimateLearning = ({ tasks, sessions, untilDay, now = new Date().toISOString() }) => {
  const fromDay = shiftDateKey(untilDay, -(LEARNING_WINDOW_DAYS - 1));
  const tracked = trackedIndex(sessions, now);
  const byCategory = new Map();
  for (const task of tasks) {
    const day = reviewDayOf(task);
    const real = tracked.total.get(task.id) ?? 0;
    if (task.status !== 'completed' || !day || day < fromDay || day > untilDay) continue;
    if (real < MIN_SAMPLE_MINUTES || plannedOf(task) === 0) continue;
    const key = task.categoryId ?? 'inbox';
    const entry = byCategory.get(key) ?? { categoryId: key, samples: 0, planned: 0, real: 0 };
    entry.samples += 1;
    entry.planned += plannedOf(task);
    entry.real += real;
    byCategory.set(key, entry);
  }
  return [...byCategory.values()]
    .filter((entry) => entry.samples >= MIN_SAMPLES)
    .map((entry) => ({ ...entry, ratio: entry.real / entry.planned }))
    .filter((entry) => Math.abs(entry.ratio - 1) >= NOTEWORTHY_RATIO)
    .sort((a, b) => Math.abs(b.ratio - 1) - Math.abs(a.ratio - 1));
};

// Dito como informação útil para planear, não como falha.
export const describeLearning = (entry, categoryName) => {
  const ratio = entry.ratio.toLocaleString('pt-PT', { maximumFractionDigits: 1 });
  return entry.ratio > 1
    ? `${categoryName} costuma levar ${ratio}× o tempo que pões. Vale a pena dar-lhe mais espaço.`
    : `${categoryName} costuma ficar feito mais depressa do que pensas (${Math.round(entry.ratio * 100)}% do tempo).`;
};

// Versão curta para uma linha do "Planear amanhã".
export const describeLearningShort = (entry) => (entry.ratio > 1
  ? `Costuma demorar mais (${entry.ratio.toLocaleString('pt-PT', { maximumFractionDigits: 1 })}×)`
  : `Costuma demorar menos (${Math.round(entry.ratio * 100)}%)`);

export const buildWeekSummary = ({ tasks, sessions, weekStart, today, now = new Date().toISOString() }) => {
  const tracked = trackedIndex(sessions, now);
  const keys = Array.from({ length: 7 }, (_, index) => shiftDateKey(weekStart, index));
  const days = keys.map((day) => ({
    day,
    done: doneOn(tasks, day).length,
    future: day > today,
    today: day === today,
  }));

  const doneTasks = keys.flatMap((day) => doneOn(tasks, day));
  const categories = new Map();
  for (const task of doneTasks) {
    const key = task.categoryId ?? 'inbox';
    const time = doneTime(task, tracked);
    const entry = categories.get(key) ?? { categoryId: key, done: 0, minutes: 0, approx: false };
    entry.done += 1;
    entry.minutes += time.minutes;
    entry.approx ||= time.approx;
    categories.set(key, entry);
  }

  const doneCount = doneTasks.length;
  const best = days.reduce((top, item) => (item.done > (top?.done ?? 0) ? item : top), null);
  const previousDone = Array.from({ length: 7 }, (_, index) => shiftDateKey(weekStart, index - 7))
    .reduce((sum, day) => sum + doneOn(tasks, day).length, 0);
  const sortedCategories = [...categories.values()].sort((a, b) => b.done - a.done || b.minutes - a.minutes);

  // Só destaques positivos: nada aparece quando a comparação seria má.
  // Por ordem de força: progresso face à semana anterior, constância, melhor dia.
  // O ecrã mostra só o primeiro (`highlight`), para não acumular frases.
  const highlights = [];
  const activeDays = days.filter((item) => item.done > 0).length;
  if (doneCount > previousDone && previousDone > 0) {
    highlights.push({ kind: 'more', difference: doneCount - previousDone });
  }
  if (activeDays >= 3) highlights.push({ kind: 'days', count: activeDays });
  // "Melhor dia" só faz sentido quando houve mais do que um dia com tarefas feitas.
  if (best && best.done >= 2 && activeDays >= 2) highlights.push({ kind: 'best', day: best.day, done: best.done });

  return {
    weekStart,
    days,
    doneCount,
    minutes: sortedCategories.reduce((sum, entry) => sum + entry.minutes, 0),
    approx: sortedCategories.some((entry) => entry.approx),
    categories: sortedCategories,
    highlights,
    highlight: highlights[0] ?? null,
  };
};

const capitalize = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const WEEKDAYS_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const WEEKDAYS_LONG = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

export const formatWeekdayShort = (day) => WEEKDAYS_SHORT[civilDateOf(day).getDay()];
export const formatWeekdayLong = (day) => WEEKDAYS_LONG[civilDateOf(day).getDay()];
export const dayOfMonth = (day) => civilDateOf(day).getDate();

export const formatDayLabel = (day, today) => {
  if (day === today) return 'Hoje';
  if (day === shiftDateKey(today, -1)) return 'Ontem';
  return capitalize(new Intl.DateTimeFormat('pt-PT', { weekday: 'long', day: 'numeric', month: 'long' })
    .format(civilDateOf(day)));
};

export const formatWeekLabel = (weekStart, today) => {
  if (weekStart === weekStartOf(today)) return 'Esta semana';
  if (weekStart === shiftDateKey(weekStartOf(today), -7)) return 'Semana passada';
  const format = new Intl.DateTimeFormat('pt-PT', { day: 'numeric', month: 'short' });
  return `${format.format(civilDateOf(weekStart))} – ${format.format(civilDateOf(shiftDateKey(weekStart, 6)))}`;
};

export const describeHighlight = (highlight) => {
  if (highlight.kind === 'best') return `O teu dia com mais tarefas feitas foi ${formatWeekdayLong(highlight.day)}: ${highlight.done}.`;
  if (highlight.kind === 'more') return `Mais ${highlight.difference} do que na semana anterior.`;
  return `Fizeste tarefas em ${highlight.count} dias.`;
};

export const describeDone = (count) =>
  (count === 1 ? 'Fizeste 1 tarefa' : `Fizeste ${count} tarefas`);
