import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { AppError } from '../../../shared/errors';
import { StatefulGlassList } from '../../../shared/ui';
import type { MeetingPoint } from '../api/meetingPoints';
import { MeetingPointRow } from './MeetingPointRow';

interface Props {
  status: 'loading' | 'error' | 'success';
  points: MeetingPoint[];
  error: AppError | null;
  /** Asks again; offered only for transient errors (the hook never retries by itself). */
  onRetry: () => void;
  /** Makes each point a button that picks it. */
  onChoose?: (point: MeetingPoint) => void;
  /** Room at the top for the floating bar of the screen. */
  topInset?: number;
  /** What goes above the points and scrolls with them, in every state of the list. */
  header?: ReactElement;
}

/**
 * The recommended meeting points (TG-352), in the order of the API, each on glass; or the
 * loading, empty or error state of the list.
 */
export function MeetingPointList({
  status,
  points,
  error,
  onRetry,
  onChoose,
  topInset,
  header,
}: Props) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();

  return (
    <StatefulGlassList
      status={status}
      items={points}
      error={error}
      onRetry={onRetry}
      renderItem={(point) => (
        <MeetingPointRow point={point} onChoose={onChoose ? () => onChoose(point) : undefined} />
      )}
      // Stryker disable next-line ArrowFunction: React keys, not seen by the person nor the tests.
      keyExtractor={(point) => String(point.id)}
      texts={{
        loadingLabel: t('meetingPoints.loading'),
        retry: t('meetingPoints.retry'),
        retryHint: t('meetingPoints.retryHint'),
        empty: t('meetingPoints.empty'),
        listLabel: t('meetingPoints.list.label'),
      }}
      topInset={topInset}
      bottomInset={insets.bottom}
      header={header}
    />
  );
}
