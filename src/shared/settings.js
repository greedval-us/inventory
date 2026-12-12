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
export const FONT_SIZES = Object.freeze([12, 13, 14, 15, 16, 17, 18, 19, 20]);
export const DEFAULT_APPEARANCE = Object.freeze({
  designTheme: 'standard',
  fontSize: 14,
  fontFamily: 'system',
  primaryColor: null,
  secondaryColor: null,
});

export function validateTheme(value) {
  if (typeof value !== 'string' || !Object.hasOwn(THEME_LABELS, value)) {
    throw new TypeError('Выберите системную, светлую или тёмную тему.');
  }
  return value;
}

function validatedColor(value) {
  if (value === null) return null;
  const color = normalizeHexColor(value);
  if (color === null) throw new TypeError('Выберите цвет в формате #RRGGBB.');
  return color;
}

/** @returns {{ designTheme: keyof typeof DESIGN_THEME_LABELS, fontFamily: keyof typeof FONT_LABELS,
 * fontSize: number, primaryColor: string | null, secondaryColor: string | null }} */
export function validateAppearance(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).some(key => !Object.hasOwn(DEFAULT_APPEARANCE, key))) {
    throw new TypeError('Неверный формат настроек оформления.');
  }
  const { designTheme = DEFAULT_APPEARANCE.designTheme, fontSize, fontFamily, primaryColor, secondaryColor } = value;
  if (typeof designTheme !== 'string' || !Object.hasOwn(DESIGN_THEME_LABELS, designTheme)) {
    throw new TypeError('Выберите тему оформления из списка.');
  }
  if (!FONT_SIZES.includes(fontSize)) {
    throw new TypeError(`Размер текста должен быть целым числом от ${FONT_SIZES[0]} до ${FONT_SIZES.at(-1)}.`);
  }
  if (typeof fontFamily !== 'string' || !Object.hasOwn(FONT_LABELS, fontFamily)) throw new TypeError('Выберите шрифт из списка.');
  return { designTheme, fontSize, fontFamily, primaryColor: validatedColor(primaryColor), secondaryColor: validatedColor(secondaryColor) };
}
