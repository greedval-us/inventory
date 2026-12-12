import { normalizeHexColor } from './colors.js';

export const DEFAULT_THEME = 'system';
export const THEME_LABELS = Object.freeze({ system: 'Системная', light: 'Светлая', dark: 'Тёмная' });
export const DESIGN_THEME_LABELS = Object.freeze({
  standard: 'Стандартная', cyberpunk: 'Киберпанк', witcher: 'Ведьмак', sith: 'Ситхи',
  'harry-potter': 'Гарри Поттер', 'mass-effect': 'Mass Effect',
});
export const FONT_LABELS = Object.freeze({
  system: 'Системный', arial: 'Arial', cormorant: 'Cormorant Garamond', manrope: 'Manrope', 'harry-potter': 'Гарри Поттер',
});
export const FONT_SIZES = Object.freeze(/** @type {const} */ ([12, 13, 14, 15, 16, 17, 18, 19, 20]));
export const DEFAULT_APPEARANCE = Object.freeze({
  designTheme: 'standard',
  fontSize: 14,
  fontFamily: 'system',
  primaryColor: null,
  secondaryColor: null,
});

/**
 * @template {object} T
 * @param {T} labels
 * @param {unknown} value
 * @returns {value is keyof T & string}
 */
function isLabelKey(labels, value) {
  return typeof value === 'string' && Object.hasOwn(labels, value);
}

/** @param {unknown} value */
export function validateTheme(value) {
  if (!isLabelKey(THEME_LABELS, value)) {
    throw new TypeError('Выберите системную, светлую или тёмную тему.');
  }
  return value;
}

/** @param {unknown} value */
function validatedColor(value) {
  if (value === null) return null;
  const color = normalizeHexColor(value);
  if (color === null) throw new TypeError('Выберите цвет в формате #RRGGBB.');
  return color;
}

/**
 * @param {unknown} value
 * @returns {value is Partial<Record<keyof typeof DEFAULT_APPEARANCE, unknown>>}
 */
function isAppearanceInput(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).every(key => Object.hasOwn(DEFAULT_APPEARANCE, key));
}

/**
 * @param {unknown} value
 * @returns {value is typeof FONT_SIZES[number]}
 */
export function isFontSize(value) {
  return FONT_SIZES.some(size => size === value);
}

/** @param {unknown} value */
export function validateAppearance(value) {
  if (!isAppearanceInput(value)) {
    throw new TypeError('Неверный формат настроек оформления.');
  }
  const { designTheme = DEFAULT_APPEARANCE.designTheme, fontSize, fontFamily, primaryColor, secondaryColor } = value;
  if (!isLabelKey(DESIGN_THEME_LABELS, designTheme)) {
    throw new TypeError('Выберите тему оформления из списка.');
  }
  if (!isFontSize(fontSize)) {
    throw new TypeError(`Размер текста должен быть целым числом от ${FONT_SIZES[0]} до ${FONT_SIZES.at(-1)}.`);
  }
  if (!isLabelKey(FONT_LABELS, fontFamily)) throw new TypeError('Выберите шрифт из списка.');
  return { designTheme, fontSize, fontFamily, primaryColor: validatedColor(primaryColor), secondaryColor: validatedColor(secondaryColor) };
}
