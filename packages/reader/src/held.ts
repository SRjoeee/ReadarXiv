// One thing and those who hold it (the served faces, reader.ts): made at the first hold, kept while anyone holds it, let go
// when the last holder does and not before, made anew at a hold after that. The one place it is let go.

/** `end`: what lets the thing go, called once for each one made, when its last holder lets go */
export function keeper<T>(end: (it: T) => void) {
  let now: { it: T; holders: number } | null = null
  return {
    /** the thing held (made by `make` where no one holds it), and this holder's letting go of it (once) */
    hold(make: () => T): { it: T; letGo(): void } {
      now ??= { it: make(), holders: 0 }
      const mine = now
      mine.holders++
      let holding = true
      return {
        it: mine.it,
        letGo() {
          if (!holding) return
          holding = false
          if (--mine.holders) return
          now = null
          end(mine.it)
        },
      }
    },
  }
}
