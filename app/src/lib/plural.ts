// Tvary množného čísla (T2-14). Samostatný modul, aby ho mohli použiť klientske komponenty
// (plánovač itinerára T4-18) bez toho, aby do prehliadača išiel celý slovník z i18n.ts.
export type PluralForms = { one: string; few?: string; other: string };

const RULES = new Map<string, Intl.PluralRules>();

/** „1 miesto“, „3 miesta“, „5 miest“ / "1 place", "3 places". */
export function plural(locale: string, n: number, forms: PluralForms): string {
  let rules = RULES.get(locale);
  if (!rules) RULES.set(locale, (rules = new Intl.PluralRules(locale)));
  const category = rules.select(n);
  const word = category === 'one' ? forms.one : category === 'few' ? (forms.few ?? forms.other) : forms.other;
  return `${n} ${word}`;
}

/** Dosadí hodnoty do textu so zástupnými znakmi: fill('{name} je {pos}.', { name: 'Devín', pos: 2 }). */
export function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (m, key: string) => (key in values ? String(values[key]) : m));
}
