// Writes src/m3.ts and src/m3.css: the Material 3 colour roles for light and dark, generated
// from one seed colour plus our two custom colours. m3.css also carries the spacing steps and
// the type scale from src/spacing.ts and src/type.ts as CSS custom properties, for the web
// dashboard (S6). Run it with
//   pnpm --filter @mensa/tokens generate          (rewrite both files)
//   pnpm --filter @mensa/tokens generate:check    (change nothing; exit 1 if a file is stale)
// Why a script and not hand-typed hex: every value can be reproduced from three inputs, and a
// change of seed is one edit here instead of sixty hand-copied strings.
import { readFile, writeFile } from 'node:fs/promises';
import { argbFromHex, hexFromArgb, themeFromSourceColor } from '@material/material-color-utilities';
import * as prettier from 'prettier';
// The spacing and type tokens are read from the TypeScript files the Expo apps import, so the
// web gets the same numbers from one source and cannot drift. Node 24 runs a .ts file directly
// by stripping its type annotations (no build step, no tsx/ts-node): this works because both
// files are plain data with only erasable TypeScript (`as const`, `satisfies`, interfaces).
// The `.ts` extension must be written out, because Node does not guess file extensions.
import { spacing } from '../src/spacing.ts';
import { type } from '../src/type.ts';

// The brand blue the whole palette is derived from (decided 29 Oct).
const SEED = '#0B57D0';

// Material 3 has no success or warning role. These are added as "custom colours";
// `blend: true` shifts their hue slightly towards the seed so they sit in the same palette.
const CUSTOM_COLOURS = [
  { name: 'success', hex: '#34A853' },
  { name: 'warning', hex: '#FBBC04' },
];

const theme = themeFromSourceColor(
  argbFromHex(SEED),
  CUSTOM_COLOURS.map((c) => ({ name: c.name, value: argbFromHex(c.hex), blend: true })),
);

/** @typedef {'light' | 'dark'} Mode */
/** @typedef {import('@material/material-color-utilities').Scheme} Scheme */
/** @typedef {ReturnType<Scheme['toJSON']>} SchemeColours */

/** A role read straight from the generated M3 scheme. @param {keyof SchemeColours} role */
const fromScheme = (role) => /** @param {Mode} mode */ (mode) => theme.schemes[mode].toJSON()[role];

/**
 * A role of one custom colour, e.g. ('success', 'colorContainer') = successContainer.
 * @param {string} name
 * @param {'color' | 'onColor' | 'colorContainer' | 'onColorContainer'} key
 */
const fromCustom = (name, key) => /** @param {Mode} mode */ (mode) => {
  const custom = theme.customColors.find((c) => c.color.name === name);
  if (!custom) throw new Error(`Unknown custom colour ${name}`);
  return custom[mode][key];
};

/**
 * A tone of the neutral palette. The 2023 surface container roles are not in this library's
 * Scheme, so they are read at the tones the M3 spec gives them (light / dark).
 * @param {number} lightTone
 * @param {number} darkTone
 */
const neutralTone = (lightTone, darkTone) => /** @param {Mode} mode */ (mode) =>
  theme.palettes.neutral.tone(mode === 'light' ? lightTone : darkTone);

// Only the roles the apps use. Each comment says where; it is copied into m3.ts.
/** @type {{ name: string; use: string; pick: (mode: Mode) => number }[]} */
const ROLES = [
  {
    name: 'primary',
    use: 'Filled buttons (Pay, Confirm), links, focused input outline.',
    pick: fromScheme('primary'),
  },
  { name: 'onPrimary', use: 'Text and icons on primary.', pick: fromScheme('onPrimary') },
  {
    name: 'primaryContainer',
    use: "In-progress status chips ('open', 'paying').",
    pick: fromScheme('primaryContainer'),
  },
  {
    name: 'onPrimaryContainer',
    use: 'Text and icons on primaryContainer.',
    pick: fromScheme('onPrimaryContainer'),
  },
  {
    name: 'secondary',
    use: 'Less prominent accents (selected filter text).',
    pick: fromScheme('secondary'),
  },
  { name: 'onSecondary', use: 'Text and icons on secondary.', pick: fromScheme('onSecondary') },
  {
    name: 'secondaryContainer',
    use: 'Selected tab or filter chip background, tonal buttons.',
    pick: fromScheme('secondaryContainer'),
  },
  {
    name: 'onSecondaryContainer',
    use: 'Text and icons on secondaryContainer.',
    pick: fromScheme('onSecondaryContainer'),
  },
  { name: 'surface', use: 'Screen background.', pick: fromScheme('surface') },
  { name: 'onSurface', use: 'Body text and headings on surface.', pick: fromScheme('onSurface') },
  {
    name: 'surfaceVariant',
    use: 'Input field fill, disabled areas.',
    pick: fromScheme('surfaceVariant'),
  },
  {
    name: 'onSurfaceVariant',
    use: 'Secondary text: captions, timestamps, helper text, icons.',
    pick: fromScheme('onSurfaceVariant'),
  },
  {
    name: 'surfaceContainer',
    use: 'Cards and list rows (history), the bottom bar.',
    pick: neutralTone(94, 12),
  },
  {
    name: 'surfaceContainerHigh',
    use: 'Dialogs and bottom sheets, one step above cards.',
    pick: neutralTone(92, 17),
  },
  {
    name: 'outline',
    use: 'Borders that must be seen: text field outline, outlined buttons.',
    pick: fromScheme('outline'),
  },
  {
    name: 'outlineVariant',
    use: 'Decorative dividers between list rows.',
    pick: fromScheme('outlineVariant'),
  },
  {
    name: 'error',
    use: 'Error text and icons on surface, destructive buttons.',
    pick: fromScheme('error'),
  },
  { name: 'onError', use: 'Text and icons on error.', pick: fromScheme('onError') },
  {
    name: 'errorContainer',
    use: "Failed status chips ('declined', 'expired', 'failed'), error banners.",
    pick: fromScheme('errorContainer'),
  },
  {
    name: 'onErrorContainer',
    use: 'Text and icons on errorContainer.',
    pick: fromScheme('onErrorContainer'),
  },
  {
    name: 'success',
    use: 'Success icon on surface (the big check after paying).',
    pick: fromCustom('success', 'color'),
  },
  { name: 'onSuccess', use: 'Text and icons on success.', pick: fromCustom('success', 'onColor') },
  {
    name: 'successContainer',
    use: "Done status chips ('paid', 'confirmed', 'completed').",
    pick: fromCustom('success', 'colorContainer'),
  },
  {
    name: 'onSuccessContainer',
    use: 'Text and icons on successContainer.',
    pick: fromCustom('success', 'onColorContainer'),
  },
  {
    name: 'warning',
    use: 'Warning icon on surface (checking, taking longer).',
    pick: fromCustom('warning', 'color'),
  },
  { name: 'onWarning', use: 'Text and icons on warning.', pick: fromCustom('warning', 'onColor') },
  {
    name: 'warningContainer',
    use: "Unclear status chips ('pending', the checking phases), offline banner.",
    pick: fromCustom('warning', 'colorContainer'),
  },
  {
    name: 'onWarningContainer',
    use: 'Text and icons on warningContainer.',
    pick: fromCustom('warning', 'onColorContainer'),
  },
];

/** @param {Mode} mode @param {(typeof ROLES)[number]} role */
const hex = (mode, role) => hexFromArgb(role.pick(mode)).toUpperCase();

/** 'onPrimaryContainer' -> 'on-primary-container' (the CSS custom property spelling). */
const kebab = (/** @type {string} */ name) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

const HEADER = `GENERATED by scripts/generate.mjs. Do not edit by hand; change the script and run
pnpm --filter @mensa/tokens generate. Source: @material/material-color-utilities themeFromSourceColor,
seed ${SEED}, custom colours ${CUSTOM_COLOURS.map((c) => `${c.name} ${c.hex}`).join(', ')} (blended).`;

const ts = `// ${HEADER.replaceAll('\n', '\n// ')}

/** Material 3 colour roles, light theme. The only theme the apps use (decided 29 Oct). */
export const light = {
${ROLES.map((r) => `  /** ${r.use} */\n  ${r.name}: '${hex('light', r)}',`).join('\n')}
} as const;

/** The name of a colour role, e.g. 'primaryContainer'. */
export type ColorRole = keyof typeof light;

/** A complete theme: every role mapped to a hex colour. */
export type ColorRoles = Readonly<Record<ColorRole, string>>;

/** Dark theme. Unused today; typed as ColorRoles so it can never miss a role the light theme has. */
export const dark: ColorRoles = {
${ROLES.map((r) => `  ${r.name}: '${hex('dark', r)}',`).join('\n')}
};
`;

// Four properties per type role, named like M3's own web tokens: bodyLarge becomes
// --md-sys-typescale-body-large-size, -line-height, -weight and -letter-spacing.
// Lengths get px; the weight stays a bare number, as CSS font-weight wants it.
const typeLines = Object.entries(type).flatMap(([name, role]) => {
  const prefix = `--md-sys-typescale-${kebab(name)}`;
  return [
    `  ${prefix}-size: ${role.fontSize}px;`,
    `  ${prefix}-line-height: ${role.lineHeight}px;`,
    `  ${prefix}-weight: ${role.fontWeight};`,
    `  ${prefix}-letter-spacing: ${role.letterSpacing}px;`,
  ];
});

const css = `/* ${HEADER}
Spacing and type scale: src/spacing.ts and src/type.ts. */

/* Light theme, the default. Use as var(--md-sys-color-primary). */
:root {
${ROLES.map((r) => `  --md-sys-color-${kebab(r.name)}: ${hex('light', r)};`).join('\n')}
}

/* Dark theme, unused today: set data-theme="dark" on <html> to switch. */
[data-theme='dark'] {
${ROLES.map((r) => `  --md-sys-color-${kebab(r.name)}: ${hex('dark', r)};`).join('\n')}
}

/* Spacing (4-point steps) and the type scale: the same in every theme. In CSS pixels.
   Use as var(--md-sys-spacing-lg) and var(--md-sys-typescale-body-large-size). */
:root {
${Object.entries(spacing)
  .map(([step, px]) => `  --md-sys-spacing-${step}: ${px}px;`)
  .join('\n')}
${typeLines.join('\n')}
}
`;

// Format with the repo's Prettier config, so `pnpm format:check` passes on the output.
/** @param {string} path @param {string} source */
async function formatted(path, source) {
  const options = await prettier.resolveConfig(path);
  return prettier.format(source, { ...options, filepath: path });
}

const outputs = [
  { path: new URL('../src/m3.ts', import.meta.url), source: ts },
  { path: new URL('../src/m3.css', import.meta.url), source: css },
];

const check = process.argv.includes('--check');
let stale = 0;
for (const { path, source } of outputs) {
  const text = await formatted(path.pathname, source);
  if (!check) {
    await writeFile(path, text);
    continue;
  }
  const current = await readFile(path, 'utf8').catch(() => '');
  if (current !== text) {
    console.error(`Stale: ${path.pathname}. Run pnpm --filter @mensa/tokens generate.`);
    stale += 1;
  }
}
if (stale > 0) process.exit(1);
