// Semicolon separated with a byte-order mark: opens directly in a French Excel.
const cell = (value) => {
  if (value == null) return ''
  let text = String(value)
  // A spreadsheet must never execute what a customer typed.
  if (typeof value !== 'number' && /^[=+\-@\t\r]/u.test(text)) text = `'${text}`
  return /[";\r\n]/u.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export const toCsv = (columns, rows) => '\ufeff' + [
  columns.map(([label]) => cell(label)).join(';'),
  ...rows.map((row) => columns.map(([, read]) => cell(read(row))).join(';'))
].join('\r\n') + '\r\n'

export const parseCsv = (input) => {
  const text = String(input).replace(/^\ufeff/u, '')
  const firstLine = text.split(/\r?\n/u, 1)[0]
  const separator = firstLine.includes(';') ? ';' : ','
  const rows = []
  let row = []
  let value = ''
  let quoted = false
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { value += '"'; i += 1 }
      else if (char === '"') quoted = false
      else value += char
    } else if (char === '"' && value === '') quoted = true
    else if (char === separator) { row.push(value); value = '' }
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i += 1
      row.push(value); rows.push(row); row = []; value = ''
    } else value += char
  }
  if (quoted) throw Object.assign(new Error('Fichier CSV invalide : guillemet non fermé.'), { status: 400 })
  if (value !== '' || row.length) { row.push(value); rows.push(row) }
  return rows.filter((cells) => cells.some((entry) => entry.trim()))
}
