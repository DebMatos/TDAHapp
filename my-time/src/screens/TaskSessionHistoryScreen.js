import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../theme/ThemeContext';
import InlineTimePicker from '../components/InlineTimePicker';
import SessionTimeline from '../components/SessionTimeline';
import { useCategories } from '../data/CategoryContext';
import { buildSessionTimeline } from '../domain/sessionTimeline';
import { loadTasksSnapshot } from '../data/taskRepository';
import { deleteSession, getTaskSessions, updateSessionTimes } from '../services/taskExecutionService';
import { syncTaskSessions } from '../services/taskSessionSyncService';
import { getFloatingButtonStyles } from '../theme/styles/buttons.styles';
import { createSegmentStyles, createTaskSheetStyles } from '../theme/styles/taskSheets.styles';
import {
  buildTaskSessionHistory,
  formatTrackingMinutes,
  getTrackingComparisonLabel,
  sessionTimeInput,
  sessionTimesFromInput,
} from '../utils/taskSessionHistory';

const pushPending = () => syncTaskSessions().catch((error) => {
  console.warn('[Sessions] Alteração pendente de sincronização:', error);
});

const dateKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

// "Hoje" and "Ontem" read faster than a date; older groups keep the date.
const relativeGroupLabel = (group, nowIso) => {
  const today = new Date(nowIso);
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (group.key === dateKey(today)) return 'Hoje';
  if (group.key === dateKey(yesterday)) return 'Ontem';
  return group.label;
};

// Dia do plano original sem sessões nesse dia (ex.: planeada segunda, feita quarta).
const planDayLabel = (key) => {
  const [year, month, day] = key.split('-').map(Number);
  return new Intl.DateTimeFormat('pt-PT', { day: 'numeric', month: 'long' }).format(new Date(year, month - 1, day));
};

export default function TaskSessionHistoryScreen({ navigation, route }) {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const buttonStyles = getFloatingButtonStyles(isDark);
  const task = route.params?.task;
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(() => new Date().toISOString());
  // Session open for correction: { id, start, end, field, confirmDelete, saving, error }.
  const [editing, setEditing] = useState(null);

  const reload = useCallback(() => getTaskSessions(task?.id).then(setSessions), [task?.id]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setFailed(false);
    setEditing(null);
    getTaskSessions(task?.id)
      .then((items) => { if (active) setSessions(items); })
      .catch(() => { if (active) setFailed(true); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [task?.id]);

  const patch = (values) => setEditing((current) => current && { ...current, ...values });

  const toggleEditor = (session) => {
    setEditing(editing?.id === session.id ? null : {
      id: session.id,
      start: sessionTimeInput(session.startedAt),
      end: sessionTimeInput(session.endedAt),
      field: 'start',
      confirmDelete: false,
      saving: false,
      error: null,
    });
  };

  const saveEditing = async () => {
    const session = sessions.find((item) => item.id === editing?.id);
    if (!session || editing.saving) return;
    patch({ saving: true, error: null });
    try {
      await updateSessionTimes(session.id, sessionTimesFromInput(session, editing.start, editing.end));
      await reload();
      setEditing(null);
      pushPending();
    } catch (error) {
      patch({ saving: false, error: error?.message ?? 'Não foi possível guardar a sessão.' });
    }
  };

  const removeEditing = async () => {
    if (!editing || editing.saving) return;
    patch({ saving: true, error: null });
    try {
      await deleteSession(editing.id);
      await reload();
      setEditing(null);
      pushPending();
    } catch (error) {
      patch({ saving: false, confirmDelete: false, error: error?.message ?? 'Não foi possível apagar a sessão.' });
    }
  };

  const hasActiveSession = sessions.some((session) => session.endedAt === null);
  useEffect(() => {
    if (!hasActiveSession) return undefined;
    const timer = setInterval(() => setNow(new Date().toISOString()), 1000);
    return () => clearInterval(timer);
  }, [hasActiveSession]);

  const history = useMemo(
    () => buildTaskSessionHistory(sessions, task?.id, now),
    [sessions, task?.id, now],
  );
  // Mini timeline (experimental): plano original + sessões, a partir dos mesmos registos.
  const { resolveCategory } = useCategories();
  const category = resolveCategory(task?.categoryId ?? 'inbox');
  // O "Previsto" vem da tarefa guardada (pode ter sido registado depois de abrir os detalhes).
  const [plannedAtStart, setPlannedAtStart] = useState(task?.plannedAtStart ?? null);
  useEffect(() => {
    let active = true;
    loadTasksSnapshot()
      .then(({ tasks }) => {
        const stored = tasks.find((item) => item.id === task?.id);
        if (active && stored) setPlannedAtStart(stored.plannedAtStart ?? null);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [task?.id, sessions]);
  const strips = useMemo(
    () => buildSessionTimeline({ sessions, plan: plannedAtStart, now }),
    [sessions, plannedAtStart, now],
  );
  const selectFromTimeline = (sessionId) => {
    const session = sessions.find((item) => item.id === sessionId);
    if (session && editing?.id !== sessionId) toggleEditor(session);
  };
  const estimatedMinutes = Number(task?.durationMinutes) || 0;
  const comparison = task?.status === 'completed' && estimatedMinutes > 0
    ? getTrackingComparisonLabel(history.totalMinutes, estimatedMinutes)
    : null;

  const renderEditor = () => {
    const fieldSegment = (field, label) => {
      const selected = editing.field === field;
      return (
        <Pressable
          key={field}
          accessibilityRole="button"
          accessibilityLabel={`${label} ${editing[field]}`}
          accessibilityState={{ selected, disabled: editing.saving }}
          disabled={editing.saving}
          onPress={() => patch({ field, error: null })}
          style={[styles.segment, selected && styles.segmentSelected]}
        >
          <Text style={[styles.segmentText, selected && styles.segmentTextSelected]}>{label}</Text>
          <Text style={[styles.segmentValue, selected && styles.segmentTextSelected]}>{editing[field]}</Text>
        </Pressable>
      );
    };

    return (
      <View style={styles.editor}>
        <View style={styles.bar}>
          {fieldSegment('start', 'Início')}
          {fieldSegment('end', 'Fim')}
        </View>
        <InlineTimePicker
          key={editing.field}
          value={editing[editing.field]}
          disabled={editing.saving}
          onChange={(time) => patch({ [editing.field]: time, error: null })}
        />
        {editing.end < editing.start && (
          <Text style={styles.editorHint}>O fim fica no dia seguinte.</Text>
        )}
        {editing.error && (
          <Text accessibilityLiveRegion="polite" style={styles.editorError}>{editing.error}</Text>
        )}

        {editing.confirmDelete ? (
          <View style={styles.confirm}>
            <Text style={styles.confirmText}>Apagar esta sessão?</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: editing.saving }}
              disabled={editing.saving}
              onPress={() => patch({ confirmDelete: false })}
              style={({ pressed }) => [styles.textButton, pressed && styles.pressed]}
            >
              <Text style={styles.quietText}>Cancelar</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Confirmar apagar sessão"
              accessibilityState={{ disabled: editing.saving, busy: editing.saving }}
              disabled={editing.saving}
              onPress={removeEditing}
              style={({ pressed }) => [styles.textButton, pressed && styles.pressed]}
            >
              <Text style={styles.deleteText}>Apagar</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.editorFooter}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Apagar sessão"
              accessibilityState={{ disabled: editing.saving }}
              disabled={editing.saving}
              onPress={() => patch({ confirmDelete: true, error: null })}
              style={({ pressed }) => [styles.textButton, styles.deleteButton, pressed && styles.pressed]}
            >
              <Ionicons name="trash-outline" size={18} color={colors.textSecondary} />
              <Text style={styles.quietText}>Apagar</Text>
            </Pressable>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={`Guardar sessão ${editing.start} a ${editing.end}`}
              accessibilityState={{ disabled: editing.saving, busy: editing.saving }}
              disabled={editing.saving}
              onPress={saveEditing}
              style={[buttonStyles.floatingButton, styles.submit, editing.saving && styles.submitDisabled]}
            >
              <Ionicons name={editing.saving ? 'hourglass-outline' : 'arrow-up'} size={22} color={colors.text} />
            </TouchableOpacity>
          </View>
        )}
      </View>
    );
  };

  const renderSession = (session) => {
    const running = session.endedAt === null;
    const open = editing?.id === session.id;
    const duration = formatTrackingMinutes(session.durationMinutes);

    if (running) {
      // The open session is still being measured: show it live, without an edit affordance.
      return (
        <View key={session.id} style={styles.sessionRow}
          accessible accessibilityLabel={`Sessão em curso desde ${session.startLabel}, ${duration}`}>
          <Text style={styles.sessionTime}>{session.startLabel} → </Text>
          <View style={styles.runningDot} />
          <Text style={[styles.sessionTime, styles.runningText]}>agora</Text>
          <Text style={styles.sessionDuration}>{duration}</Text>
          <View style={styles.rowIcon} />
        </View>
      );
    }

    return (
      <View key={session.id} style={open && styles.sessionOpen}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Sessão ${session.startLabel} a ${session.endLabel}, ${duration}`}
          accessibilityHint={open ? 'Fecha sem guardar' : 'Corrigir ou apagar esta sessão'}
          accessibilityState={{ expanded: open }}
          onPress={() => toggleEditor(session)}
          style={({ pressed }) => [styles.sessionRow, pressed && styles.pressed]}
        >
          <Text style={[styles.sessionTime, open && styles.sessionTimeOpen]}>
            {session.startLabel} → {session.endLabel}
          </Text>
          <Text style={[styles.sessionDuration, open && styles.sessionTimeOpen]}>{duration}</Text>
          <Ionicons
            name={open ? 'chevron-up' : 'chevron-down'}
            size={16}
            color={colors.textMuted}
            style={styles.rowIcon}
          />
        </Pressable>
        {open && renderEditor()}
      </View>
    );
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Voltar"
          onPress={() => navigation.goBack()}
          style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
        >
          <Ionicons name="arrow-back" size={22} color={colors.text} />
        </Pressable>
        <Text accessibilityRole="header" numberOfLines={1} style={styles.headerTitle}>Sessões</Text>
        <View style={styles.iconButton} />
      </View>

      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <Text numberOfLines={2} style={styles.taskTitle}>{task?.title || 'Tarefa'}</Text>
        <View style={styles.summary} accessible
          accessibilityLabel={`Tempo registado ${formatTrackingMinutes(history.totalMinutes)}${estimatedMinutes ? `, previsto ${formatTrackingMinutes(estimatedMinutes)}` : ''}`}>
          <Text style={styles.total}>{formatTrackingMinutes(history.totalMinutes)}</Text>
          <Text style={styles.totalMeta}>
            registado{estimatedMinutes ? `  •  previsto ${formatTrackingMinutes(estimatedMinutes)}` : ''}
          </Text>
        </View>
        {comparison && <Text style={styles.comparison}>{comparison}</Text>}

        {loading ? (
          <View style={styles.centerState}>
            <ActivityIndicator color={colors.textMuted} />
            <Text style={styles.stateText}>A carregar sessões…</Text>
          </View>
        ) : failed ? (
          <Text accessibilityLiveRegion="polite" style={[styles.stateText, styles.stateGap]}>
            Não foi possível carregar o histórico local. Os registos não foram alterados.
          </Text>
        ) : history.groups.length === 0 ? (
          <Text style={[styles.stateText, styles.stateGap]}>Ainda não há sessões registadas para esta tarefa.</Text>
        ) : (
          <>
          {strips.length > 0 && (
            <SessionTimeline
              strips={strips}
              category={category}
              selectedId={editing?.id ?? null}
              hasPlan={Boolean(plannedAtStart)}
              onSelect={selectFromTimeline}
              dayLabel={(key) => relativeGroupLabel(
                history.groups.find((group) => group.key === key) ?? { key, label: planDayLabel(key) }, now)}
            />
          )}
          {history.groups.map((group) => (
            <View key={group.key} style={styles.group}>
              <Text accessibilityRole="header" style={styles.dateTitle}>{relativeGroupLabel(group, now)}</Text>
              {group.sessions.map(renderSession)}
            </View>
          ))}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const createStyles = (colors, isDark) => {
  const sheet = createTaskSheetStyles(colors);
  return StyleSheet.create({
    ...createSegmentStyles(colors, isDark),
    screen: { flex: 1, backgroundColor: colors.surface },
    header: {
      minHeight: 56, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center',
      borderBottomWidth: 1, borderBottomColor: colors.borderSoft,
    },
    iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    headerTitle: { flex: 1, textAlign: 'center', color: colors.text, fontSize: 18, fontWeight: '700' },
    content: { paddingHorizontal: 20, paddingTop: 20, paddingBottom: 36 },
    taskTitle: { color: colors.textSecondary, fontSize: 15, lineHeight: 21, fontWeight: '600' },
    summary: { marginTop: 6, flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', columnGap: 10 },
    total: { color: colors.text, fontSize: 28, lineHeight: 34, fontWeight: '700', fontVariant: ['tabular-nums'] },
    totalMeta: { color: colors.textMuted, fontSize: 14, fontVariant: ['tabular-nums'] },
    comparison: { marginTop: 4, color: colors.textSecondary, fontSize: 14, lineHeight: 20 },
    centerState: { alignItems: 'center', gap: 10, paddingVertical: 32 },
    stateText: { color: colors.textMuted, fontSize: 14, lineHeight: 21 },
    stateGap: { marginTop: 28 },
    group: { marginTop: 24 },
    dateTitle: { color: colors.textMuted, fontSize: 13, fontWeight: '600', marginBottom: 4, paddingHorizontal: 8 },
    sessionOpen: { marginVertical: 2 },
    sessionRow: { minHeight: 44, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center' },
    sessionTime: { color: colors.text, fontSize: 15, fontVariant: ['tabular-nums'] },
    sessionTimeOpen: { fontWeight: '700' },
    sessionDuration: {
      flex: 1, color: colors.textSecondary, fontSize: 15, fontWeight: '600',
      fontVariant: ['tabular-nums'], textAlign: 'right',
    },
    rowIcon: { width: 28, textAlign: 'right' },
    runningDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.now, marginRight: 6 },
    runningText: { color: colors.textSecondary },
    editor: { paddingHorizontal: 8, paddingBottom: 8, gap: 8 },
    segmentValue: { fontSize: 15, fontWeight: '600', color: colors.textSecondary, fontVariant: ['tabular-nums'] },
    editorHint: { color: colors.textMuted, fontSize: 13, lineHeight: 19 },
    editorError: { color: colors.danger, fontSize: 13, lineHeight: 19 },
    editorFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    confirm: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 4 },
    confirmText: { flex: 1, color: colors.text, fontSize: 14, fontWeight: '600' },
    textButton: { minHeight: 44, paddingHorizontal: 10, justifyContent: 'center' },
    deleteButton: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 0 },
    quietText: { color: colors.textSecondary, fontSize: 14, fontWeight: '600' },
    deleteText: { color: colors.danger, fontSize: 14, fontWeight: '700' },
    submit: sheet.actionButton,
    submitDisabled: { opacity: 0.6 },
    pressed: { opacity: 0.7 },
  });
};
