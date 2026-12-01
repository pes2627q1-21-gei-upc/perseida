import type { components } from '../../../shared/api/schema';

export type PublicUser = components['schemas']['PublicUserResponse'];

export async function getPublicUser(_userId: string): Promise<PublicUser> {
  throw new Error('not implemented');
}
