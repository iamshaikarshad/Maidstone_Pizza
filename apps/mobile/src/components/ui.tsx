import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { TOUCH, colors, font, radii, space, text } from '@/lib/theme';

// Building blocks for every screen. Text scales with the phone's font size
// setting; every control has an accessibility role, a label and a touch target
// of at least 48 points.

type Variant = keyof typeof text;

export function AppText({
  variant = 'body',
  style,
  children,
  ...rest
}: {
  variant?: Variant;
  style?: StyleProp<TextStyle>;
  children: ReactNode;
  accessibilityRole?: 'header' | 'text' | 'alert';
  numberOfLines?: number;
}) {
  return (
    <Text style={[text[variant], style]} maxFontSizeMultiplier={2} {...rest}>
      {children}
    </Text>
  );
}

export function Heading({
  children,
  style,
}: {
  children: ReactNode;
  style?: StyleProp<TextStyle>;
}) {
  return (
    <AppText variant="heading" accessibilityRole="header" style={style}>
      {children}
    </AppText>
  );
}

/** A scrolling page on the cream background, clear of notches and the home bar. */
export function Screen({
  children,
  scroll = true,
  footer,
}: {
  children: ReactNode;
  scroll?: boolean;
  footer?: ReactNode;
}) {
  return (
    <SafeAreaView style={styles.screen} edges={['left', 'right', 'bottom']}>
      {scroll ? (
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
      ) : (
        <View style={[styles.content, { flex: 1 }]}>{children}</View>
      )}
      {footer && <View style={styles.footer}>{footer}</View>}
    </SafeAreaView>
  );
}

type ButtonVariant = 'primary' | 'secondary' | 'outline';

export function Button({
  label,
  onPress,
  variant = 'primary',
  disabled,
  busy,
  accessibilityHint,
  style,
}: {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
  busy?: boolean;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const inactive = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: Boolean(inactive), busy: Boolean(busy) }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        styles[variant],
        pressed && styles.pressed,
        inactive && styles.disabled,
        style,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={variant === 'outline' ? colors.ink[900] : colors.white} />
      ) : (
        <Text
          maxFontSizeMultiplier={1.6}
          style={[styles.buttonText, variant === 'outline' && { color: colors.ink[900] }]}
        >
          {label}
        </Text>
      )}
    </Pressable>
  );
}

/** One selectable row: a radio (single choice) or checkbox (several). */
export function ChoiceRow({
  label,
  detail,
  selected,
  disabled,
  single,
  onPress,
}: {
  label: string;
  detail?: string;
  selected: boolean;
  disabled?: boolean;
  single: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole={single ? 'radio' : 'checkbox'}
      accessibilityState={{ checked: selected, disabled: Boolean(disabled) }}
      accessibilityLabel={detail ? `${label}, ${detail}` : label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.choice,
        selected && styles.choiceSelected,
        pressed && styles.pressed,
        disabled && styles.disabled,
      ]}
    >
      <View style={[styles.mark, single && styles.markRound, selected && styles.markOn]}>
        {selected && <View style={[styles.markDot, single && styles.markRound]} />}
      </View>
      <AppText style={{ flex: 1 }}>{label}</AppText>
      {detail ? <AppText variant="small">{detail}</AppText> : null}
    </Pressable>
  );
}

export function Field({
  label,
  hint,
  error,
  ...input
}: TextInputProps & { label: string; hint?: string; error?: string | null }) {
  return (
    <View style={{ gap: space.xs }}>
      <AppText variant="strong">{label}</AppText>
      <TextInput
        accessibilityLabel={label}
        accessibilityHint={hint}
        placeholderTextColor={colors.ink[500]}
        maxFontSizeMultiplier={2}
        style={[styles.input, error ? { borderColor: colors.red[500] } : null]}
        {...input}
      />
      {hint && !error ? <AppText variant="muted">{hint}</AppText> : null}
      {error ? (
        <AppText variant="small" style={{ color: colors.red[700] }} accessibilityRole="alert">
          {error}
        </AppText>
      ) : null}
    </View>
  );
}

export function Stepper({
  value,
  min = 1,
  max,
  onChange,
  label,
}: {
  value: number;
  min?: number;
  max: number;
  onChange: (value: number) => void;
  label: string;
}) {
  return (
    <View
      style={styles.stepper}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ min, max, now: value, text: String(value) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === 'increment') onChange(Math.min(max, value + 1));
        if (event.nativeEvent.actionName === 'decrement') onChange(Math.max(min, value - 1));
      }}
    >
      <Pressable
        accessibilityElementsHidden
        importantForAccessibility="no"
        style={styles.stepButton}
        onPress={() => onChange(Math.max(min, value - 1))}
        disabled={value <= min}
      >
        <Text style={styles.stepText}>−</Text>
      </Pressable>
      <AppText variant="strong" style={{ minWidth: 24, textAlign: 'center' }}>
        {value}
      </AppText>
      <Pressable
        accessibilityElementsHidden
        importantForAccessibility="no"
        style={styles.stepButton}
        onPress={() => onChange(Math.min(max, value + 1))}
        disabled={value >= max}
      >
        <Text style={styles.stepText}>+</Text>
      </Pressable>
    </View>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Loading({ label = 'Loading' }: { label?: string }) {
  return (
    <View style={styles.centre} accessibilityLabel={label} accessible>
      <ActivityIndicator size="large" color={colors.red[500]} />
    </View>
  );
}

export function Problem({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <View style={[styles.centre, { gap: space.lg }]}>
      <AppText accessibilityRole="alert" style={{ textAlign: 'center' }}>
        {message}
      </AppText>
      {onRetry && <Button label="Try again" variant="outline" onPress={onRetry} />}
    </View>
  );
}

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream[100] },
  content: { padding: space.lg, gap: space.lg },
  footer: {
    padding: space.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.ink[300],
    backgroundColor: colors.cream[50],
    gap: space.sm,
  },
  button: {
    minHeight: TOUCH,
    borderRadius: radii.pill,
    paddingHorizontal: space.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primary: { backgroundColor: colors.red[500] },
  secondary: { backgroundColor: colors.green[500] },
  outline: { borderWidth: 2, borderColor: colors.ink[900], backgroundColor: 'transparent' },
  buttonText: { fontFamily: font.bodyBold, fontSize: 16, color: colors.white },
  pressed: { opacity: 0.85 },
  disabled: { opacity: 0.5 },
  choice: {
    minHeight: TOUCH,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    borderRadius: radii.md,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.ink[300],
  },
  choiceSelected: { borderColor: colors.red[500], borderWidth: 2, backgroundColor: colors.red[50] },
  mark: {
    width: 22,
    height: 22,
    borderRadius: 4,
    borderWidth: 2,
    borderColor: colors.ink[700],
    alignItems: 'center',
    justifyContent: 'center',
  },
  markRound: { borderRadius: 11 },
  markOn: { borderColor: colors.red[500] },
  markDot: { width: 12, height: 12, borderRadius: 2, backgroundColor: colors.red[500] },
  input: {
    minHeight: TOUCH,
    borderWidth: 1,
    borderColor: colors.ink[300],
    borderRadius: radii.sm,
    paddingHorizontal: space.md,
    backgroundColor: colors.white,
    fontFamily: font.body,
    fontSize: 16,
    color: colors.ink[900],
  },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  stepButton: {
    width: TOUCH,
    height: TOUCH,
    borderRadius: TOUCH / 2,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.ink[300],
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepText: { fontSize: 22, fontFamily: font.bodySemiBold, color: colors.ink[900] },
  card: {
    backgroundColor: colors.white,
    borderRadius: radii.lg,
    padding: space.lg,
    gap: space.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.ink[300],
  },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl },
});
