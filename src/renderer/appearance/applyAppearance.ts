import type { Appearance } from '../../shared/inventoryApi';

type Rgb = readonly [red: number, green: number, blue: number];

function rgb(hex: string): Rgb {
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}

function linear(channel: number) {
  const value = channel / 255;
  return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
}

function luminance([red, green, blue]: Rgb) {
  return linear(red) * .2126 + linear(green) * .7152 + linear(blue) * .0722;
}

export function contrastingInk(background: string) {
  return luminance(rgb(background)) > .179 ? '#000' : '#fff';
}

// The same accent is also used for small links and keyboard focus on tinted surfaces.
function readableAccent([red, green, blue]: Rgb, background: string, darkMode: boolean) {
  const backdrop = luminance(rgb(background));
  const end = darkMode ? 255 : 0;
  for (let step = 0; step <= 100; step++) {
    const blend = (channel: number) => Math.round(channel + (end - channel) * step / 100);
    const tone: Rgb = [blend(red), blend(green), blend(blue)];
    const light = luminance(tone);
    if ((Math.max(light, backdrop) + .05) / (Math.min(light, backdrop) + .05) >= 4.5) {
      return tone;
    }
  }
  return null;
}

type PaletteToken = 'choice-primary' | 'choice-secondary' | 'primary-light' | 'primary-dark';

function setPaletteColor(style: CSSStyleDeclaration, token: PaletteToken, channels: Rgb | null, hex?: string | null) {
  style.setProperty('--' + token, hex ?? (channels ? 'rgb(' + channels.join(' ') + ')' : ''));
  if (import.meta.env.MODE === 'win7') {
    // The legacy stylesheet mixes these channels using calc().
    ['r', 'g', 'b'].forEach((channel, index) => {
      style.setProperty('--w7-' + token + '-' + channel, channels?.[index]?.toString() ?? '');
    });
  }
}

export function applyAppearance(root: HTMLElement, preferences: Appearance) {
  const { fontSize, fontFamily, designTheme } = preferences;
  const primaryColor = designTheme === 'standard' ? preferences.primaryColor : null;
  const secondaryColor = designTheme === 'standard' ? preferences.secondaryColor : null;
  root.dataset.design = designTheme;
  root.style.setProperty('--ui-font-size', fontSize + 'px');
  root.dataset.font = fontFamily;
  root.toggleAttribute('data-custom-primary', Boolean(primaryColor));
  root.toggleAttribute('data-custom-secondary', Boolean(secondaryColor));
  const primary = primaryColor ? rgb(primaryColor) : null;
  const secondary = secondaryColor ? rgb(secondaryColor) : null;
  setPaletteColor(root.style, 'choice-primary', primary, primaryColor);
  setPaletteColor(root.style, 'choice-secondary', secondary, secondaryColor);
  setPaletteColor(root.style, 'primary-light', primary && readableAccent(primary, '#c7ccd4', false));
  setPaletteColor(root.style, 'primary-dark', primary && readableAccent(primary, '#515662', true));
  root.style.setProperty('--primary-ink', primaryColor ? contrastingInk(primaryColor) : '');
}
