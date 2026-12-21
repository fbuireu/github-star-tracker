# src/i18n

- A new locale touches, beyond its `<code>.json` bundle with every key of `en.json` and the same placeholder names:
  its import, its `LOCALE_MAP` entry and its `TRANSLATIONS` key in `index.ts`; the two locale lists the tests spell out,
  the `LOCALES` order in `index.test.ts` and the _Invalid locale_ warning in `loader.test.ts`; and the `locale`
  description in `action.yml` with every document that lists the locales, which _Adding a New Locale_ in
  [`docs/wiki/Internationalization-(i18n).md`](<../../docs/wiki/Internationalization-(i18n).md>) names.
- `@i18n` is a file alias for `index.ts`, so `@i18n/types` does not resolve: re-export from `index.ts` a type another
  layer needs.
- Only the `en` form of a compact count is pinned (`formatting.test.ts`). The others come from the ICU data Node ships,
  so a runtime bump can change them with no test failing; in `es` and `ca` the space before the suffix is a
  non-breaking one (U+00A0), and `@presentation/badge` sizes the Badge from the rendered length.
