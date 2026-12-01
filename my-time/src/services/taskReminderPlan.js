export const reminderUnits = { minutes: 1, hours: 60, days: 1440 };
export const defaultReminderPreferences = { enabled: true, lead: 15, unit: 'minutes' };

export function reminderLeadFromInput(input, unit) {
  if (!/^\d+$/.test(input) || !Object.hasOwn(reminderUnits, unit)) return null;
  const lead = Number(input) * reminderUnits[unit];
  return Number.isSafeInteger(lead) && lead > 0 ? lead : null;
}

// Aviso da noite "Planear amanhã".
export const defaultPlanPreferences = { enabled: true, time: 21 * 60 };
export const planTimeOptions = [20 * 60, 21 * 60, 22 * 60, 23 * 60];
export function normalizePlanPreferences(stored) {
  const time = Number.isSafeInteger(stored?.time) && stored.time >= 0 && stored.time < 24 * 60
    ? stored.time : defaultPlanPreferences.time;
  return { enabled: typeof stored?.enabled === 'boolean' ? stored.enabled : true, time };
}

// Próxima ocorrência da hora escolhida (hoje, ou amanhã se já passou).
export function nextPlanFireAt(time, now) {
  const date = new Date(now);
  date.setHours(Math.floor(time / 60), time % 60, 0, 0);
  if (date.getTime() <= now) date.setDate(date.getDate() + 1);
  return date.getTime();
}

export function planReminder({ fireAt, targetDay, suggestions, userId, kind }) {
  if (!suggestions) return null;
  const key = JSON.stringify([kind, userId, fireAt, targetDay, suggestions]);
  return {
    key, fireAt, taskId: null, plannedAt: targetDay,
    content: {
      title: 'Planear amanhã',
      body: suggestions === 1
        ? 'Há 1 sugestão para amanhã. Queres ver?'
        : `Há ${suggestions} sugestões para amanhã. Queres ver?`,
      data: { kind, key, userId, targetDay },
    },
  };
}

export function normalizeReminderPreferences(stored) {
  const lead = Number.isSafeInteger(stored?.lead) && stored.lead >= 0
    ? stored.lead : defaultReminderPreferences.lead;
  const unit = Object.hasOwn(reminderUnits, stored?.unit) && lead % reminderUnits[stored.unit] === 0
    ? stored.unit : lead === 60 ? 'hours' : 'minutes';
  return { enabled: typeof stored?.enabled === 'boolean' ? stored.enabled : true, lead, unit };
}

const describeLead = lead => {
  if (lead % 1440 === 0) return lead === 1440 ? '1 dia' : `${lead / 1440} dias`;
  if (lead % 60 === 0) return lead === 60 ? '1 hora' : `${lead / 60} horas`;
  return lead === 1 ? '1 minuto' : `${lead} minutos`;
};

export const reminderVersion = task =>
  JSON.stringify([task.id, task.date, task.startTime, task.durationMinutes, task.updatedAt]);

// Aviso na hora exata de início, com a ação "Começar" que cria a sessão.
export function startPlan(task, now, userId, kind) {
  const plan = reminderPlan(task, 0, now, userId, kind);
  if (!plan) return null;
  return {
    ...plan,
    content: { ...plan.content, body: 'Está na hora. Vais começar?' },
  };
}

// Aviso "Já acabaste?" para a sessão em curso. Conta o tempo já registado
// noutras sessões, para que retomar uma tarefa não reinicie o previsto.
export const minimumEndMinutes = 5;
export function endPlan(task, session, previousMs, snoozeUntil, now, userId, kind) {
  if (!task || !session || session.endedAt !== null || session.taskId !== task.id) return null;
  if (task.status !== 'pending' || !task.durationMinutes) return null;
  const remainingMs = Math.max(minimumEndMinutes * 60_000,
    task.durationMinutes * 60_000 - Math.max(0, previousMs));
  const fireAt = snoozeUntil ?? Date.parse(session.startedAt) + remainingMs;
  if (!Number.isFinite(fireAt) || fireAt <= now) return null;
  const key = JSON.stringify([kind, userId, session.id, fireAt, task.title]);
  return {
    key, fireAt, taskId: task.id, plannedAt: session.startedAt,
    content: {
      title: task.title,
      body: snoozeUntil ? 'Ainda estás nisto?' : 'O tempo previsto acabou. Já acabaste?',
      categoryIdentifier: kind,
      data: { kind, key, userId, taskId: task.id, sessionId: session.id, fireAt },
    },
  };
}

export function reminderPlan(task, lead, now, userId, kind) {
  if (task.status !== 'pending' || !task.date || !task.startTime || !task.durationMinutes) return null;
  const fireAt = new Date(`${task.date}T${task.startTime}:00`).getTime() - lead * 60_000;
  if (!Number.isFinite(fireAt) || fireAt <= now) return null;
  const version = reminderVersion(task);
  const key = JSON.stringify([kind, userId, version, fireAt, lead, task.title]);
  const plannedAt = `${task.date}T${task.startTime}:00`;
  return {
    key, fireAt, taskId: task.id, plannedAt,
    content: {
      title: task.title,
      body: lead ? `A tua tarefa começa dentro de ${describeLead(lead)}.` : 'A tua tarefa começa agora.',
      categoryIdentifier: kind,
      data: { kind, key, userId, taskId: task.id, version, lead, plannedAt, fireAt },
    },
  };
}
