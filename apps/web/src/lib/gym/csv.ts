/** The separator of the header: outside quotes, a Spanish spreadsheet uses semicolons. */
function separator(text: string): string {
  const header = text.replace(/"[^"]*"/g, "").split("\n", 1)[0];
  return header.split(";").length > header.split(",").length ? ";" : ",";
}

/** RFC 4180, with or without a BOM. Rows with nothing in them are left out. */
export function parseCsv(file: string): string[][] {
  const text = file.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const comma = separator(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;

  function endRow() {
    row.push(cell);
    if (row.some((value) => value.trim())) rows.push(row);
    row = [];
    cell = "";
  }

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else quoted = false;
    } else if (char === '"' && !cell) quoted = true;
    else if (char === comma) {
      row.push(cell);
      cell = "";
    } else if (char === "\n") endRow();
    else cell += char;
  }
  endRow();
  return rows;
}
