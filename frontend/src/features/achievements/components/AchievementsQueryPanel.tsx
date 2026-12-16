import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { StatusPanel } from '../../../shared/ui';
import type { Achievement } from '../api/getMyAchievements';
import type { useMyAchievements } from '../hooks/useMyAchievements';

interface Props {
  query: ReturnType<typeof useMyAchievements>;
  children: (achievements: Achievement[]) => ReactNode;
}

/** Loading and error states of the achievements, shared by the views that list them (TG-861). */
export function AchievementsQueryPanel({ query, children }: Props) {
  const { t } = useTranslation();
  const { data, isLoading, isError, error, refetch } = query;
  const texts = {
    loadingLabel: t('achievements.loading'),
    retry: t('achievements.retry'),
    retryHint: t('achievements.retryHint'),
  };

  if (isLoading) return <StatusPanel state="loading" texts={texts} />;
  if (isError || !data) {
    const code = error?.code ?? 'INTERNAL_ERROR';
    return (
      <StatusPanel
        state="error"
        code={code}
        texts={texts}
        onRetry={error?.retryable === false ? undefined : () => void refetch()}
      />
    );
  }
  return <>{children(data)}</>;
}
