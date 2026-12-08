// Map ISO 3166-1 alpha-2 country codes to localized full-name options sorted
// alphabetically for the given locale.
export const countryOptions = (countries, lang = "en") => {
  const regionNames = new Intl.DisplayNames([lang], { type: "region" });
  const countryName = (code) => {
    try {
      return regionNames.of(code.toUpperCase()) ?? code;
    } catch {
      return code;
    }
  };
  return countries
    .map((code) => ({ value: code, label: countryName(code), detail: code }))
    .sort((a, b) => a.label.localeCompare(b.label, lang));
};
