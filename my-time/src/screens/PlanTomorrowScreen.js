import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useCategories } from '../data/CategoryContext';
import { loadTasksSnapshot } from '../data/taskRepository';
import { buildPastedTask } from '../domain/taskClipboard';
import {
  buildTomorrowProposal,
  describeSourceDay,
  findProposalOverlaps,
  formatTargetDay,
  isPlanApplied,
  planSourceDay,
  shiftDateKey,
  timelineDayOf,
  timelineTodayKey,
} from '../domain/tomorrowPlan';
import { buildEstimateLearning, describeLearningShort } from '../domain/timeReview';
import { getAllSessions, getTrackedDurationMs } from '../services/taskExecutionService';
import * as taskService from '../services/taskService';
import { getFloatingButtonStyles } from '../theme/styles/buttons.styles';
import { createTaskSheetStyles } from '../theme/styles/taskSheets.styles';
import { useTheme } from '../theme/ThemeContext';
import { formatDuration, formatTimeFromMinutes, timeToMinutes } from '../utils/time';

// Minutos registados nas tarefas de origem que foram concluídas.
const loadTrackedMinutes = async (tasks) => {
  const entries = await Promise.all(tasks
    .filter((task) => task.status === 'completed')
    .map(async (task) => {
      const ms = await getTrackedDurationMs(task.id).catch(() => 0);
      return [task.id, Math.round(ms / 60_000)];
    }));
  return new Map(entries);
};

const spanOf = (startTime, durationMinutes) => {
  const duration = Math.max(1, Number(durationMinutes) || 30);
  const end = formatTimeFromMinutes(timeToMinutes(startTime, 420) + duration);
  return { end, duration };
};

export default function PlanTomorrowScreen({ navigation, route }) {
  const { colors, isDark } = useTheme();
  const { resolveCategory } = useCategories();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const buttonStyles = getFloatingButtonStyles(isDark);
  const [proposal, setProposal] = useState(null);
  const [selected, setSelected] = useState(() => new Set());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [learning, setLearning] = useState(() => new Map());

  const todayDay = timelineTodayKey(new Date());
  const targetDay = route.params?.targetDay ?? shiftDateKey(todayDay, 1);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { tasks } = await loadTasksSnapshot();
      const sources = new Set([planSourceDay(targetDay, 'week'), planSourceDay(targetDay, 'day')]);
      const trackedMinutes = await loadTrackedMinutes(
        tasks.filter((task) => sources.has(timelineDayOf(task))),
      );
      const next = buildTomorrowProposal({ tasks, targetDay, todayDay, trackedMinutes });
      setProposal(next);
      // Aprendizagem por categoria (últimos 28 dias); se falhar, a proposta segue sem ela.
      const sessions = await getAllSessions().catch(() => []);
      setLearning(new Map(buildEstimateLearning({ tasks, sessions, untilDay: todayDay })
        .map((entry) => [entry.categoryId, entry])));
      setSelected(new Set([...next.weekCopies, ...next.dayCopies, ...next.leftover]
        .filter((item) => item.selected).map((item) => item.id)));
    } catch (loadError) {
      console.warn('[Plano] Falha ao preparar a proposta:', loadError);
      setError('Não foi possível preparar a proposta. Tenta novamente.');
    } finally {
      setLoading(false);
    }
  }, [targetDay, todayDay]);

  // Recarrega sempre que o ecrã é aberto (pode vir do aviso da noite).
  useEffect(() => { void load(); }, [load, route.params?.request]);

  const items = useMemo(
    () => (proposal ? [...proposal.weekCopies, ...proposal.dayCopies, ...proposal.leftover] : []),
    [proposal],
  );
  const selectable = items.filter((item) => !item.planned);
  const chosen = selectable.filter((item) => selected.has(item.id));
  const overlaps = findProposalOverlaps(chosen, proposal?.alreadyPlanned ?? []);

  const toggle = (id) => setSelected((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const setAll = (list, value) => setSelected((current) => {
    const next = new Set(current);
    list.forEach((item) => (value ? next.add(item.id) : next.delete(item.id)));
    return next;
  });

  const apply = async () => {
    if (saving || chosen.length === 0) return;
    setSaving(true);
    setError('');
    const failed = [];
    for (const item of chosen) {
      try {
        if (item.kind === 'move') {
          await taskService.moveTask({
            taskId: item.sourceTask.id,
            schedule: { date: item.date, startTime: item.startTime },
          });
        } else {
          await taskService.createTask({
            ...buildPastedTask(item.sourceTask, { date: item.date, startTime: item.startTime }),
            durationMinutes: item.durationMinutes,
          });
        }
      } catch (applyError) {
        console.warn('[Plano] Falha ao aplicar', item.title, applyError);
        failed.push(item.title);
      }
    }
    setSaving(false);
    if (failed.length > 0) {
      setError(`Não foi possível adicionar: ${failed.join(', ')}. O resto ficou guardado.`);
      void load();
      return;
    }
    navigation.navigate('Home', { agendaDate: targetDay, agendaRequest: Date.now() });
  };

  // Sugestão que já está no dia: não se marca, mostra o que lá ficou e a diferença.
  const renderApplied = (item) => {
    const category = resolveCategory(item.sourceTask.categoryId ?? 'inbox');
    const { end, duration } = spanOf(item.planned.startTime, item.planned.durationMinutes);
    const changed = item.planned.startTime !== item.startTime
      || duration !== Math.max(1, Number(item.durationMinutes) || 30);
    const suggestion = `${item.startTime} · ${formatDuration(item.durationMinutes)}`;
    return (
      <View key={item.id} accessible
        accessibilityLabel={`${item.title}, já no dia, ${item.planned.startTime} a ${end}${changed ? `. Sugerido ${suggestion}` : ''}`}
        style={styles.row}>
        <Ionicons name="checkmark" size={22} color={colors.textMuted} />
        <Ionicons name={category.icon} size={18} color={colors.textFaint} />
        <View style={styles.rowCopy}>
          <Text numberOfLines={1} style={styles.appliedTitle}>{item.title}</Text>
          <Text numberOfLines={1} style={styles.rowMeta}>
            No dia · {item.planned.startTime}–{end} · {formatDuration(duration)}
          </Text>
          {changed && <Text numberOfLines={1} style={styles.rowNote}>Sugerido {suggestion}</Text>}
        </View>
      </View>
    );
  };

  const renderItem = (item) => {
    if (item.planned) return renderApplied(item);
    const checked = selected.has(item.id);
    const category = resolveCategory(item.sourceTask.categoryId ?? 'inbox');
    const { end } = spanOf(item.startTime, item.durationMinutes);
    const clash = checked ? overlaps.get(item.id) : null;
    const usesRealTime = item.realMinutes !== null && item.realMinutes !== item.plannedMinutes;
    // Quando a duração já vem do tempo real, o aviso da categoria não acrescenta nada.
    const tendency = !usesRealTime && learning.get(item.sourceTask.categoryId ?? 'inbox');
    const tendencyText = tendency ? describeLearningShort(tendency) : '';
    const spokenDuration = usesRealTime
      ? `${formatDuration(item.durationMinutes)}, tempo real (previsto ${formatDuration(item.plannedMinutes)})`
      : formatDuration(item.durationMinutes);
    return (
      <Pressable
        key={item.id}
        accessibilityRole="checkbox"
        accessibilityState={{ checked, disabled: saving }}
        accessibilityLabel={`${item.title}, ${item.startTime} a ${end}, ${spokenDuration}${tendencyText ? `. ${tendencyText}` : ''}${clash ? `. Ao mesmo tempo que ${clash}` : ''}`}
        disabled={saving}
        onPress={() => toggle(item.id)}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      >
        <Ionicons
          name={checked ? 'checkbox' : 'square-outline'}
          size={22}
          color={checked ? colors.selectionIndicator : colors.textFaint}
        />
        <Ionicons name={category.icon} size={18} color={checked ? category.color : colors.textFaint} />
        <View style={styles.rowCopy}>
          <Text numberOfLines={1} style={[styles.rowTitle, !checked && styles.unchecked]}>{item.title}</Text>
          <Text numberOfLines={1} style={styles.rowMeta}>
            {item.startTime}–{end} · {formatDuration(item.durationMinutes)}{usesRealTime ? ' · tempo real' : ''}
          </Text>
          {!!tendencyText && <Text numberOfLines={1} style={styles.rowNote}>{tendencyText}</Text>}
          {item.repeats && !clash && <Text style={styles.rowNote}>Também está noutra lista.</Text>}
          {clash && (
            <View style={styles.clash}>
              <Ionicons name="alert-circle-outline" size={14} color={colors.textSecondary} />
              <Text numberOfLines={1} style={styles.clashText}>Ao mesmo tempo que “{clash}”</Text>
            </View>
          )}
        </View>
      </Pressable>
    );
  };

  const renderPlanned = (task) => {
    const category = resolveCategory(task.categoryId ?? 'inbox');
    const { end, duration } = spanOf(task.startTime, task.durationMinutes);
    return (
      <View key={task.id} accessible accessibilityLabel={`${task.title}, ${task.startTime} a ${end}, já no dia`}
        style={styles.row}>
        <View style={styles.checkSpacer} />
        <Ionicons name={category.icon} size={18} color={colors.textFaint} />
        <View style={styles.rowCopy}>
          <Text numberOfLines={1} style={styles.appliedTitle}>{task.title}</Text>
          <Text numberOfLines={1} style={styles.rowMeta}>{task.startTime}–{end} · {formatDuration(duration)}</Text>
        </View>
      </View>
    );
  };

  const section = (title, list, render = renderItem) => {
    if (list.length === 0) return null;
    const open = render === renderItem ? list.filter((item) => !item.planned) : [];
    const allOn = open.length > 0 && open.every((item) => selected.has(item.id));
    return (
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>{title}</Text>
          {open.length > 1 && (
            <Pressable accessibilityRole="button" accessibilityLabel={`${allOn ? 'Desmarcar' : 'Marcar'} todas: ${title}`}
              disabled={saving} onPress={() => setAll(open, !allOn)} hitSlop={8}
              style={({ pressed }) => [styles.sectionAction, pressed && styles.pressed]}>
              <Text style={styles.sectionActionText}>{allOn ? 'Desmarcar todas' : 'Marcar todas'}</Text>
            </Pressable>
          )}
        </View>
        {list.map(render)}
      </View>
    );
  };

  const isTomorrow = shiftDateKey(todayDay, 1) === targetDay;
  const nothing = proposal && items.length === 0 && proposal.otherPlanned.length === 0;
  const applied = proposal && isPlanApplied(proposal);
  const dayLabel = proposal ? describeSourceDay(proposal.dayBefore, todayDay) : '';
  const dayTitle = dayLabel === 'Dia anterior' ? 'Como no dia anterior' : `Como ${dayLabel.toLocaleLowerCase('pt-PT')}`;
  const intro = applied
    ? (selectable.length > 0 ? 'Plano aplicado. Ainda podes juntar o que faltar.' : 'Plano aplicado. Está tudo no dia.')
    : items.length === 0 ? 'Não há sugestões para este dia.' : 'Fica no dia só o que estiver marcado.';
  const saveLabel = chosen.length === 1 ? 'Pôr 1 tarefa no dia' : `Pôr ${chosen.length} tarefas no dia`;

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Voltar" onPress={() => navigation.goBack()}
          style={({ pressed }) => [styles.headerButton, pressed && styles.pressed]}>
          <Ionicons name="arrow-back" size={22} color={colors.text} />
        </Pressable>
        <Text accessibilityRole="header" style={styles.heading}>{isTomorrow ? 'Planear amanhã' : 'Planear o dia'}</Text>
        <View style={styles.headerButton} />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.day}>{formatTargetDay(targetDay)}</Text>

        {loading && !proposal && <ActivityIndicator style={styles.spinner} color={colors.selection} />}

        {proposal && !nothing && (
          <View style={styles.introLine}>
            {applied && <Ionicons name="checkmark-circle" size={18} color={colors.selectionIndicator} />}
            <Text accessibilityLiveRegion="polite" style={[styles.intro, applied && styles.introApplied]}>{intro}</Text>
          </View>
        )}

        {proposal && nothing && !loading && (
          <View style={styles.empty}>
            <Image source={isDark ? require('../../assets/pirilampo.png') : require('../../assets/abelha.png')}
              style={styles.mascot} resizeMode="contain" />
            <Text style={styles.emptyTitle}>Nada para propor</Text>
            <Text style={styles.emptyText}>
              Não há tarefas na semana passada nem no dia anterior, e não ficou nada por fazer.
            </Text>
          </View>
        )}

        {proposal && (
          <View style={loading && styles.refreshing}>
            {section('Como na semana passada', proposal.weekCopies)}
            {section(dayTitle, proposal.dayCopies)}
            {section('Ficou por fazer hoje', proposal.leftover)}
            {section(items.length > 0 ? 'Outras no dia' : 'Já no dia', proposal.otherPlanned, renderPlanned)}
          </View>
        )}

        {!!error && <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}
      </ScrollView>

      {proposal && selectable.length > 0 && (
        <View style={styles.footer}>
          <Text accessibilityLiveRegion="polite" style={styles.count}>
            {chosen.length === 0 ? 'Nenhuma selecionada'
              : chosen.length === 1 ? '1 selecionada' : `${chosen.length} selecionadas`}
          </Text>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={chosen.length === 0 ? 'Nenhuma selecionada' : saveLabel}
            accessibilityState={{ disabled: saving || loading || chosen.length === 0, busy: saving }}
            disabled={saving || loading || chosen.length === 0}
            onPress={apply}
            style={[buttonStyles.floatingButton, styles.submit, (saving || chosen.length === 0) && styles.submitDisabled]}
          >
            <Ionicons name={saving ? 'hourglass-outline' : 'arrow-up'} size={22} color={colors.text} />
          </TouchableOpacity>
        </View>
      )}
    </SafeAreaView>
  );
}

const createStyles = (colors) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  header: { minHeight: 56, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: colors.borderSoft },
  headerButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  heading: { flex: 1, color: colors.text, fontSize: 18, fontWeight: '700', textAlign: 'center' },
  content: { paddingHorizontal: 20, paddingTop: 20, paddingBottom: 32 },
  day: { color: colors.text, fontSize: 22, fontWeight: '700' },
  introLine: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 },
  intro: { flexShrink: 1, color: colors.textMuted, fontSize: 14, lineHeight: 20 },
  introApplied: { color: colors.selectionText, fontWeight: '600' },
  spinner: { marginTop: 32 },
  refreshing: { opacity: 0.5 },
  section: { marginTop: 24 },
  sectionHeader: { minHeight: 28, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 2 },
  sectionTitle: { flexShrink: 1, color: colors.textMuted, fontSize: 13, fontWeight: '600' },
  sectionAction: { paddingVertical: 4, paddingLeft: 12 },
  sectionActionText: { color: colors.selectionText, fontSize: 13, fontWeight: '600' },
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  checkSpacer: { width: 22 },
  rowCopy: { flex: 1, minWidth: 0, gap: 2 },
  rowTitle: { color: colors.text, fontSize: 15, fontWeight: '600' },
  unchecked: { color: colors.textMuted, fontWeight: '500' },
  appliedTitle: { color: colors.textMuted, fontSize: 15, fontWeight: '500' },
  rowMeta: { color: colors.textMuted, fontSize: 13, lineHeight: 18, fontVariant: ['tabular-nums'] },
  rowNote: { color: colors.textMuted, fontSize: 12, lineHeight: 16, fontVariant: ['tabular-nums'] },
  clash: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  clashText: { flexShrink: 1, color: colors.textSecondary, fontSize: 12, lineHeight: 16, fontWeight: '600' },
  error: { color: colors.danger, fontSize: 13, lineHeight: 18, marginTop: 16 },
  empty: { alignItems: 'center', gap: 8, paddingHorizontal: 12, marginTop: 40 },
  mascot: { width: 58, height: 58, opacity: 0.78, marginBottom: 4 },
  emptyTitle: { color: colors.text, fontSize: 16, fontWeight: '700' },
  emptyText: { color: colors.textMuted, fontSize: 14, lineHeight: 20, textAlign: 'center' },
  footer: { minHeight: 68, paddingHorizontal: 20, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: 1, borderTopColor: colors.borderSoft },
  count: { color: colors.text, fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  submit: createTaskSheetStyles(colors).actionButton,
  submitDisabled: { opacity: 0.45 },
  pressed: { opacity: 0.7 },
});
