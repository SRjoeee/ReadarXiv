// The rule set's tr: its own fields over its script's; its labels babel's captions for it, held with every target's in
// @readarxiv/text (NAME_WORDS: the translate chain reads them too) (what each field mirrors: types.ts). The source, edited here.

import { NAME_WORDS } from '@readarxiv/text'
import type { LanguageRules } from './types.ts'

export const TR: LanguageRules = {
  labels: NAME_WORDS.tr,
  latinPatterns: 'tr',
}
