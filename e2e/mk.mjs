import { PDFDocument, StandardFonts } from "/home/claude/waraqa/web/node_modules/pdf-lib/cjs/index.js";
import fs from "fs";
for (const [name, n] of [["a.pdf", 3], ["b.pdf", 2]]) {
  const d = await PDFDocument.create(); const f = await d.embedFont(StandardFonts.HelveticaBold);
  for (let i = 1; i <= n; i++) { const p = d.addPage([595, 842]); p.drawText(`${name} page ${i}`, { x: 150, y: 420, size: 36, font: f }); }
  fs.writeFileSync(name, await d.save());
}
