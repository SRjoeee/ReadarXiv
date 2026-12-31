/** PDF.js's builder of a text layer, as its spans stand for a copy: one an item, and a break at a line's end */
export class TextLayerBuilder {
  div = Object.assign(document.createElement('div'), { className: 'textLayer' })
  readonly told: {
    pdfPage: { streamTextContent(): ReadableStream }
    highlighter: { setTextMapping(d: Element[]): void }
  }
  constructor(told: TextLayerBuilder['told']) {
    this.told = told
  }
  async render() {
    const { value } = await this.told.pdfPage.streamTextContent().getReader().read()
    const spans = (value as { items: { str: string; hasEOL: boolean }[] }).items.map(({ str, hasEOL }) => {
      const span = Object.assign(document.createElement('span'), { textContent: str })
      this.div.append(span, ...(hasEOL ? ['\n'] : []))
      return span
    })
    this.told.highlighter.setTextMapping(spans)
  }
  cancel() {}
}
