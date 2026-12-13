// The API shares the app's translations (mobile/src/i18n.ts) for push texts. In the app they start from the phone's
// language (expo-localization); here each push names the person's language, so the phone's is never asked.
export const getLocales = () => [{ languageCode: 'en' }];
