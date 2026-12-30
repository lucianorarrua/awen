/** The canonical BCP 47 tag of a language, or undefined when the text is not one, or says that it is unknown. */
export function languageTag(text: string): string | undefined {
  try {
    const [tag = ""] = Intl.getCanonicalLocales(text.trim().replaceAll("_", "-"));
    // Longer names are valid tags but no language has one: they are words such as "english".
    return /^[a-z]{2,3}(-|$)/.test(tag) && !/^(und|mul|mis|zxx)(-|$)/.test(tag) ? tag : undefined;
  } catch {
    return undefined;
  }
}
