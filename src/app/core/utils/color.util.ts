export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

const WHITE: RgbColor = { r: 255, g: 255, b: 255 };
const NEAR_BLACK: RgbColor = { r: 17, g: 24, b: 39 };

export function parseHexColor(value: string | undefined): RgbColor | null {
  const hex = value?.trim().replace(/^#/, '') ?? '';
  if (!/^(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex)) {
    return null;
  }

  const fullHex = hex.length === 3
    ? hex.split('').map((digit) => digit + digit).join('')
    : hex;
  return {
    r: Number.parseInt(fullHex.slice(0, 2), 16),
    g: Number.parseInt(fullHex.slice(2, 4), 16),
    b: Number.parseInt(fullHex.slice(4, 6), 16),
  };
}

export function toHexColor({ r, g, b }: RgbColor): string {
  return `#${[r, g, b]
    .map((channel) => Math.round(channel).toString(16).padStart(2, '0'))
    .join('')}`;
}

export function toRgbTriplet({ r, g, b }: RgbColor): string {
  return `${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}`;
}

export function relativeLuminance({ r, g, b }: RgbColor): number {
  const [red, green, blue] = [r, g, b].map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

export function contrastRatio(first: RgbColor, second: RgbColor): number {
  const [lighter, darker] = [relativeLuminance(first), relativeLuminance(second)]
    .sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
}

function mixColors(from: RgbColor, to: RgbColor, amount: number): RgbColor {
  return {
    r: from.r + (to.r - from.r) * amount,
    g: from.g + (to.g - from.g) * amount,
    b: from.b + (to.b - from.b) * amount,
  };
}

/**
 * Returns the foreground unchanged when it is readable on the background;
 * otherwise moves it towards white or black, keeping its hue, until the
 * WCAG contrast ratio reaches the requested minimum.
 */
export function ensureContrast(
  foreground: RgbColor,
  background: RgbColor,
  minimumRatio = 4.5,
): RgbColor {
  if (contrastRatio(foreground, background) >= minimumRatio) {
    return foreground;
  }

  const target = contrastRatio(WHITE, background) > contrastRatio(NEAR_BLACK, background)
    ? WHITE
    : NEAR_BLACK;
  for (let step = 1; step <= 20; step += 1) {
    const candidate = mixColors(foreground, target, step / 20);
    if (contrastRatio(candidate, background) >= minimumRatio) {
      return candidate;
    }
  }
  return target;
}

export function readableTextColor(background: RgbColor): RgbColor {
  return contrastRatio(WHITE, background) >= contrastRatio(NEAR_BLACK, background)
    ? WHITE
    : NEAR_BLACK;
}

export function isDarkColor(color: RgbColor): boolean {
  return relativeLuminance(color) < 0.18;
}
