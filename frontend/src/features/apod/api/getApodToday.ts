import { api } from '../../../shared/api/client';
import type { components } from '../../../shared/api/schema';
import { AppError } from '../../../shared/errors';
import type { Language } from '../../../shared/i18n';
import { withSession } from '../../auth/api/authorized';
import { getTokens } from '../../auth/tokenStorage';

export type Apod = components['schemas']['ApodResponse'];

/**
 * Today's APOD. The client middleware already throws AppError on any failure.
 *
 * With a session on the device the request carries it: opening the image of the day is the
 * activity of the day, and the server only counts it toward the streak (and «Primera llum»)
 * when it knows who asks (TG-862). Without a session it is still a public page.
 *
 * The title and the explanation come in `lang`, translated by the server (TG-869).
 */
export async function getApodToday(lang: Language): Promise<Apod> {
  const params = { query: { lang } };
  const { data, response } = (await getTokens())
    ? await withSession((headers) => api.GET('/api/apod', { params, headers }))
    : await api.GET('/api/apod', { params });
  if (!data) {
    // 2xx without a body: treat as an unusable response, not as a crash.
    throw new AppError({
      kind: 'http',
      code: 'INVALID_RESPONSE',
      status: response.status,
      retryable: false,
    });
  }
  return data;
}
