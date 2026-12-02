import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { supabase } from '../lib/supabase';
import {
  loadTasksSnapshot, setTaskRepositoryUser, subscribeTasks, updateTaskFromReminder,
} from '../data/taskRepository';
import { setTaskSessionRepositoryUser } from '../repositories/localTaskSessionRepository';
import {
  finishTask, getActiveSession, getTaskSessions, startTask, subscribeSessions,
} from './taskExecutionService';
import { getTaskDurationMs } from '../domain/taskSessionModel';
import {
  buildTomorrowProposal, proposalSize, shiftDateKey, timelineTodayKey,
} from '../domain/tomorrowPlan';
import { syncTaskSessions } from './taskSessionSyncService';
import { startTrackingWithPlan } from './plannedAtStart';
import { formatTimeFromMinutes } from '../utils/time';
import { dateInputToStorageDate, formatDateForInput, postponeSchedule } from '../utils/taskDateInput';
import {
  endPlan, nextPlanFireAt, normalizePlanPreferences, normalizeReminderPreferences,
  planReminder, reminderPlan, reminderVersion, startPlan,
} from './taskReminderPlan';

const category = 'mytime-task-reminder';
const startCategory = 'mytime-task-start';
const startAction = 'start';
const startActions = [5, 15];
const endCategory = 'mytime-task-end';
const endActions = { finish: 'finish', complete: 'complete', snooze: '15' };
const endSnoozeMinutes = 15;
const endSnoozeKey = 'mytime:task-end-snooze';
const planCategory = 'mytime-plan-tomorrow';
const planPreferenceKey = 'mytime:plan-preferences';
const channel = 'task-reminders';
const backgroundTask = 'mytime-reminder-action';
const preferenceKey = 'mytime:task-reminder-preferences';
const actions = [5, 15, 30];
const diagnostic = (operation, details = {}) => {
  console.info(`[Notificações] ${operation}`, details);
};
let owner;
let resolveIdentity;
const identityReady = new Promise(resolve => { resolveIdentity = resolve; });
let queue = Promise.resolve();
const report = () => console.warn('[Notificações] Não foi possível processar os avisos.');
const serialize = operation => {
  const result = queue.then(operation);
  queue = result.catch(report);
  return result;
};

export const remindersSupported = true;
export async function readReminderPreferences() {
  const stored = JSON.parse(await AsyncStorage.getItem(preferenceKey) ?? 'null');
  return normalizeReminderPreferences(stored);
}

export async function readPlanPreferences() {
  const stored = JSON.parse(await AsyncStorage.getItem(planPreferenceKey) ?? 'null');
  return normalizePlanPreferences(stored);
}

// Pedidos para abrir o ecrã "Planear amanhã" vindos do aviso da noite.
// Guarda o último até o ecrã principal subscrever (app aberta pelo aviso).
const planListeners = new Set();
const handledPlanRequests = new Set();
let pendingPlanRequest = null;
const emitPlanRequest = (request) => {
  if (handledPlanRequests.has(request.id)) return;
  handledPlanRequests.add(request.id);
  if (planListeners.size === 0) { pendingPlanRequest = request; return; }
  for (const listener of planListeners) listener(request);
};
export const subscribePlanRequests = (listener) => {
  planListeners.add(listener);
  if (pendingPlanRequest) {
    const request = pendingPlanRequest;
    pendingPlanRequest = null;
    listener(request);
  }
  Notifications.getLastNotificationResponseAsync?.().then(response => {
    const request = response?.notification?.request;
    if (request?.content?.data?.kind === planCategory &&
        response.actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER) {
      emitPlanRequest({ id: request.identifier, targetDay: request.content.data.targetDay });
    }
  }).catch(report);
  return () => planListeners.delete(listener);
};

const configureChannel = async () => {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(channel, {
      name: 'Avisos de tarefas',
      importance: Notifications.AndroidImportance.DEFAULT,
      enableVibrate: true,
      vibrationPattern: [0, 250, 200, 250],
    });
  }
};

export const getReminderPermission = async () => {
  const permission = await Notifications.getPermissionsAsync();
  if (!permission.granted) return permission.canAskAgain ? 'ask' : 'blocked';
  if (Platform.OS !== 'android') return 'granted';
  const exact = await Notifications.getExactAlarmPermissionsAsync();
  return exact.granted ? 'granted' : 'exact';
};

export const requestReminderPermission = async () => {
  await configureChannel();
  const permission = await Notifications.getPermissionsAsync();
  const notifications = permission.granted
    ? permission
    : await Notifications.requestPermissionsAsync();
  if (Platform.OS === 'android' && notifications.granted) {
    const exact = await Notifications.getExactAlarmPermissionsAsync();
    if (!exact.granted) await Notifications.requestExactAlarmPermissionsAsync();
  }
  await refreshTaskReminders();
  return getReminderPermission();
};

const kinds = [category, startCategory, endCategory, planCategory];
const isReminder = request => kinds.includes(request.content.data?.kind);

// Sessão em curso e tempo já registado antes dela; sem conta local, não há sessão.
async function activeSessionContext() {
  try {
    const session = await getActiveSession();
    if (!session) return null;
    const previous = (await getTaskSessions(session.taskId)).filter(item => item.id !== session.id);
    const snooze = JSON.parse(await AsyncStorage.getItem(endSnoozeKey) ?? 'null');
    return {
      session,
      previousMs: getTaskDurationMs(previous, session.taskId),
      snoozeUntil: snooze && snooze.sessionId === session.id ? snooze.fireAt : null,
    };
  } catch (error) {
    diagnostic('sessão ativa indisponível', { message: error?.message });
    return null;
  }
}

async function reconcile() {
  if (owner === undefined) return;
  const userId = owner;
  const preferences = await readReminderPreferences();
  const planPreferences = await readPlanPreferences();
  const permission = await getReminderPermission();
  const granted = preferences.enabled && permission === 'granted';
  const planGranted = planPreferences.enabled && permission === 'granted';
  const allTasks = userId && (granted || planGranted) ? (await loadTasksSnapshot()).tasks : [];
  const tasks = granted ? allTasks : [];
  const now = Date.now();
  // Com antecedência 0 o aviso "Vais começar?" já cobre a hora de início.
  const plans = tasks.flatMap(task => [
    preferences.lead > 0 ? reminderPlan(task, preferences.lead, now, userId, category) : null,
    startPlan(task, now, userId, startCategory),
  ]).filter(Boolean);
  const active = userId && granted ? await activeSessionContext() : null;
  if (active) {
    const task = tasks.find(item => item.id === active.session.taskId);
    const plan = endPlan(task, active.session, active.previousMs, active.snoozeUntil, now, userId, endCategory);
    if (plan) plans.push(plan);
  }
  if (userId && planGranted) {
    const fireAt = nextPlanFireAt(planPreferences.time, now);
    const targetDay = shiftDateKey(timelineTodayKey(new Date(fireAt)), 1);
    const proposal = buildTomorrowProposal({
      tasks: allTasks, targetDay, todayDay: timelineTodayKey(new Date(fireAt)),
    });
    const plan = planReminder({
      fireAt, targetDay, suggestions: proposalSize(proposal), userId, kind: planCategory,
    });
    if (plan) plans.push(plan);
  }
  plans.sort((a, b) => a.fireAt - b.fireAt);
  const eligiblePlans = Platform.OS === 'ios' ? plans.slice(0, 60) : plans;
  const desired = new Map(eligiblePlans.map(plan => [plan.key, plan]));
  if (userId !== owner) return;
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  diagnostic('reconciliação', {
    userId, enabled: preferences.enabled, lead: preferences.lead, permission,
    desired: [...desired.values()].map(plan => ({
      taskId: plan.taskId, plannedAt: plan.plannedAt, fireAt: new Date(plan.fireAt).toISOString(),
    })),
    scheduled: scheduled.filter(isReminder).map(request => ({
      notificationId: request.identifier,
      taskId: request.content.data?.taskId,
      plannedAt: request.content.data?.plannedAt,
      fireAt: request.trigger?.date ?? request.trigger?.value ?? null,
    })),
  });
  let operationError = null;
  for (const request of scheduled.filter(isReminder)) {
    if (desired.delete(request.content.data.key)) continue;
    try {
      await Notifications.cancelScheduledNotificationAsync(request.identifier);
      diagnostic('cancelada', {
        taskId: request.content.data?.taskId, notificationId: request.identifier,
      });
    } catch (error) {
      operationError = error;
      diagnostic('falha ao cancelar', {
        taskId: request.content.data?.taskId, notificationId: request.identifier,
        message: error?.message,
      });
    }
  }
  const presented = await Notifications.getPresentedNotificationsAsync();
  const valid = new Set(tasks.filter(task => task.status === 'pending')
    .map(task => reminderVersion(task)));
  for (const { request } of presented) {
    // O aviso da noite fica até a pessoa lhe tocar ou o dispensar.
    if (request.content.data?.kind === planCategory) continue;
    if (isReminder(request) && (request.content.data.userId !== userId ||
        !valid.has(request.content.data.version) || request.content.data.lead !== preferences.lead)) {
      if (request.content.data.kind === endCategory) {
        if (request.content.data.userId === userId &&
            active?.session.id === request.content.data.sessionId) continue;
        await Notifications.dismissNotificationAsync(request.identifier);
        continue;
      }
      if (request.content.data.kind === startCategory &&
          request.content.data.userId === userId &&
          valid.has(request.content.data.version)) continue;
      await Notifications.dismissNotificationAsync(request.identifier);
    }
  }
  if (desired.size === 0 || userId !== owner) return;
  await configureChannel();
  await Notifications.setNotificationCategoryAsync(category, actions.map(minutes => ({
    identifier: String(minutes), buttonTitle: `+${minutes} min`,
    options: { opensAppToForeground: false },
  })));
  await Notifications.setNotificationCategoryAsync(startCategory, [
    { identifier: startAction, buttonTitle: 'Começar', options: { opensAppToForeground: false } },
    ...startActions.map(minutes => ({
      identifier: String(minutes), buttonTitle: `+${minutes} min`,
      options: { opensAppToForeground: false },
    })),
  ]);
  await Notifications.setNotificationCategoryAsync(endCategory, [
    { identifier: endActions.finish, buttonTitle: 'Terminar', options: { opensAppToForeground: false } },
    { identifier: endActions.complete, buttonTitle: 'Concluída', options: { opensAppToForeground: false } },
    { identifier: endActions.snooze, buttonTitle: `+${endSnoozeMinutes} min`, options: { opensAppToForeground: false } },
  ]);
  for (const plan of desired.values()) {
    if (owner !== userId) return;
    if (plan.fireAt <= Date.now()) continue;
    try {
      const notificationId = await Notifications.scheduleNotificationAsync({
        content: plan.content,
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: plan.fireAt,
          channelId: channel,
        },
      });
      diagnostic('agendada', {
        taskId: plan.taskId, notificationId, plannedAt: plan.plannedAt,
        fireAt: new Date(plan.fireAt).toISOString(),
      });
    } catch (error) {
      operationError = error;
      diagnostic('falha ao agendar', {
        taskId: plan.taskId, plannedAt: plan.plannedAt,
        fireAt: new Date(plan.fireAt).toISOString(), message: error?.message,
      });
    }
  }
  if (operationError) throw operationError;
}

export const refreshTaskReminders = () => serialize(reconcile);
export const saveReminderPreferences = preferences => serialize(async () => {
  await AsyncStorage.setItem(preferenceKey, JSON.stringify(preferences));
  await reconcile();
});
export const savePlanPreferences = preferences => serialize(async () => {
  await AsyncStorage.setItem(planPreferenceKey, JSON.stringify(normalizePlanPreferences(preferences)));
  await reconcile();
});

async function ensureIdentity() {
  if (owner !== undefined) return;
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  if (owner !== undefined) return;
  owner = data.session?.user?.id ?? null;
  setTaskRepositoryUser(owner);
  setTaskSessionRepositoryUser(owner);
  resolveIdentity();
}

// Cria a sessão a partir do aviso de início. Se outra tarefa estiver a correr,
// é fechada primeiro: carregar em "Começar" significa mudar de tarefa.
async function startFromReminder(data, request) {
  const { tasks } = await loadTasksSnapshot();
  const task = tasks.find(item => item.id === data.taskId);
  if (!task || task.status !== 'pending' || reminderVersion(task) !== data.version) {
    diagnostic('início ignorado', {
      taskId: data.taskId, notificationId: request.identifier,
      reason: 'tarefa-ausente-ou-desatualizada',
    });
    return;
  }
  const active = await getActiveSession();
  if (active?.taskId !== task.id) {
    if (active) await finishTask(active.taskId);
    await startTrackingWithPlan(task.id, startTask);
  }
  diagnostic('sessão iniciada', {
    taskId: task.id, notificationId: request.identifier, previous: active?.taskId ?? null,
  });
  syncTaskSessions().catch(error => {
    console.warn('[Sessions] Envio pendente:', error);
  });
}

// Responde ao aviso "Já acabaste?". Só atua se a sessão do aviso ainda estiver a correr.
async function endFromReminder(data, request, action) {
  const active = await getActiveSession();
  if (active?.id !== data.sessionId) {
    diagnostic('fim ignorado', {
      taskId: data.taskId, notificationId: request.identifier, action, reason: 'sessão-já-terminada',
    });
    return;
  }
  if (action === endActions.snooze) {
    await AsyncStorage.setItem(endSnoozeKey, JSON.stringify({
      sessionId: active.id, fireAt: Date.now() + endSnoozeMinutes * 60_000,
    }));
  } else {
    await finishTask(active.taskId);
    await AsyncStorage.removeItem(endSnoozeKey);
    if (action === endActions.complete) {
      await updateTaskFromReminder(owner, active.taskId, task =>
        task.status === 'pending' ? { status: 'completed' } : null);
    }
    syncTaskSessions().catch(error => {
      console.warn('[Sessions] Fecho pendente de sincronização:', error);
    });
  }
  diagnostic('fim aplicado', { taskId: active.taskId, notificationId: request.identifier, action });
}

async function handleResponse(response) {
  const request = response?.notification?.request;
  const data = request?.content?.data;
  if (data?.kind === planCategory) {
    if (response?.actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER) {
      emitPlanRequest({ id: request.identifier, targetDay: data.targetDay });
    }
    return;
  }
  if (data?.kind === endCategory) {
    const action = Object.values(endActions).find(value => value === response?.actionIdentifier);
    if (!action) return;
    await ensureIdentity();
    await identityReady;
    await serialize(async () => {
      if (!owner || owner !== data.userId) return;
      await endFromReminder(data, request, action);
      await Notifications.dismissNotificationAsync(request.identifier);
      await reconcile();
    });
    return;
  }
  const isStart = data?.kind === startCategory;
  const starting = isStart && response?.actionIdentifier === startAction;
  const minutes = (isStart ? startActions : actions)
    .find(value => String(value) === response?.actionIdentifier);
  if (![category, startCategory].includes(data?.kind) || (!minutes && !starting)) return;
  await ensureIdentity();
  await identityReady;
  await serialize(async () => {
    const preferences = await readReminderPreferences();
    if (!owner || owner !== data.userId || !preferences.enabled ||
        (!isStart && preferences.lead !== data.lead)) {
      diagnostic('ação ignorada', {
        taskId: data.taskId, notificationId: request.identifier, minutes,
        reason: 'contexto-inválido',
      });
      return;
    }
    if (starting) {
      await startFromReminder(data, request);
      await Notifications.dismissNotificationAsync(request.identifier);
      await reconcile();
      return;
    }
    const applied = await updateTaskFromReminder(owner, data.taskId, task => {
      if (task.status !== 'pending' || reminderVersion(task) !== data.version) return null;
      const schedule = postponeSchedule(formatDateForInput(task.date), task.startTime, minutes);
      return {
        date: dateInputToStorageDate(schedule.date),
        startTime: formatTimeFromMinutes(schedule.startMinutes),
      };
    });
    diagnostic(applied ? 'ação aplicada' : 'ação ignorada', {
      taskId: data.taskId, notificationId: request.identifier, minutes,
      ...(!applied && { reason: 'tarefa-ausente-ou-desatualizada' }),
    });
    await Notifications.dismissNotificationAsync(request.identifier);
    await reconcile();
  });
}

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false,
  }),
});
Notifications.addNotificationResponseReceivedListener(response => {
  // Android may dispatch the same action to this listener and TaskManager.
  // The notification version makes the local update idempotent.
  void handleResponse(response).catch(report);
});
Notifications.addNotificationReceivedListener(notification => {
  if (isReminder(notification.request)) void refreshTaskReminders().catch(report);
});
if (Platform.OS === 'android') {
  TaskManager.defineTask(backgroundTask, async ({ data, error }) => {
    if (error) return report();
    await handleResponse(data);
  });
  TaskManager.isTaskRegisteredAsync(backgroundTask).then(registered => {
    diagnostic('executor em segundo plano', { registered });
    if (!registered) return Notifications.registerTaskAsync(backgroundTask);
  }).catch(report);
}

supabase.auth.onAuthStateChange((event, session) => {
  if (event === 'INITIAL_SESSION' && owner !== undefined) return;
  const next = session?.user?.id ?? null;
  if (next === owner) return;
  owner = next;
  setTaskRepositoryUser(owner);
  setTaskSessionRepositoryUser(owner);
  resolveIdentity();
  void refreshTaskReminders().catch(report);
});
subscribeTasks(() => void refreshTaskReminders().catch(report));
subscribeSessions(() => void refreshTaskReminders().catch(report));
AppState.addEventListener('change', state => {
  if (state === 'active') void refreshTaskReminders().catch(report);
});
