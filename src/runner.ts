import path from "node:path";
import type { Page } from "playwright";
import type { Logger } from "pino";
import { assemblePdf } from "./assembler";
import { captureShot, buildPageImagePath } from "./capture";
import { connectToChrome } from "./chromeConnector";
import { applyRunOverrides, loadProfileConfig } from "./config";
import { createDetector } from "./detector";
import { createOutputLayout, RunManifestStore, type ManifestStopped } from "./manifest";
import { createNavigator } from "./navigator";
import { resolveTargetPage } from "./tabResolver";
import { type ResolvedProfileConfig } from "./types";
import { formatError } from "./utils/errors";
import { createLogger } from "./utils/logger";

export interface RunCliOptions {
  configPath: string;
  debugPort?: number;
  mode?: string;
  maxPages?: number;
  logLevel?: string;
}

function toRelativePath(baseDir: string, absolutePath: string): string {
  return path.relative(baseDir, absolutePath).split(path.sep).join("/");
}

function buildConfigSummary(configPath: string, config: ResolvedProfileConfig): Record<string, unknown> {
  return {
    configPath: path.resolve(configPath),
    job: {
      name: config.job.name,
      outputDir: config.job.outputDir,
    },
    browser: {
      debugPort: config.browser.debugPort,
      tabMatch: config.browser.tabMatch,
    },
    navigation: config.navigation,
    detection: config.detection,
    capture: config.capture,
    limits: config.limits,
  };
}

function createDefaultStopReason(
  stopRequested: boolean,
  capturedPageCount: number,
  maxPages: number,
): ManifestStopped {
  if (stopRequested) {
    return {
      reason: "sigint",
      pageIndex: capturedPageCount,
    };
  }

  return {
    reason: "max-pages",
    pageIndex: maxPages,
  };
}

async function getViewport(page: Page): Promise<{ width: number; height: number }> {
  const viewport = page.viewportSize();
  if (viewport && viewport.width > 0 && viewport.height > 0) {
    return viewport;
  }

  const measured = await page.evaluate(() => ({
    width: Math.max(window.innerWidth, document.documentElement.clientWidth, 1),
    height: Math.max(window.innerHeight, document.documentElement.clientHeight, 1),
  }));

  return measured;
}

async function refocusViewer(page: Page, logger: Logger): Promise<void> {
  try {
    const viewport = await getViewport(page);
    const x = Math.max(1, Math.floor(viewport.width * 0.5));
    const y = Math.max(1, Math.floor(viewport.height * 0.5));
    await page.mouse.click(x, y, { delay: 20 });
  } catch (error) {
    logger.debug({ error: formatError(error) }, "Failed to refocus viewer");
  }
}

export async function runPageripper(options: RunCliOptions): Promise<void> {
  const loadedConfig = await loadProfileConfig(options.configPath);
  const config = applyRunOverrides(loadedConfig, {
    debugPort: options.debugPort,
    mode: options.mode,
    maxPages: options.maxPages,
  });

  const outputLayout = await createOutputLayout(config.job.outputDir);
  const logger = await createLogger(options.logLevel, outputLayout.logPath);
  const manifest = new RunManifestStore(outputLayout.jobId, new Date().toISOString(), buildConfigSummary(options.configPath, config));

  await manifest.save(outputLayout.manifestPath);

  let stopRequested = false;
  let stopReason: ManifestStopped | undefined;

  const sigintHandler = (): void => {
    if (stopRequested) {
      return;
    }
    stopRequested = true;
    logger.warn("SIGINT received. Stopping after current step.");
  };
  process.on("SIGINT", sigintHandler);

  try {
    logger.info(
      {
        jobId: outputLayout.jobId,
        outputDir: outputLayout.jobDir,
        maxPages: config.limits.maxPages,
      },
      "pageRipper run started",
    );

    const chrome = await connectToChrome(config.browser.debugPort, logger);
    const page = await resolveTargetPage(chrome.context, config.browser.tabMatch, logger);
    await page.bringToFront().catch(() => undefined);
    await refocusViewer(page, logger);

    const navigator = createNavigator(config.navigation);
    const detector = createDetector(config.detection);

    let pageIndex = 1;
    let repeatCount = 0;
    const initialFingerprint = await detector.getFingerprint(page);
    const initialSettle = await detector.waitForStable(
      page,
      initialFingerprint,
      config.detection.settleMs,
      config.detection.initialWaitMs,
    );
    if (!initialSettle.stable) {
      logger.warn(
        {
          timeoutMs: config.detection.initialWaitMs,
          settleMs: config.detection.settleMs,
        },
        "Initial page did not settle in time. Capturing anyway.",
      );
    }
    let prevHash = initialSettle.hash;

    const firstImagePath = buildPageImagePath(outputLayout.pagesDir, pageIndex);
    try {
      await captureShot(page, firstImagePath, config.capture.shot.scale, logger);
      manifest.addPage({
        index: pageIndex,
        status: "ok",
        hash: prevHash,
        file: toRelativePath(outputLayout.jobDir, firstImagePath),
      });
    } catch (error) {
      const message = formatError(error);
      manifest.addPage({
        index: pageIndex,
        status: "fail",
        hash: prevHash,
        file: toRelativePath(outputLayout.jobDir, firstImagePath),
        error: message,
      });
      throw new Error(`Failed to capture first page: ${message}`);
    }
    await manifest.save(outputLayout.manifestPath);

    while (!stopRequested && pageIndex < config.limits.maxPages) {
      await navigator.next(page);

      let change = await detector.waitForChange(page, prevHash, config.detection.timeoutMs);
      if (!change.changed) {
        // Retry once after refocusing; some viewers ignore key events until focused.
        await refocusViewer(page, logger);
        await navigator.next(page);
        change = await detector.waitForChange(page, prevHash, config.detection.timeoutMs);
      }

      if (!change.changed) {
        repeatCount += 1;
        logger.info(
          {
            pageIndex,
            repeatCount,
            threshold: config.detection.repeatThreshold,
          },
          "No page change detected",
        );

        if (repeatCount >= config.detection.repeatThreshold) {
          stopReason = {
            reason: "repeat-threshold",
            repeatCount,
            pageIndex,
          };
          break;
        }
        continue;
      }

      repeatCount = 0;
      const settle = await detector.waitForStable(
        page,
        change.hash,
        config.detection.settleMs,
        config.detection.timeoutMs,
      );
      if (!settle.stable) {
        logger.warn(
          {
            pageIndex: pageIndex + 1,
            timeoutMs: config.detection.timeoutMs,
            settleMs: config.detection.settleMs,
          },
          "Page did not settle before capture timeout. Capturing current frame.",
        );
      }
      prevHash = settle.hash;
      const nextPageIndex = pageIndex + 1;
      const nextImagePath = buildPageImagePath(outputLayout.pagesDir, nextPageIndex);

      try {
        await captureShot(page, nextImagePath, config.capture.shot.scale, logger);
        manifest.addPage({
          index: nextPageIndex,
          status: "ok",
          hash: prevHash,
          file: toRelativePath(outputLayout.jobDir, nextImagePath),
        });
        logger.info({ pageIndex: nextPageIndex }, "Page captured");
      } catch (error) {
        const message = formatError(error);
        manifest.addPage({
          index: nextPageIndex,
          status: "fail",
          hash: prevHash,
          file: toRelativePath(outputLayout.jobDir, nextImagePath),
          error: message,
        });
        logger.error({ pageIndex: nextPageIndex, error: message }, "Failed to capture page");
      }

      pageIndex = nextPageIndex;

      if (pageIndex % 10 === 0) {
        await manifest.save(outputLayout.manifestPath);
      }
    }

    manifest.setStopped(stopReason ?? createDefaultStopReason(stopRequested, manifest.pageCount, config.limits.maxPages));
    await manifest.save(outputLayout.manifestPath);

    const assembledPages = await assemblePdf(outputLayout.pagesDir, outputLayout.pdfPath, logger);
    logger.info(
      {
        pdf: outputLayout.pdfPath,
        pageCount: assembledPages,
      },
      "PDF assembled",
    );

    logger.info(
      {
        manifest: outputLayout.manifestPath,
        logFile: outputLayout.logPath,
      },
      "pageRipper run completed",
    );
  } catch (error) {
    const message = formatError(error);
    logger.error({ error: message }, "Run failed");
    manifest.setStopped({
      reason: "error",
      pageIndex: manifest.pageCount,
      error: message,
    });
    await manifest.save(outputLayout.manifestPath);
    throw new Error(message);
  } finally {
    process.off("SIGINT", sigintHandler);
    await manifest.save(outputLayout.manifestPath).catch(() => undefined);
  }

  // TODO: AUTO mode (PRINT fallback -> SHOT) can be added here as another run pipeline.
}
