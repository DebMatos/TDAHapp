import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../theme/ThemeContext';
import InlineTimePicker from '../components/InlineTimePicker';
import { deleteSession, getTaskSessions, updateSessionTimes } from '../services/taskExecutionService';
import { syncTaskSessions } from '../services/taskSessionSyncService';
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

export default function TaskSessionHistoryScreen({ navigation, route }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const task = route.params?.task;
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(() => new Date().toISOString());
  // Sessão aberta para corrigir: { id, start, end, saving, error }.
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

  const openEditor = (session) => {
    if (session.endedAt === null) {
      Alert.alert('Sessão em curso', 'Termina a sessão antes de a corrigires.');
      return;
    }
    setEditing(editing?.id === session.id ? null : {
      id: session.id,
      start: sessionTimeInput(session.startedAt),
      end: sessionTimeInput(session.endedAt),
      saving: false,
      error: null,
    });
  };

  const saveEditing = async () => {
    const session = sessions.find((item) => item.id === editing?.id);
    if (!session || editing.saving) return;
    setEditing({ ...editing, saving: true, error: null });
    try {
      await updateSessionTimes(session.id, sessionTimesFromInput(session, editing.start, editing.end));
      await reload();
      setEditing(null);
      pushPending();
    } catch (error) {
      setEditing((current) => current && {
        ...current, saving: false, error: error?.message ?? 'Não foi possível guardar a sessão.',
      });
    }
  };

  const confirmDelete = (session) => {
    Alert.alert(
      'Apagar sessão?',
      `${sessionTimeInput(session.startedAt)} → ${sessionTimeInput(session.endedAt)} deixa de contar para o tempo registado.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Apagar',
          style: 'destructive',
          onPress: async () => {
            try {
              await deleteSession(session.id);
              await reload();
              setEditing(null);
              pushPending();
            } catch (error) {
              Alert.alert('Apagar sessão', error?.message ?? 'Não foi possível apagar a sessão.');
            }
          },
        },
      ],
    );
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

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Text style={styles.taskTitle}>{task?.title || 'Tarefa'}</Text>
        <Text style={styles.estimated}>Previsto: {formatTrackingMinutes(estimatedMinutes)}</Text>

        <View style={styles.summary}>
          <Text style={styles.totalLabel}>Tempo registado: {formatTrackingMinutes(history.totalMinutes)}</Text>
          {comparison && <Text style={styles.comparison}>{comparison}</Text>}
        </View>

        <View style={styles.divider} />

        {loading ? (
          <View style={styles.centerState}>
            <ActivityIndicator color={colors.action} />
            <Text style={styles.stateText}>A carregar sessões…</Text>
          </View>
        ) : failed ? (
          <Text accessibilityLiveRegion="polite" style={styles.stateText}>
            Não foi possível carregar o histórico local. Os registos não foram alterados.
          </Text>
        ) : history.groups.length === 0 ? (
          <Text style={styles.stateText}>Ainda não há sessões registadas para esta tarefa.</Text>
        ) : (
          history.groups.map((group) => (
            <View key={group.key} style={styles.group}>
              <Text style={styles.dateTitle}>{group.label}</Text>
              {group.sessions.map((session) => (
                <View key={session.id}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Sessão ${session.startLabel} a ${session.endLabel}, ${formatTrackingMinutes(session.durationMinutes)}. Tocar para corrigir.`}
                    onPress={() => openEditor(session)}
                    style={({ pressed }) => [styles.sessionRow, pressed && styles.pressed]}
                  >
                    <Text style={styles.sessionTime}>
                      {session.startLabel} → {session.endLabel}
                    </Text>
                    <Text style={styles.sessionDuration}>
                      {formatTrackingMinutes(session.durationMinutes)}
                    </Text>
                    {session.endedAt !== null && (
                      <Ionicons
                        name={editing?.id === session.id ? 'chevron-up' : 'create-outline'}
                        size={17}
                        color={colors.textMuted}
                      />
                    )}
                  </Pressable>

                  {editing?.id === session.id && (
                    <View style={styles.editor}>
                      <Text style={styles.editorLabel}>Início</Text>
                      <InlineTimePicker
                        value={editing.start}
                        disabled={editing.saving}
                        onChange={(start) => setEditing((current) => current && { ...current, start, error: null })}
                      />
                      <Text style={styles.editorLabel}>Fim</Text>
                      <InlineTimePicker
                        value={editing.end}
                        disabled={editing.saving}
                        onChange={(end) => setEditing((current) => current && { ...current, end, error: null })}
                      />
                      {editing.end < editing.start && (
                        <Text style={styles.editorHint}>O fim fica no dia seguinte.</Text>
                      )}
                      {editing.error && (
                        <Text accessibilityLiveRegion="polite" style={styles.editorError}>{editing.error}</Text>
                      )}
                      <View style={styles.editorActions}>
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => confirmDelete(session)}
                          disabled={editing.saving}
                          style={({ pressed }) => [styles.editorButton, pressed && styles.pressed]}
                        >
                          <Text style={styles.deleteText}>Apagar</Text>
                        </Pressable>
                        <View style={styles.editorSpacer} />
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => setEditing(null)}
                          disabled={editing.saving}
                          style={({ pressed }) => [styles.editorButton, pressed && styles.pressed]}
                        >
                          <Text style={styles.cancelText}>Cancelar</Text>
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          onPress={saveEditing}
                          disabled={editing.saving}
                          style={({ pressed }) => [styles.editorButton, pressed && styles.pressed]}
                        >
                          <Text style={styles.saveText}>{editing.saving ? 'A guardar…' : 'Guardar'}</Text>
                        </Pressable>
                      </View>
                    </View>
                  )}
                </View>
              ))}
            </View>
          ))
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
  sessionRow: { minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16 },
  sessionTime: { flex: 1, color: colors.textSecondary, fontSize: 14, lineHeight: 20, fontVariant: ['tabular-nums'] },
  sessionDuration: { color: colors.textSecondary, fontSize: 14, lineHeight: 20, fontWeight: '600', fontVariant: ['tabular-nums'], textAlign: 'right' },
  editor: { paddingVertical: 12, gap: 6, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.borderSoft, marginBottom: 8 },
  editorLabel: { color: colors.textSecondary, fontSize: 13, fontWeight: '600', marginTop: 4 },
  editorHint: { color: colors.textMuted, fontSize: 13, lineHeight: 19 },
  editorError: { color: colors.text, fontSize: 13, lineHeight: 19 },
  editorActions: { flexDirection: 'row', alignItems: 'center', marginTop: 8 },
  editorSpacer: { flex: 1 },
  editorButton: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center' },
  deleteText: { color: colors.danger, fontSize: 15, fontWeight: '600' },
  cancelText: { color: colors.textSecondary, fontSize: 15, fontWeight: '600' },
  saveText: { color: colors.saveAction ?? colors.action, fontSize: 15, fontWeight: '700' },
  pressed: { opacity: 0.7 },
});
