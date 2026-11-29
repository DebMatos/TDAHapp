import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
const source = fs.readFileSync(new URL('../src/config/categories.js', import.meta.url), 'utf8')
  .replace(/^import .*;$/m, 'const lightColors = { background: "#fff", categories: { inbox: { color: "#000", surface: "#fff" } } };');
const api = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);

test('as predefinidas não incluem Compras e mantêm quatro favoritas', () => {
  const categories = api.createDefaultCategories('2026-11-25T00:00:00.000Z');
  assert.deepEqual(categories.map(item => item.id), ['inbox', 'work', 'personal', 'exercise']);
  assert.equal(api.getFavoriteCategories(categories).length, 4);
});

test('favoritas respeitam ordem, arquivo e limite de cinco', () => {
  const categories = Array.from({ length: 7 }, (_, index) => ({ id: `c${index}`, label: `C${index}`, icon: 'star-outline', color: '#769379', archived: index === 1, favoriteOrder: 6 - index }));
  assert.deepEqual(api.getFavoriteCategories(categories).map(item => item.id), ['c6', 'c5', 'c4', 'c3', 'c2']);
});

test('opções dos formulários contêm apenas favoritas e respeitam a ordem definida', () => {
  const categories = api.createDefaultCategories();
  categories[0].favoriteOrder = 2;
  categories[1].favoriteOrder = null;
  categories[2].favoriteOrder = 0;
  categories[3].favoriteOrder = 1;
  assert.deepEqual(api.getFavoriteCategoryOptions(categories).map(item => item.id), ['personal', 'exercise', 'inbox']);
});

test('categorias predefinidas são de sistema e categorias personalizadas pertencem ao utilizador', () => {
  assert.ok(api.createDefaultCategories().every(category => category.isSystem));
  assert.equal(api.normalizeCategory({ id: 'category-custom', label: 'Projeto', icon: 'layers-outline', color: '#769379' }).isSystem, false);
});

test('Caixa de entrada é a única categoria não arquivável', () => {
  assert.equal(api.canArchiveCategory('inbox'), false);
  assert.equal(api.canArchiveCategory('work'), true);
  assert.equal(api.canArchiveCategory('category-custom'), true);
});

test('Compras antigas continuam resolúveis sem voltar às opções predefinidas', () => {
  const category = api.getCategory('shopping', undefined, api.createDefaultCategories());
  assert.equal(category.label, 'Compras');
});

test('outras categorias excluem favoritas e arquivadas e seguem a ordem alfabética', () => {
  const categories = [
    { id: 'fav', label: 'Favorita', icon: 'star-outline', color: '#769379', favoriteOrder: 0 },
    { id: 'z', label: 'Zumba', icon: 'star-outline', color: '#769379', favoriteOrder: null },
    { id: 'a', label: 'Água', icon: 'star-outline', color: '#769379', favoriteOrder: null },
    { id: 'old', label: 'Antiga', icon: 'star-outline', color: '#769379', favoriteOrder: null, archived: true },
  ];
  assert.deepEqual(api.getOtherCategoryOptions(categories).map(item => item.id), ['a', 'z']);
});

test('cada cor da paleta tem um nome falado', () => {
  for (const color of api.CATEGORY_COLORS) assert.ok(api.CATEGORY_COLOR_NAMES[color], color);
});

test('paleta alargada: 14 tons, cada um com nome e parceiro mais claro para o tema escuro', () => {
  assert.equal(api.CATEGORY_COLORS.length, 14);
  assert.equal(api.CATEGORY_COLORS[0], '#C86D51');
  const dark = { background: '#141412', categories: { inbox: { color: '#9AB0C3', surface: '#293139' } } };
  const light = { background: '#EAE7E1', categories: { inbox: { color: '#6B8296', surface: '#F4F6F7' } } };
  for (const color of api.CATEGORY_COLORS) {
    assert.ok(api.CATEGORY_COLOR_NAMES[color], color);
    assert.notEqual(api.themedCategoryColor(color, dark), color);
    assert.equal(api.themedCategoryColor(color, light), color);
  }
  const custom = { id: 'custom', label: 'Leitura', icon: 'book-outline', color: '#5E8C88' };
  assert.equal(api.categoryAppearance(custom, dark).color, '#86B3AE');
  assert.equal(api.categoryAppearance(custom, light).color, '#5E8C88');
  assert.equal(api.themedCategoryColor('#123456', dark), '#123456');
});

test('uma categoria do sistema com cor alterada mostra a nova cor nos dois temas', () => {
  const dark = { background: '#141412', categories: { work: { color: '#E18A6D', surface: '#382923' }, inbox: { color: '#9AB0C3', surface: '#293139' } } };
  const light = { background: '#EAE7E1', categories: { work: { color: '#C86D51', surface: '#FBF0EC' }, inbox: { color: '#6B8296', surface: '#F4F6F7' } } };
  const work = { id: 'work', label: 'Trabalho', icon: 'briefcase-outline', color: '#6E78A6', isSystem: true };
  assert.equal(api.categoryAppearance(work, light).color, '#6E78A6');
  assert.equal(api.categoryAppearance(work, dark).color, '#9AA3CC');
});

test('as categorias predefinidas usam cores da paleta', () => {
  for (const category of api.DEFAULT_CATEGORIES) assert.ok(api.CATEGORY_COLORS.includes(category.color), category.id);
});

test('fundos dos cartões são opacos e seguem a cor guardada', () => {
  const dark = { background: '#141412', surface: '#1D1C1A', categories: { inbox: { color: '#9AB0C3', surface: '#293139' } } };
  const light = { background: '#EAE7E1', surface: '#F5F2ED', categories: { inbox: { color: '#6B8296', surface: '#F4F6F7' } } };
  for (const colors of [light, dark]) {
    for (const color of api.CATEGORY_COLORS) {
      assert.match(api.categoryAppearance({ id: 'x', label: 'X', color }, colors).surface, /^#[0-9A-F]{6}$/);
    }
  }
  assert.equal(api.categorySurface('#C86D51', light), '#FAF0EE');
  assert.equal(api.categorySurface('#C86D51', dark), '#382923');
});
