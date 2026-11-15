import { router } from 'expo-router';
import { useState } from 'react';
import { AppText, Button, Card, Screen } from '@/components/ui';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { space } from '@/lib/theme';

export default function AccountScreen() {
  const { session } = useSession();
  const [busy, setBusy] = useState(false);

  return (
    <Screen>
      <Card style={{ gap: space.md }}>
        {session ? (
          <>
            <AppText variant="heading" accessibilityRole="header">
              Signed in
            </AppText>
            <AppText variant="small">{session.user.email}</AppText>
            <Button
              label="Sign out"
              variant="outline"
              busy={busy}
              onPress={async () => {
                setBusy(true);
                await supabase.auth.signOut().catch(() => {});
                setBusy(false);
              }}
            />
          </>
        ) : (
          <>
            <AppText variant="heading" accessibilityRole="header">
              You can order without an account
            </AppText>
            <AppText variant="small">
              Sign in to see your orders on any device and to get offers for signed-in customers.
            </AppText>
            <Button label="Sign in or create an account" onPress={() => router.push('/sign-in')} />
          </>
        )}
      </Card>

      {/* TODO(phase 9): links to the allergen, privacy and terms pages once they exist on the website.
          The App Store and Play Store both need the privacy policy address before release. */}
      <AppText variant="muted">Allergy questions: please contact the shop before ordering.</AppText>
    </Screen>
  );
}
