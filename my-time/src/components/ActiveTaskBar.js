import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeContext';
import {
  formatChronometerDuration,
  formatEstimate,
  getRemainingEstimateFraction,
} from '../utils/trackingChronometer';

export default function ActiveTaskBar({ task, running, durationMs, onPress, onToggle, onFinish, busy = false }) {
  const { colors, isDark } = useTheme();
  if (!task) return null;
  const estimateMinutes = Number(task.durationMinutes) || 0;
  const remaining = getRemainingEstimateFraction(durationMs, estimateMinutes);
  const panelStyle = {
    backgroundColor: colors.surface,
    borderColor: isDark ? colors.border : colors.now,
    elevation: isDark ? 0 : 2,
    shadowColor: colors.floatingButton.shadow,
    shadowOffset: { width: 0, height: isDark ? 0 : 2 },
    shadowOpacity: isDark ? 0 : 0.08,
    shadowRadius: isDark ? 0 : 8,
  };
  const elapsedLabel = formatChronometerDuration(durationMs);

  return (
    <View style={[styles.container, panelStyle]}>
      {remaining !== null && (
        <View
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel="Tempo previsto restante"
          accessibilityValue={{ min: 0, max: 100, now: Math.round(remaining * 100) }}
          style={[styles.track, { backgroundColor: colors.borderSoft }]}
        >
          <View
            style={[
              styles.fill,
              { width: `${remaining * 100}%`, backgroundColor: running ? colors.now : colors.textMuted },
            ]}
          />
        </View>
      )}
      <View style={styles.row}>
        <TouchableOpacity
          style={styles.taskInfo}
          accessibilityRole="button"
          accessibilityLabel={`Abrir detalhes de ${task.title}`}
          onPress={onPress}
        >
          <Text numberOfLines={1} style={[styles.title, { color: colors.text }]}>{task.title}</Text>
          <Text numberOfLines={1} style={[styles.meta, { color: colors.textSecondary }]}>
            <Text style={[styles.elapsed, { color: colors.text }]}>{elapsedLabel}</Text>
            {estimateMinutes > 0 ? `  •  previsto ${formatEstimate(estimateMinutes)}` : ''}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.action, styles.stop, { borderColor: colors.danger }]}
          accessibilityRole="button"
          accessibilityLabel="Terminar registo de tempo"
          accessibilityState={{ disabled: busy, busy }}
          disabled={busy}
          hitSlop={4}
          activeOpacity={0.7}
          onPress={onFinish}
        >
          <View style={[styles.stopFill, { backgroundColor: colors.danger }]} />
          <Ionicons name="stop" size={15} color={colors.danger} />
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.action, { backgroundColor: colors.now }]}
          accessibilityRole="button"
          accessibilityLabel={running ? 'Pausar tarefa' : 'Retomar tarefa'}
          accessibilityState={{ disabled: busy, busy }}
          disabled={busy}
          hitSlop={4}
          activeOpacity={0.7}
          onPress={onToggle}
        >
          <Ionicons name={running ? 'pause' : 'play'} size={18} color={colors.onNow} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginHorizontal: 14,
    marginTop: 6,
    marginBottom: 18,
    borderWidth: 1,
    borderRadius: 16,
    overflow: 'hidden',
  },
  track: { height: 3, width: '100%' },
  fill: { height: '100%' },
  row: {
    paddingLeft: 14,
    paddingRight: 10,
    paddingVertical: 7,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  taskInfo: { flex: 1, minWidth: 0, gap: 1 },
  title: { fontSize: 15, fontWeight: '700' },
  meta: { fontSize: 13 },
  elapsed: { fontWeight: '600', fontVariant: ['tabular-nums'] },
  action: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stop: { borderWidth: 1, overflow: 'hidden' },
  stopFill: { ...StyleSheet.absoluteFillObject, opacity: 0.16 },
});
