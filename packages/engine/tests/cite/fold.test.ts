// The normal form the tie rule compares in (`@readarxiv/engine/cite` fold.ts): NFKD, marks dropped, lower case, every run of
// what is neither letter nor number one space; "stands in" as whole words; a name's surname, tested and shown.
import { describe, expect, it } from 'vitest'
import { displaySurnameOf, fold, standsIn, surnameOf } from '../../src/cite/index.ts'

describe('fold', () => {
  it('accents and case folded, punctuation one space', () => {
    expect(fold('  Équipe — Naïve   café, «Ελληνικά»! ')).toBe('equipe naive cafe ελληνικα')
    expect(fold('Navier–Stokes: ﬁrst  ℓ1-regularised')).toBe('navier stokes first l1 regularised')
    expect(fold('!!!')).toBe('')
  })
  it('stands in: whole words alone', () => {
    expect(standsIn(fold('Quiet Lattices'), fold('A. Alder, quiet lattices in rooms'))).toBe(true)
    expect(standsIn(fold('Lattices'), fold('Sublattices of rooms'))).toBe(false)
    expect(standsIn('', fold('anything'))).toBe(false)
  })
  it('"Zenon’s" and "Zenons" stay apart', () => {
    expect(fold('Zenon’s')).toBe('zenon s')
    expect(standsIn(fold('Zenons paradox'), fold('On Zenon’s paradox, 1990'))).toBe(false)
    expect(standsIn(fold('Zenon’s paradox'), fold('On Zenons paradox, 1990'))).toBe(false)
  })
})

describe('surnames', () => {
  it('"F. C. van den Berg" tests berg and shows Berg', () => {
    expect(surnameOf('F. C. van den Berg')).toBe('berg')
    expect(displaySurnameOf('F. C. van den Berg')).toBe('Berg')
  })
  it('"Martin Luther King Jr." tests king', () => {
    expect(surnameOf('Martin Luther King Jr.')).toBe('king')
    expect(displaySurnameOf('Martin Luther King Jr.')).toBe('King')
    expect(surnameOf('Henry Ford III')).toBe('ford')
    expect(displaySurnameOf('Henry Ford III')).toBe('Ford')
  })
  it('"Last, First" tests last', () => {
    expect(surnameOf('Lovelace, Ada')).toBe('lovelace')
    expect(displaySurnameOf('Lovelace, Ada')).toBe('Lovelace')
  })
  it('"Ortega-Gomez" tests gomez and shows Ortega-Gomez', () => {
    expect(surnameOf('J. Ortega-Gomez')).toBe('gomez')
    expect(displaySurnameOf('J. Ortega-Gomez')).toBe('Ortega-Gomez')
  })
  it('initials decide nothing; a name of none is no surname', () => {
    expect(surnameOf('Ann B. C.')).toBe('ann')
    expect(surnameOf('J.')).toBeNull()
    expect(displaySurnameOf('J.')).toBeNull()
    expect(surnameOf('')).toBeNull()
    expect(displaySurnameOf('  ')).toBeNull()
  })
})
