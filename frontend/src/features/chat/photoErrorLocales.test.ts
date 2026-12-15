import ca from '../../../locales/ca.json';
import en from '../../../locales/en.json';
import es from '../../../locales/es.json';

describe('the error of a photo that was not uploaded by its sender (TG-949)', () => {
  it.each([
    ['ca', ca],
    ['es', es],
    ['en', en],
  ])('has its text in %s', (_language, file) => {
    const errors = (file as unknown as { errors: Record<string, string> }).errors;

    expect(errors.CHAT_IMAGE_NOT_UPLOADED).toEqual(expect.any(String));
    expect(errors.CHAT_IMAGE_NOT_UPLOADED.length).toBeGreaterThan(10);
  });
});
