// Export des passages — PDF of an export job (research 006 D-1; packages/contract/README.md).
// A4 landscape: title, production date, filters, then the table with the CSV's columns, page
// numbers in the footer. Data comes from data.json beside this file (written by pdf.ts):
//   { producedAt, filters, columns: [8 strings], rows: [[8 strings], …] }
// Template version 1 — change the version when the layout changes, so files can be told apart.

#let data = json("data.json")
#let count = data.rows.len()

// One table per page: a single table of 75 000 rows needs more memory than a server has (typst ran
// out of memory, measured 2026-12-09), and small tables also keep the header at the top of each
// page. Rows have a fixed height (see the table.cell rule below), so these counts always fit.
#let first-page-rows = 28
#let page-rows = 32
#let total-pages = if count <= first-page-rows { 1 } else {
  1 + calc.ceil((count - first-page-rows) / page-rows)
}

#let columns = (1.6fr, 0.5fr, 0.8fr, 1.2fr, 1.2fr, 1.1fr, 1.1fr, 0.7fr)
#let rows-table(block) = table(
  columns: columns,
  stroke: (x, y) => (bottom: 0.4pt + luma(200)),
  inset: (x: 4pt, y: 3pt),
  fill: (x, y) => if y == 0 { luma(235) },
  table.header(..data.columns.map(c => text(weight: "bold", c))),
  ..block.flatten(),
)

#set document(title: "Export des passages")
// Same line box for Latin and Arabic text: every row has the same height, so page-rows always fit.
#show table.cell: set text(top-edge: 0.8em, bottom-edge: -0.25em)
#set text(font: ("Noto Sans", "Noto Naskh Arabic"), size: 8pt, lang: "fr")
#set page(
  paper: "a4",
  flipped: true,
  margin: (x: 1.2cm, top: 1.4cm, bottom: 1.6cm),
  footer: context {
    set text(size: 7pt, fill: luma(90))
    [Export des passages — produit le #data.producedAt]
    h(1fr)
    // Computed here, not with counter(page).final(): that makes typst lay out thousands of pages
    // again, and a 75 000-row export no longer finishes (measured 2026-12-09).
    [Page #counter(page).display() / #total-pages]
  },
)

#text(size: 15pt, weight: "bold")[Export des passages]
#v(2pt)
#let lines-word = if count == 1 { "ligne" } else { "lignes" }
Produit le #data.producedAt — #count #lines-word \
Filtres : #data.filters
#v(6pt)

#if count == 0 {
  emph[Aucun passage ne correspond aux filtres.]
} else {
  rows-table(data.rows.slice(0, calc.min(count, first-page-rows)))
  if count > first-page-rows {
    for block in data.rows.slice(first-page-rows).chunks(page-rows) {
      pagebreak()
      rows-table(block)
    }
  }
}
