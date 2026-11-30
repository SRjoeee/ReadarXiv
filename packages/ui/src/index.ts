// `@readarxiv/ui`: the controls, the tokens and the strings the extension, the reader and the website share. The kit's
// sheet and the generated token sheet are the package's `./controls.css` and `./tokens.css`

// the control kit, and its one reading of the primary pointer
export * from './coarse.ts'
export * from './controls/backdrop.ts'
export * from './controls/Button.tsx'
export * from './controls/display-glyphs.ts'
export * from './controls/Field.tsx'
export * from './controls/Icon.tsx'
export * from './controls/icons.tsx'
export * from './controls/Kbd.tsx'
export * from './controls/MenuList.tsx'
export * from './controls/menu-nav.ts'
export * from './controls/modality.ts'
export * from './controls/Popover.tsx'
export * from './controls/radio.ts'
export * from './controls/Reveal.tsx'
export * from './controls/Segmented.tsx'
export * from './controls/Switch.tsx'
export * from './controls/tip.tsx'
export * from './controls/transitions.ts'
// the catalogue: the packs, the interface's languages, the lookup and its live bindings
export * from './locales/index.ts'
export * from './locales/preview.ts'
export * from './locales/spacing.ts'
export * from './strings.ts'
// the design tokens
export * from './tokens.ts'
// the highlight's built-in bands (also `@readarxiv/ui/bands`, with no pack and no control)
export * from './bands.ts'
