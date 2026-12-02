import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = name => readFileSync(new URL('../src/' + name, import.meta.url), 'utf8');
const load = code => import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
const plan = await load(source('services/taskReminderPlan.js'));
const dates = await load(source('utils/taskDateInput.js'));
const tomorrow = await load(source('domain/tomorrowPlan.js')
  .replace("import { TIMELINE_START_MINUTES } from '../constants/timeline';", 'const TIMELINE_START_MINUTES = 420;'));
const code = source('services/taskReminders.native.js').replace(/^import [\s\S]*?;\n/gm, '').replace(/export /g, '');
const until = async predicate => {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (predicate()) return;
    await new Promise(resolve => setImmediate(resolve));
  }
  assert.fail('condition was not reached');
};

test('holds one reminder per task, reconciles settings and applies one offline action', async () => {
  let task = { id: 'a', date: '2090-03-10', startTime: '15:00', durationMinutes: 30, status: 'pending', title: 'Estudar Go' };
  let auth;
  let listener;
  let background;
  const scheduled = new Map();
  const settings = new Map();
  let writes = 0;
  const context = {
    ...plan, ...dates, ...tomorrow,
    AsyncStorage: { getItem: async key => settings.get(key), setItem: async (key, value) => settings.set(key, value) },
    AppState: { currentState: 'active', addEventListener() {} }, Platform: { OS: 'android' },
    Notifications: {
      AndroidImportance: { DEFAULT: 3 }, SchedulableTriggerInputTypes: { DATE: 'date' },
      setNotificationHandler() {}, addNotificationReceivedListener() {},
      addNotificationResponseReceivedListener: fn => { listener = fn; },
      registerTaskAsync: async () => {},
      getPermissionsAsync: async () => ({ granted: true }),
      getExactAlarmPermissionsAsync: async () => ({ granted: true }),
      requestExactAlarmPermissionsAsync: async () => ({ granted: true }),
      getAllScheduledNotificationsAsync: async () => [...scheduled.values()],
      cancelScheduledNotificationAsync: async id => scheduled.delete(id),
      getPresentedNotificationsAsync: async () => [], dismissNotificationAsync: async () => {},
      setNotificationChannelAsync: async (id, input) => {
        assert.equal(id, 'task-reminders');
        assert.equal(input.enableVibrate, true);
        assert.deepEqual(input.vibrationPattern, [0, 250, 200, 250]);
      },
      setNotificationCategoryAsync: async (id, actions) => {
        assert.deepEqual(actions.map(action => [action.buttonTitle, action.options.opensAppToForeground]),
          id === 'mytime-task-end'
            ? [['Terminar', false], ['Concluída', false], ['+15 min', false]]
            : id === 'mytime-task-start'
            ? [['Começar', false], ['+5 min', false], ['+15 min', false]]
            : [['+5 min', false], ['+15 min', false], ['+30 min', false]]);
      },
      scheduleNotificationAsync: async request => {
        const identifier = request.content.data.key;
        scheduled.set(identifier, { ...request, identifier });
      },
    },
    TaskManager: { defineTask: (_, fn) => { background = fn; }, isTaskRegisteredAsync: async () => false },
    supabase: { auth: {
      onAuthStateChange: fn => { auth = fn; },
      getSession: async () => ({ data: { session: { user: { id: 'user' } } }, error: null }),
    } },
    setTaskRepositoryUser() {}, subscribeTasks() {},
    setTaskSessionRepositoryUser() {}, syncTaskSessions: async () => {},
    getActiveSession: async () => null, startTask: async () => {}, finishTask: async () => {},
    startTrackingWithPlan: (id, start) => start(id),
    getTaskSessions: async () => [], subscribeSessions() {}, getTaskDurationMs: () => 0,
    loadTasksSnapshot: async () => ({ tasks: task ? [task] : [] }),
    updateTaskFromReminder: async (user, id, build) => {
      assert.equal(user, 'user');
      assert.equal(id, task.id);
      const changes = build(task);
      if (changes) { writes++; task = { ...task, ...changes, updatedAt: String(writes) }; }
      return Boolean(changes);
    },
    formatTimeFromMinutes: minutes => [Math.floor(minutes / 60), minutes % 60].map(value => String(value).padStart(2, '0')).join(':'),
  };
  const api = new Function(...Object.keys(context), code + '\nreturn { refreshTaskReminders, saveReminderPreferences, readReminderPreferences };')(...Object.values(context));
  const at = time => new Date('2090-03-10T' + time + ':00').getTime();
  const leads = () => [...scheduled.values()].filter(item => item.content.data.kind === 'mytime-task-reminder');
  const starts = () => [...scheduled.values()].filter(item => item.content.data.kind === 'mytime-task-start');
  const only = () => {
    assert.equal(leads().length, 1);
    assert.equal(starts().length, 1);
    assert.equal(starts()[0].trigger.date, at(task.startTime));
    return leads()[0];
  };
  auth('INITIAL_SESSION', { user: { id: 'user' } });
  await api.refreshTaskReminders();
  assert.equal(only().trigger.date, at('14:45'));
  await api.saveReminderPreferences({ enabled: true, lead: 5 });
  assert.equal(only().trigger.date, at('14:55'));
  await api.saveReminderPreferences({ enabled: false, lead: 5 });
  assert.equal(scheduled.size, 0);
  assert.deepEqual(await api.readReminderPreferences(), { enabled: false, lead: 5, unit: 'minutes' });
  await api.saveReminderPreferences({ enabled: true, lead: 0 });
  assert.equal(leads().length, 0);
  assert.equal(starts().length, 1);
  assert.match(starts()[0].content.body, /Vais começar\?/);
  await api.saveReminderPreferences({ enabled: true, lead: 5 });
  context.AppState.currentState = 'background';
  let expectedWrites = 0;
  for (const [actionIdentifier, startTime, fireAt, executor] of [
    ['5', '15:05', '15:00', 'listener'],
    ['15', '15:20', '15:15', 'task'],
    ['30', '15:50', '15:45', 'listener'],
  ]) {
    const response = { actionIdentifier, notification: { request: only() } };
    expectedWrites += 1;
    if (executor === 'listener') listener(response);
    else await background({ data: response });
    await until(() => writes === expectedWrites);
    assert.equal(task.startTime, startTime);
    assert.equal(task.durationMinutes, 30);
    assert.equal(only().trigger.date, at(fireAt));

    if (executor === 'listener') await background({ data: response });
    else {
      listener(response);
      await new Promise(resolve => setImmediate(resolve));
    }
    await until(() => scheduled.size === 2);
    assert.equal(writes, expectedWrites);
  }
  assert.equal(writes, 3);
  const stale = only();
  task = { ...task, startTime: '16:00' };
  await background({ data: { actionIdentifier: '15', notification: { request: stale } } });
  assert.equal(writes, 3);
  assert.equal(only().trigger.date, at('15:55'));
  await api.saveReminderPreferences({ enabled: true, lead: 2880, unit: 'days' });
  assert.deepEqual(await api.readReminderPreferences(), { enabled: true, lead: 2880, unit: 'days' });
  assert.equal(only().trigger.date, at('16:00') - 2880 * 60_000);
  assert.match(only().content.body, /2 dias/);
  task = { ...task, status: 'completed' };
  await api.refreshTaskReminders();
  assert.equal(scheduled.size, 0);
});

test('validates manual amounts and preserves the chosen representation on reload', () => {
  for (const [amount, unit, lead] of [
    ['25', 'minutes', 25], ['3', 'hours', 180], ['2', 'days', 2880],
  ]) {
    assert.equal(plan.reminderLeadFromInput(amount, unit), lead);
    assert.deepEqual(plan.normalizeReminderPreferences({ enabled: false, lead, unit }), { enabled: false, lead, unit });
  }
  for (const amount of ['', '0', '-1', '1.5', '1e3', '9999999999999999999']) {
    assert.equal(plan.reminderLeadFromInput(amount, 'minutes'), null);
  }
  assert.deepEqual(plan.normalizeReminderPreferences(null), { enabled: true, lead: 15, unit: 'minutes' });
  assert.deepEqual(plan.normalizeReminderPreferences({ lead: 60 }), { enabled: true, lead: 60, unit: 'hours' });
  assert.equal(plan.normalizeReminderPreferences({ lead: 0 }).lead, 0);
});

test('past alerts are skipped and postponement crosses midnight as a civil schedule', () => {
  const task = { date: '2090-12-31', startTime: '23:55', durationMinutes: 30, status: 'pending' };
  assert.equal(plan.reminderPlan(task, 15, new Date('2090-12-31T23:50:00').getTime(), 'user', 'kind'), null);
  assert.deepEqual(dates.postponeSchedule('31/12/2090', '23:55', 15), { date: '01/01/2091', startMinutes: 10 });
});

test('planned notification diagnostics keep task and planned timestamps', () => {
  const task = {
    id: 'diagnostic', title: 'Teste', date: '2090-03-10', startTime: '15:00',
    durationMinutes: 30, status: 'pending', updatedAt: '1',
  };
  const result = plan.reminderPlan(task, 15, 0, 'user', 'kind');
  assert.equal(result.taskId, 'diagnostic');
  assert.equal(result.plannedAt, '2090-03-10T15:00:00');
  assert.equal(result.content.data.plannedAt, result.plannedAt);
  assert.equal(result.content.data.fireAt, result.fireAt);
});

test('Android does not apply the iOS pending-notification safety limit', () => {
  assert.match(code, /Platform\.OS === 'ios' \? plans\.slice\(0, 60\) : plans/);
});

test('service checks and requests exact alarms after notification permission', async () => {
  let exactGranted = false;
  let exactRequests = 0;
  const context = {
    ...plan, ...dates, ...tomorrow,
    AsyncStorage: { getItem: async () => null, setItem: async () => {} },
    AppState: { currentState: 'active', addEventListener() {} }, Platform: { OS: 'android' },
    Notifications: {
      AndroidImportance: { DEFAULT: 3 }, SchedulableTriggerInputTypes: { DATE: 'date' },
      setNotificationHandler() {}, addNotificationReceivedListener() {},
      addNotificationResponseReceivedListener() {}, setNotificationChannelAsync: async () => {},
      getPermissionsAsync: async () => ({ granted: true, canAskAgain: true }),
      requestPermissionsAsync: async () => ({ granted: true }),
      getExactAlarmPermissionsAsync: async () => ({ granted: exactGranted }),
      requestExactAlarmPermissionsAsync: async () => { exactRequests++; exactGranted = true; },
      getAllScheduledNotificationsAsync: async () => [], getPresentedNotificationsAsync: async () => [],
      setNotificationCategoryAsync: async () => {}, scheduleNotificationAsync: async () => 'id',
    },
    TaskManager: { defineTask() {}, isTaskRegisteredAsync: async () => true },
    supabase: { auth: { onAuthStateChange() {} } }, setTaskRepositoryUser() {}, subscribeTasks() {},
    subscribeSessions() {}, setTaskSessionRepositoryUser() {},
    loadTasksSnapshot: async () => ({ tasks: [] }), updateTaskFromReminder: async () => {},
  };
  const api = new Function(...Object.keys(context), code +
    '\nreturn { getReminderPermission, requestReminderPermission };')(...Object.values(context));
  assert.equal(await api.getReminderPermission(), 'exact');
  await api.requestReminderPermission();
  assert.equal(exactRequests, 1);
  assert.equal(await api.getReminderPermission(), 'granted');
});

test('"Começar" on the start notification opens a session in the background', async () => {
  const task = { id: 'a', date: '2090-03-10', startTime: '15:00', durationMinutes: 30, status: 'pending', title: 'Estudar Go', updatedAt: '1' };
  let listener;
  let background;
  let active = { taskId: 'other' };
  const calls = [];
  const scheduled = new Map();
  const context = {
    ...plan, ...dates, ...tomorrow,
    AsyncStorage: { getItem: async () => null, setItem: async () => {} },
    AppState: { currentState: 'background', addEventListener() {} }, Platform: { OS: 'android' },
    Notifications: {
      AndroidImportance: { DEFAULT: 3 }, SchedulableTriggerInputTypes: { DATE: 'date' },
      setNotificationHandler() {}, addNotificationReceivedListener() {},
      addNotificationResponseReceivedListener: fn => { listener = fn; },
      registerTaskAsync: async () => {}, setNotificationChannelAsync: async () => {},
      getPermissionsAsync: async () => ({ granted: true }),
      getExactAlarmPermissionsAsync: async () => ({ granted: true }),
      getAllScheduledNotificationsAsync: async () => [...scheduled.values()],
      cancelScheduledNotificationAsync: async id => scheduled.delete(id),
      getPresentedNotificationsAsync: async () => [], dismissNotificationAsync: async id => calls.push(['dismiss', id]),
      setNotificationCategoryAsync: async () => {},
      scheduleNotificationAsync: async request => {
        scheduled.set(request.content.data.key, { ...request, identifier: request.content.data.key });
      },
    },
    TaskManager: { defineTask: (_, fn) => { background = fn; }, isTaskRegisteredAsync: async () => true },
    supabase: { auth: {
      onAuthStateChange() {},
      getSession: async () => ({ data: { session: { user: { id: 'user' } } }, error: null }),
    } },
    setTaskRepositoryUser() {}, subscribeTasks() {},
    setTaskSessionRepositoryUser: user => calls.push(['sessionUser', user]),
    syncTaskSessions: async () => calls.push(['sync']),
    getActiveSession: async () => active, getTaskSessions: async () => [],
    subscribeSessions() {}, getTaskDurationMs: () => 0,
    finishTask: async id => { calls.push(['finish', id]); active = null; },
    startTask: async id => { calls.push(['start', id]); active = { taskId: id }; },
    loadTasksSnapshot: async () => ({ tasks: [task] }),
    startTrackingWithPlan: (id, start) => start(id),
    updateTaskFromReminder: async () => assert.fail('start must not move the task'),
    formatTimeFromMinutes: () => '',
  };
  const api = new Function(...Object.keys(context), code + '\nreturn { refreshTaskReminders };')(...Object.values(context));
  const request = { identifier: 'n1', content: plan.startPlan(task, 0, 'user', 'mytime-task-start').content };
  await background({ data: { actionIdentifier: 'start', notification: { request } } });
  assert.deepEqual(calls.filter(([name]) => name !== 'sync'), [
    ['sessionUser', 'user'], ['finish', 'other'], ['start', 'a'], ['dismiss', 'n1'],
  ]);
  // A segunda entrega da mesma ação (listener + executor) não cria outra sessão.
  calls.length = 0;
  listener({ actionIdentifier: 'start', notification: { request } });
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(calls.some(([name]) => name === 'start' || name === 'finish'), false);
  await api.refreshTaskReminders();
});

test('"Já acabaste?" follows the running session and its three actions', async () => {
  const now = Date.now();
  let task = { id: 'a', date: '2090-03-10', startTime: '15:00', durationMinutes: 30, status: 'pending', title: 'Estudar Go', updatedAt: '1' };
  let active = { id: 's2', taskId: 'a', startedAt: new Date(now - 5 * 60_000).toISOString(), endedAt: null };
  let sessionsListener;
  let auth;
  let background;
  const calls = [];
  const scheduled = new Map();
  const settings = new Map();
  const context = {
    ...plan, ...dates, ...tomorrow,
    AsyncStorage: {
      getItem: async key => settings.get(key) ?? null, setItem: async (key, value) => settings.set(key, value),
      removeItem: async key => settings.delete(key),
    },
    AppState: { currentState: 'background', addEventListener() {} }, Platform: { OS: 'android' },
    Notifications: {
      AndroidImportance: { DEFAULT: 3 }, SchedulableTriggerInputTypes: { DATE: 'date' },
      setNotificationHandler() {}, addNotificationReceivedListener() {},
      addNotificationResponseReceivedListener() {}, registerTaskAsync: async () => {},
      setNotificationChannelAsync: async () => {},
      getPermissionsAsync: async () => ({ granted: true }),
      getExactAlarmPermissionsAsync: async () => ({ granted: true }),
      getAllScheduledNotificationsAsync: async () => [...scheduled.values()],
      cancelScheduledNotificationAsync: async id => scheduled.delete(id),
      getPresentedNotificationsAsync: async () => [], dismissNotificationAsync: async () => {},
      setNotificationCategoryAsync: async (id, actions) => {
        if (id === 'mytime-task-end') {
          assert.deepEqual(actions.map(action => action.buttonTitle), ['Terminar', 'Concluída', '+15 min']);
        }
      },
      scheduleNotificationAsync: async request => {
        scheduled.set(request.content.data.key, { ...request, identifier: request.content.data.key });
      },
    },
    TaskManager: { defineTask: (_, fn) => { background = fn; }, isTaskRegisteredAsync: async () => true },
    supabase: { auth: {
      onAuthStateChange: fn => { auth = fn; },
      getSession: async () => ({ data: { session: { user: { id: 'user' } } }, error: null }),
    } },
    setTaskRepositoryUser() {}, subscribeTasks() {}, setTaskSessionRepositoryUser() {},
    subscribeSessions: fn => { sessionsListener = fn; },
    syncTaskSessions: async () => {},
    getActiveSession: async () => active,
    // 10 min já registados noutra sessão da mesma tarefa.
    getTaskSessions: async () => [{ id: 's1', taskId: 'a' }, active].filter(Boolean),
    getTaskDurationMs: previous => previous.length ? 10 * 60_000 : 0,
    finishTask: async id => { calls.push(['finish', id]); active = null; },
    startTask: async () => assert.fail('unexpected start'),
    startTrackingWithPlan: (id, start) => start(id),
    loadTasksSnapshot: async () => ({ tasks: [task] }),
    updateTaskFromReminder: async (user, id, build) => {
      const changes = build(task);
      if (changes) { calls.push(['update', id, changes.status]); task = { ...task, ...changes }; }
      return Boolean(changes);
    },
    formatTimeFromMinutes: () => '',
  };
  const api = new Function(...Object.keys(context), code + '\nreturn { refreshTaskReminders };')(...Object.values(context));
  const ends = () => [...scheduled.values()].filter(item => item.content.data.kind === 'mytime-task-end');
  auth('INITIAL_SESSION', { user: { id: 'user' } });
  await api.refreshTaskReminders();
  assert.equal(ends().length, 1);
  // 30 min previstos - 10 já registados = 20 min depois do início da sessão.
  assert.equal(ends()[0].trigger.date, Date.parse(active.startedAt) + 20 * 60_000);
  assert.equal(typeof sessionsListener, 'function');

  await background({ data: { actionIdentifier: '15', notification: { request: ends()[0] } } });
  assert.equal(ends().length, 1);
  assert.ok(Math.abs(ends()[0].trigger.date - (Date.now() + 15 * 60_000)) < 2_000);
  assert.match(ends()[0].content.body, /Ainda estás nisto/);

  await background({ data: { actionIdentifier: 'complete', notification: { request: ends()[0] } } });
  assert.deepEqual(calls, [['finish', 'a'], ['update', 'a', 'completed']]);
  assert.equal(ends().length, 0);

  // Um toque atrasado num aviso antigo já não faz nada.
  calls.length = 0;
  await background({ data: { actionIdentifier: 'finish', notification: { request: { identifier: 'old', content: { data: { kind: 'mytime-task-end', userId: 'user', sessionId: 's2', taskId: 'a' } } } } } });
  assert.deepEqual(calls, []);
});

test('evening plan notification counts suggestions and opens the plan screen', async () => {
  const realNow = Date.now;
  // Segunda 30/11/2026 às 18:00; a terça passada tinha uma tarefa.
  Date.now = () => new Date(2026, 10, 30, 18, 0).getTime();
  try {
    const tasks = [
      { id: 'g', title: 'Ginásio', date: '2026-11-24', startTime: '08:00', durationMinutes: 60, status: 'completed', updatedAt: '1' },
      { id: 'b', title: 'Banco', date: '2026-11-30', startTime: '11:00', durationMinutes: 30, status: 'pending', updatedAt: '1' },
    ];
    let auth;
    let respond;
    const scheduled = new Map();
    const settings = new Map([['mytime:task-reminder-preferences', JSON.stringify({ enabled: false, lead: 15 })]]);
    const context = {
      ...plan, ...dates, ...tomorrow,
      AsyncStorage: {
        getItem: async key => settings.get(key) ?? null, setItem: async (key, value) => settings.set(key, value),
        removeItem: async key => settings.delete(key),
      },
      AppState: { currentState: 'active', addEventListener() {} }, Platform: { OS: 'android' },
      Notifications: {
        DEFAULT_ACTION_IDENTIFIER: 'expo.modules.notifications.actions.DEFAULT',
        AndroidImportance: { DEFAULT: 3 }, SchedulableTriggerInputTypes: { DATE: 'date' },
        setNotificationHandler() {}, addNotificationReceivedListener() {},
        addNotificationResponseReceivedListener: fn => { respond = fn; },
        registerTaskAsync: async () => {}, setNotificationChannelAsync: async () => {},
        getPermissionsAsync: async () => ({ granted: true }),
        getExactAlarmPermissionsAsync: async () => ({ granted: true }),
        getAllScheduledNotificationsAsync: async () => [...scheduled.values()],
        cancelScheduledNotificationAsync: async id => scheduled.delete(id),
        getPresentedNotificationsAsync: async () => [], dismissNotificationAsync: async () => {},
        getLastNotificationResponseAsync: async () => null,
        setNotificationCategoryAsync: async () => {},
        scheduleNotificationAsync: async request => {
          scheduled.set(request.content.data.key, { ...request, identifier: request.content.data.key });
        },
      },
      TaskManager: { defineTask() {}, isTaskRegisteredAsync: async () => true },
      supabase: { auth: { onAuthStateChange: fn => { auth = fn; } } },
      setTaskRepositoryUser() {}, subscribeTasks() {}, setTaskSessionRepositoryUser() {},
      subscribeSessions() {}, syncTaskSessions: async () => {},
      getActiveSession: async () => null, getTaskSessions: async () => [], getTaskDurationMs: () => 0,
      finishTask: async () => {}, startTask: async () => {}, startTrackingWithPlan: (id, start) => start(id),
      loadTasksSnapshot: async () => ({ tasks }),
      updateTaskFromReminder: async () => false, formatTimeFromMinutes: () => '',
    };
    const api = new Function(...Object.keys(context), code + '\nreturn { refreshTaskReminders, savePlanPreferences, subscribePlanRequests };')(...Object.values(context));
    auth('INITIAL_SESSION', { user: { id: 'user' } });
    await api.refreshTaskReminders();
    const plans = () => [...scheduled.values()].filter(item => item.content.data.kind === 'mytime-plan-tomorrow');
    // Os avisos de tarefas estão desligados, mas o da noite não.
    assert.equal(scheduled.size, 1);
    assert.equal(plans()[0].trigger.date, new Date(2026, 10, 30, 21, 0).getTime());
    assert.equal(plans()[0].content.data.targetDay, '2026-12-01');
    assert.match(plans()[0].content.body, /Há 2 sugestões/);

    // 17:00 já passou: o aviso seria amanhã para quarta, que não tem sugestões.
    await api.savePlanPreferences({ enabled: true, time: 17 * 60 });
    assert.equal(plans().length, 0);
    tasks.push({ id: 'l', title: 'Ler', date: '2026-11-25', startTime: '22:00', durationMinutes: 30, status: 'pending', updatedAt: '1' });
    await api.refreshTaskReminders();
    assert.equal(plans()[0].trigger.date, new Date(2026, 11, 1, 17, 0).getTime());
    assert.equal(plans()[0].content.data.targetDay, '2026-12-02');
    assert.match(plans()[0].content.body, /Há 1 sugestão/);

    await api.savePlanPreferences({ enabled: false, time: 17 * 60 });
    assert.equal(plans().length, 0);

    // Tocar no aviso antes de o ecrã subscrever: o pedido fica guardado.
    const request = { identifier: 'n1', content: { data: { kind: 'mytime-plan-tomorrow', targetDay: '2026-12-01' } } };
    respond({ actionIdentifier: 'expo.modules.notifications.actions.DEFAULT', notification: { request } });
    await new Promise(resolve => setImmediate(resolve));
    const received = [];
    api.subscribePlanRequests(value => received.push(value));
    respond({ actionIdentifier: 'expo.modules.notifications.actions.DEFAULT', notification: { request } });
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(received, [{ id: 'n1', targetDay: '2026-12-01' }]);
  } finally {
    Date.now = realNow;
  }
});
