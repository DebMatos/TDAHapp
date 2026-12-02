// Mini timeline do histórico de sessões: só reorganiza os dados existentes
// (plano original da tarefa e sessões registadas) numa escala horizontal.
// Não calcula métricas nem avalia a diferença entre previsto e registado.

import { roundTimestampToMinuteMs } from './taskSessionModel';

const HOUR_MS = 60 * 60 * 1000;
const MIN_SPAN_MS = 2 * HOUR_MS;

const pad = (value) => String(value).padStart(2, '0');
const dayKeyOf = (ms) => {
  const date = new Date(ms);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

// Início do plano original no fuso local, a partir de "AAAA-MM-DD" e "HH:MM".
const planInterval = (plan) => {
  if (!plan?.date || !plan?.startTime || !plan?.durationMinutes) return null;
  const [year, month, day] = plan.date.split('-').map(Number);
  const [hours, minutes] = plan.startTime.split(':').map(Number);
  const start = new Date(year, month - 1, day, hours, minutes).getTime();
  return Number.isFinite(start) ? { start, end: start + plan.durationMinutes * 60_000 } : null;
};

// Marcas de hora discretas: de 1 em 1, 2 em 2 ou 3 em 3 horas, conforme o espaço.
const hourTicks = (from, to) => {
  const span = (to - from) / HOUR_MS;
  const step = span <= 6 ? 1 : span <= 12 ? 2 : 3;
  const ticks = [];
  for (let at = from; at <= to; at += HOUR_MS) {
    if (new Date(at).getHours() % step === 0) ticks.push(at);
  }
  return ticks;
};

/**
 * Uma faixa por dia em que há sessões (ou o plano original). Cada faixa tem a
 * sua escala, arredondada à hora e com pelo menos 2 h, em vez das 24 h do dia.
 * Devolve [] sem sessões: o gráfico não aparece.
 */
export const buildSessionTimeline = ({ sessions, plan: plannedAtStart, now = Date.now() }) => {
  const nowMs = typeof now === 'number' ? now : Date.parse(now);
  const items = sessions
    .filter((session) => !session.deletedAt)
    .map((session) => {
      const running = session.endedAt === null;
      const start = roundTimestampToMinuteMs(session.startedAt);
      const end = running ? Math.max(start, nowMs) : roundTimestampToMinuteMs(session.endedAt);
      return { id: session.id, start, end, running };
    })
    .sort((a, b) => a.start - b.start);
  if (items.length === 0) return [];

  const plan = planInterval(plannedAtStart);
  const keys = [...new Set([
    ...items.map((item) => dayKeyOf(item.start)),
    ...(plan ? [dayKeyOf(plan.start)] : []),
  ])].sort();

  return keys.map((key) => {
    const daySessions = items.filter((item) => dayKeyOf(item.start) === key);
    const dayPlan = plan && dayKeyOf(plan.start) === key ? plan : null;
    const edges = [...daySessions, ...(dayPlan ? [dayPlan] : [])];
    let from = Math.min(...edges.map((item) => item.start));
    let to = Math.max(...edges.map((item) => item.end));
    const startHour = new Date(from);
    startHour.setMinutes(0, 0, 0);
    from = startHour.getTime();
    to = Math.ceil((to - from) / HOUR_MS) * HOUR_MS + from;
    if (to - from < MIN_SPAN_MS) to = from + MIN_SPAN_MS;
    return { key, from, to, plan: dayPlan, sessions: daySessions, ticks: hourTicks(from, to) };
  });
};

// Posição relativa (0–1) de um instante na escala de uma faixa.
export const positionIn = (strip, ms) => (ms - strip.from) / (strip.to - strip.from);
