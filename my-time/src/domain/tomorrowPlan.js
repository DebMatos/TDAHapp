// Proposta para o dia seguinte, sem IA: copia o mesmo dia da semana passada
// (ou o dia anterior) e lista à parte o que ficou por fazer hoje. Nada é criado aqui; o ecrã
// aplica só o que a pessoa escolher.

import { TIMELINE_START_MINUTES } from '../constants/timeline';
const DAY_MS = 24 * 60 * 60 * 1000;
const MIN_REAL_MINUTES = 5;

const pad = (value) => String(value).padStart(2, '0');

const keyToDate = (key) => {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day);
};

const dateToKey = (date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

export const shiftDateKey = (key, days) => {
  const date = keyToDate(key);
  date.setDate(date.getDate() + days);
  return dateToKey(date);
};

const toMinutes = (time) => {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(time ?? ''));
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
};

// O dia da timeline começa às 07:00: uma tarefa às 01:00 de quarta pertence a terça.
export const timelineDayOf = (task) => {
  const minutes = toMinutes(task?.startTime);
  if (!task?.date || minutes === null) return null;
  return minutes < TIMELINE_START_MINUTES ? shiftDateKey(task.date, -1) : task.date;
};

// Minutos desde o início do dia da timeline, para ordenar e detetar sobreposições.
const timelineMinutes = (task) => {
  const minutes = toMinutes(task.startTime);
  return minutes < TIMELINE_START_MINUTES ? minutes + 24 * 60 : minutes;
};

const sameTitle = (a, b) =>
  a.trim().toLocaleLowerCase('pt-PT') === b.trim().toLocaleLowerCase('pt-PT');

const roundToFive = (minutes) => Math.max(MIN_REAL_MINUTES, Math.round(minutes / 5) * 5);

// Hoje na timeline: antes das 07:00 ainda conta como o dia anterior.
export const timelineTodayKey = (now = new Date()) => {
  const date = new Date(now);
  if (date.getHours() * 60 + date.getMinutes() < TIMELINE_START_MINUTES) {
    date.setDate(date.getDate() - 1);
  }
  return dateToKey(date);
};

/**
 * @param tasks       todas as tarefas locais
 * @param targetDay   dia da timeline a planear (YYYY-MM-DD)
 * @param todayDay    dia da timeline de hoje (YYYY-MM-DD)
 * @param trackedMinutes  Map taskId -> minutos registados (sessões)
 *
 * Junta duas fontes que se podem combinar: o mesmo dia da semana passada
 * (marcado por omissão) e o dia anterior (desmarcado). Sugestões que já estão
 * no dia não desaparecem: ficam com `planned` para se ver o que foi aplicado.
 */
export const PLAN_SOURCE_OFFSETS = { week: -7, day: -1 };

export const planSourceDay = (targetDay, source = 'week') =>
  shiftDateKey(targetDay, PLAN_SOURCE_OFFSETS[source] ?? PLAN_SOURCE_OFFSETS.week);

export const buildTomorrowProposal = ({ tasks, targetDay, todayDay, trackedMinutes = new Map() }) => {
  const weekDay = planSourceDay(targetDay, 'week');
  const dayBefore = planSourceDay(targetDay, 'day');
  // O que ficou pendente hoje muda de dia; nunca aparece também como cópia.
  const movesLeftovers = todayDay !== targetDay;
  const isLeftover = (task) => movesLeftovers && timelineDayOf(task) === todayDay && task.status === 'pending';
  const scheduled = tasks.filter((task) => timelineDayOf(task) !== null);
  const alreadyPlanned = scheduled.filter((task) =>
    timelineDayOf(task) === targetDay && task.status !== 'abandoned');
  const plannedFor = (title) => alreadyPlanned.find((task) => sameTitle(task.title, title)) ?? null;

  const copiesFrom = (sourceDay, source, selectedByDefault) => {
    const offset = Math.round((keyToDate(targetDay) - keyToDate(sourceDay)) / DAY_MS);
    return scheduled
      .filter((task) => timelineDayOf(task) === sourceDay && task.status !== 'abandoned' && !isLeftover(task))
      .map((task) => {
        const planned = Math.max(1, Number(task.durationMinutes) || 30);
        const tracked = trackedMinutes.get(task.id) ?? 0;
        // A duração real só substitui a prevista quando a tarefa foi mesmo feita.
        const real = task.status === 'completed' && tracked >= MIN_REAL_MINUTES ? roundToFive(tracked) : null;
        const inDay = plannedFor(task.title);
        return {
          id: `${source}:${task.id}`,
          kind: 'copy',
          source,
          sourceTask: task,
          title: task.title,
          date: shiftDateKey(task.date, offset),
          startTime: task.startTime,
          durationMinutes: real ?? planned,
          plannedMinutes: planned,
          realMinutes: real,
          planned: inDay,
          selected: selectedByDefault && !inDay,
        };
      });
  };

  const weekCopies = copiesFrom(weekDay, 'week', true);
  const dayCopies = weekDay === dayBefore ? [] : copiesFrom(dayBefore, 'day', false)
    .map((item) => ({ ...item, repeats: weekCopies.some((other) => sameTitle(other.title, item.title)) }));

  const leftover = scheduled
    .filter(isLeftover)
    .map((task) => {
      const duration = Math.max(1, Number(task.durationMinutes) || 30);
      return {
        id: `today:${task.id}`,
        kind: 'move',
        source: 'leftover',
        sourceTask: task,
        title: task.title,
        date: shiftDateKey(task.date, Math.round((keyToDate(targetDay) - keyToDate(todayDay)) / DAY_MS)),
        startTime: task.startTime,
        durationMinutes: duration,
        plannedMinutes: duration,
        realMinutes: null,
        planned: plannedFor(task.title),
        // Escolhes tu o que passa.
        selected: false,
        repeats: [...weekCopies, ...dayCopies].some((item) => sameTitle(item.title, task.title)),
      };
    });

  const suggestions = [...weekCopies, ...dayCopies, ...leftover];
  const matched = new Set(suggestions.map((item) => item.planned?.id).filter(Boolean));
  const byTime = (a, b) => timelineMinutes(a) - timelineMinutes(b);
  return {
    targetDay,
    weekDay,
    dayBefore,
    weekCopies: weekCopies.sort(byTime),
    dayCopies: dayCopies.sort(byTime),
    leftover: leftover.sort(byTime),
    alreadyPlanned: alreadyPlanned.sort(byTime),
    // Tarefas do dia que não correspondem a nenhuma sugestão.
    otherPlanned: alreadyPlanned.filter((task) => !matched.has(task.id)),
  };
};

const pending = (items) => items.filter((item) => !item.planned);

// Sugestões por aplicar para o aviso da noite: semana passada e o que ficou por fazer.
export const proposalSize = (proposal) =>
  pending(proposal.weekCopies).length + pending(proposal.leftover).length;

// O plano conta como aplicado quando há sugestões e todas as da semana passada já estão no dia.
export const isPlanApplied = (proposal) => {
  const all = [...proposal.weekCopies, ...proposal.dayCopies, ...proposal.leftover];
  return all.some((item) => item.planned) && pending(proposal.weekCopies).length === 0;
};

// Para cada item escolhido, a primeira tarefa (escolhida ou já marcada) com que choca.
export const findProposalOverlaps = (items, alreadyPlanned = []) => {
  const span = (item) => {
    const start = timelineMinutes(item);
    return [start, start + Math.max(1, Number(item.durationMinutes) || 30)];
  };
  const overlaps = new Map();
  const others = [...alreadyPlanned, ...items];
  for (const item of items) {
    const [start, end] = span(item);
    const clash = others.find((other) => {
      if (other === item || other.id === item.sourceTask?.id) return false;
      const [otherStart, otherEnd] = span(other);
      return start < otherEnd && otherStart < end;
    });
    if (clash) overlaps.set(item.id, clash.title);
  }
  return overlaps;
};

export const describeTargetDay = (targetDay, todayDay) => {
  const diff = Math.round((keyToDate(targetDay) - keyToDate(todayDay)) / DAY_MS);
  const label = new Intl.DateTimeFormat('pt-PT', { weekday: 'long', day: 'numeric', month: 'long' })
    .format(keyToDate(targetDay));
  return diff === 1 ? `Amanhã, ${label}` : diff === 0 ? `Hoje, ${label}` : label;
};

// Data do dia planeado, sem "Amanhã" (o título do ecrã já o diz): "Terça-feira, 2 de dezembro".
export const formatTargetDay = (targetDay) => {
  const label = new Intl.DateTimeFormat('pt-PT', { weekday: 'long', day: 'numeric', month: 'long' })
    .format(keyToDate(targetDay));
  return label.charAt(0).toLocaleUpperCase('pt-PT') + label.slice(1);
};

// Nome do dia de origem para o seletor e o título da secção.
export const describeSourceDay = (sourceDay, todayDay) => {
  const diff = Math.round((keyToDate(sourceDay) - keyToDate(todayDay)) / DAY_MS);
  return diff === 0 ? 'Hoje' : diff === -1 ? 'Ontem' : 'Dia anterior';
};
