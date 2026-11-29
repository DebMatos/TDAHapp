import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const babel = require('@babel/core');
const read = path => fs.readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
const fromSource = source => import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
const { lightColors, darkColors } = await fromSource(read('theme/colors.js'));
const dates = await fromSource(read('utils/taskDateInput.js'));
const times = await fromSource(read('utils/time.js').replace(/import[^;]+;/, 'const DAY_MINUTES = 1440, SNAP_MINUTES = 5;'));
const clean = source => source.replace(/import\s+[\s\S]*?\sfrom\s*['"][^'"]+['"];?/g, '').replace(/export const /g, 'const ').replace('export default function', 'function');
const categories = new Function('lightColors', `${clean(read('config/categories.js'))}; return { getCategory, getCategoryOptions };`)(lightColors);
const compiled = babel.transformSync(clean(read('components/modals/TaskDetailsModal.js')), { configFile: false, babelrc: false, plugins: ['@babel/plugin-transform-react-jsx'] }).code;
const nodes = tree => !tree || typeof tree !== 'object' ? [] : [tree, ...tree.children.flat(Infinity).flatMap(nodes)];
function harness(colors = lightColors, overrides = {}, categoryContext = {}) {
  const slots = []; let cursor = 0;
  const layouts = [], effects = [], listeners = {}, geometry = [];
  const useState = initial => {
    const key = cursor++;
    if (!(key in slots)) slots[key] = typeof initial === 'function' ? initial() : initial;
    return [slots[key], value => { slots[key] = typeof value === 'function' ? value(slots[key]) : value; }];
  };
  const useRef = initial => {
    const key = cursor++;
    if (!(key in slots)) slots[key] = { current: initial };
    return slots[key];
  };
  const React = { createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }) };
  const context = {
    React, useState, useRef, useCallback: fn => fn, useMemo: fn => fn(), useEffect: fn => effects.push(fn),
    requestAnimationFrame: fn => fn(),
    useLayoutEffect: fn => layouts.push(fn),
    useTheme: () => ({ colors, isDark: colors === darkColors }), useSafeAreaInsets: () => ({ top: 24, bottom: 24 }), ...dates,
    useCategories: () => ({ favoriteCategories: categories.getCategoryOptions(colors), resolveCategory: id => categories.getCategory(id, colors), ...categoryContext }),
    getFloatingButtonStyles: () => ({ floatingButton: {} }), KeyboardAvoidingView: 'keyboardAvoiding',
    formatTimeInput: times.formatTimeInput, isValidTime: times.isValidTime, ...categories,
    formatTrackingMinutes: minutes => `${Math.max(0, Math.round(minutes))} min`,
    getTrackingComparisonLabel: (recorded, estimated) => recorded === estimated
      ? 'Dentro do previsto'
      : `${Math.abs(recorded - estimated)} min ${recorded < estimated ? 'abaixo' : 'acima'} do previsto`,
    Animated: { Value: class { setValue() {} }, View: 'animated', spring: (value, config) => ({ value, config }),
      parallel: children => { geometry.push(children); return { start() {}, stop() {} }; } },
    Dimensions: { get: () => ({ height: 780 }) }, Keyboard: { dismiss() {},
      addListener: (event, fn) => { listeners[event] = fn; return { remove() { delete listeners[event]; } }; } },
    PanResponder: { create: () => ({ panHandlers: {} }) }, Platform: { OS: 'android' },
    StyleSheet: { create: x => x, hairlineWidth: 1 },
    createTaskSheetStyles: () => ({}), createSegmentStyles: () => ({}), TASK_DETAILS_HEIGHT_RATIO: 0.78,
    Modal: 'modal', Pressable: 'pressable', ScrollView: 'scroll', Text: 'text',
    TextInput: 'input', TouchableOpacity: 'button', View: 'view', Ionicons: 'icon', TaskBanner: 'banner', InlineDatePicker: 'calendar', InlineTimePicker: 'timePicker',
  };
  const component = new Function(...Object.keys(context), `${compiled}; return TaskDetailsModal;`)(...Object.values(context));
  const saved = [];
  const props = { visible: true, mode: 'edit', initialValues: { title: 'Teste', date: '2027-01-01', startTime: '09:00', durationMinutes: 30, categoryId: 'inbox', status: 'pending', repeat: 'never', notes: '' }, onClose() {}, onSave: async value => saved.push(value), ...overrides };
  const render = () => { cursor = 0; return nodes(component(props)); };
  render(); layouts.splice(0).forEach(fn => fn());
  const button = label => {
    const result = render().find(n => n.type === 'button' && n.props.accessibilityLabel === label);
    assert.ok(result, `Missing button: ${label}`); return result;
  };
  const input = label => {
    const result = render().find(n => n.type === 'input' && n.props.accessibilityLabel === label);
    assert.ok(result, `Missing input: ${label}`); return result;
  };
  const reload = () => {
    layouts.length = 0;
    render();
    layouts.splice(0).forEach(fn => fn());
  };
  const keyboard = (event, height = 0) => {
    effects.length = 0; render();
    const cleanup = effects.find(fn => fn.toString().includes('Keyboard.addListener'))();
    listeners[event]({ endCoordinates: { height } });
    cleanup();
  };
  const timePicker = () => render().find(n => n.type === 'timePicker');
  return { render, button, input, saved, props, reload, keyboard, geometry, timePicker };
}
for (const [theme, colors] of [['light', lightColors], ['dark', darkColors]]) {
  test(`${theme}: details open in reading state and selectors close after selection without saving`, () => {
    const h = harness(colors);
    assert.equal(h.render().filter(n => n.type === 'input').length, 0);
    for (const [field, option] of [['categoria', 'Trabalho'], ['prioridade', 'Alta']]) {
      h.button(`Editar ${field}`).props.onPress();
      h.button(option).props.onPress();
      assert.ok(h.button(`Editar ${field}`));
      assert.equal(h.render().some(n => n.type === 'button' && n.props.accessibilityLabel === option), false);
    }
    assert.equal(h.render().some(n => n.props.accessibilityLabel === 'Editar repetição'), false);
    assert.equal(h.render().some(n => n.props.accessibilityLabel === 'Editar estado'), false);
    assert.equal(h.saved.length, 0);
  });
}
test('title and multiline notes blur to labels; opening another field closes previous editor', async () => {
  const h = harness();
  h.button('Editar título da tarefa').props.onPress();
  h.input('Título da tarefa').props.onChangeText('Novo título');
  h.input('Título da tarefa').props.onSubmitEditing();
  assert.equal(h.render().some(n => n.type === 'input'), false);
  h.button('Editar notas').props.onPress();
  h.input('Notas').props.onChangeText('Linha 1\nLinha 2');
  assert.equal(h.input('Notas').props.multiline, true);
  h.input('Notas').props.onBlur();
  assert.equal(h.render().some(n => n.type === 'input'), false);
  h.button('Editar notas').props.onPress();
  h.button('Editar hora de início').props.onPress();
  assert.equal(h.render().some(n => n.props.accessibilityLabel === 'Notas'), false);
  h.timePicker().props.onChange('10:30');
  h.button('Editar hora de fim').props.onPress();
  assert.equal(h.timePicker().props.value, '11:00');
  h.timePicker().props.onChange('11:15');
  assert.equal(h.timePicker(), undefined);
  h.button('Editar hora de fim').props.onPress();
  assert.equal(h.timePicker().props.value, '11:15');
  h.button('Editar hora de fim').props.onPress();
  assert.equal(h.timePicker(), undefined);
  await h.button('Guardar tarefa').props.onPress();
  assert.equal(h.saved.length, 1);
  assert.equal(h.saved[0].title, 'Novo título');
  assert.equal(h.saved[0].notes, 'Linha 1\nLinha 2');
  assert.equal(h.saved[0].startTime, '10:30');
  assert.equal(h.saved[0].durationMinutes, 45);
});
test('a time selection updates the details draft and closes without saving the task', () => {
  const h = harness();
  h.button('Editar hora de início').props.onPress();
  h.timePicker().props.onChange('14:07');
  assert.equal(h.timePicker(), undefined);
  assert.equal(h.saved.length, 0);
});
test('edit details expose copy through the header menu without changing or saving the task', () => {
  let copies = 0;
  const h = harness(lightColors, { onCopy: () => { copies += 1; } });
  assert.equal(h.render().some(n => n.props.accessibilityLabel === 'Copiar tarefa'), false);
  h.button('Mais ações').props.onPress();
  h.button('Copiar tarefa').props.onPress();
  assert.equal(copies, 1);
  assert.equal(h.saved.length, 0);
  assert.equal(h.render().some(n => n.props.accessibilityLabel === 'Copiar tarefa'), false);
  const confirmed = h.button('Tarefa copiada');
  assert.ok(confirmed.children.some(child => child?.props?.name === 'checkmark'));
});
test('delete asks for confirmation inside the header menu', async () => {
  let deletes = 0;
  const h = harness(lightColors, { onDelete: async () => { deletes += 1; } });
  h.button('Mais ações').props.onPress();
  h.button('Apagar tarefa').props.onPress();
  assert.equal(deletes, 0);
  h.button('Cancelar').props.onPress();
  assert.equal(h.render().some(n => n.props.accessibilityLabel === 'Confirmar apagar tarefa'), false);
  h.button('Mais ações').props.onPress();
  h.button('Apagar tarefa').props.onPress();
  h.button('Confirmar apagar tarefa').props.onPress();
  await Promise.resolve();
  assert.equal(deletes, 1);
});
test('abandon from the menu saves the draft as abandoned', async () => {
  const h = harness();
  h.button('Mais ações').props.onPress();
  await h.button('Abandonar tarefa').props.onPress();
  assert.equal(h.saved.length, 1);
  assert.equal(h.saved[0].status, 'abandoned');
});
test('create details have no quick actions or header menu', () => {
  const h = harness(lightColors, { mode: 'create', onCopy() {}, onDelete: async () => {}, onStartTracking() {} });
  for (const label of ['Mais ações', 'Concluir tarefa', 'Adiar tarefa', 'Iniciar tarefa']) {
    assert.equal(h.render().some(n => n.props.accessibilityLabel === label), false, label);
  }
});
test('calendar toggles, updates only the draft and saves the civil date with the existing schedule', async () => {
  const h = harness();
  for (let i = 0; i < 3; i++) {
    h.button('Editar data').props.onPress();
    assert.equal(h.render().filter(n => n.type === 'calendar').length, 1);
    h.button('Editar data').props.onPress();
    assert.equal(h.render().filter(n => n.type === 'calendar').length, 0);
  }
  h.button('Editar data').props.onPress();
  h.render().find(n => n.type === 'calendar').props.onSelect('29/02/2024');
  assert.equal(h.render().some(n => n.type === 'calendar'), false);
  assert.equal(h.saved.length, 0);
  await h.button('Guardar tarefa').props.onPress();
  assert.equal(h.saved[0].date, '2024-02-29');
  assert.equal(h.saved[0].startTime, '09:00');
  assert.equal(h.saved[0].durationMinutes, 30);
});
test('create details start editing title and scrolling closes the editor without losing notes', () => {
  const h = harness(lightColors, { mode: 'create', embedded: true });
  assert.equal(h.input('Título da tarefa').props.value, 'Teste');
  h.button('Editar notas').props.onPress();
  h.input('Notas').props.onChangeText('Rascunho');
  h.render().find(n => n.type === 'scroll').props.onScrollBeginDrag();
  h.button('Editar notas').props.onPress();
  assert.equal(h.input('Notas').props.value, 'Rascunho');
  assert.equal(h.saved.length, 0);
});
test('postponement opens four options and saves relative to the original schedule in one tap', async () => {
  const h = harness();
  assert.equal(h.render().some(n => n.props.accessibilityLabel === 'Adiar +15 min'), false);
  h.button('Adiar tarefa').props.onPress();
  // The same bar swaps its actions for the postponement options.
  assert.equal(h.render().some(n => n.props.accessibilityLabel === 'Concluir tarefa'), false);
  assert.deepEqual(['Adiar +15 min', 'Adiar +30 min', 'Adiar +1 h', 'Adiar Amanhã'].map(label => Boolean(h.button(label))), [true, true, true, true]);
  h.button('Voltar às ações').props.onPress();
  assert.equal(h.render().some(n => n.props.accessibilityLabel === 'Adiar +15 min'), false);
  assert.ok(h.button('Concluir tarefa'));
  assert.equal(h.saved.length, 0);
  h.button('Adiar tarefa').props.onPress();
  await h.button('Adiar +15 min').props.onPress();
  assert.equal(h.saved.length, 1);
  assert.equal(h.saved[0].date, '2027-01-01');
  assert.equal(h.saved[0].startTime, '09:15');
  assert.equal(h.saved[0].durationMinutes, 30);
  assert.equal(h.saved[0].status, 'pending');
});
test('postponing to tomorrow crosses the year boundary and preserves its schedule', async () => {
  const h = harness(lightColors, {
    initialValues: {
      title: 'Futura',
      date: '2028-12-31',
      startTime: '23:45',
      durationMinutes: 30,
      categoryId: 'inbox',
      status: 'pending',
      repeat: 'never',
      notes: '',
    },
  });
  h.button('Adiar tarefa').props.onPress();
  await h.button('Adiar Amanhã').props.onPress();
  assert.equal(h.saved[0].date, '2029-01-01');
  assert.equal(h.saved[0].startTime, '23:45');
  assert.equal(h.saved[0].durationMinutes, 30);
});
test('+1 h postponement crosses midnight and keeps unsaved draft edits', async () => {
  const h = harness();
  h.button('Editar hora de início').props.onPress();
  h.timePicker().props.onChange('23:30');
  h.button('Editar notas').props.onPress();
  h.input('Notas').props.onChangeText('Levar portátil');
  h.button('Adiar tarefa').props.onPress();
  await h.button('Adiar +1 h').props.onPress();
  assert.equal(h.saved[0].date, '2027-01-02');
  assert.equal(h.saved[0].startTime, '00:30');
  assert.equal(h.saved[0].notes, 'Levar portátil');
});
test('duration preset closes immediately and custom duration blurs with updated end time', () => {
  const h = harness();
  h.button('Editar duração').props.onPress();
  const preset = h.render().find(n => n.type === 'button' && nodes(n).some(child => child.children.includes('1 h')));
  assert.ok(preset); preset.props.onPress();
  h.button('Editar duração').props.onPress();
  assert.equal(h.render().some(n => n.props.accessibilityLabel === 'Duração em minutos'), false);
  h.button('Outra duração').props.onPress();
  assert.equal(h.input('Duração em minutos').props.value, '60');
  h.input('Duração em minutos').props.onChangeText('75');
  h.input('Duração em minutos').props.onBlur();
  h.button('Editar hora de início').props.onPress();
  h.button('Editar hora de fim').props.onPress();
  assert.equal(h.timePicker().props.value, '10:15');
  assert.equal(h.saved.length, 0);
});

test('calendar remains while scrolling the form, closes on another editor and resets on reopen', () => {
  const h = harness();
  h.button('Editar título da tarefa').props.onPress();
  const title = h.input('Título da tarefa');
  h.button('Editar data').props.onPress();
  title.props.onBlur(); // A delayed keyboard blur must not close the new picker.
  assert.equal(h.render().some(n => n.type === 'input'), false);
  assert.ok(h.render().find(n => n.type === 'calendar'));
  const scroll = h.render().find(n => n.type === 'scroll');
  assert.equal(scroll.props.onScrollBeginDrag, undefined);
  h.button('Editar hora de início').props.onPress();
  assert.equal(h.render().some(n => n.type === 'calendar'), false);
  h.button('Editar data').props.onPress();
  h.render().find(n => n.type === 'calendar').props.onClose();
  assert.equal(h.render().some(n => n.type === 'calendar'), false);
  h.button('Editar data').props.onPress();
  h.props.visible = false; h.reload();
  assert.equal(h.render().some(n => n.type === 'calendar'), false);
  h.props.visible = true; h.reload();
  assert.equal(h.render().some(n => n.type === 'calendar'), false);
  assert.ok(h.button('Editar data'));
});

test('selecting a calendar date becomes the postponement base without changing time or duration', async () => {
  const h = harness();
  h.button('Editar data').props.onPress();
  h.render().find(n => n.type === 'calendar').props.onSelect('31/12/2028');
  h.button('Adiar tarefa').props.onPress();
  await h.button('Adiar Amanhã').props.onPress();
  assert.equal(h.saved[0].date, '2029-01-01');
  assert.equal(h.saved[0].startTime, '09:00');
  assert.equal(h.saved[0].durationMinutes, 30);
});

test('calendar waits for Android keyboard hide and switching editors cancels the pending opening', () => {
  const h = harness(lightColors, { mode: 'create' });
  h.keyboard('keyboardDidShow', 280);
  h.button('Editar data').props.onPress();
  assert.equal(h.render().some(n => n.type === 'calendar'), false);
  h.keyboard('keyboardDidHide');
  assert.equal(h.render().some(n => n.type === 'calendar'), true);
  h.button('Editar notas').props.onPress();
  assert.equal(h.render().some(n => n.type === 'calendar'), false);
  h.keyboard('keyboardDidShow', 280);
  h.button('Editar data').props.onPress();
  h.button('Editar hora de início').props.onPress();
  h.keyboard('keyboardDidHide');
  assert.equal(h.render().some(n => n.type === 'calendar'), false);
  assert.ok(h.timePicker());
});

test('a non-preset duration opens with the custom field and presets include 45 min and 2 h', () => {
  const h = harness();
  h.button('Editar duração').props.onPress();
  for (const text of ['15 min', '30 min', '45 min', '1 h', '2 h']) {
    assert.ok(h.render().some(n => n.type === 'button' && nodes(n).some(child => child.children.includes(text))), text);
  }
  h.button('Outra duração').props.onPress();
  h.input('Duração em minutos').props.onChangeText('50');
  h.input('Duração em minutos').props.onBlur();
  h.button('Editar duração').props.onPress();
  assert.equal(h.button('Outra duração').props.accessibilityState.selected, true);
  assert.equal(h.input('Duração em minutos').props.value, '50');
});

test('calendar sits right below the schedule, before quick actions and category, and expands to usable screen height', () => {
  const h = harness();
  h.button('Editar data').props.onPress();
  assert.equal(h.geometry.at(-1)[0].config.toValue, 756); // 780 screen minus 24 top inset.
  assert.equal(h.geometry.at(-1)[0].config.useNativeDriver, false);
  const form = h.render().find(n => n.type === 'scroll');
  const children = form.children.flat(Infinity).filter(n => n && typeof n === 'object');
  const calendarIndex = children.findIndex(n => n.type === 'calendar');
  assert.ok(calendarIndex > 0);
  assert.ok(children.slice(0, calendarIndex).some(child =>
    nodes(child).some(n => n.props.accessibilityLabel === 'Editar data')
  ));
  const after = children.slice(calendarIndex + 1);
  const actionsIndex = after.findIndex(child => nodes(child).some(n => n.props.accessibilityLabel === 'Concluir tarefa'));
  const categoryIndex = after.findIndex(child => child.props.accessibilityLabel === 'Editar categoria');
  assert.ok(actionsIndex >= 0 && categoryIndex > actionsIndex);
  const animationCount = h.geometry.length;
  children[calendarIndex].props.onSelect('05/04/2028');
  assert.equal(h.geometry.length, animationCount); // Selecting never collapses the expanded sheet.
  assert.equal(h.render().some(n => n.type === 'calendar'), false);
});

test('complete saves the whole draft once with completed status', async () => {
  const h = harness(lightColors, { onStartTracking: () => {} });
  assert.ok(h.button('Iniciar tarefa'));
  h.button('Editar título da tarefa').props.onPress();
  h.input('Título da tarefa').props.onChangeText('Feito');
  await h.button('Concluir tarefa').props.onPress();
  assert.equal(h.saved.length, 1);
  assert.equal(h.saved[0].status, 'completed');
  assert.equal(h.saved[0].title, 'Feito');
});
test('quick actions stay disabled while the draft cannot be saved', async () => {
  const h = harness();
  h.button('Editar título da tarefa').props.onPress();
  h.input('Título da tarefa').props.onChangeText('   ');
  assert.equal(h.button('Concluir tarefa').props.disabled, true);
  assert.equal(h.button('Adiar tarefa').props.disabled, true);
  await h.button('Concluir tarefa').props.onPress();
  assert.equal(h.saved.length, 0);
});

test('a task already completed when opening details has no start button', () => {
  const h = harness(lightColors, {
    onStartTracking: () => {},
    initialValues: {
      title: 'Concluída',
      date: '2027-01-01',
      startTime: '09:00',
      durationMinutes: 30,
      categoryId: 'inbox',
      status: 'completed',
      repeat: 'never',
      notes: '',
    },
  });
  assert.equal(h.render().some(n => n.props.accessibilityLabel === 'Iniciar tarefa'), false);
  assert.equal(h.render().some(n => n.props.accessibilityLabel === 'Concluir tarefa'), false);
  assert.equal(h.render().some(n => n.props.accessibilityLabel === 'Adiar tarefa'), false);
});

test('a finished task can be reopened with one tap', async () => {
  const h = harness(lightColors, {
    onDelete: async () => {},
    initialValues: {
      title: 'Abandonada', date: '2027-01-01', startTime: '09:00', durationMinutes: 30,
      categoryId: 'inbox', status: 'abandoned', repeat: 'never', notes: '',
    },
  });
  const content = h.render().flatMap(n => n.children).filter(x => typeof x === 'string').join(' ');
  assert.match(content, /Abandonada/);
  h.button('Mais ações').props.onPress();
  assert.equal(h.render().some(n => n.props.accessibilityLabel === 'Abandonar tarefa'), false);
  await h.button('Reabrir tarefa').props.onPress();
  assert.equal(h.saved[0].status, 'pending');
});

test('completed task without sessions shows zero total and natural comparison', () => {
  const h = harness(lightColors, {
    onStartTracking: () => {},
    trackedDurationMs: null,
    initialValues: {
      title: 'Sem medição',
      date: '2027-01-01',
      startTime: '09:00',
      durationMinutes: 30,
      categoryId: 'inbox',
      status: 'completed',
      repeat: 'never',
      notes: '',
    },
  });
  const content = h.render().flatMap(n => n.children).filter(x => typeof x === 'string').join(' ');
  assert.match(content, /Tempo registado: /);
  assert.match(content, /0 min/);
  assert.match(content, /30 min abaixo do previsto/);
  assert.equal(h.render().some(n => n.props.accessibilityLabel === 'Iniciar tarefa'), false);
});

test('completed task shows recorded time and variance instead of start control', () => {
  const h = harness(lightColors, {
    onStartTracking: () => {},
    trackedDurationMs: 40 * 60 * 1000,
    initialValues: {
      title: 'Tarefa concluída',
      date: '2027-01-01',
      startTime: '09:00',
      durationMinutes: 30,
      categoryId: 'inbox',
      status: 'completed',
      repeat: 'never',
      notes: '',
    },
  });
  const content = h.render().flatMap(n => n.children).filter(x => typeof x === 'string').join(' ');
  assert.match(content, /Tempo registado: /);
  assert.match(content, /40 min/);
  assert.match(content, /10 min acima do previsto/);
  assert.equal(h.render().some(n => n.props.accessibilityLabel === 'Iniciar tarefa'), false);
});

test('paused task shows recorded time and a continue action instead of start', () => {
  const h = harness(lightColors, {
    onStartTracking: () => {},
    trackedDurationMs: 25 * 60 * 1000,
  });
  const content = h.render().flatMap(n => n.children).filter(x => typeof x === 'string').join(' ');
  assert.match(content, /Tempo registado: /);
  assert.match(content, /25 min/);
  assert.ok(h.button('Continuar tarefa'));
  assert.equal(h.render().some(n => n.props.accessibilityLabel === 'Iniciar tarefa'), false);
});

test('tracking total opens session history through the provided action', () => {
  let opened = 0;
  const h = harness(lightColors, {
    onStartTracking: () => {},
    onOpenSessionHistory: () => { opened += 1; },
  });
  h.button('Abrir histórico de sessões').props.onPress();
  assert.equal(opened, 1);
});

test('the same time picker edits start and end while preserving overnight duration and save payload', async () => {
  const h = harness();
  h.button('Editar hora de início').props.onPress();
  assert.equal(h.timePicker().props.value, '09:00');
  h.timePicker().props.onChange('23:50');
  h.button('Editar hora de fim').props.onPress();
  assert.equal(h.timePicker().props.value, '00:20');
  assert.equal(h.timePicker().props.value, '00:20');
  h.timePicker().props.onChange('00:10');
  assert.equal(h.saved.length, 0);
  await h.button('Guardar tarefa').props.onPress();
  assert.equal(h.saved[0].startTime, '23:50');
  assert.equal(h.saved[0].durationMinutes, 20);
  assert.equal(h.saved[0].date, '2027-01-01');
});

test('date, start, end and duration remain mutually exclusive and reset when reopening', () => {
  const h = harness();
  h.button('Editar hora de início').props.onPress();
  assert.ok(h.timePicker());
  h.button('Editar data').props.onPress();
  assert.equal(h.timePicker(), undefined);
  assert.ok(h.render().some(n => n.type === 'calendar'));
  h.button('Editar hora de fim').props.onPress();
  assert.equal(h.render().some(n => n.type === 'calendar'), false);
  h.button('Editar duração').props.onPress();
  assert.equal(h.timePicker(), undefined);
  h.button('Editar hora de início').props.onPress();
  h.props.visible = false; h.reload();
  h.props.visible = true; h.reload();
  assert.equal(h.timePicker(), undefined);
});

for (const [theme, colors] of [['light', lightColors], ['dark', darkColors]]) {
  for (const embedded of [false, true]) {
    test(`${theme}, embedded=${embedded}: footer stays outside scroll with bottom space across keyboard changes`, () => {
      const h = harness(colors, { embedded });
      const checkFooter = expectedPadding => {
        const tree = h.render();
        const save = tree.find(n => n.props.accessibilityLabel === 'Guardar tarefa');
        const footer = tree.find(n => n.children.flat(Infinity).includes(save));
        const sheet = tree.find(n => n.props.testID === 'task-details-sheet');
        assert.ok(sheet.children.flat(Infinity).includes(footer));
        assert.equal(tree.filter(n => n.type === 'scroll').some(n => nodes(n).includes(save)), false);
        assert.equal(footer.props.style[1].paddingBottom, expectedPadding);
        const avoiding = tree.find(n => n.type === 'keyboardAvoiding');
        assert.equal(avoiding.props.behavior, 'padding');
        assert.ok(nodes(avoiding).includes(sheet));
      };
      checkFooter(48); // 24 px spacing plus the mocked 24 px safe area.
      h.keyboard('keyboardDidShow', 280);
      checkFooter(24);
      assert.equal(h.geometry.at(-1)[1].config.toValue, 0, 'no duplicate keyboard offset');
      h.keyboard('keyboardDidHide');
      checkFooter(48);
    });
  }
}

test('a running task can be paused from its details', async () => {
  let pauses = 0, starts = 0;
  const h = harness(lightColors, {
    isTracking: true,
    trackedDurationMs: 10 * 60 * 1000,
    onStartTracking: () => { starts += 1; },
    onPauseTracking: () => { pauses += 1; },
  });
  const pause = h.button('Pausar tarefa');
  assert.equal(pause.props.disabled, false);
  await pause.props.onPress();
  assert.equal(pauses, 1);
  assert.equal(starts, 0);
  assert.equal(h.saved.length, 0);
});

test('postponing by 30 minutes saves in one tap', async () => {
  const h = harness();
  h.button('Adiar tarefa').props.onPress();
  await h.button('Adiar +30 min').props.onPress();
  assert.equal(h.saved[0].startTime, '09:30');
});

test('non-favorite categories are reachable through “…” and stay visible once chosen', async () => {
  const all = categories.getCategoryOptions(lightColors);
  const byId = id => all.find(item => item.id === id);
  const h = harness(lightColors, {}, {
    favoriteCategories: [byId('inbox'), byId('work')],
    otherCategories: [byId('exercise'), byId('personal')],
  });
  h.button('Editar categoria').props.onPress();
  assert.equal(h.render().some(n => n.props.accessibilityLabel === 'Pessoal'), false);
  h.button('Outras categorias').props.onPress();
  assert.equal(h.button('Outras categorias').props.accessibilityState.expanded, true);
  h.button('Pessoal').props.onPress();
  assert.equal(h.render().some(n => n.props.accessibilityLabel === 'Pessoal'), false);
  h.button('Editar categoria').props.onPress();
  const chosen = h.button('Pessoal, outras categorias');
  assert.equal(chosen.props.accessibilityState.selected, true);
  assert.equal(chosen.props.accessibilityState.expanded, false);
  await h.button('Guardar tarefa').props.onPress();
  assert.equal(h.saved[0].categoryId, 'personal');
});

test('the “…” choice is hidden when every active category is a favorite', () => {
  const h = harness(lightColors, {}, { otherCategories: [] });
  h.button('Editar categoria').props.onPress();
  assert.equal(h.render().some(n => n.props.accessibilityLabel === 'Outras categorias'), false);
});
