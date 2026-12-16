import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';

import type { AppError } from '../../../shared/errors';
import { StatefulGlassList } from '../../../shared/ui';
import { useTabBarInset } from '../../navigation/useTabBarInset';
import type { RecommendedZone } from '../api/recommendedZones';
import { ZoneRow } from './ZoneRow';

interface Props {
  status: 'loading' | 'error' | 'success';
  zones: RecommendedZone[];
  error: AppError | null;
  /** Asks again; offered only for transient errors (the hook never retries by itself). */
  onRetry: () => void;
  /** Room at the top for the floating bar of the screen. */
  topInset?: number;
  /** What goes above the zones and scrolls with them, in every state of the list. */
  header?: ReactElement;
  /** False leaves the score of every zone out (TG-969). */
  showScores?: boolean;
}

/**
 * The recommended zones (TG-72), in the order of the API, each on glass; or the loading, empty
 * or error state of the list. It leaves room for the floating tab bar under the zones.
 */
export function ZoneList({
  status,
  zones,
  error,
  onRetry,
  topInset,
  header,
  showScores = true,
}: Props) {
  const { t } = useTranslation();
  const tabBarInset = useTabBarInset();

  return (
    <StatefulGlassList
      status={status}
      items={zones}
      error={error}
      onRetry={onRetry}
      renderItem={(zone) => <ZoneRow zone={zone} showScore={showScores} />}
      // Stryker disable next-line ArrowFunction: React keys, not seen by the person nor the tests.
      keyExtractor={(zone) => zone.id}
      texts={{
        loadingLabel: t('zones.loading'),
        retry: t('zones.retry'),
        retryHint: t('zones.retryHint'),
        empty: t('zones.empty'),
        listLabel: t('zones.list.label'),
      }}
      topInset={topInset}
      bottomInset={tabBarInset}
      header={header}
    />
  );
}
