import { runSyncRequest, supabase, syncDataClient } from '../lib/supabase';
import {
  normalizeTask,
  normalizeTasks,
} from '../domain/taskModel';

const remoteTaskError = (error, status) =>
  Object.assign(new Error(error.message), error, { status: status ?? error.status });

const fromDatabase = (row) => ({
  id: row.id,
  title: row.title,
  notes: row.notes,
  projectId: row.project_id,
  categoryId: row.category_id,
  priority: row.priority,
  date: row.date,
  startTime: row.start_time,
  durationMinutes: row.duration_minutes,
  dueDate: row.due_date,
  dueTime: row.due_time,
  status: row.status,
  repeat: row.repeat,
  subtasks: row.subtasks,
  position: row.position,
  source: row.source,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  completedAt: row.completed_at,
  abandonedAt: row.abandoned_at,
  plannedAtStart: row.planned_at_start ?? null,
});

// Enquanto a coluna planned_at_start não existir no Supabase (ver
// supabase/tasks_planned_at_start.sql), envia-se sem ela: o "Previsto" fica só
// neste dispositivo e a sincronização continua a funcionar.
let plannedAtStartColumn = true;
const isMissingPlannedAtStartColumn = (error) =>
  error?.code === 'PGRST204' && String(error?.message ?? '').includes('planned_at_start');

const toDatabase = (task, userId) => ({
  id: task.id,
  user_id: userId,
  title: task.title,
  notes: task.notes,
  project_id: task.projectId,
  category_id: task.categoryId,
  priority: task.priority,
  date: task.date,
  start_time: task.startTime,
  duration_minutes: task.durationMinutes,
  due_date: task.dueDate,
  due_time: task.dueTime,
  status: task.status,
  repeat: task.repeat,
  subtasks: task.subtasks,
  position: task.position,
  source: task.source,
  created_at: task.createdAt,
  updated_at: task.updatedAt,
  completed_at: task.completedAt,
  abandoned_at: task.abandonedAt,
  ...(plannedAtStartColumn && task.plannedAtStart ? { planned_at_start: task.plannedAtStart } : {}),
});

// Repete o pedido uma vez sem planned_at_start se o servidor ainda não tiver a coluna.
const withPlannedAtStartFallback = async (send) => {
  const result = await send();
  if (!plannedAtStartColumn || !isMissingPlannedAtStartColumn(result.error)) return result;
  plannedAtStartColumn = false;
  console.warn('[Sync] Coluna planned_at_start em falta; o previsto fica só neste dispositivo.');
  return send();
};

/* -------------------------------------------------------
   READ
------------------------------------------------------- */

export const loadTasks = async (userId, signal, reportHttp) => {
  const { data, error, status } = await runSyncRequest(userId, signal, () => syncDataClient
    .from('tasks')
    .select('*')
    .eq('user_id', userId)
    .order('position', {
      ascending: true,
    }));

  reportHttp?.(status);
  if (error) {
    throw remoteTaskError(error, status);
  }

  return normalizeTasks(
    data.map(fromDatabase),
  );
};

/* -------------------------------------------------------
   CREATE
------------------------------------------------------- */

export const createTask = async (
  userId,
  task,
  signal,
  reportHttp,
) => {
  const canonicalTask =
    normalizeTask(task);
  const { error, status } =
    await withPlannedAtStartFallback(() => runSyncRequest(userId, signal, () => syncDataClient
      .from('tasks')
      .upsert(
        toDatabase(
          canonicalTask,
          userId,
        ),
        {
          onConflict: 'id',
          ignoreDuplicates: true,
        },
      )));

  reportHttp?.(status);
  if (error) {
    throw remoteTaskError(error, status);
  }

  return canonicalTask;
};

/* -------------------------------------------------------
   UPDATE
------------------------------------------------------- */

export const updateTask = async (
  userId,
  task,
  signal,
  reportHttp,
) => {
  const canonicalTask =
    normalizeTask(task);

  const changesFor = () => {
    const {
      id,
      user_id,
      created_at,
      ...changes
    } = toDatabase(
      canonicalTask,
      userId,
    );
    return changes;
  };

  const { data, error, status } =
    await withPlannedAtStartFallback(() => runSyncRequest(userId, signal, () => syncDataClient
      .from('tasks')
      .update(changesFor())
      .eq('id', canonicalTask.id)
      .eq('user_id', userId)
      .select('*')
      .single()));

  reportHttp?.(status);
  if (error) {
    throw remoteTaskError(error, status);
  }

  return normalizeTask(
    fromDatabase(data),
  );
};

/* -------------------------------------------------------
   DELETE
------------------------------------------------------- */

export const deleteTask = async (
  userId,
  taskId,
  signal,
  reportHttp,
) => {
  const { error, status } = await runSyncRequest(userId, signal, () => syncDataClient
    .from('tasks')
    .delete()
    .eq('id', taskId)
    .eq('user_id', userId));

  reportHttp?.(status);
  if (error) {
    throw remoteTaskError(error, status);
  }
};

/* -------------------------------------------------------
   CLEAR
------------------------------------------------------- */

export const clearTasks = async (
  userId,
) => {
  const { error } = await supabase
    .from('tasks')
    .delete()
    .eq('user_id', userId);

  if (error) {
    throw error;
  }
};

/* -------------------------------------------------------
   SNAPSHOT SAVE

   Mantido apenas para migração/importação em lote.
   Não usar no CRUD normal.
------------------------------------------------------- */

export const saveTasks = async (
  userId,
  tasks,
) => {
  const canonicalTasks =
    normalizeTasks(tasks);

  const {
    data: existingTasks,
    error: loadError,
  } = await supabase
    .from('tasks')
    .select('id')
    .eq('user_id', userId);

  if (loadError) {
    throw loadError;
  }

  if (canonicalTasks.length > 0) {
    const rowsToUpsert =
      canonicalTasks.map((task) =>
        toDatabase(task, userId),
      );

    const { error: upsertError } =
      await supabase
        .from('tasks')
        .upsert(
          rowsToUpsert,
          {
            onConflict: 'id',
          },
        );

    if (upsertError) {
      throw upsertError;
    }
  }

  const currentIds =
    new Set(
      canonicalTasks.map(
        (task) => task.id,
      ),
    );

  const idsToDelete =
    existingTasks
      .map((task) => task.id)
      .filter(
        (id) =>
          !currentIds.has(id),
      );

  if (idsToDelete.length > 0) {
    const { error: deleteError } =
      await supabase
        .from('tasks')
        .delete()
        .eq('user_id', userId)
        .in('id', idsToDelete);

    if (deleteError) {
      throw deleteError;
    }
  }

  return canonicalTasks;
};
