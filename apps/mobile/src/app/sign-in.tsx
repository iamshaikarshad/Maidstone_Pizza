import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { AppText, Button, Field, Screen } from '@/components/ui';
import { env } from '@/lib/env';
import { supabase } from '@/lib/supabase';
import { colors, space } from '@/lib/theme';

type Mode = 'sign-in' | 'sign-up' | 'reset';

const TITLES: Record<Mode, string> = {
  'sign-in': 'Sign in',
  'sign-up': 'Create your account',
  reset: 'Reset your password',
};

// Email and password, the same accounts as the website. Links in emails
// (confirming an address, resetting a password) open the website, then the
// customer signs in here.
//
// TODO(credentials): "Continue with Apple" and "Continue with Google" need the
// Apple Developer account and Google Cloud OAuth client IDs, set up as in
// docs/AUTH_SETUP.md, plus a native sign-in library. Apple requires Sign in
// with Apple whenever another social sign-in is offered in an iOS app.

export default function SignInScreen() {
  const [mode, setMode] = useState<Mode>('sign-in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const site = env.EXPO_PUBLIC_SITE_URL.replace(/\/$/, '');
  const callback = (next: string) => `${site}/auth/callback?next=${encodeURIComponent(next)}`;

  async function submit() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (mode === 'sign-in') {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
        router.back();
        return;
      }
      if (mode === 'sign-up') {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { emailRedirectTo: callback('/account') },
        });
        if (error) throw error;
        if (data.session) {
          router.back();
          return;
        }
        setNotice('Check your email to confirm your address, then sign in here.');
        setMode('sign-in');
      }
      if (mode === 'reset') {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: callback('/account/update-password'),
        });
        if (error) throw error;
        setNotice('If we have an account for that address, a reset link is on its way.');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  const needsPassword = mode !== 'reset';
  return (
    <Screen>
      <AppText variant="title" accessibilityRole="header">
        {TITLES[mode]}
      </AppText>
      <Field
        label="Email"
        value={email}
        onChangeText={setEmail}
        keyboardType="email-address"
        autoCapitalize="none"
        autoComplete="email"
        textContentType="emailAddress"
      />
      {needsPassword ? (
        <Field
          label="Password"
          hint={mode === 'sign-up' ? 'At least 8 characters.' : undefined}
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete={mode === 'sign-up' ? 'new-password' : 'current-password'}
          textContentType={mode === 'sign-up' ? 'newPassword' : 'password'}
        />
      ) : null}
      {error ? (
        <AppText variant="small" style={{ color: colors.red[700] }} accessibilityRole="alert">
          {error}
        </AppText>
      ) : null}
      {notice ? (
        <AppText variant="small" style={{ color: colors.green[500] }} accessibilityRole="alert">
          {notice}
        </AppText>
      ) : null}
      <Button
        label={TITLES[mode]}
        busy={busy}
        disabled={
          !email.trim() || (needsPassword && password.length < (mode === 'sign-up' ? 8 : 1))
        }
        onPress={submit}
      />
      <View style={{ gap: space.sm }}>
        {mode !== 'sign-in' ? (
          <Button
            label="I already have an account"
            variant="outline"
            onPress={() => setMode('sign-in')}
          />
        ) : null}
        {mode !== 'sign-up' ? (
          <Button label="Create an account" variant="outline" onPress={() => setMode('sign-up')} />
        ) : null}
        {mode !== 'reset' ? (
          <Button
            label="Forgotten your password?"
            variant="outline"
            onPress={() => setMode('reset')}
          />
        ) : null}
      </View>
    </Screen>
  );
}
