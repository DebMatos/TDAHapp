import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Image } from 'react-native';
import { DrawerContentScrollView } from '@react-navigation/drawer';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeContext';
import { supabase } from '../lib/supabase';
import { SafeAreaView } from 'react-native-safe-area-context';
import TaskBanner from './TaskBanner';
import { CustomThemeToggle } from './ThemeToggle';
import { getTaskSyncState, subscribeTaskSyncStatus } from '../data/taskSyncStatus';
import { getQueuePresentation, TASK_SYNC_PRESENTATIONS } from '../data/taskSyncPresentation';

// Sync is a status, not a destination: one quiet line that only stands out when it needs attention.
const syncLine = status => {
  const state = getTaskSyncState(status);
  const presentation = TASK_SYNC_PRESENTATIONS[state] ?? TASK_SYNC_PRESENTATIONS.checking;
  const label = state === 'pending' ? getQueuePresentation(status.pending).label : presentation.title;
  return { state, icon: presentation.icon, label };
};

export function DrawerNavContent(props) {
  const { colors, isDark } = useTheme();
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);
  const [syncStatus, setSyncStatus] = useState(null);
  useEffect(() => subscribeTaskSyncStatus(setSyncStatus), []);
  const sync = syncStatus ? syncLine(syncStatus) : null;
  const syncColor = sync?.state === 'error' ? colors.danger : colors.textMuted;

  const handleSignOut = async () => {
    if (busy) return;
    setNotice(null);
    setBusy(true);
    try {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
    } catch {
      setNotice({
        title: 'Não foi possível terminar sessão',
        message:
          'A saída não foi confirmada. Verifica a ligação e tenta novamente. Os dados locais não foram apagados.',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.surface }]}>
      <DrawerContentScrollView {...props} contentContainerStyle={styles.scrollContent}>
        {/* Cabeçalho do Menu */}
        <View style={[styles.header, { borderBottomColor: colors.borderSoft }, {flexDirection: 'row', gap: 12, alignItems: 'flex-start', justifyContent: 'flex-start'}]}>
          <Image
            source={
              isDark
                ? require('../../assets/prilampoInicio.png')
                : require('../../assets/abelhaInicio.png')
            }
            style={{ width: 50, height: 50}}
          />
          <Text style={[styles.appTitle, { color: colors.text }]}>My Time</Text>
        </View>

        {/* The one main destination besides the timeline. */}
        <TouchableOpacity
          style={styles.navItem}
          onPress={() => props.navigation.navigate('Agenda')}
          accessibilityRole="button"
          accessibilityLabel="Abrir agenda"
          activeOpacity={0.7}
        >
          <Ionicons name="calendar-outline" size={22} color={colors.text} />
          <Text style={[styles.primaryText, { color: colors.text }]}>Agenda</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.navItem}
          onPress={() => props.navigation.navigate('PlanTomorrow', { request: Date.now() })}
          accessibilityRole="button"
          accessibilityLabel="Planear amanhã"
          activeOpacity={0.7}
        >
          <Ionicons name="moon-outline" size={22} color={colors.text} />
          <Text style={[styles.primaryText, { color: colors.text }]}>Planear amanhã</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.navItem}
          onPress={() => props.navigation.navigate('TimeReview')}
          accessibilityRole="button"
          accessibilityLabel="O meu tempo"
          activeOpacity={0.7}
        >
          <Ionicons name="stats-chart-outline" size={22} color={colors.text} />
          <Text style={[styles.primaryText, { color: colors.text }]}>O meu tempo</Text>
        </TouchableOpacity>

        <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.textMuted }]}>DEFINIÇÕES</Text>
        <TouchableOpacity
          style={styles.navItem}
          onPress={() => props.navigation.navigate('Categories')}
          accessibilityRole="button"
          accessibilityLabel="Gerir categorias"
          activeOpacity={0.7}
        >
          <Ionicons name="pricetags-outline" size={20} color={colors.textMuted} />
          <Text style={[styles.navItemText, { color: colors.text }]}>Categorias</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.navItem}
          onPress={() => props.navigation.navigate('DayPeriods')}
          accessibilityRole="button"
          accessibilityLabel="Períodos do dia"
          activeOpacity={0.7}
        >
          <Ionicons name="partly-sunny-outline" size={20} color={colors.textMuted} />
          <Text style={[styles.navItemText, { color: colors.text }]}>Períodos do dia</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.navItem}
          onPress={() => props.navigation.navigate('NotificationSettings')}
          accessibilityRole="button"
          accessibilityLabel="Notificações"
          activeOpacity={0.7}
        >
          <Ionicons name="notifications-outline" size={20} color={colors.textMuted} />
          <Text style={[styles.navItemText, { color: colors.text }]}>Notificações</Text>
        </TouchableOpacity>
        <View style={styles.navItem}>
          <Ionicons name="contrast-outline" size={20} color={colors.textMuted} />
          <Text style={[styles.navItemText, styles.grow, { color: colors.text }]}>Tema</Text>
          <CustomThemeToggle
            disabled={busy}
            onSaveError={() =>
              setNotice({
                title: 'A preferência de tema não ficou guardada',
                message:
                  'O tema foi aplicado nesta sessão, mas pode não ser mantido ao reabrir a aplicação. Tenta selecionar o tema novamente.',
              })
            }
          />
        </View>
      </DrawerContentScrollView>
      {/* <Rodapé do Menu (Terminar Sessão) */}
      <View style={[styles.footer, { borderTopColor: colors.borderSoft }]}>
        <TouchableOpacity
          style={styles.syncRow}
          onPress={() => props.navigation.navigate('SyncStatus')}
          accessibilityRole="button"
          accessibilityLabel={`Sincronização: ${sync?.label ?? 'A verificar'}. Abrir detalhes`}
          activeOpacity={0.7}
        >
          <MaterialCommunityIcons name={sync?.icon ?? 'cloud-outline'} size={18} color={syncColor} />
          <Text numberOfLines={1} style={[styles.syncText, { color: syncColor },
            sync?.state === 'error' && styles.syncTextAlert]}>
            {sync?.label ?? 'A verificar'}
          </Text>
          <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.signOutButton}
          onPress={handleSignOut}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel="Terminar sessão"
          accessibilityState={{ disabled: busy, busy }}
          activeOpacity={0.7}
        >
          <Ionicons name="log-out-outline" size={20} color={colors.danger} />
          <Text style={[styles.signOutText, { color: colors.danger }]}>Terminar sessão</Text>
        </TouchableOpacity>
      </View>
      <TaskBanner notice={notice} onDismiss={() => setNotice(null)} placement="top" />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  header: {
    paddingBottom: 16,
    marginBottom: 20,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  appTitle: {
    fontSize: 22,
    fontWeight: '700',
  },
  footer: {
    padding: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  signOutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
  },
  signOutText: {
    fontSize: 15,
    fontWeight: '600',
  },
  sectionTitle: {
    marginTop: 20,
    marginBottom: 4,
    paddingHorizontal: 12,
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 1,
  },
  primaryText: {
    fontSize: 16,
    fontWeight: '700',
  },
  grow: { flex: 1 },
  syncRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 4,
  },
  syncText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '500',
  },
  syncTextAlert: { fontWeight: '700' },
  navItem: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    borderRadius: 12,
  },
  navItemText: {
    fontSize: 15,
    fontWeight: '500',
  },
});
