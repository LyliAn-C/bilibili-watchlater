export const colorDefaults = Object.freeze({
  light: Object.freeze({ background: '#ffffff', text: '#18191c', accent: '#006c94' }),
  dark: Object.freeze({ background: '#202329', text: '#e4e7eb', accent: '#69c9f0' }),
});

export function appearanceFrom(input) {
  const result = { mode: ['light', 'dark'].includes(input?.mode) ? input.mode : 'auto' };
  for (const [scheme, defaults] of Object.entries(colorDefaults)) {
    result[scheme] = {};
    for (const [key, fallback] of Object.entries(defaults)) {
      const value = input?.[scheme]?.[key];
      result[scheme][key] = typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
        ? value.toLowerCase() : fallback;
    }
  }
  return result;
}

function channels(hex) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}

function mix(from, to, fraction) {
  const end = channels(to);
  return '#' + channels(from).map((c, i) =>
    Math.round(c + (end[i] - c) * fraction).toString(16).padStart(2, '0')).join('');
}

// WCAG sRGB relative luminance. Check the rounded colors that CSS actually uses.
function luminance(hex) {
  const [r, g, b] = channels(hex).map((channel) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a, b) {
  const x = luminance(a) + 0.05;
  const y = luminance(b) + 0.05;
  return Math.max(x, y) / Math.min(x, y);
}

export function paletteFor(scheme, colors) {
  const dark = scheme === 'dark';
  const neutral = colorDefaults[scheme].background;
  const ink = dark ? '#ffffff' : '#000000';
  // Limit saturation on large surfaces while retaining the chosen hue.
  let background = colors.background;
  for (let i = 1; i <= 20; i++) {
    const rgb = channels(background);
    if (Math.max(...rgb) - Math.min(...rgb) <= 48 &&
        (dark ? luminance(background) <= 0.055 : luminance(background) >= 0.65)) break;
    background = mix(colors.background, neutral, i / 20);
  }
  const tint = contrast(colors.accent, background) < 1.5 ? mix(colors.accent, ink, 0.55) : colors.accent;
  const hover = mix(background, tint, 0.06);
  const current = mix(background, tint, 0.14);
  const surfaces = [background, hover, current];
  function readable(color, threshold) {
    for (let i = 0; i <= 40; i++) {
      const candidate = mix(color, ink, i / 40);
      if (surfaces.every((surface) => contrast(candidate, surface) >= threshold)) return candidate;
    }
    return ink;
  }
  const text = readable(colors.text, 6);
  return {
    background, hover, current, text,
    muted: readable(mix(text, background, 0.32), 4.5),
    accent: readable(colors.accent, 4.5),
    danger: readable(dark ? '#ff99a6' : '#ae3244', 4.5),
    border: readable(mix(text, background, 0.58), 3),
    line: mix(background, text, 0.14),
  };
}
