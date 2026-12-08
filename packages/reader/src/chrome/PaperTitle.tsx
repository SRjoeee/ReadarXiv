// The lead of the toolbar (the reader's design, §6.1): the title, one line, truncating first, whole in its tooltip; the
// arXiv id in ink-2 tabular figures, a link to the abstract page in a new tab, an arrow sliding in on hover or focus.
// The title is the page's heading (`h1`) at every width: it leaves the eye when the lead is too narrow for it (reader.css,
// a container query) and stays in the page for assistive technology, which a hidden title did not (P3-M12, P6); until it
// is known the heading is the product's name, said and not drawn, as the tab says it. The title is the paper's own, in its
// language (`lang="en"`, as a contents heading not yet translated is, UI.md S-R-02a), so that a screen reader reads it in
// that voice and not the interface's (WCAG 3.1.2; PDF-READER §6.1). The id's link is named by what is
// on it and what it does (WCAG 2.5.3), the tooltip being hidden from assistive technology. The id leaves when the room the
// lead really leaves it cannot hold it: the lead's width, which the grid gives and a long language's menus or a long service
// name narrow, less what stands before the title and after it, a host's slots counted (else the id is drawn under the switch,
// or over a host's short link after it: hosted CI's wider Linux faces, under a finger at 720 px).
// The first answer is given before the first paint, in the lead's observer's first callback, which the browser calls once the
// page is laid out and before it paints, written there on the box at once: measured in an effect, which runs after the paint, a
// lead too narrow for the id drew it for two frames before it went; measured in a layout effect, inside React's
// commit, the reads laid the document out for them before the browser would (a new reader's first layout, 22 ms of the main
// thread at 1x, 93 ms at 4x, measured 2026-11-04). Written, not rendered: a render there (flushSync) first ran every effect
// the mount had left waiting, and the observers those make (the document area's, each pane's indicator) began observing inside
// this delivery boxes no deeper in the document than the lead, which the delivery does not reach again once it has passed that
// depth: every browser then reported a ResizeObserver loop on the window as a reader opened too narrow for the id
// (PDF-READER §5).
// A host's part may give the link a surface of its own in place of the tooltip (parts.tsx `Slots.arxivLink`, a paper's
// card): the part is called as a hook in a component of its own (`HostLink`), drawn only where it is given, so that its hooks
// hold whatever it answers and the hooks here are the same whether it is given or not; it answering nothing, or no part, the
// link is drawn as before
import { ArrowUpRight } from 'lucide'
import { type ReactNode, useId, useLayoutEffect, useRef } from 'react'
import { R, S, Icon, useTip } from '@readarxiv/ui'
import { ARXIV_ORIGIN, linkable } from './links.ts'
import type { LinkSurface, Slots } from './parts.tsx'

type Draw = (surface: LinkSurface | null) => ReactNode
/** the host's part, asked for this paper's surface on every render of its own */
function HostLink({
  part,
  id,
  title,
  draw,
}: {
  part: NonNullable<Slots['arxivLink']>
  id: string
  title: string
  draw: Draw
}) {
  return draw(part({ id, title }))
}

export function PaperTitle({ id, title, part }: { id: string; title: string; part?: Slots['arxivLink'] }) {
  const whole = useTip(title)
  const link = useTip(title || R.abstract, title ? R.abstract : undefined)
  const linkId = useId()
  const box = useRef<HTMLDivElement>(null)
  const hosted = !!part
  // biome-ignore lint/correctness/useExhaustiveDependencies: measured again for another id, whose text is its width (one paper a visit), and for a link drawn anew (a host's part given where none was, or gone)
  useLayoutEffect(() => {
    const own = box.current,
      lead = own?.parentElement,
      arxiv = own?.querySelector<HTMLElement>('[data-arxiv]')
    if (!own || !lead || !arxiv) return
    const px = (
      el: Element,
      p: 'marginLeft' | 'marginRight' | 'paddingInlineStart' | 'paddingInlineEnd' | 'columnGap',
    ) => Number.parseFloat(getComputedStyle(el)[p]) || 0
    // the id's width as it takes room (its margin box: under a mouse its padding reaches into the spacing beside it, for its
    // hover's fill), read whether it is shown or not (left, it keeps its box, out of the flow: reader.css), as it was last laid
    // out where a host's sheet leaves it out
    let idWidth = 0
    // the room the lead really leaves this box, measured as laid out: the lead's width less what stands before the box (its
    // contents' button, a host's slot first, the gaps) and after it (a host's slot after the title, the gap before it), against
    // what the box needs to hold the id beside a title shrunk to nothing (its padding, the gap after the title where the title
    // is in the line, the id). Read in the observers' callback, where the layout is the browser's own, made for the frame
    // about to be painted, again wherever the lead, the id or a slot beside it changes its size (a window resized, a face
    // that arrives late and changes the id's width or a slot's, a host's sheet that shows or hides a slot); once the id is
    // laid out (a host's sheet may leave the whole title out at first, as the web's does where its own mark says the lead is
    // short: the id has no width then, and is read when it has)
    const decide = () => {
      const a = arxiv.getBoundingClientRect()
      if (a.width > 0) idWidth = a.width + px(arxiv, 'marginLeft') + px(arxiv, 'marginRight')
      if (!(idWidth > 0)) return
      const l = lead.getBoundingClientRect(),
        b = own.getBoundingClientRect(),
        title = own.querySelector('[data-title]')
      let end = b.right
      for (let n = own.nextElementSibling; n; n = n.nextElementSibling) {
        const position = getComputedStyle(n).position
        if (!n.getClientRects().length || position === 'absolute' || position === 'fixed') continue
        end = Math.max(end, n.getBoundingClientRect().right + px(n, 'marginRight'))
      }
      const inLine = !!title && getComputedStyle(title).position !== 'absolute'
      const need =
        b.left -
        l.left +
        px(own, 'paddingInlineStart') +
        (inLine ? px(own, 'columnGap') : 0) +
        idWidth +
        px(own, 'paddingInlineEnd') +
        (end - b.right)
      // (on the box at once, in the callback: the frame it runs in lays it out and paints it; a state set here would be rendered
      // in a task after that paint. React renders no `data-cramped`, so a render of this box leaves the mark as written here, and
      // it reads "true", as React wrote it before, the value a host's sheet has met. The lead has no padding, so its box is its
      // content's. It changes no box this observer reads: the id left keeps its box, unseen and out of the flow, and the lead
      // is as tall as the bar, whatever it holds, reader.css)
      if (l.width < need) own.dataset.cramped = 'true'
      else delete own.dataset.cramped
    }
    const observer = new ResizeObserver(decide)
    observer.observe(lead)
    observer.observe(arxiv)
    for (const n of lead.children) if (n !== own) observer.observe(n)
    return () => observer.disconnect()
  }, [id, hosted])
  // the link, the words of what it does, and after them the host's surface for this paper, else the kit's tooltip; the host's
  // attributes first, so that the link's own are written over them (parts.tsx LinkSurface)
  const draw: Draw = (surface) => (
    <>
      {/* labelled by itself, what is seen, and by what it does, which stands outside it so that the link's own text stays what is seen */}
      <a
        {...surface?.props}
        id={`${linkId}-id`}
        data-arxiv
        href={linkable(`${ARXIV_ORIGIN}/abs/${id}`) ?? undefined}
        target="_blank"
        rel="noopener noreferrer"
        className="arxiv-id"
        aria-labelledby={`${linkId}-id ${linkId}-does`}
        {...(surface ? null : link.props)}
      >
        arXiv:{id}
        <Icon node={ArrowUpRight} size={12} />
      </a>
      <span id={`${linkId}-does`} hidden>
        {R.abstract}
      </span>
      {surface ? surface.node : link.tip}
    </>
  )
  return (
    <div ref={box} className="paper-title flex min-w-0 items-baseline gap-2 ps-1.5">
      {title ? (
        <>
          <h1 data-title lang="en" className="m-0 min-w-0 truncate text-[13px] font-semibold" {...whole.props}>
            {title}
          </h1>
          {whole.tip}
        </>
      ) : (
        <h1 className="sr-only">{S.brand}</h1>
      )}
      {id && (part ? <HostLink part={part} id={id} title={title} draw={draw} /> : draw(null))}
    </div>
  )
}
