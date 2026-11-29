import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated, KeyboardAvoidingView, Modal, PanResponder, Pressable, ScrollView, StyleSheet, Text,
  TextInput, TouchableOpacity, View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CATEGORY_COLOR_NAMES, CATEGORY_COLORS, CATEGORY_ICONS, themedCategoryColor } from '../config/categories';
import { useTheme } from '../theme/ThemeContext';
import { getFloatingButtonStyles } from '../theme/styles/buttons.styles';
import { createSegmentStyles, createTaskSheetStyles } from '../theme/styles/taskSheets.styles';

const iconLabels = {
  home: 'casa', briefcase: 'trabalho', barbell: 'exercício', book: 'livro', heart: 'saúde',
  leaf: 'natureza', cafe: 'café', musical: 'música', laptop: 'computador', code: 'programação', layers: 'projetos',
  star: 'estrela', bicycle: 'bicicleta', airplane: 'viagem', school: 'escola', paw: 'animais', restaurant: 'comida',
  people: 'pessoas', cash: 'dinheiro', construct: 'ferramentas', game: 'jogos', camera: 'fotografia', medkit: 'saúde',
  gift: 'presente',
};
export const iconLabel = value => iconLabels[value.split('-')[0]] ?? value;

// Create or edit a category in the same sheet language as the task sheets.
export default function CategorySheet({ visible, category = null, busy = false, onClose, onSave, onArchive, onRestore }) {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const buttonStyles = getFloatingButtonStyles(isDark);
  const [name, setName] = useState('');
  const [color, setColor] = useState(CATEGORY_COLORS[0]);
  const [icon, setIcon] = useState(CATEGORY_ICONS[0]);
  const translateY = useRef(new Animated.Value(0)).current;
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    if (!visible) return;
    setName(category?.label ?? '');
    setColor(category?.color ?? CATEGORY_COLORS[0]);
    setIcon(category?.icon ?? CATEGORY_ICONS[0]);
    translateY.setValue(0);
  }, [visible, category, translateY]);

  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: (_, gesture) => Math.abs(gesture.dy) > 3,
    onPanResponderMove: (_, gesture) => translateY.setValue(Math.max(0, gesture.dy)),
    onPanResponderRelease: (_, gesture) => {
      if (gesture.dy > 60 || gesture.vy > 0.6) close.current?.();
      else Animated.spring(translateY, { toValue: 0, useNativeDriver: true }).start();
    },
    onPanResponderTerminate: () => Animated.spring(translateY, { toValue: 0, useNativeDriver: true }).start(),
  }), [translateY]);

  const valid = name.trim().length > 0;
  const canSubmit = valid && !busy;
  // The stored value stays the light color; the dark theme draws its lighter partner.
  const shown = value => themedCategoryColor(value, colors);
  const secondary = onRestore
    ? { label: 'Restaurar', icon: 'refresh-outline', onPress: onRestore }
    : onArchive ? { label: 'Arquivar', icon: 'archive-outline', onPress: onArchive } : null;

  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.overlay} behavior="padding">
        <Pressable style={styles.backdrop} accessibilityRole="button" accessibilityLabel="Fechar" onPress={onClose} />
        <Animated.View style={[styles.sheet, { paddingBottom: 16 + insets.bottom, transform: [{ translateY }] }]}>
          <View {...pan.panHandlers} style={styles.dragZone}>
            <View style={styles.handle} />
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
            <View style={styles.titleRow}>
              <Ionicons name={icon} size={24} color={shown(color)} />
              <TextInput
                value={name}
                onChangeText={setName}
                editable={!busy}
                autoFocus={!category}
                placeholder="Nome da categoria"
                placeholderTextColor={colors.placeholder}
                accessibilityLabel="Nome da categoria"
                maxLength={50}
                returnKeyType="done"
                onSubmitEditing={() => canSubmit && onSave({ label: name.trim(), color, icon })}
                style={styles.titleInput}
              />
            </View>

            <Text style={styles.label}>Cor</Text>
            <View style={styles.palette} accessibilityRole="radiogroup" accessibilityLabel="Cor da categoria">
              {CATEGORY_COLORS.map(value => {
                const checked = color === value;
                return (
                  <Pressable key={value} accessibilityRole="radio" accessibilityLabel={CATEGORY_COLOR_NAMES[value] ?? 'Cor'}
                    accessibilityState={{ checked, disabled: busy }} disabled={busy} onPress={() => setColor(value)}
                    style={[styles.swatchRing, checked && { borderColor: colors.text }]}>
                    <View style={[styles.swatch, { backgroundColor: shown(value) }]} />
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.label}>Ícone</Text>
            <View style={styles.icons} accessibilityRole="radiogroup" accessibilityLabel="Ícone da categoria">
              {CATEGORY_ICONS.map(value => {
                const checked = icon === value;
                return (
                  <Pressable key={value} accessibilityRole="radio" accessibilityLabel={iconLabel(value)}
                    accessibilityState={{ checked, disabled: busy }} disabled={busy} onPress={() => setIcon(value)}
                    style={[styles.icon, checked && styles.segmentSelected]}>
                    <Ionicons name={value} size={22} color={checked ? shown(color) : colors.textSecondary} />
                  </Pressable>
                );
              })}
            </View>
          </ScrollView>

          <View style={styles.footer}>
            {secondary ? (
              <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${secondary.label} categoria`}
                accessibilityState={{ disabled: busy }} disabled={busy} onPress={secondary.onPress}
                style={styles.secondary} activeOpacity={0.7}>
                <Ionicons name={secondary.icon} size={18} color={colors.textSecondary} />
                <Text style={styles.secondaryText}>{secondary.label}</Text>
              </TouchableOpacity>
            ) : <View />}
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={category ? 'Guardar categoria' : 'Criar categoria'}
              accessibilityState={{ disabled: !canSubmit, busy }}
              disabled={!canSubmit}
              onPress={() => onSave({ label: name.trim(), color, icon })}
              style={[buttonStyles.floatingButton, styles.submit, !valid && styles.submitDisabled]}
            >
              <Ionicons name={busy ? 'hourglass-outline' : 'arrow-up'} size={22} color={valid ? colors.text : colors.textFaint} />
            </TouchableOpacity>
          </View>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const createStyles = (colors, isDark) => {
  const sheet = createTaskSheetStyles(colors);
  return StyleSheet.create({
    ...createSegmentStyles(colors, isDark),
    overlay: { ...sheet.overlay, justifyContent: 'flex-end' },
    backdrop: sheet.backdrop,
    sheet: { ...sheet.surface, maxHeight: '92%' },
    dragZone: { ...sheet.dragZone, height: 44 },
    handle: sheet.handle,
    content: { ...sheet.content, paddingBottom: 8, gap: 10 },
    titleRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10 },
    titleInput: { flex: 1, minHeight: 48, paddingVertical: 6, fontSize: 20, fontWeight: '700', color: colors.text },
    label: { marginTop: 6, fontSize: 13, fontWeight: '600', color: colors.textMuted },
    // Seven 44 px rings per row: two even rows of warm and cool tones on 360 dp phones.
    palette: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 4 },
    swatchRing: {
      width: 44, height: 44, borderRadius: 22, borderWidth: 2, borderColor: 'transparent',
      alignItems: 'center', justifyContent: 'center',
    },
    swatch: { width: 32, height: 32, borderRadius: 16 },
    icons: {
      flexDirection: 'row', flexWrap: 'wrap', gap: 4, padding: 4, borderRadius: 16,
      backgroundColor: isDark ? colors.taskSheet.chipBackground : colors.surfaceMuted,
    },
    icon: { width: 48, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
    footer: {
      flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
      paddingHorizontal: 18, paddingTop: 8,
    },
    secondary: { minHeight: 44, paddingRight: 8, flexDirection: 'row', alignItems: 'center', gap: 6 },
    secondaryText: { fontSize: 14, fontWeight: '600', color: colors.textSecondary },
    submit: sheet.actionButton,
    submitDisabled: { opacity: 0.6 },
  });
};
