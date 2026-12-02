import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { positionIn } from '../domain/sessionTimeline';
import { useTheme } from '../theme/ThemeContext';

// Experimental: mini timeline horizontal do histórico de sessões.
// Linha "Previsto" (plano original, tracejado) e linha "Registado" (sessões,
// blocos só na cor da categoria). Os intervalos ficam vazios.

const LABEL_WIDTH = 68;
const ROW_HEIGHT = 22;
const NARROW_SEGMENT = 10;
const ROW_GAP = 6;
const AXIS_HEIGHT = 14;

const pad = (value) => String(value).padStart(2, '0');
const clock = (ms) => {
  const date = new Date(ms);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

export default function SessionTimeline({ strips, category, selectedId, onSelect, dayLabel, hasPlan }) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [width, setWidth] = useState(0);

  const place = (strip, start, end) => {
    const left = positionIn(strip, start) * width;
    return { left, width: Math.max(3, positionIn(strip, end) * width - left) };
  };

  const renderStrip = (strip, index) => (
    <View key={strip.key} style={styles.strip}>
      {strips.length > 1 && <Text style={styles.day}>{dayLabel(strip.key)}</Text>}

      {/* Tarefas anteriores ao registo do plano original: diz-se, não se inventa. */}
      {!hasPlan && index === 0 && (
        <View style={styles.row}>
          <Text style={styles.rowLabel}>Previsto</Text>
          <Text numberOfLines={1} style={styles.noPlan}>Sem registo do plano original</Text>
        </View>
      )}

      {strip.plan && (
        <View style={styles.row}>
          <Text style={styles.rowLabel}>Previsto</Text>
          <View style={styles.track}>
            {width > 0 && (
              <View
                accessible
                accessibilityLabel={`Previsto das ${clock(strip.plan.start)} às ${clock(strip.plan.end)}`}
                style={[styles.planned, { borderColor: category.color, backgroundColor: category.surface },
                  place(strip, strip.plan.start, strip.plan.end)]}
              />
            )}
          </View>
        </View>
      )}

      <View style={styles.row}>
        <Text style={styles.rowLabel}>Registado</Text>
        <View style={styles.track}>
          {width > 0 && strip.sessions.map((session) => {
            const box = place(strip, session.start, session.end);
            const selected = session.id === selectedId;
            const narrow = box.width < NARROW_SEGMENT;
            return (
              <Pressable
                key={session.id}
                accessibilityRole="button"
                accessibilityLabel={session.running
                  ? `Sessão em curso desde ${clock(session.start)}`
                  : `Sessão das ${clock(session.start)} às ${clock(session.end)}`}
                accessibilityHint={session.running ? undefined : 'Abre esta sessão na lista'}
                accessibilityState={{ selected, disabled: session.running }}
                disabled={session.running}
                onPress={() => onSelect(session.id)}
                hitSlop={{ top: 8, bottom: 8, left: narrow ? 6 : 0, right: narrow ? 6 : 0 }}
                style={[
                  styles.segment,
                  { backgroundColor: category.color },
                  box,
                  selected && { borderColor: colors.text, borderWidth: 1.5 },
                ]}
              >
                {session.running && <View style={[styles.nowDot, { backgroundColor: colors.now }]} />}
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={styles.axis}>
        {width > 0 && strip.ticks.map((tick) => (
          <Text key={tick} style={[styles.tick, { left: LABEL_WIDTH + positionIn(strip, tick) * width - 10 }]}>
            {pad(new Date(tick).getHours())}
          </Text>
        ))}
      </View>

      {/* Linhas auxiliares subtis, por baixo das duas linhas. */}
      <View pointerEvents="none"
        style={[styles.grid, { left: LABEL_WIDTH, height: strip.plan ? ROW_HEIGHT * 2 + ROW_GAP : ROW_HEIGHT }]}>
        {width > 0 && strip.ticks.map((tick) => (
          <View key={tick} style={[styles.gridLine, { left: positionIn(strip, tick) * width }]} />
        ))}
      </View>
    </View>
  );

  return (
    <View style={styles.container}
      onLayout={(event) => setWidth(Math.max(0, event.nativeEvent.layout.width - LABEL_WIDTH))}>
      {strips.map(renderStrip)}
    </View>
  );
}

const createStyles = (colors) => StyleSheet.create({
  container: { marginTop: 20, gap: 14 },
  strip: { position: 'relative', gap: ROW_GAP },
  day: { color: colors.textMuted, fontSize: 12, fontWeight: '600' },
  row: { height: ROW_HEIGHT, flexDirection: 'row', alignItems: 'center', zIndex: 1 },
  rowLabel: { width: LABEL_WIDTH, color: colors.textMuted, fontSize: 12, fontWeight: '500' },
  track: { flex: 1, height: ROW_HEIGHT, position: 'relative' },
  // Tracejado de 2 px (inteiro, para o Android o desenhar) sobre o fundo suave da categoria.
  planned: { position: 'absolute', top: 0, height: ROW_HEIGHT, borderRadius: 6, borderWidth: 2, borderStyle: 'dashed' },
  noPlan: { flex: 1, color: colors.textFaint, fontSize: 12, fontStyle: 'italic' },
  segment: { position: 'absolute', top: 0, height: ROW_HEIGHT, borderRadius: 6, overflow: 'hidden', borderWidth: 0, borderColor: 'transparent' },
  nowDot: { position: 'absolute', right: 3, top: (ROW_HEIGHT - 6) / 2, width: 6, height: 6, borderRadius: 3 },
  axis: { height: AXIS_HEIGHT, position: 'relative' },
  tick: { position: 'absolute', width: 20, textAlign: 'center', color: colors.textFaint, fontSize: 10, fontVariant: ['tabular-nums'] },
  grid: { position: 'absolute', right: 0, bottom: AXIS_HEIGHT + ROW_GAP },
  gridLine: { position: 'absolute', top: 0, bottom: 0, width: StyleSheet.hairlineWidth, backgroundColor: colors.border },
});
