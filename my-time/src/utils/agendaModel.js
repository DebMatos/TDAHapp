import { addDays, getDateKey } from './date';
import { getTimelineDate } from './timelineDate';

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const MONTHS = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
];
const WEEKDAYS = [
  'Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira',
  'Quinta-feira', 'Sexta-feira', 'Sábado',
];

export const dateFromKey = value => {
  const match = typeof value === 'string' && /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return getDateKey(date) === value ? date : null;
};

export const getAgendaTaskWindow = task => {
  const date = dateFromKey(task?.date);
  const time = typeof task?.startTime === 'string' && /^(\d{2}):(\d{2})$/.exec(task.startTime);
  if (!date || !time) return null;
  const hours = Number(time[1]);
  const minutes = Number(time[2]);
  if (hours > 23 || minutes > 59) return null;
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate(), hours, minutes);
  const durationMinutes = Math.max(1, Number(task.durationMinutes) || 30);
  const end = new Date(start.getTime() + durationMinutes * MINUTE_MS);
  const timelineDate = getTimelineDate(start);
  return { task, start, end, durationMinutes, timelineDate, timelineDateKey: getDateKey(timelineDate) };
};

export const formatAgendaDayLabel = (dateKey, nowValue = new Date()) => {
  const date = dateFromKey(dateKey);
  const now = nowValue instanceof Date ? nowValue : new Date(nowValue);
  if (!date || Number.isNaN(now.getTime())) return dateKey;
  const today = getTimelineDate(now);
  if (dateKey === getDateKey(today)) return 'Hoje';
  if (dateKey === getDateKey(addDays(today, 1))) return 'Amanhã';
  return `${WEEKDAYS[date.getDay()]}, ${date.getDate()} de ${MONTHS[date.getMonth()]}`;
};

const formatDistance = minutes => {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return `${hours}h${remainder ? ` ${remainder}m` : ''}`;
};

export const formatAgendaIndicator = (window, nowValue = new Date()) => {
  const now = nowValue instanceof Date ? nowValue : new Date(nowValue);
  if (!window || Number.isNaN(now.getTime())) return null;
  if (window.start.getTime() <= now.getTime() && window.end.getTime() > now.getTime()) {
    const minutes = Math.max(1, Math.ceil((window.end.getTime() - now.getTime()) / MINUTE_MS));
    return { phase: 'current', label: `Faltam ${formatDistance(minutes)}`, minutes };
  }
  if (window.start.getTime() <= now.getTime()) return null;
  const distanceMs = window.start.getTime() - now.getTime();
  const minutes = Math.max(1, Math.ceil(distanceMs / MINUTE_MS));
  if (distanceMs >= DAY_MS) {
    const days = Math.max(1, Math.ceil(distanceMs / DAY_MS));
    return { phase: 'upcoming', label: `Daqui a ${days} ${days === 1 ? 'dia' : 'dias'}`, minutes };
  }
  return { phase: 'upcoming', label: `Daqui a ${formatDistance(minutes)}`, minutes };
};

const compareWindows = (left, right) =>
  left.start.getTime() - right.start.getTime() || String(left.task.id).localeCompare(String(right.task.id));

export const getUpcomingAgendaSections = (tasks, nowValue = new Date()) => {
  const now = nowValue instanceof Date ? nowValue : new Date(nowValue);
  if (Number.isNaN(now.getTime())) return [];
  const windows = (Array.isArray(tasks) ? tasks : [])
    .filter(task => (task.status ?? 'pending') === 'pending')
    .map(getAgendaTaskWindow)
    .filter(window => window && window.end.getTime() > now.getTime())
    .sort(compareWindows);
  const current = windows.filter(window => window.start.getTime() <= now.getTime()).at(-1);
  const next = windows.find(window => window.start.getTime() > now.getTime());
  const groups = new Map();
  windows.forEach(window => {
    const indicator = formatAgendaIndicator(window, now);
    const item = {
      ...window,
      indicator: indicator && {
        ...indicator,
        emphasis: window === current ? 'current' : window === next ? 'next' : 'quiet',
      },
    };
    const group = groups.get(window.timelineDateKey) ?? [];
    group.push(item);
    groups.set(window.timelineDateKey, group);
  });
  return [...groups.entries()].map(([key, data]) => ({
    key,
    title: formatAgendaDayLabel(key, now),
    data,
  }));
};

export const getAgendaTasksForDate = (tasks, timelineDateValue) => {
  const selected = timelineDateValue instanceof Date ? timelineDateValue : dateFromKey(timelineDateValue);
  if (!selected || Number.isNaN(selected.getTime())) return [];
  const key = getDateKey(selected);
  return (Array.isArray(tasks) ? tasks : [])
    .map(getAgendaTaskWindow)
    .filter(window => window?.timelineDateKey === key)
    .sort(compareWindows);
};

