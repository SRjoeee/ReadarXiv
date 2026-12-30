import type { loadProject, SourceUnit } from '../../../packages/engine/src/source/latex-front.ts'

type Project = ReturnType<typeof loadProject>

/** the project with every text piece of its i-th unit read as `<T<i>>`: the files patch then writes show whose words stand where */
export function namedUnits(p: Project): Project {
  const copies = new Map<SourceUnit, Project['units'][number]>(p.units.map(u => [u, { ...u }]))
  p.units.forEach((u, i) => {
    copies.get(u)!.pieces = u.pieces.map(x => (x.t === 'text' ? { t: 'text', s: `<T${i}>` } : x.t === 'nested' ? { ...x, unit: copies.get(x.unit) ?? x.unit } : x))
  })
  return { ...p, units: [...copies.values()] }
}
