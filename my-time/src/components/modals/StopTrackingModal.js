import React, { useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../theme/ThemeContext';
import { createTaskSheetStyles } from '../../theme/styles/taskSheets.styles';
import { DAY_MINUTES, TIMELINE_START_MINUTES } from '../../constants/timeline';
import { formatTimeFromMinutes, timeToMinutes } from '../../utils/time';
import {
  buildTaskSessionHistory,
  formatTrackingMinutes,
  getPlannedDurationMinutes,
  getTrackingComparisonLabel,
} from '../../utils/taskSessionHistory';
import SessionIntervalEditor from '../SessionIntervalEditor';

export default function StopTrackingModal({ task, sessions, onClose, onConfirm }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const sheet = useMemo(() => createTaskSheetStyles(colors), [colors]);
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [complete, setComplete] = useState(false);
  const [updatePlan, setUpdatePlan] = useState(false);
  const [showSessions, setShowSessions] = useState(false);
  const [editing, setEditing] = useState(null);
  const [editingBusy, setEditingBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const confirming = useRef(false);

  const history = useMemo(() => buildTaskSessionHistory(
    sessions.filter((session) => session.endedAt !== null), task.id,
  ), [sessions, task.id]);
  const planned = task.durationMinutes ?? 0;
  const proposed = getPlannedDurationMinutes(history.totalMinutes * 60000);
  const canUpdatePlan = proposed !== null && proposed !== planned;
  const endMinutes = timeToMinutes(task.startTime, TIMELINE_START_MINUTES) + proposed;
  const daysLater = Math.floor(endMinutes / DAY_MINUTES);
  const nextEnd = formatTimeFromMinutes(endMinutes);
  const activeEdit = history.sessions.find((session) => session.id === editing);
  const close = () => {
    if (!confirming.current && !editingBusy) onClose();
  };

  const confirm = async () => {
    if (confirming.current || activeEdit) return;
    const changes = {};
    if (complete) changes.status = 'completed';
    if (updatePlan && canUpdatePlan) changes.durationMinutes = proposed;
    confirming.current = true;
    setBusy(true);
    setError(null);
    try {
      if (Object.keys(changes).length) await onConfirm(changes);
      onClose();
    } catch (failure) {
      setError(failure.message || 'Não foi possível guardar as alterações à tarefa.');
    } finally {
      confirming.current = false;
      setBusy(false);
    }
  };

  const option = (label, checked, onPress, disabled) => (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={styles.option}
    >
      <Ionicons name={checked ? 'checkbox-outline' : 'square-outline'} size={22} color={colors.action} />
      <Text style={disabled ? styles.secondary : styles.label}>{label}</Text>
    </Pressable>
  );

  return (
    <Modal visible transparent animationType="slide" onRequestClose={close}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={[sheet.overlay, styles.overlay]}
      >
        <Pressable style={sheet.backdrop} onPress={close} accessible={false} />
        <View accessibilityViewIsModal style={[sheet.surface, styles.surface, { paddingBottom: Math.max(insets.bottom, 12) }]}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[sheet.content, styles.content]}>
            <Text accessibilityRole="header" style={styles.title}>Registo terminado</Text>
            <Text numberOfLines={1} style={styles.secondary}>{task.title}</Text>
            <View style={styles.summary}>
              <Text style={styles.secondary}>Planeado: {planned ? formatTrackingMinutes(planned) : 'Sem duração planeada'}</Text>
              <Text style={styles.label}>Registado: {formatTrackingMinutes(history.totalMinutes)}</Text>
              {!!planned && <Text style={styles.secondary}>{getTrackingComparisonLabel(history.totalMinutes, planned)}</Text>}
            </View>

            {!!history.sessions.length && !activeEdit && (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: showSessions }}
                disabled={busy}
                style={styles.action}
                onPress={() => {
                  if (history.sessions.length === 1) setEditing(history.sessions[0].id);
                  else setShowSessions(!showSessions);
                }}
              >
                <Text style={styles.link}>Corrigir tempo registado</Text>
              </Pressable>
            )}
            {showSessions && !activeEdit && history.groups.map((group) => (
              <View key={group.key}>
                <Text style={styles.secondary}>{group.label}</Text>
                {group.sessions.map((session) => (
                  <Pressable
                    key={session.id}
                    accessibilityRole="button"
                    accessibilityLabel={`Editar sessão de ${session.startLabel} a ${session.endLabel}`}
                    disabled={busy}
                    onPress={() => setEditing(session.id)}
                    style={styles.session}
                  >
                    <Text style={styles.label}>{session.startLabel} → {session.endLabel}</Text>
                    <Ionicons name="pencil-outline" size={18} color={colors.action} />
                  </Pressable>
                ))}
              </View>
            ))}
            {activeEdit && (
              <SessionIntervalEditor
                key={activeEdit.id}
                session={activeEdit}
                onClose={() => {
                  setEditing(null);
                  setShowSessions(false);
                }}
                onBusyChange={setEditingBusy}
              />
            )}

            {!activeEdit && (
              <>
                {task.status !== 'completed' && option(
                  'Marcar tarefa como concluída', complete, () => setComplete(!complete), busy,
                )}
                {canUpdatePlan && option(
                  'Atualizar duração planeada', updatePlan, () => setUpdatePlan(!updatePlan), busy,
                )}
                {updatePlan && canUpdatePlan && (
                  <Text style={styles.secondary}>
                    {formatTrackingMinutes(proposed)} · Novo fim às {nextEnd}
                    {daysLater === 1 ? ' (dia seguinte)' : daysLater > 1 ? ` (+${daysLater} dias)` : ''}
                  </Text>
                )}
                {error && <Text accessibilityLiveRegion="polite" style={styles.label}>{error}</Text>}
                <View style={styles.actions}>
                  <Pressable accessibilityRole="button" disabled={busy} onPress={close} style={styles.action}>
                    <Text style={styles.secondary}>Fechar</Text>
                  </Pressable>
                  <Pressable accessibilityRole="button" disabled={busy} onPress={confirm} style={styles.action}>
                    <Text style={styles.link}>{busy ? 'A guardar…' : 'Confirmar'}</Text>
                  </Pressable>
                </View>
              </>
            )}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const createStyles = (colors) => StyleSheet.create({
  overlay: { justifyContent: 'flex-end' },
  surface: { maxHeight: '85%' },
  content: { paddingTop: 18, gap: 4 },
  title: { color: colors.text, fontSize: 20, fontWeight: '700' },
  summary: { paddingVertical: 8, gap: 4 },
  label: { color: colors.text, flexShrink: 1 },
  secondary: { color: colors.textSecondary, flexShrink: 1 },
  link: { color: colors.action, fontWeight: '700' },
  action: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  option: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 },
  session: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 12 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 22 },
});
