// The words Tasklines shows, in Obsidian's language, falling back to English.
// Pure: main.ts passes in Obsidian's language with `setLanguage`; nothing here imports Obsidian.
//
// Strings are looked up when they are shown, never when a module loads, because the language
// is only known once the plugin starts. Placeholders are written `{name}`; counted phrases
// have `.one` and `.other` forms (see `tn`).

import { en } from './locales/en.ts';
import { zh } from './locales/zh.ts';

export type MessageKey = keyof typeof en;
export type Vars = Record<string, string | number>;
/** A translation: any subset of the English keys. Missing ones show in English. */
export type Table = Partial<Record<MessageKey, string>>;

/** Keys that have `.one` and `.other` forms, named without the ending. */
export type CountedKey = { [K in MessageKey]: K extends `${infer B}.one` ? (`${B}.other` extends MessageKey ? B : never) : never }[MessageKey];

/** Translations by Obsidian's language code. Add a language here and in `src/locales/`. */
export const TABLES: Record<string, Table> = { zh };

let table: Table = {};
let language = 'en';

/** Use Obsidian's language ("en", "zh", "zh-TW", "pt-BR"…). An exact match wins, then the
 * language without its region; anything else shows English. */
export function setLanguage(code: string): void {
	const exact = TABLES[code] ? code : '';
	const base = code.split('-')[0] ?? '';
	const chosen = exact || (TABLES[base] ? base : '');
	table = chosen ? (TABLES[chosen] ?? {}) : {};
	language = chosen || 'en';
}

/** The Language setting: follow Obsidian ('auto'), or always English ('en'). */
export type LanguageSetting = 'auto' | 'en';

/** The language code to pass to `setLanguage`, given the setting and Obsidian's language. */
export const languageFor = (setting: LanguageSetting | undefined, obsidian: string): string => (setting === 'en' ? 'en' : obsidian);

/** The language the words are in: a key of `TABLES`, or "en". */
export const currentLanguage = (): string => language;

/** The locale for dates and numbers: Obsidian's language, as Intl understands it. */
export const dateLocale = (): string => (language === 'zh' ? 'zh-CN' : language);

const fill = (text: string, vars?: Vars): string => (vars ? text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in vars ? String(vars[name]) : whole)) : text);

/** The words for `key`, with `{placeholders}` filled from `vars`. */
export function t(key: MessageKey, vars?: Vars): string {
	return fill(table[key] ?? en[key], vars);
}

/** A table of labels that reads each one in the current language when it is used, so tables
 * built when a module loads still follow the language set later. */
export function labels<K extends string>(keys: Record<K, MessageKey>): Readonly<Record<K, string>> {
	const out = {} as Record<K, string>;
	for (const k of Object.keys(keys) as K[]) Object.defineProperty(out, k, { get: () => t(keys[k]), enumerable: true });
	return out;
}

/** A counted phrase: `tn('task', 3)` is "3 tasks". `{n}` is the count. */
export function tn(key: CountedKey, n: number, vars?: Vars): string {
	const form = n === 1 ? 'one' : 'other';
	const own = table[`${key}.${form}` as MessageKey] ?? table[`${key}.other` as MessageKey];
	return fill(own ?? en[`${key}.${form}` as MessageKey], { n, ...vars });
}
