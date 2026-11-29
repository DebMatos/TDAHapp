import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import DraggableFlatList, { ScaleDecorator } from 'react-native-draggable-flatlist';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import CategorySheet from '../components/CategorySheet';
import { useCategories } from '../data/CategoryContext';
import { createCategory, saveCategoryOrder, updateCategory } from '../data/categoryRepository';
import { canArchiveCategory, categoryAppearance, getFavoriteCategories, MAX_FAVORITE_CATEGORIES } from '../config/categories';
import { useTheme } from '../theme/ThemeContext';

const FAILURE = 'Não foi possível guardar a alteração. Tenta novamente.';

export default function CategoryManagementScreen({ navigation }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { categories, loading, error } = useCategories();
  // null = closed, 'create' = new category, otherwise the category being edited.
  const [editing, setEditing] = useState(null);
  const [archivedOpen, setArchivedOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');

  const favorites = getFavoriteCategories(categories);
  const favoriteIds = new Set(favorites.map(item => item.id));
  const full = favorites.length >= MAX_FAVORITE_CATEGORIES;
  const others = categories.filter(item => !item.archived && !favoriteIds.has(item.id))
    .sort((a, b) => a.label.localeCompare(b.label, 'pt'));
  const archived = categories.filter(item => item.archived)
    .sort((a, b) => a.label.localeCompare(b.label, 'pt'));

  // Success is shown by the list itself; only failures get a message.
  const run = async (action, { closeSheet = false } = {}) => {
    if (busy) return;
    setBusy(true);
    setFailure('');
    try {
      await action();
      if (closeSheet) setEditing(null);
    } catch {
      setFailure(FAILURE);
    } finally {
      setBusy(false);
    }
  };

  const order = ids => run(() => saveCategoryOrder(ids));
  const toggleFavorite = item => {
    const ids = favorites.map(value => value.id);
    if (favoriteIds.has(item.id)) order(ids.filter(id => id !== item.id));
    else if (!full) order([...ids, item.id]);
  };
  const move = (index, offset) => {
    const target = index + offset;
    if (target < 0 || target >= favorites.length) return;
    const ids = favorites.map(item => item.id);
    [ids[index], ids[target]] = [ids[target], ids[index]];
    order(ids);
  };

  const editingCategory = editing && editing !== 'create' ? editing : null;
  const sheet = (
    <CategorySheet
      visible={editing !== null}
      category={editingCategory}
      busy={busy}
      onClose={() => setEditing(null)}
      onSave={values => run(
        () => (editingCategory ? updateCategory(editingCategory.id, values) : createCategory(values)),
        { closeSheet: true },
      )}
      onArchive={editingCategory && !editingCategory.archived && canArchiveCategory(editingCategory.id)
        ? () => run(() => updateCategory(editingCategory.id, { archived: true, favoriteOrder: null }), { closeSheet: true })
        : null}
      onRestore={editingCategory?.archived
        ? () => run(() => updateCategory(editingCategory.id, { archived: false, favoriteOrder: null }), { closeSheet: true })
        : null}
    />
  );

  const star = item => {
    const favorite = favoriteIds.has(item.id);
    const disabled = busy || (!favorite && full);
    return (
      <Pressable accessibilityRole="button"
        accessibilityLabel={favorite ? `Remover ${item.label} das favoritas` : `Adicionar ${item.label} às favoritas`}
        accessibilityState={{ disabled, selected: favorite }} disabled={disabled} onPress={() => toggleFavorite(item)}
        style={({ pressed }) => [styles.iconButton, pressed && styles.pressed, disabled && !favorite && styles.dim]}>
        <Ionicons name={favorite ? 'star' : 'star-outline'} size={20} color={favorite ? colors.selectionIndicator : colors.textMuted} />
      </Pressable>
    );
  };

  const label = item => (
    <Pressable accessibilityRole="button" accessibilityLabel={`Editar ${item.label}`} disabled={busy}
      onPress={() => setEditing(item)} style={({ pressed }) => [styles.rowMain, pressed && styles.pressed]}>
      <Ionicons name={item.icon} size={22} color={categoryAppearance(item, colors).color} />
      <Text numberOfLines={1} style={styles.rowText}>{item.label}</Text>
    </Pressable>
  );

  const favoriteRow = ({ item, drag, isActive, getIndex }) => {
    const index = getIndex() ?? 0;
    return (
      <ScaleDecorator>
        <View style={[styles.row, isActive && styles.rowActive]}>
          {star(item)}
          {label(item)}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Reordenar ${item.label}`}
            accessibilityHint="Arrasta para mudar a ordem"
            accessibilityActions={[
              ...(index > 0 ? [{ name: 'moveUp', label: 'Mover para cima' }] : []),
              ...(index < favorites.length - 1 ? [{ name: 'moveDown', label: 'Mover para baixo' }] : []),
            ]}
            onAccessibilityAction={event => move(index, event.nativeEvent.actionName === 'moveUp' ? -1 : 1)}
            disabled={busy || isActive}
            onPressIn={drag}
            style={styles.iconButton}
          >
            <Ionicons name="reorder-three-outline" size={24} color={colors.textMuted} />
          </Pressable>
        </View>
      </ScaleDecorator>
    );
  };

  const header = (
    <>
      {(failure || error) ? (
        <Text accessibilityLiveRegion="polite" style={styles.failure}>{error || failure}</Text>
      ) : null}
      <View style={styles.sectionHeader}>
        <Text accessibilityRole="header" style={styles.sectionTitle}>Favoritas</Text>
        <Text style={styles.counter}>{favorites.length}/{MAX_FAVORITE_CATEGORIES}</Text>
      </View>
      <Text style={styles.hint}>
        {full
          ? 'Aparecem primeiro ao criar tarefas. Remove uma para adicionar outra.'
          : 'Aparecem primeiro ao criar tarefas. As outras ficam em “…”.'}
      </Text>
      {loading ? <Text style={styles.empty}>A carregar categorias…</Text>
        : favorites.length === 0 ? <Text style={styles.empty}>Toca na ★ de uma categoria para a tornar favorita.</Text> : null}
    </>
  );

  const footer = (
    <>
      <Text accessibilityRole="header" style={[styles.sectionTitle, styles.sectionGap]}>Outras</Text>
      {others.length === 0
        ? <Text style={styles.empty}>Todas as categorias ativas estão nas favoritas.</Text>
        : others.map(item => <View key={item.id} style={styles.row}>{star(item)}{label(item)}</View>)}

      <Pressable accessibilityRole="button" accessibilityState={{ expanded: archivedOpen }}
        onPress={() => setArchivedOpen(value => !value)} style={[styles.archivedHeader, styles.sectionGap]}>
        <Text style={styles.archivedTitle}>Arquivadas{archived.length ? ` (${archived.length})` : ''}</Text>
        <Ionicons name={archivedOpen ? 'chevron-up' : 'chevron-down'} size={20} color={colors.textSecondary} />
      </Pressable>
      {archivedOpen && (archived.length === 0
        ? <Text style={styles.empty}>Não existem categorias arquivadas.</Text>
        : archived.map(item => (
          <View key={item.id} style={styles.row}>
            <View style={[styles.rowMain, styles.archivedMain]}>
              <Ionicons name={item.icon} size={22} color={colors.textMuted} />
              <Text numberOfLines={1} style={[styles.rowText, styles.archivedText]}>{item.label}</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel={`Restaurar ${item.label}`}
              accessibilityState={{ disabled: busy }} disabled={busy}
              onPress={() => run(() => updateCategory(item.id, { archived: false, favoriteOrder: null }))}
              style={({ pressed }) => [styles.restore, pressed && styles.pressed]}>
              <Text style={styles.restoreText}>Restaurar</Text>
            </Pressable>
          </View>
        )))}
    </>
  );

  return (
    <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Voltar" onPress={() => navigation.navigate('Home')}
          style={styles.iconButton}>
          <Ionicons name="arrow-back" size={22} color={colors.text} />
        </Pressable>
        <Text accessibilityRole="header" numberOfLines={1} style={styles.title}>Categorias</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Criar categoria" accessibilityState={{ disabled: busy }}
          disabled={busy} onPress={() => setEditing('create')} style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}>
          <Ionicons name="add" size={26} color={colors.text} />
        </Pressable>
      </View>
      <DraggableFlatList
        data={favorites}
        keyExtractor={item => item.id}
        contentContainerStyle={styles.content}
        activationDistance={4}
        ListHeaderComponent={header}
        ListFooterComponent={footer}
        onDragEnd={({ data }) => order(data.map(item => item.id))}
        renderItem={favoriteRow}
      />
      {sheet}
    </View>
  );
}

const createStyles = colors => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  header: {
    minHeight: 56, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center',
    backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.borderSoft,
  },
  title: { flex: 1, textAlign: 'center', color: colors.text, fontSize: 18, fontWeight: '700' },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 32, gap: 8 },
  failure: { color: colors.danger, fontSize: 13, lineHeight: 19, paddingHorizontal: 4 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingHorizontal: 4 },
  sectionTitle: { color: colors.text, fontSize: 15, fontWeight: '700', paddingHorizontal: 4 },
  sectionGap: { marginTop: 18 },
  counter: { color: colors.textSecondary, fontSize: 13, fontVariant: ['tabular-nums'] },
  hint: { color: colors.textMuted, fontSize: 13, lineHeight: 18, paddingHorizontal: 4, marginBottom: 2 },
  empty: { color: colors.textMuted, fontSize: 13, lineHeight: 19, paddingVertical: 8, paddingHorizontal: 4 },
  row: {
    minHeight: 52, borderRadius: 14, paddingHorizontal: 4, backgroundColor: colors.surface,
    flexDirection: 'row', alignItems: 'center',
  },
  rowActive: { opacity: 0.92 },
  rowMain: { flex: 1, minWidth: 0, minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 4 },
  rowText: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '500' },
  archivedMain: { paddingLeft: 12 },
  archivedText: { color: colors.textSecondary },
  archivedHeader: { minHeight: 44, paddingHorizontal: 4, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  archivedTitle: { color: colors.text, fontSize: 15, fontWeight: '700' },
  restore: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center' },
  restoreText: { color: colors.selectionText, fontSize: 14, fontWeight: '600' },
  dim: { opacity: 0.4 },
  pressed: { opacity: 0.7 },
});
