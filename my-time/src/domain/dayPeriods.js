// Períodos do dia: uma só definição para a faixa colorida da timeline, os
// pontos das horas e o indicador do cabeçalho. Hoje fixos; mais tarde
// configuráveis (horas de início e nomes), mantendo o início do dia às 07:00.

import { DAY_MINUTES, TIMELINE_START_MINUTES } from '../constants/timeline';

// `start` em minutos do relógio. O último período (noite) fecha o dia da timeline.
export const DEFAULT_DAY_PERIODS = [
  { key: 'early', name: 'Início do dia', start: 7 * 60, icon: 'partly-sunny-outline' },
  { key: 'morning', name: 'Manhã', start: 9 * 60, icon: 'sunny-outline' },
  { key: 'lunch', name: 'Almoço', start: 12 * 60, icon: 'restaurant-outline' },
  { key: 'afternoon', name: 'Tarde', start: 14 * 60, icon: 'briefcase-outline' },
  { key: 'evening', name: 'Noite', start: 18 * 60, icon: 'moon-outline' },
  { key: 'rest', name: 'Descanso', start: 23 * 60, icon: 'bed-outline' },
];

// Minutos desde o início do dia da timeline (07:00 → 0, 06:59 → 1439).
const toTimeline = (clockMinutes) =>
  (((clockMinutes - TIMELINE_START_MINUTES) % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;

const pad = (value) => String(value).padStart(2, '0');
export const formatClock = (minutes) => `${pad(Math.floor(minutes / 60) % 24)}:${pad(minutes % 60)}`;

// Cada período com início e fim na escala da timeline e o índice da sua cor.
export const periodSpans = (periods = DEFAULT_DAY_PERIODS) => periods.map((period, index) => ({
  ...period,
  index,
  from: toTimeline(period.start),
  to: index + 1 < periods.length ? toTimeline(periods[index + 1].start) : DAY_MINUTES,
  end: index + 1 < periods.length ? periods[index + 1].start : periods[0].start,
}));

export const periodIndexAt = (clockMinutes, periods = DEFAULT_DAY_PERIODS) => {
  const minute = toTimeline(clockMinutes);
  const spans = periodSpans(periods);
  return spans.find((span) => minute >= span.from && minute < span.to)?.index ?? spans.length - 1;
};

// Contagem do período atual: quanto já passou e quanto resta até ao próximo.
export const periodCountdown = (clockMinutes, periods = DEFAULT_DAY_PERIODS) => {
  const span = periodSpans(periods)[periodIndexAt(clockMinutes, periods)];
  const length = span.to - span.from;
  const elapsed = toTimeline(clockMinutes) - span.from;
  return { period: span, elapsed, remaining: length - elapsed, fraction: elapsed / length };
};

// ---- Configuração -------------------------------------------------------
// Seis períodos fixos (ícone e cor por posição). Muda-se o nome e a hora de
// início; o primeiro começa sempre às 07:00, o início do dia da timeline.

export const MIN_PERIOD_MINUTES = 30;
export const MAX_PERIOD_NAME = 20;

const cleanName = (name) => String(name ?? '').replace(/\s+/g, ' ').trim();

// Aceita o que vem do armazenamento só se for válido; senão usa a predefinição.
export const normalizeDayPeriods = (stored) => {
  if (!Array.isArray(stored) || stored.length !== DEFAULT_DAY_PERIODS.length) return DEFAULT_DAY_PERIODS;
  const periods = DEFAULT_DAY_PERIODS.map((base, index) => {
    const item = stored[index] ?? {};
    const name = cleanName(item.name).slice(0, MAX_PERIOD_NAME);
    const start = index === 0 ? base.start : Number(item.start);
    return { ...base, name: name || base.name, start };
  });
  return validateDayPeriods(periods) ? DEFAULT_DAY_PERIODS : periods;
};

// Devolve uma mensagem quando os inícios não seguem a ordem do dia ou deixam
// um período curto demais; null quando está tudo certo.
export const validateDayPeriods = (periods) => {
  if (periods.some((period) => !Number.isInteger(period.start) || period.start < 0 || period.start >= DAY_MINUTES)) {
    return 'Hora inválida.';
  }
  if (periods[0].start !== TIMELINE_START_MINUTES) return 'O dia começa sempre às 07:00.';
  const spans = periodSpans(periods);
  for (let index = 1; index < spans.length; index += 1) {
    if (spans[index].from <= spans[index - 1].from) {
      return `${periods[index].name} tem de começar depois de ${periods[index - 1].name}.`;
    }
  }
  const short = spans.find((span) => span.to - span.from < MIN_PERIOD_MINUTES);
  return short ? `Cada período precisa de pelo menos ${MIN_PERIOD_MINUTES} minutos.` : null;
};

// Altera o início de um período; devolve { periods } ou { error } sem mudar nada.
export const changePeriodStart = (periods, index, clockMinutes) => {
  if (index === 0) return { error: 'O dia começa sempre às 07:00.' };
  const next = periods.map((period, position) => (position === index ? { ...period, start: clockMinutes } : period));
  const error = validateDayPeriods(next);
  return error ? { error } : { periods: next };
};

export const renamePeriod = (periods, index, name) => {
  const clean = cleanName(name).slice(0, MAX_PERIOD_NAME);
  return periods.map((period, position) =>
    (position === index ? { ...period, name: clean || DEFAULT_DAY_PERIODS[index].name } : period));
};

// Só nome e início são guardados; ícone e cor vêm da posição.
export const serializeDayPeriods = (periods) => periods.map(({ name, start }) => ({ name, start }));

export const isDefaultDayPeriods = (periods) => periods.every((period, index) =>
  period.name === DEFAULT_DAY_PERIODS[index].name && period.start === DEFAULT_DAY_PERIODS[index].start);
