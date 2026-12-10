import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { errorMessage } from '../../shared/errors';
import { discard, type OutboxEntry, retry } from '../../shared/offline/outbox';
import { readingMaxWidth, useTheme } from '../../shared/theme';
import { ConfirmDialog, GlassPanel, QuietButton, SkyBackground, TopBar } from '../../shared/ui';
import { useCurrentUser } from '../auth/hooks/useCurrentUser';
import { useOutboxEntries } from './useOutboxEntries';

const STALE_WRITE = 'STALE_WRITE';

/** What the person wrote, to tell two operations of the same kind apart. */
function detailOf({ payload }: OutboxEntry): string | undefined {
  return [payload.title, payload.text, payload.display_name].find(
    (value) => typeof value === 'string',
  ) as string | undefined;
}

/**
 * What waits to be sent and what could not be (TG-66), the oldest first. A failed operation can
 * be retried, except a conflict. Discarding asks first, because it cannot be undone.
 */
export function PendingScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { colors, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const userId = useCurrentUser().data?.id;
  const entries = useOutboxEntries(userId);
  const [barBottom, setBarBottom] = useState(0);
  const [discarding, setDiscarding] = useState<number | null>(null);

  // The dialog says it will not be sent: it closes once it is being sent, or already gone.
  const canDiscard = entries.some((entry) => entry.id === discarding && entry.status !== 'sending');
  if (discarding !== null && !canDiscard) setDiscarding(null);

  function goBack() {
    // Opened from a link there is nowhere to go back to: go home instead.
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }

  function confirmDiscard() {
    if (userId && discarding !== null) void discard(userId, discarding).catch(() => undefined);
    setDiscarding(null);
  }

  const primary = [typography.body, { color: colors.text.primary }];

  return (
    <SkyBackground>
      <TopBar
        title={t('offline.pending.title')}
        testID="pending-top-bar"
        onBack={goBack}
        onLayout={setBarBottom}
      />
      <ScrollView
        contentContainerStyle={[
          styles.column,
          {
            maxWidth: readingMaxWidth,
            gap: spacing.md,
            paddingTop: barBottom + spacing.md,
            paddingBottom: insets.bottom + spacing.xl,
            paddingLeft: insets.left + spacing.md,
            paddingRight: insets.right + spacing.md,
          },
        ]}
      >
        {entries.length === 0 && (
          <GlassPanel>
            <Text style={primary}>{t('offline.pending.empty')}</Text>
          </GlassPanel>
        )}
        {entries.map((entry) => {
          // A follow says its direction (follow or stop following), which the payload tells.
          const direction =
            entry.kind === 'follow.set'
              ? `_${entry.payload.following === false ? 'unfollow' : 'follow'}`
              : '';
          const kind = t(`offline.pending.kind.${entry.kind.replace('.', '_')}${direction}`, {
            defaultValue: t('offline.pending.kind.unknown'),
          });
          const detail = detailOf(entry);
          const name = detail ? `${kind}, ${detail}` : kind;
          const failed = entry.status === 'failed';
          return (
            <GlassPanel key={entry.id}>
              <View style={{ gap: spacing.sm }}>
                <Text style={[typography.bodyStrong, { color: colors.text.primary }]}>{kind}</Text>
                {detail ? <Text style={primary}>{detail}</Text> : null}
                <Text style={[typography.caption, { color: colors.text.secondary }]}>
                  {t(`offline.pending.status.${entry.status}`)}
                </Text>
                {failed && entry.errorCode ? (
                  <Text style={primary}>{errorMessage(t, entry.errorCode, true)}</Text>
                ) : null}
                {entry.status !== 'sending' && (
                  <View style={[styles.actions, { gap: spacing.sm }]}>
                    {failed && entry.errorCode !== STALE_WRITE && (
                      <QuietButton
                        label={t('offline.pending.retry')}
                        accessibilityLabel={`${t('offline.pending.retry')}: ${name}`}
                        onPress={() => {
                          if (userId) void retry(userId, entry.id).catch(() => undefined);
                        }}
                      />
                    )}
                    <QuietButton
                      label={t('offline.pending.discard')}
                      accessibilityLabel={`${t('offline.pending.discard')}: ${name}`}
                      onPress={() => setDiscarding(entry.id)}
                    />
                  </View>
                )}
              </View>
            </GlassPanel>
          );
        })}
      </ScrollView>
      <ConfirmDialog
        visible={discarding !== null}
        title={t('offline.pending.discardTitle')}
        message={t('offline.pending.discardMessage')}
        confirmLabel={t('offline.pending.discard')}
        cancelLabel={t('offline.pending.keep')}
        onConfirm={confirmDiscard}
        onCancel={() => setDiscarding(null)}
      />
    </SkyBackground>
  );
}

const styles = StyleSheet.create({
  column: { width: '100%', alignSelf: 'center' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end' },
});
