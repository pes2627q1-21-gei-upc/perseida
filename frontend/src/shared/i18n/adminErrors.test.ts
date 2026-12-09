import ca from '../../../locales/ca.json';
import en from '../../../locales/en.json';
import es from '../../../locales/es.json';
import openapi from '../../../openapi/openapi.json';

// TG-95 criteri 6: every error the admin API can answer has its message in the three languages.
// The contract names the codes between backticks in the description of each response, e.g.
// "Role not allowed (`INSUFFICIENT_ROLE`)". Only upper-case codes count: the descriptions also
// quote field names (`user_id`) and values (`reviewed`).
const CODE = /^[A-Z][A-Z0-9_]+$/;

interface Operation {
  responses?: Record<string, { description?: string }>;
}

function adminErrorCodes(): string[] {
  const paths = openapi.paths as unknown as Record<string, Record<string, Operation>>;
  const codes = new Set<string>();
  for (const [path, operations] of Object.entries(paths)) {
    if (!path.startsWith('/api/admin')) continue;
    for (const operation of Object.values(operations)) {
      for (const response of Object.values(operation.responses ?? {})) {
        for (const [, quoted] of (response.description ?? '').matchAll(/`([^`]+)`/g)) {
          if (CODE.test(quoted)) codes.add(quoted);
        }
      }
    }
  }
  return [...codes].sort();
}

const codes = adminErrorCodes();

describe('errors of the admin API (TG-95 criteri 6)', () => {
  it('reads the codes from the contract', () => {
    // Guard: if the contract stops quoting the codes, this test would check nothing.
    expect(codes).toEqual(expect.arrayContaining(['INSUFFICIENT_ROLE', 'USER_NOT_FOUND']));
  });

  it.each(Object.entries({ ca, es, en }))(
    'TG-95 Criteri 6: %s has a message for every error code of /api/admin',
    (_language, locale) => {
      const errors = locale.errors as Record<string, string | undefined>;

      const missing = codes.filter((code) => !errors[code]?.trim());

      expect(missing).toEqual([]);
    },
  );
});
