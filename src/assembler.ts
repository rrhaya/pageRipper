import fs from "fs-extra";
import path from "node:path";
import { PDFDocument } from "pdf-lib";
import type { Logger } from "pino";

const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg"]);

function isImageFile(fileName: string): boolean {
  return IMAGE_EXTENSIONS.has(path.extname(fileName).toLowerCase());
}

export async function assemblePdf(pagesDir: string, outputPdfPath: string, logger: Logger): Promise<number> {
  const files = (await fs.readdir(pagesDir)).filter(isImageFile).sort();
  if (files.length === 0) {
    logger.warn({ pagesDir }, "No image files found. Skipping PDF assembly.");
    return 0;
  }

  const pdf = await PDFDocument.create();
  let addedCount = 0;

  for (const fileName of files) {
    const filePath = path.join(pagesDir, fileName);
    const bytes = await fs.readFile(filePath);

    try {
      const ext = path.extname(fileName).toLowerCase();
      const image = ext === ".png" ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
      const size = image.scale(1);
      const page = pdf.addPage([size.width, size.height]);
      page.drawImage(image, {
        x: 0,
        y: 0,
        width: size.width,
        height: size.height,
      });
      addedCount += 1;
    } catch (error) {
      logger.error({ filePath, error: String(error) }, "Failed to embed image to PDF. Skipping this file.");
    }
  }

  if (addedCount === 0) {
    throw new Error("PDF assembly failed. No valid image page could be embedded.");
  }

  const pdfBytes = await pdf.save();
  await fs.writeFile(outputPdfPath, pdfBytes);

  return addedCount;
}
