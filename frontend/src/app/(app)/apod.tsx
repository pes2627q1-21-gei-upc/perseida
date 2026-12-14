import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ApodStatus } from '../../features/apod/components/ApodStatus';
import { ApodView } from '../../features/apod/components/ApodView';
import { useApodToday } from '../../features/apod/hooks/useApodToday';
import { useDailyActivity } from '../../features/apod/hooks/useDailyActivity';
import { DEFAULT_LANGUAGE, type Language, SUPPORTED_LANGUAGES } from '../../shared/i18n';
import { SkyBackground, TopBar } from '../../shared/ui';

function appLanguage(code: string): Language {
  return SUPPORTED_LANGUAGES.find((language) => language === code) ?? DEFAULT_LANGUAGE;
}

/**
 * Today's APOD (TG-48). The page only orchestrates: data comes from the hook.
 * Retrying after an error shows the loading state again until the new answer arrives.
 * Opening it counts the day of the streak (TG-862). The texts come in the language of the app
 * (TG-869).
 */
export default function ApodScreen() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const [barBottom, setBarBottom] = useState(0);
  const { data, dataUpdatedAt, error, isFetching, refetch } = useApodToday(
    appLanguage(i18n.language),
  );
  useDailyActivity();

  let content;
  if (data) {
    content = <ApodView apod={data} updatedAt={dataUpdatedAt} topInset={barBottom} />;
  } else if (error && !isFetching) {
    const onRetry = error.retryable ? () => void refetch() : undefined;
    content = <ApodStatus state="error" code={error.code} onRetry={onRetry} />;
  } else {
    content = <ApodStatus state="loading" />;
  }

  function goBack() {
    // Opened from a link there is nowhere to go back to: go home instead.
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }

  return (
    <SkyBackground>
      {/* First in the tree so the reading and Tab order match the visual one (WCAG 1.3.2, 2.4.3). */}
      <TopBar
        title={t('apod.title')}
        testID="apod-top-bar"
        onBack={goBack}
        onLayout={setBarBottom}
      />
      {content}
    </SkyBackground>
  );
}
