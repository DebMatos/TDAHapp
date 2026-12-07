import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../theme/ThemeContext';
import { deleteTaskSession } from '../services/taskExecutionService';
import { syncTaskSessions } from '../services/taskSessionSyncService';
import { useTaskSessions, useTrackingClock } from '../hooks/useTaskSessions';
import SessionIntervalEditor from '../components/SessionIntervalEditor';
import SessionTimeline from '../components/SessionTimeline';
import { useCategories } from '../data/CategoryContext';
import { loadTasksSnapshot } from '../data/taskRepository';
import { buildSessionTimeline } from '../domain/sessionTimeline';
import {
  buildTaskSessionHistory,
  formatTrackingMinutes,
  getTrackingComparisonLabel,
} from '../utils/taskSessionHistory';

// Dia do plano original sem sessões nesse dia (ex.: planeada segunda, feita quarta).
const planDayLabel = (key) => {
  const [year, month, day] = key.split('-').map(Number);
  return new Intl.DateTimeFormat('pt-PT', { day: 'numeric', month: 'long' }).format(new Date(year, month - 1, day));
};

export default function TaskSessionHistoryScreen({ navigation, route }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const task = route.params?.task;
  const { snapshot, error } = useTaskSessions();
  const sessions = snapshot?.sessions ?? [];
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState(null);
  const deleteInProgress = useRef(false);

  const hasActiveSession = sessions.some((session) => session.taskId === task?.id && session.endedAt === null);
  const now = useTrackingClock(hasActiveSession);
  const history = useMemo(
    () => buildTaskSessionHistory(sessions, task?.id, new Date(now).toISOString()),
    [sessions, task?.id, now],
  );

  // Mini timeline (experimental): plano original + sessões, a partir dos mesmos registos.
  const { resolveCategory } = useCategories();
  const category = resolveCategory(task?.categoryId ?? 'inbox');
  // O "Previsto" vem da tarefa guardada (pode ter sido registado depois de abrir os detalhes).
  const [plannedAtStart, setPlannedAtStart] = useState(task?.plannedAtStart ?? null);
  const taskSessions = useMemo(
    () => sessions.filter((session) => session.taskId === task?.id),
    [sessions, task?.id],
  );
  useEffect(() => {
    let active = true;
    loadTasksSnapshot()
      .then(({ tasks }) => {
        const stored = tasks.find((item) => item.id === task?.id);
        if (active && stored) setPlannedAtStart(stored.plannedAtStart ?? null);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [task?.id, taskSessions.length]);
  const strips = useMemo(
    () => buildSessionTimeline({ sessions: taskSessions, plan: plannedAtStart, now }),
    [taskSessions, plannedAtStart, now],
  );
  // Tocar num bloco abre a correção dessa sessão; a sessão em curso não é editável.
  const selectFromTimeline = (sessionId) => {
    const session = taskSessions.find((item) => item.id === sessionId);
    if (!session || session.endedAt === null || busy) return;
    setActionError(null);
    setDeleting(null);
    setEditing(sessionId);
  };

  const remove = async (id) => {
    if (deleteInProgress.current) return;
    deleteInProgress.current = true;
    setBusy(true);
    setActionError(null);
    try {
      await deleteTaskSession(task.id, id);
      setDeleting(null);
      syncTaskSessions().catch((failure) => console.warn('[Sessions] Eliminação pendente:', failure));
    } catch (failure) {
      setActionError(failure.message || 'Não foi possível apagar a sessão.');
    } finally {
      deleteInProgress.current = false;
      setBusy(false);
    }
  };

  const estimatedMinutes = Number(task?.durationMinutes) || 0;
  const comparison = task?.status === 'completed'
    ? getTrackingComparisonLabel(history.totalMinutes, estimatedMinutes)
    : null;

  return (
    <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom }]}> 
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Voltar"
          onPress={() => navigation.goBack()}
          style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
        >
          <Ionicons name="arrow-back" size={23} color={colors.text} />
        </Pressable>
        <Text accessibilityRole="header" style={styles.headerTitle}>Histórico de sessões</Text>
        <View style={styles.backButton} />
      </View>

      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Text style={styles.taskTitle}>{task?.title || 'Tarefa'}</Text>
        <Text style={styles.estimated}>Previsto: {formatTrackingMinutes(estimatedMinutes)}</Text>

        <View style={styles.summary}>
          <Text style={styles.totalLabel}>Tempo registado: {formatTrackingMinutes(history.totalMinutes)}</Text>
          {comparison && <Text style={styles.comparison}>{comparison}</Text>}
        </View>

        <View style={styles.divider} />

        {actionError && <Text accessibilityLiveRegion="polite" style={styles.stateText}>{actionError}</Text>}

        {error ? (
          <Text accessibilityLiveRegion="polite" style={styles.stateText}>
            Não foi possível carregar o histórico local.
          </Text>
        ) : !snapshot ? (
          <View style={styles.centerState}>
            <ActivityIndicator color={colors.action} />
            <Text style={styles.stateText}>A carregar sessões…</Text>
          </View>
        ) : history.groups.length === 0 ? (
          <Text style={styles.stateText}>Ainda não há sessões registadas para esta tarefa.</Text>
        ) : (
          <>
          {strips.length > 0 && (
            <SessionTimeline
              strips={strips}
              category={category}
              selectedId={editing}
              hasPlan={Boolean(plannedAtStart)}
              onSelect={selectFromTimeline}
              dayLabel={(key) => history.groups.find((group) => group.key === key)?.label ?? planDayLabel(key)}
            />
          )}
          {history.groups.map((group) => (
            <View key={group.key} style={styles.group}>
              <Text style={styles.dateTitle}>{group.label}</Text>
              {group.sessions.map((session) => (
                <View key={session.id}>
                  <View style={styles.sessionRow}>
                    <Text style={styles.sessionTime}>{session.startLabel} → {session.endLabel}</Text>
                    <Text style={styles.sessionDuration}>
                      {formatTrackingMinutes(session.durationMinutes)}
                    </Text>
                    {session.endedAt !== null && (
                      <View style={styles.rowActions}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Editar sessão de ${session.startLabel} a ${session.endLabel}`}
                          disabled={busy}
                          onPress={() => {
                            setActionError(null);
                            setDeleting(null);
                            setEditing(session.id);
                          }}
                          style={styles.iconButton}
                        >
                          <Ionicons name="pencil-outline" size={18} color={colors.action} />
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Apagar sessão de ${session.startLabel} a ${session.endLabel}`}
                          disabled={busy}
                          onPress={() => {
                            setActionError(null);
                            setEditing(null);
                            setDeleting(session.id);
                          }}
                          style={styles.iconButton}
                        >
                          <Ionicons name="trash-outline" size={18} color={colors.textSecondary} />
                        </Pressable>
                      </View>
                    )}
                  </View>
                  {editing === session.id && (
                    <SessionIntervalEditor session={session} onClose={() => setEditing(null)} onBusyChange={setBusy} />
                  )}
                  {deleting === session.id && (
                    <View>
                      <Text style={styles.stateText}>Apagar este registo de tempo?</Text>
                      <View style={styles.confirmActions}>
                        <Pressable accessibilityRole="button" disabled={busy} onPress={() => {
                          setDeleting(null);
                          setActionError(null);
                        }} style={styles.textButton}>
                          <Text style={styles.stateText}>Cancelar</Text>
                        </Pressable>
                        <Pressable accessibilityRole="button" disabled={busy} onPress={() => remove(session.id)} style={styles.textButton}>
                          <Text style={styles.deleteLabel}>{busy ? 'A apagar…' : 'Apagar registo'}</Text>
                        </Pressable>
                      </View>
                    </View>
                  )}
                </View>
              ))}
            </View>
          ))}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const createStyles = (colors) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  header: { minHeight: 56, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderSoft },
  backButton: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { color: colors.text, fontSize: 18, fontWeight: '700' },
  content: { paddingHorizontal: 22, paddingTop: 28, paddingBottom: 36 },
  taskTitle: { color: colors.text, fontSize: 24, lineHeight: 31, fontWeight: '700' },
  estimated: { color: colors.textSecondary, fontSize: 14, marginTop: 8 },
  summary: { marginTop: 28, gap: 6 },
  totalLabel: { color: colors.text, fontSize: 17, lineHeight: 24, fontWeight: '600' },
  comparison: { color: colors.textSecondary, fontSize: 14, lineHeight: 20 },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.borderSoft, marginVertical: 24 },
  centerState: { alignItems: 'center', gap: 10, paddingVertical: 24 },
  stateText: { color: colors.textMuted, fontSize: 14, lineHeight: 21 },
  group: { marginBottom: 24 },
  dateTitle: { color: colors.text, fontSize: 15, fontWeight: '700', marginBottom: 12 },
  sessionRow: { minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  sessionTime: { flex: 1, color: colors.textSecondary, fontSize: 14, lineHeight: 20, fontVariant: ['tabular-nums'] },
  sessionDuration: { color: colors.textSecondary, fontSize: 14, lineHeight: 20, fontWeight: '600', fontVariant: ['tabular-nums'], textAlign: 'right' },
  rowActions: { flexDirection: 'row' },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  confirmActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 16 },
  textButton: { minHeight: 44, justifyContent: 'center' },
  deleteLabel: { color: colors.action, fontWeight: '700' },
  pressed: { opacity: 0.7 },
});
