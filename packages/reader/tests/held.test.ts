// The served faces' holders (reader.ts `keeper`): the glance while it stands and the layer's code while it is loaded. The
// faces a reader reads text in stay in the document until the last of the two lets go, whatever the order they come and go in.
import { describe, expect, it } from 'vitest'
import { keeper } from '../src/reader.ts'

/** the faces of a visit: each set made numbered, and the sets let go, in order */
function faces() {
  const ended: number[] = []
  let made = 0
  const h = keeper<number>((n) => ended.push(n))
  return { ended, hold: () => h.hold(() => ++made) }
}

describe('the served faces, held by the glance and by the layer’s code', () => {
  it('stay under a glance still read when the layer’s code is let go (the layer refused), and are the same for the code loaded again', () => {
    const f = faces()
    const glance = f.hold()
    const code = f.hold()
    expect([glance.it, code.it]).toEqual([1, 1])
    code.letGo()
    expect(f.ended).toEqual([])
    // (the next generation's code: the faces as they were, their classes with them)
    const again = f.hold()
    expect(again.it).toBe(1)
    again.letGo()
    expect(f.ended).toEqual([])
    glance.letGo()
    expect(f.ended).toEqual([1])
  })

  it('stay under the layer’s pages when the glance is taken off (another language asked, the translation hidden)', () => {
    const f = faces()
    const glance = f.hold()
    const code = f.hold()
    glance.letGo()
    expect(f.ended).toEqual([])
    code.letGo()
    expect(f.ended).toEqual([1])
  })

  it('go with a glance taken off before any code came, and are made anew for what comes after', () => {
    const f = faces()
    const glance = f.hold()
    glance.letGo()
    expect(f.ended).toEqual([1])
    const code = f.hold()
    expect(code.it).toBe(2)
    expect(f.ended).toEqual([1])
  })

  it('are not let go by one holder’s second word while the other still holds them: a holder lets go once, however often it says so', () => {
    const f = faces()
    const glance = f.hold()
    const code = f.hold()
    glance.letGo()
    glance.letGo()
    // (the glance taken off twice over, the reader's close after its own taking off: the layer's pages still read in them)
    expect(f.ended).toEqual([])
    expect(f.hold().it).toBe(1)
    code.letGo()
    code.letGo()
    expect(f.ended).toEqual([])
  })

  it('go once at the reader’s close, whoever lets go first and however often', () => {
    const f = faces()
    const glance = f.hold()
    const code = f.hold()
    glance.letGo()
    glance.letGo()
    code.letGo()
    code.letGo()
    expect(f.ended).toEqual([1])
  })
})
