import fs from "fs-extra";
import path from "node:path";
import type { Page } from "playwright";
import type { Logger } from "pino";

interface ViewportSize {
  width: number;
  height: number;
}

async function temporarilyScaleViewport(
  page: Page,
  scale: number,
  logger: Logger,
): Promise<(() => Promise<void>) | null> {
  if (scale <= 1) {
    return null;
  }

  const currentViewport = page.viewportSize();
  if (!currentViewport) {
    logger.debug({ scale }, "Viewport size is unavailable; capture scale override skipped");
    return null;
  }

  const scaledViewport: ViewportSize = {
    width: Math.max(1, Math.floor(currentViewport.width * scale)),
    height: Math.max(1, Math.floor(currentViewport.height * scale)),
  };

  if (scaledViewport.width === currentViewport.width && scaledViewport.height === currentViewport.height) {
    return null;
  }

  try {
    await page.setViewportSize(scaledViewport);
  } catch (error) {
    logger.debug({ error: String(error), scale }, "Failed to apply viewport scale; capturing with original viewport");
    return null;
  }

  return async () => {
    await page.setViewportSize(currentViewport).catch((restoreError) => {
      logger.warn({ error: String(restoreError) }, "Failed to restore original viewport size");
    });
  };
}

export function pageFileName(pageIndex: number): string {
  return `${pageIndex.toString().padStart(4, "0")}.png`;
}

export function buildPageImagePath(pagesDir: string, pageIndex: number): string {
  return path.join(pagesDir, pageFileName(pageIndex));
}

export async function captureShot(page: Page, filePath: string, scale: number, logger: Logger): Promise<void> {
  if (scale <= 0 || !Number.isFinite(scale)) {
    throw new Error(`Invalid capture scale: ${scale}`);
  }

  await fs.ensureDir(path.dirname(filePath));
  const restoreViewport = await temporarilyScaleViewport(page, scale, logger);

  try {
    await page.screenshot({
      path: filePath,
      type: "png",
      fullPage: false,
    });
  } finally {
    if (restoreViewport) {
      await restoreViewport();
    }
  }
}
