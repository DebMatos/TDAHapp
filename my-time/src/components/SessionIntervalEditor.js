import React, { useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { updateTaskSession } from '../services/taskExecutionService';
import { syncTaskSessions } from '../services/taskSessionSyncService';
import { formatSessionTimestampInput, parseSessionTimestampInput } from '../utils/taskSessionHistory';

export default function SessionIntervalEditor({ session, onClose, onBusyChange }) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [start, setStart] = useState(() => formatSessionTimestampInput(session.startedAt));
  const [end, setEnd] = useState(() => formatSessionTimestampInput(session.endedAt));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const saving = useRef(false);

  const save = async () => {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    onBusyChange?.(true);
    setError(null);
    try {
      await updateTaskSession(session.taskId, session.id, {
        startedAt: parseSessionTimestampInput(start, session.startedAt),
        endedAt: parseSessionTimestampInput(end, session.endedAt),
      });
      syncTaskSessions().catch((failure) => console.warn('[Sessions] Correção pendente:', failure));
      onClose();
    } catch (failure) {
      setError(failure.message || 'Não foi possível guardar a correção.');
    } finally {
      saving.current = false;
      setBusy(false);
      onBusyChange?.(false);
    }
  };

  return (
    <View style={styles.editor}>
      <Text style={styles.hint}>Data e hora no formato AAAA-MM-DD HH:MM:SS</Text>
      <Text style={styles.label}>Início</Text>
      <TextInput
        accessibilityLabel="Início da sessão"
        value={start}
        onChangeText={setStart}
        autoCorrect={false}
        editable={!busy}
        style={styles.input}
      />
      <Text style={styles.label}>Fim</Text>
      <TextInput
        accessibilityLabel="Fim da sessão"
        value={end}
        onChangeText={setEnd}
        autoCorrect={false}
        editable={!busy}
        style={styles.input}
      />
      {error && <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}
      <View style={styles.actions}>
        <Pressable accessibilityRole="button" disabled={busy} onPress={onClose} style={styles.action}>
          <Text style={styles.secondary}>Cancelar</Text>
        </Pressable>
        <Pressable accessibilityRole="button" disabled={busy} onPress={save} style={styles.action}>
          <Text style={styles.primary}>{busy ? 'A guardar…' : 'Guardar correção'}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const createStyles = (colors) => StyleSheet.create({
  editor: { gap: 6, paddingVertical: 8 },
  hint: { color: colors.textSecondary, marginBottom: 4 },
  label: { color: colors.text, fontWeight: '600' },
  input: { color: colors.text, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border, paddingVertical: 10, fontVariant: ['tabular-nums'] },
  error: { color: colors.text, marginVertical: 6 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 16 },
  action: { justifyContent: 'center', minHeight: 44 },
  primary: { color: colors.action, fontWeight: '700' },
  secondary: { color: colors.textSecondary },
});
