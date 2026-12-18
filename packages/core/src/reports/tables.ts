import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";

export type Cell = string | number | null | undefined;

export interface Table {
  title: string;
  header: string[];
  rows: Cell[][];
}

/**
 * Un tableur exécute toute cellule commençant par « = », « + », « - » ou « @ ».
 * Un titre de mission piégé deviendrait une formule sur le poste du comptable :
 * on neutralise le texte, sans toucher aux nombres négatifs.
 */
export function safeCell(value: Cell): string {
  const text = value === null || value === undefined ? "" : String(value);
  return /^[=+\-@\t\r]/.test(text) && !/^-?\d+([.,]\d+)?$/.test(text) ? `'${text}` : text;
}

export function toCsv(header: string[], rows: Cell[][]): string {
  const line = (cells: Cell[]) =>
    cells
      .map((cell) => {
        const text = safeCell(cell);
        return /[",;\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
      })
      .join(",");
  // La marque d'ordre des octets fait reconnaître l'UTF-8 par Excel.
  return `\uFEFF${[header, ...rows].map(line).join("\r\n")}\r\n`;
}

export async function toXlsx(tables: Table[]): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  book.creator = "Taskora";
  for (const table of tables) {
    const sheet = book.addWorksheet(table.title.replace(/[\\/?*[\]:]/g, " ").slice(0, 31));
    sheet.addRow(table.header).font = { bold: true };
    for (const row of table.rows) sheet.addRow(row.map((cell) => (typeof cell === "number" ? cell : safeCell(cell))));
    sheet.views = [{ state: "frozen", ySplit: 1 }];
    sheet.columns.forEach((column, index) => {
      const longest = Math.max(table.header[index]?.length ?? 8, ...table.rows.slice(0, 200).map((row) => String(row[index] ?? "").length));
      column.width = Math.min(48, Math.max(10, longest + 2));
    });
  }
  return Buffer.from(await book.xlsx.writeBuffer());
}

export interface PdfOptions {
  title: string;
  subtitle?: string;
  /** Paires libellé et valeur, pour un reçu. */
  facts?: Array<[string, string]>;
  tables?: Table[];
  footer?: string;
}

export function toPdf(options: PdfOptions): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 48, bufferPages: true, info: { Title: options.title, Author: "Taskora" } });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    doc.registerFont("text", "Helvetica");
    doc.registerFont("strong", "Helvetica-Bold");
    const width = doc.page.width - 96;
    const clean = (value: string) => value.replace(/[\u00A0\u202F]/g, " ");

    // Bandeau de marque : les trois segments de la répartition.
    const top = 48;
    doc.rect(48, top, 26, 6).fill("#2457F5");
    doc.rect(76, top, 6, 6).fill("#7C6BF2");
    doc.rect(84, top, 12, 6).fill("#0B1533");
    doc.fillColor("#0B1533").font("strong").fontSize(11).text("Taskora", 104, top - 3);
    doc.font("strong").fontSize(20).text(clean(options.title), 48, top + 34, { width });
    if (options.subtitle) doc.moveDown(0.2).font("text").fontSize(10).fillColor("#5B6475").text(clean(options.subtitle), { width });
    doc.moveDown(1.4);

    for (const [label, value] of options.facts ?? []) {
      const y = doc.y;
      doc.font("text").fontSize(10).fillColor("#5B6475").text(clean(label), 48, y, { width: 170 });
      const labelEnd = doc.y;
      doc.font("strong").fillColor("#0B1533").text(clean(value), 226, y, { width: width - 178 });
      const end = Math.max(labelEnd, doc.y) + 6;
      doc.moveTo(48, end).lineTo(48 + width, end).lineWidth(0.5).strokeColor("#DDE1EA").stroke();
      doc.x = 48;
      doc.y = end + 7;
    }

    for (const table of options.tables ?? []) {
      if (doc.y > doc.page.height - 140) doc.addPage();
      doc.moveDown(0.6).font("strong").fontSize(12).fillColor("#0B1533").text(clean(table.title), 48, doc.y, { width });
      doc.moveDown(0.5);
      const column = width / table.header.length;
      const draw = (cells: Cell[], strong: boolean) => {
        const texts = cells.map((cell) => clean(String(cell ?? "")));
        doc.font(strong ? "strong" : "text").fontSize(8);
        const height = Math.max(...texts.map((item) => doc.heightOfString(item || " ", { width: column - 8 }))) + 7;
        if (doc.y + height > doc.page.height - 60) doc.addPage();
        const y = doc.y;
        texts.forEach((item, index) => doc.fillColor(strong ? "#5B6475" : "#0B1533").text(item, 48 + index * column, y + 3, { width: column - 8 }));
        doc.moveTo(48, y + height).lineTo(48 + width, y + height).lineWidth(0.5).strokeColor("#DDE1EA").stroke();
        doc.x = 48;
        doc.y = y + height;
      };
      draw(table.header, true);
      for (const row of table.rows) draw(row, false);
    }

    const pages = doc.bufferedPageRange();
    for (let index = 0; index < pages.count; index += 1) {
      doc.switchToPage(index);
      // Le pied de page vit dans la marge : sans cela, PDFKit ouvrirait une page.
      doc.page.margins.bottom = 0;
      doc.font("text").fontSize(8).fillColor("#5B6475").text(clean(`${options.footer ? `${options.footer}   ` : ""}${index + 1} / ${pages.count}`), 48, doc.page.height - 36, { width, lineBreak: false });
    }
    doc.end();
  });
}
