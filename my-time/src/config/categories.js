import { lightColors } from '../theme/colors';

export const MAX_FAVORITE_CATEGORIES = 5;
export const DEFAULT_CATEGORIES = [
  { id: 'inbox', label: 'Caixa de entrada', icon: 'archive-outline', color: '#6B8296', favoriteOrder: 0, isSystem: true },
  { id: 'work', label: 'Trabalho', icon: 'briefcase-outline', color: '#C86D51', favoriteOrder: 1, isSystem: true },
  { id: 'personal', label: 'Pessoal', icon: 'home-outline', color: '#B57D44', favoriteOrder: 2, isSystem: true },
  { id: 'exercise', label: 'Exercício', icon: 'barbell-outline', color: '#769379', favoriteOrder: 3, isSystem: true },
];
const SYSTEM_CATEGORY_IDS = new Set(DEFAULT_CATEGORIES.map(category => category.id));
let runtimeCategories = DEFAULT_CATEGORIES;
export const setRuntimeCategories = categories => { runtimeCategories = normalizeCategories(categories); };
const LEGACY_CATEGORIES = {
  shopping: { id: 'shopping', label: 'Compras', icon: 'cart-outline', color: '#9580A1', archived: false },
};
// Muted, earthy palette shown as two rows: warm tones, then cool tones.
// Each light value has a lighter partner for the dark theme, like the system categories.
const CATEGORY_PALETTE = [
  ['#C86D51', '#E18A6D', 'Terracota'],
  ['#BF6F63', '#E39C88', 'Coral'],
  ['#B5717F', '#DDA2AF', 'Rosa velho'],
  ['#A06F8A', '#C496AE', 'Ameixa'],
  ['#B57D44', '#DDA878', 'Caramelo'],
  ['#A9862C', '#E5C06A', 'Mostarda'],
  ['#8C857B', '#ABA49A', 'Pedra'],
  ['#82884A', '#AEB477', 'Oliva'],
  ['#769379', '#91B296', 'Verde'],
  ['#5F7D62', '#84A487', 'Musgo'],
  ['#5E8C88', '#86B3AE', 'Petróleo'],
  ['#6B8296', '#9AB0C3', 'Azul'],
  ['#6E78A6', '#9AA3CC', 'Índigo'],
  ['#9580A1', '#B7A0C5', 'Lavanda'],
];
export const CATEGORY_COLORS = CATEGORY_PALETTE.map(([light]) => light);
// Spoken names for the palette; screen readers must never read hex values.
export const CATEGORY_COLOR_NAMES = Object.fromEntries(CATEGORY_PALETTE.map(([light, , name]) => [light, name]));
export const CATEGORY_DARK_COLORS = Object.fromEntries(CATEGORY_PALETTE.map(([light, dark]) => [light, dark]));
const isDarkPalette = colors => colors.background === '#141412';
// The stored color is the light value; the dark theme draws its lighter partner.
export const themedCategoryColor = (color, colors = lightColors) =>
  (isDarkPalette(colors) && CATEGORY_DARK_COLORS[String(color).toUpperCase()]) || color;
export const CATEGORY_ICONS = [
  'home-outline', 'briefcase-outline', 'barbell-outline', 'book-outline', 'heart-outline', 'leaf-outline',
  'cafe-outline', 'musical-notes-outline', 'laptop-outline', 'code-slash-outline', 'layers-outline', 'star-outline',
  'bicycle-outline', 'airplane-outline', 'school-outline', 'paw-outline', 'restaurant-outline', 'people-outline',
  'cash-outline', 'construct-outline', 'game-controller-outline', 'camera-outline', 'medkit-outline', 'gift-outline',
];
const normalizeHex = color => /^#[0-9a-f]{6}$/i.test(color ?? '') ? color.toUpperCase() : CATEGORY_COLORS[0];
export const createDefaultCategories = (now = new Date().toISOString()) => DEFAULT_CATEGORIES.map(category => ({
  ...category, archived: false, createdAt: now, updatedAt: now,
}));
export const normalizeCategory = category => ({
  id: String(category.id), label: String(category.label ?? '').trim(),
  icon: CATEGORY_ICONS.includes(category.icon) || category.icon === 'archive-outline' ? category.icon : 'folder-outline',
  color: normalizeHex(category.color), archived: Boolean(category.archived),
  isSystem: typeof category.isSystem === 'boolean' ? category.isSystem : SYSTEM_CATEGORY_IDS.has(String(category.id)),
  favoriteOrder: Number.isInteger(category.favoriteOrder) && category.favoriteOrder >= 0 ? category.favoriteOrder : null,
  createdAt: category.createdAt ?? new Date().toISOString(), updatedAt: category.updatedAt ?? new Date().toISOString(),
});
export const normalizeCategories = categories => {
  const seen = new Set();
  return (Array.isArray(categories) ? categories : []).map(normalizeCategory).filter(category => {
    if (!category.id || !category.label || seen.has(category.id)) return false;
    seen.add(category.id); return true;
  });
};
export const getFavoriteCategories = categories => normalizeCategories(categories)
  .filter(category => !category.archived && category.favoriteOrder !== null)
  .sort((a, b) => a.favoriteOrder - b.favoriteOrder).slice(0, MAX_FAVORITE_CATEGORIES);
export const getFavoriteCategoryOptions = (categories, colors = lightColors) =>
  getFavoriteCategories(categories).map(category => categoryAppearance(category, colors));
export const getActiveCategoryOptions = categories => {
  const normalized = normalizeCategories(categories);
  const favorites = getFavoriteCategories(normalized);
  const favoriteIds = new Set(favorites.map(category => category.id));
  return [...favorites, ...normalized.filter(category => !category.archived && !favoriteIds.has(category.id))
    .sort((a, b) => a.label.localeCompare(b.label, 'pt'))];
};
// Active categories that are not favorites, for the “…” choice in task forms.
export const getOtherCategoryOptions = (categories, colors = lightColors) => {
  const favoriteIds = new Set(getFavoriteCategories(categories).map(category => category.id));
  return normalizeCategories(categories)
    .filter(category => !category.archived && !favoriteIds.has(category.id))
    .sort((a, b) => a.label.localeCompare(b.label, 'pt'))
    .map(category => categoryAppearance(category, colors));
};
export const categoryAppearance = (category, colors = lightColors) => {
  // The stored color always wins, system categories included, so editing it is visible
  // everywhere; the theme only chooses the light value or its dark partner.
  const color = themedCategoryColor(category.color ?? colors.categories.inbox.color, colors);
  return { ...category, color, surface: categorySurface(color, colors) };
};
// Cards must stay opaque over the timeline grid, so the tint is mixed into a solid base
// instead of using alpha: 10% over white in light, 16% over the surface in dark (the old fixed tokens).
const mixHex = (base, tint, amount) => {
  const channels = value => [1, 3, 5].map(index => parseInt(value.slice(index, index + 2), 16));
  if (!/^#[0-9a-f]{6}$/i.test(base) || !/^#[0-9a-f]{6}$/i.test(tint)) return base;
  const [from, to] = [channels(base), channels(tint)];
  return `#${from.map((channel, index) => Math.round(channel + (to[index] - channel) * amount)
    .toString(16).padStart(2, '0')).join('')}`.toUpperCase();
};
export const categorySurface = (color, colors = lightColors) => (isDarkPalette(colors)
  ? mixHex(colors.surface ?? '#1D1C1A', color, 0.16)
  : mixHex('#FFFFFF', color, 0.1));
export const getCategoryOptions = (colors = lightColors, categories = runtimeCategories) =>
  getActiveCategoryOptions(categories).map(category => categoryAppearance(category, colors));
export const getCategory = (categoryId, colors = lightColors, categories = runtimeCategories) => {
  const category = normalizeCategories(categories).find(item => item.id === categoryId) ?? LEGACY_CATEGORIES[categoryId]
    ?? normalizeCategories(categories).find(item => item.id === 'inbox') ?? DEFAULT_CATEGORIES[0];
  return categoryAppearance(category, colors);
};
export const canArchiveCategory = categoryId => categoryId !== 'inbox';
