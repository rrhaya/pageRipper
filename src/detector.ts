import { createHash } from "node:crypto";
import type { Page } from "playwright";
import type { DetectionConfig, HashRegion } from "./types";

interface ViewportSize {
  width: number;
  height: number;
}

interface ScreenshotClip {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface WaitForChangeResult {
  changed: boolean;
  hash: string;
}

export interface WaitForStableResult {
  stable: boolean;
  hash: string;
}

export interface PageChangeDetector {
  getFingerprint(page: Page): Promise<string>;
  waitForChange(
    page: Page,
    prevHash: string,
    timeoutMs: number,
    pollIntervalMs?: number,
  ): Promise<WaitForChangeResult>;
  waitForStable(
    page: Page,
    initialHash: string,
    stableMs: number,
    timeoutMs: number,
    pollIntervalMs?: number,
  ): Promise<WaitForStableResult>;
}

async function getViewportSize(page: Page): Promise<ViewportSize> {
  const viewport = page.viewportSize();
  if (viewport && viewport.width > 0 && viewport.height > 0) {
    return viewport;
  }

  const measured = await page.evaluate(() => ({
    width: Math.max(window.innerWidth, document.documentElement.clientWidth, 1),
    height: Math.max(window.innerHeight, document.documentElement.clientHeight, 1),
  }));

  return {
    width: measured.width,
    height: measured.height,
  };
}

function toClip(region: HashRegion, viewport: ViewportSize): ScreenshotClip {
  const x = Math.floor(region.x * viewport.width);
  const y = Math.floor(region.y * viewport.height);
  const rawW = Math.max(1, Math.floor(region.w * viewport.width));
  const rawH = Math.max(1, Math.floor(region.h * viewport.height));

  const maxW = viewport.width - x;
  const maxH = viewport.height - y;
  const width = Math.min(rawW, maxW);
  const height = Math.min(rawH, maxH);

  if (x < 0 || y < 0 || width <= 0 || height <= 0) {
    throw new Error(
      `Invalid hash region after conversion. viewport=${viewport.width}x${viewport.height}, ` +
        `clip={x:${x},y:${y},w:${width},h:${height}}`,
    );
  }

  return { x, y, width, height };
}

function hashBuffer(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex");
}

const DEFAULT_CONTENT_REGION: HashRegion = {
  x: 0.15,
  y: 0.12,
  w: 0.7,
  h: 0.76,
};

async function captureHashForClip(page: Page, clip: ScreenshotClip): Promise<string> {
  const image = (await page.screenshot({
    type: "png",
    clip,
    fullPage: false,
  })) as Buffer;
  return hashBuffer(image);
}

export class HashRegionDetector implements PageChangeDetector {
  public constructor(private readonly detection: DetectionConfig) {}

  public async getFingerprint(page: Page): Promise<string> {
    const viewport = await getViewportSize(page);
    const primaryClip = toClip(this.detection.hashRegion, viewport);
    const contentClip = toClip(DEFAULT_CONTENT_REGION, viewport);

    const primaryHash = await captureHashForClip(page, primaryClip);
    const contentHash = await captureHashForClip(page, contentClip);

    // Combine user region + central content region to reduce false "no change" detections.
    return createHash("sha256")
      .update(primaryHash)
      .update(":")
      .update(contentHash)
      .digest("hex");
  }

  public async waitForChange(
    page: Page,
    prevHash: string,
    timeoutMs: number,
    pollIntervalMs = 200,
  ): Promise<WaitForChangeResult> {
    const deadline = Date.now() + timeoutMs;
    let latestHash = prevHash;

    while (Date.now() < deadline) {
      latestHash = await this.getFingerprint(page);
      if (latestHash !== prevHash) {
        return {
          changed: true,
          hash: latestHash,
        };
      }
      await page.waitForTimeout(pollIntervalMs);
    }

    return {
      changed: false,
      hash: latestHash,
    };
  }

  public async waitForStable(
    page: Page,
    initialHash: string,
    stableMs: number,
    timeoutMs: number,
    pollIntervalMs = 200,
  ): Promise<WaitForStableResult> {
    const deadline = Date.now() + timeoutMs;
    let currentHash = initialHash;
    let lastChangedAt = Date.now();

    while (Date.now() < deadline) {
      await page.waitForTimeout(pollIntervalMs);
      const nextHash = await this.getFingerprint(page);

      if (nextHash !== currentHash) {
        currentHash = nextHash;
        lastChangedAt = Date.now();
        continue;
      }

      if (Date.now() - lastChangedAt >= stableMs) {
        return {
          stable: true,
          hash: currentHash,
        };
      }
    }

    return {
      stable: false,
      hash: currentHash,
    };
  }
}

export function createDetector(config: DetectionConfig): PageChangeDetector {
  if (config.type === "hashRegion") {
    return new HashRegionDetector(config);
  }
  throw new Error(`Unsupported detector type: ${config.type}`);
}
