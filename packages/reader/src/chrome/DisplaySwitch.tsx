// The display switch (the reader's design, §6.2): three equal 40 px segments in a well, whatever the interface's
// language, the chosen one on a lifted thumb that slides; icons, the words in tooltips and to screen readers. A single
// choice, so a radio group: arrows move the choice (a display that cannot be had skipped). No single key chooses one
// anywhere on the page: 1, 2 and 3 did, which a stray keystroke or a spoken word could set off (WCAG 2.1.4;
// §6.2). A display that cannot be had is greyed, `aria-disabled` and still focusable, the arrows passing
// it: the translated ones with no translation, and those the host says this window cannot show (`off`: the website's
// side by side on a phone, §6.2). Under a finger an `off` one is not drawn (reader.css, `data-off`): its reason is a
// hover's tooltip, which a finger never sees; the thumb then stands among the displays shown (`--at-shown`, `--n-shown`)
import { useRef } from 'react'
import { DisplayIcon, R, radioKeys, useTip } from '@readarxiv/ui'
import type { Display } from './model.ts'

const ORDER: readonly Display[] = ['original', 'bilingual', 'translation']

export function DisplaySwitch({
  value,
  translatable,
  off,
  onChange,
}: {
  value: Display
  translatable: boolean
  /** displays this window cannot show, greyed as the untranslatable are (a phone's side by side); none by default */
  off?: readonly Display[]
  onChange: (display: Display) => void
}) {
  const can = (d: Display) => !off?.includes(d) && (d === 'original' || translatable)
  const buttons = useRef<(HTMLButtonElement | null)[]>([])
  const choose = (d: Display) => {
    if (!can(d) || d === value) return
    onChange(d)
  }
  const onKey = radioKeys(
    ORDER,
    value,
    can,
    (d) => choose(d),
    (i) => buttons.current[i]?.focus(),
  )
  const names: Record<Display, string> = {
    original: R.display.original,
    bilingual: R.display.bilingual,
    translation: R.display.translation,
  }
  const shown = ORDER.filter((d) => !off?.includes(d))
  return (
    <div
      role="radiogroup"
      aria-label={R.display.name}
      className="seg display"
      style={
        {
          '--at': ORDER.indexOf(value),
          '--at-shown': Math.max(0, shown.indexOf(value)),
          '--n-shown': shown.length,
        } as React.CSSProperties
      }
      onKeyDown={onKey}
    >
      <span className="thumb" aria-hidden="true" />
      {ORDER.map((d, i) => (
        <Segment
          key={d}
          display={d}
          name={names[d]}
          checked={d === value}
          disabled={!can(d)}
          off={off?.includes(d) ?? false}
          onPick={() => choose(d)}
          buttonRef={(el) => {
            buttons.current[i] = el
          }}
        />
      ))}
    </div>
  )
}

function Segment({
  display,
  name,
  checked,
  disabled,
  off,
  onPick,
  buttonRef,
}: {
  display: Display
  name: string
  checked: boolean
  disabled: boolean
  /** the host's window cannot show it: not drawn under a finger */
  off: boolean
  onPick: () => void
  buttonRef: (el: HTMLButtonElement | null) => void
}) {
  const { props, tip } = useTip(name)
  return (
    <>
      {/* biome-ignore lint/a11y/useSemanticElements: an ARIA radio drawn as a segment with an icon (the design, §6.2); its keys are the group's, above */}
      <button
        ref={buttonRef}
        type="button"
        role="radio"
        aria-checked={checked}
        aria-disabled={disabled || undefined}
        data-off={off || undefined}
        aria-label={name}
        tabIndex={checked ? 0 : -1}
        onClick={onPick}
        {...props}
      >
        <DisplayIcon display={display} />
      </button>
      {tip}
    </>
  )
}
