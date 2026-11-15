import { colors, radii, typeScale } from '@mp/tokens';

// The brand for the app, from the same tokens as the website. Every text and
// background pairing used here is one of the WCAG AA pairs tested in
// packages/ui (tokens.test.ts).

export { colors, radii };

/** Font family names, as loaded in the root layout. */
export const font = {
  display: 'PlayfairDisplay_900Black',
  body: 'DMSans_400Regular',
  bodySemiBold: 'DMSans_600SemiBold',
  bodyBold: 'DMSans_700Bold',
} as const;

export const text = {
  title: {
    fontFamily: font.display,
    fontSize: typeScale['2xl'].size,
    lineHeight: typeScale['2xl'].lineHeight,
    color: colors.ink[900],
  },
  heading: {
    fontFamily: font.bodyBold,
    fontSize: typeScale.lg.size,
    lineHeight: typeScale.lg.lineHeight,
    color: colors.ink[900],
  },
  body: {
    fontFamily: font.body,
    fontSize: typeScale.base.size,
    lineHeight: typeScale.base.lineHeight,
    color: colors.ink[900],
  },
  strong: {
    fontFamily: font.bodySemiBold,
    fontSize: typeScale.base.size,
    lineHeight: typeScale.base.lineHeight,
    color: colors.ink[900],
  },
  muted: {
    fontFamily: font.body,
    fontSize: typeScale.sm.size,
    lineHeight: typeScale.sm.lineHeight,
    color: colors.ink[500],
  },
  small: {
    fontFamily: font.body,
    fontSize: typeScale.sm.size,
    lineHeight: typeScale.sm.lineHeight,
    color: colors.ink[700],
  },
} as const;

/** Minimum touch target (Apple and Google both recommend about 44 to 48 points). */
export const TOUCH = 48;
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
