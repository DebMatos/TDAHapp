import React, { useEffect, useRef, useState } from 'react';
import { AppState, Keyboard, Linking, ScrollView, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeContext';
import { createSegmentStyles } from '../theme/styles/taskSheets.styles';
import { planTimeOptions, reminderLeadFromInput, reminderUnits } from '../services/taskReminderPlan';
import {
  getReminderPermission, readPlanPreferences, readReminderPreferences, remindersSupported,
  requestReminderPermission, savePlanPreferences, saveReminderPreferences,
} from '../services/taskReminders';
import { formatTimeFromMinutes } from '../utils/time';

const units = { minutes: 'Minutos', hours: 'Horas', days: 'Dias' };
// [nome lido, valor, unidade, rótulo curto da barra]
const presets = [
  ['5 minutos', '5', 'minutes', '5 min'],
  ['15 minutos', '15', 'minutes', '15 min'],
  ['30 minutos', '30', 'minutes', '30 min'],
  ['1 hora', '1', 'hours', '1 h'],
];
const presetLeads = presets.map(([, value, unit]) => Number(value) * reminderUnits[unit]);

export default function NotificationSettingsScreen({ navigation }) {
  const { colors, isDark } = useTheme();
  const [preferences, setPreferences] = useState(null);
  const [permission, setPermission] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState(null);
  const [inputError, setInputError] = useState('');
  const [customOpen, setCustomOpen] = useState(false);
  const draftRef = useRef(null);
  const latest = useRef(null);
  const [planPreferences, setPlanPreferences] = useState(null);

  useEffect(() => {
    let active = true;
    const refreshPermission = () => getReminderPermission()
      .then(value => { if (active) setPermission(value); })
      .catch(() => { if (active) setError('Não foi possível verificar a autorização do sistema.'); });
    readReminderPreferences()
      .then(value => {
        if (active) {
          latest.current = value;
          setPreferences(value);
        }
      })
      .catch(() => { if (active) setError('Não foi possível carregar as preferências.'); });
    readPlanPreferences()
      .then(value => { if (active) setPlanPreferences(value); })
      .catch(() => { if (active) setError('Não foi possível carregar as preferências.'); });
    void refreshPermission();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') void refreshPermission();
    });
    return () => { active = false; subscription.remove(); };
  }, []);

  const save = async changes => {
    const previous = latest.current;
    if (!previous || busy) return;
    const next = { ...previous, ...changes };
    latest.current = next;
    setPreferences(next);
    setError('');
    try {
      await saveReminderPreferences(next);
    } catch {
      if (latest.current !== next) return;
      setError('Não foi possível atualizar os avisos. Tenta novamente.');
      const stored = await readReminderPreferences().catch(() => previous);
      if (latest.current === next) {
        latest.current = stored;
        setPreferences(stored);
      }
    }
  };

  const savePlan = async changes => {
    const previous = planPreferences;
    if (!previous) return;
    const next = { ...previous, ...changes };
    setPlanPreferences(next);
    setError('');
    try {
      await savePlanPreferences(next);
    } catch {
      setPlanPreferences(previous);
      setError('Não foi possível atualizar o aviso da noite. Tenta novamente.');
    }
  };

  const updateDraft = value => {
    draftRef.current = value;
    setDraft(value);
    setInputError('');
  };

  const applyLead = (amount, unit, { dismiss = false } = {}) => {
    const lead = reminderLeadFromInput(amount, unit);
    if (lead === null) {
      setInputError('Introduz um número inteiro maior que zero.');
      return;
    }
    updateDraft(null);
    void save({ lead, unit });
    if (dismiss) Keyboard.dismiss();
  };

  const authorize = async () => {
    setBusy(true);
    setError('');
    try {
      if (permission === 'blocked') await Linking.openSettings();
      else setPermission(await requestReminderPermission());
    } catch {
      setError('Não foi possível abrir a autorização. Tenta novamente.');
    } finally {
      setBusy(false);
    }
  };

  const disabled = !remindersSupported || busy || !preferences;
  const leadDisabled = disabled || !preferences?.enabled;
  const notificationsEnabled = Boolean(preferences?.enabled);
  const savedUnit = preferences?.unit ?? 'minutes';
  const savedAmount = preferences ? String(preferences.lead / reminderUnits[savedUnit]) : '';
  const unit = draft?.unit ?? savedUnit;
  const amount = draft?.amount ?? savedAmount;
  const finishEditing = () => {
    const pending = draftRef.current;
    if (pending && latest.current?.enabled) applyLead(pending.amount, pending.unit);
  };
  const setEnabled = enabled => {
    const pending = draftRef.current;
    const lead = pending ? reminderLeadFromInput(pending.amount, pending.unit) : null;
    updateDraft(null);
    void save(lead === null ? { enabled } : { enabled, lead, unit: pending.unit });
    Keyboard.dismiss();
  };
  const savedLead = preferences?.lead;
  const customSelected = customOpen || (preferences != null && !presetLeads.includes(savedLead));
  const choosePreset = (value, presetUnit) => {
    setCustomOpen(false);
    applyLead(value, presetUnit, { dismiss: true });
  };
  const permissionMessage = permission === 'blocked'
    ? 'O sistema bloqueou as notificações da My Time.'
    : permission === 'exact'
      ? 'Autoriza alarmes exatos para melhorar a pontualidade dos avisos no Android.'
      : 'Autoriza as notificações para receber avisos.';
  const permissionLabel = permission === 'blocked'
    ? 'Abrir definições do sistema'
    : permission === 'exact' ? 'Autorizar alarmes exatos' : 'Autorizar notificações';
  const segments = createSegmentStyles(colors, isDark);
  // Uma opção da barra segmentada partilhada (Agenda, Sessões, O meu tempo).
  const segment = ({ key, label, spoken, checked, onPress, disabled: off = false }) => (
    <TouchableOpacity key={key} accessibilityRole="radio" accessibilityLabel={spoken ?? label}
      accessibilityState={{ checked, disabled: off }} disabled={off}
      onPress={onPress} style={[segments.segment, checked && segments.segmentSelected]} activeOpacity={0.7}>
      <Text numberOfLines={1} style={[segments.segmentText, checked && segments.segmentTextSelected]}>{label}</Text>
    </TouchableOpacity>
  );
  const switchProps = value => ({
    trackColor: { false: colors.surfaceMuted, true: colors.selectionSoft },
    thumbColor: value ? colors.selection : colors.textMuted,
    ios_backgroundColor: colors.surfaceMuted,
  });
  const needsPermission = remindersSupported && (notificationsEnabled || planPreferences?.enabled)
    && permission && permission !== 'granted';
  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.surface }]}>
      <View style={[styles.header, { borderBottomColor: colors.borderSoft }]}>
        <TouchableOpacity style={styles.headerButton} onPress={() => {
          finishEditing();
          navigation.goBack();
        }}
          accessibilityRole="button" accessibilityLabel="Voltar" activeOpacity={0.7}>
          <Ionicons name="arrow-back" size={22} color={colors.text} />
        </TouchableOpacity>
        <Text accessibilityRole="header" numberOfLines={1} style={[styles.heading, { color: colors.text }]}>Notificações</Text>
        <View style={styles.headerButton} />
      </View>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {!remindersSupported && (
          <Text style={[styles.note, { color: colors.textSecondary }]}>Os avisos estão disponíveis na aplicação móvel.</Text>
        )}
        {needsPermission && (
          <View style={styles.permission}>
            <Ionicons name="alert-circle-outline" size={18} color={colors.textSecondary} />
            <View style={styles.permissionCopy}>
              <Text style={[styles.note, { color: colors.textSecondary }]}>{permissionMessage}</Text>
              <TouchableOpacity accessibilityRole="button" disabled={busy} onPress={authorize}
                accessibilityState={{ disabled: busy, busy }} style={styles.permissionAction} activeOpacity={0.7}>
                <Text style={[styles.permissionActionText, { color: colors.selectionText }]}>{permissionLabel}</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
        {error ? <Text accessibilityLiveRegion="polite" style={[styles.note, styles.error, { color: colors.danger }]}>{error}</Text> : null}

        <View style={styles.block}>
          <View style={styles.switchRow}>
            <Text style={[styles.switchLabel, { color: colors.text }]}>Avisar antes das tarefas</Text>
            <Switch accessibilityLabel="Avisar antes das tarefas" value={notificationsEnabled}
              disabled={disabled} onValueChange={setEnabled} {...switchProps(notificationsEnabled)} />
          </View>
          {notificationsEnabled && (
            <>
              <Text accessibilityRole="header" style={[styles.question, { color: colors.textMuted }]}>Quanto tempo antes?</Text>
              <View accessibilityRole="radiogroup" accessibilityLabel="Antecedência do aviso" style={segments.bar}>
                {presets.map(([spoken, value, presetUnit, label], index) => segment({
                  key: spoken, label, spoken,
                  checked: !customSelected && savedLead === presetLeads[index],
                  disabled: leadDisabled,
                  onPress: () => choosePreset(value, presetUnit),
                }))}
                {segment({
                  key: 'custom', label: 'Outro', spoken: 'Outro valor', checked: customSelected,
                  disabled: leadDisabled, onPress: () => setCustomOpen(true),
                })}
              </View>
              {customSelected && (
                <View style={styles.custom}>
                  <View style={styles.customRow}>
                    <TextInput
                      accessibilityLabel="Valor da antecedência"
                      value={amount}
                      editable={!leadDisabled}
                      keyboardType="number-pad"
                      returnKeyType="done"
                      onChangeText={value => updateDraft({ amount: value, unit })}
                      onEndEditing={finishEditing}
                      onSubmitEditing={finishEditing}
                      style={[styles.amount, { color: colors.text, backgroundColor: isDark ? colors.surfaceSoft : colors.surfaceMuted }]}
                    />
                    <View accessibilityRole="radiogroup" accessibilityLabel="Unidade da antecedência" style={[segments.bar, styles.units]}>
                      {Object.entries(units).map(([key, label]) => segment({
                        key, label, checked: unit === key, disabled: leadDisabled,
                        onPress: () => {
                          const value = draftRef.current?.amount ?? amount;
                          updateDraft({ amount: value, unit: key });
                          applyLead(value, key, { dismiss: true });
                        },
                      }))}
                    </View>
                  </View>
                  {!!inputError && <Text accessibilityLiveRegion="polite" style={[styles.note, { color: colors.danger }]}>{inputError}</Text>}
                </View>
              )}
            </>
          )}
        </View>

        {remindersSupported && planPreferences && (
          <View style={[styles.block, styles.separated, { borderTopColor: colors.borderSoft }]}>
            <View style={styles.switchRow}>
              <Text style={[styles.switchLabel, { color: colors.text }]}>Avisar para planear amanhã</Text>
              <Switch accessibilityLabel="Avisar para planear amanhã" value={planPreferences.enabled}
                onValueChange={enabled => void savePlan({ enabled })} {...switchProps(planPreferences.enabled)} />
            </View>
            {planPreferences.enabled && (
              <>
                <Text accessibilityRole="header" style={[styles.question, { color: colors.textMuted }]}>A que horas?</Text>
                <View accessibilityRole="radiogroup" accessibilityLabel="Hora do aviso da noite" style={segments.bar}>
                  {planTimeOptions.map(time => segment({
                    key: String(time), label: formatTimeFromMinutes(time),
                    checked: planPreferences.time === time,
                    onPress: () => void savePlan({ time }),
                  }))}
                </View>
                <Text style={[styles.note, styles.hint, { color: colors.textMuted }]}>Só avisa quando há sugestões.</Text>
              </>
            )}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { minHeight: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, borderBottomWidth: 1 },
  headerButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  heading: { flex: 1, textAlign: 'center', fontSize: 18, fontWeight: '700' },
  content: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 32 },
  block: { paddingBottom: 20 },
  separated: { borderTopWidth: 1, paddingTop: 8 },
  switchRow: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 12 },
  switchLabel: { flex: 1, fontSize: 16, fontWeight: '600' },
  note: { fontSize: 13, lineHeight: 18 },
  error: { marginTop: 8 },
  hint: { marginTop: 8 },
  permission: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingTop: 12 },
  permissionCopy: { flex: 1 },
  permissionAction: { minHeight: 44, alignSelf: 'flex-start', justifyContent: 'center' },
  permissionActionText: { fontSize: 14, fontWeight: '600' },
  question: { fontSize: 13, fontWeight: '600', marginBottom: 8 },
  custom: { marginTop: 10, gap: 6 },
  customRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  amount: { width: 72, minHeight: 48, borderRadius: 16, textAlign: 'center', fontSize: 20, fontWeight: '600', fontVariant: ['tabular-nums'] },
  units: { flex: 1 },
});
