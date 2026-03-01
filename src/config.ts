import fs from "fs-extra";
import path from "node:path";
import yaml from "js-yaml";
import { formatError } from "./utils/errors";
import { type ProfileConfig, type ResolvedProfileConfig, type TabMatchType } from "./types";

type UnknownRecord = Record<string, unknown>;

const DEFAULTS = {
  outputDir: "./output",
  debugPort: 9222,
  maxPages: 600,
  shotScale: 1,
  repeatThreshold: 5,
  timeoutMs: 5000,
  initialWaitMs: 15000,
  settleMs: 600,
} as const;

export interface RunOverrides {
  debugPort?: number;
  mode?: string;
  maxPages?: number;
}

function asRecord(value: unknown, fieldName: string): UnknownRecord {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${fieldName} must be an object.`);
  }
  return value as UnknownRecord;
}

function asNonEmptyString(value: unknown, fieldName: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`${fieldName} must be a non-empty string.`);
  }
  return value.trim();
}

function asPositiveInteger(value: unknown, fieldName: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
    throw new Error(`${fieldName} must be a positive integer.`);
  }
  return value;
}

function asPositiveNumber(value: unknown, fieldName: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw new Error(`${fieldName} must be a positive number.`);
  }
  return value;
}

function asNonNegativeNumber(value: unknown, fieldName: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new Error(`${fieldName} must be a non-negative number.`);
  }
  return value;
}

function asTabMatchType(value: unknown, fieldName: string): TabMatchType {
  if (value === "urlContains" || value === "titleContains") {
    return value;
  }
  throw new Error(`${fieldName} must be "urlContains" or "titleContains".`);
}

function validateRatio(value: number, fieldName: string): number {
  if (value < 0 || value > 1) {
    throw new Error(`${fieldName} must be in range 0..1.`);
  }
  return value;
}

function ensureHashRegionIsInsideUnitSquare(x: number, y: number, w: number, h: number): void {
  if (x + w > 1 || y + h > 1) {
    throw new Error("detection.hashRegion must satisfy x+w<=1 and y+h<=1.");
  }
}

export async function loadProfileConfig(configPath: string): Promise<ProfileConfig> {
  const absoluteConfigPath = path.resolve(configPath);
  if (!(await fs.pathExists(absoluteConfigPath))) {
    throw new Error(`Config file not found: ${absoluteConfigPath}`);
  }

  const rawText = await fs.readFile(absoluteConfigPath, "utf8");
  let parsed: unknown;
  try {
    parsed = yaml.load(rawText);
  } catch (error) {
    throw new Error(`Failed to parse YAML: ${absoluteConfigPath} (${formatError(error)})`);
  }

  const root = asRecord(parsed, "root");
  const jobRaw = asRecord(root.job, "job");
  const browserRaw = asRecord(root.browser, "browser");
  const navigationRaw = asRecord(root.navigation, "navigation");
  const detectionRaw = asRecord(root.detection, "detection");
  const captureRaw = asRecord(root.capture, "capture");
  const limitsRaw = asRecord(root.limits ?? {}, "limits");

  const jobName = asNonEmptyString(jobRaw.name, "job.name");
  const outputDir = jobRaw.outputDir === undefined ? undefined : asNonEmptyString(jobRaw.outputDir, "job.outputDir");

  const tabMatchRaw = asRecord(browserRaw.tabMatch, "browser.tabMatch");
  const tabMatchType = asTabMatchType(tabMatchRaw.type, "browser.tabMatch.type");
  const tabMatchValue = asNonEmptyString(tabMatchRaw.value, "browser.tabMatch.value");
  const browserDebugPort =
    browserRaw.debugPort === undefined ? undefined : asPositiveInteger(browserRaw.debugPort, "browser.debugPort");

  const navigationType = asNonEmptyString(navigationRaw.type, "navigation.type");
  if (navigationType !== "key") {
    throw new Error(`navigation.type "${navigationType}" is not supported yet. Use "key".`);
  }
  const navigationKey = asNonEmptyString(navigationRaw.key, "navigation.key");

  const detectionType = asNonEmptyString(detectionRaw.type, "detection.type");
  if (detectionType !== "hashRegion") {
    throw new Error(`detection.type "${detectionType}" is not supported. Use "hashRegion".`);
  }
  const hashRegionRaw = asRecord(detectionRaw.hashRegion, "detection.hashRegion");
  const hashRegionX = validateRatio(
    asNonNegativeNumber(hashRegionRaw.x, "detection.hashRegion.x"),
    "detection.hashRegion.x",
  );
  const hashRegionY = validateRatio(
    asNonNegativeNumber(hashRegionRaw.y, "detection.hashRegion.y"),
    "detection.hashRegion.y",
  );
  const hashRegionW = validateRatio(asPositiveNumber(hashRegionRaw.w, "detection.hashRegion.w"), "detection.hashRegion.w");
  const hashRegionH = validateRatio(asPositiveNumber(hashRegionRaw.h, "detection.hashRegion.h"), "detection.hashRegion.h");
  ensureHashRegionIsInsideUnitSquare(hashRegionX, hashRegionY, hashRegionW, hashRegionH);

  const repeatThreshold = asPositiveInteger(
    detectionRaw.repeatThreshold ?? DEFAULTS.repeatThreshold,
    "detection.repeatThreshold",
  );
  const timeoutMs = asPositiveInteger(detectionRaw.timeoutMs ?? DEFAULTS.timeoutMs, "detection.timeoutMs");
  const initialWaitMs = asPositiveInteger(
    detectionRaw.initialWaitMs ?? DEFAULTS.initialWaitMs,
    "detection.initialWaitMs",
  );
  const settleMs = asPositiveInteger(detectionRaw.settleMs ?? DEFAULTS.settleMs, "detection.settleMs");
  if (settleMs >= timeoutMs) {
    throw new Error("detection.settleMs must be smaller than detection.timeoutMs.");
  }
  if (settleMs >= initialWaitMs) {
    throw new Error("detection.settleMs must be smaller than detection.initialWaitMs.");
  }

  const captureMode = asNonEmptyString(captureRaw.mode, "capture.mode");
  if (captureMode !== "SHOT") {
    throw new Error(`capture.mode "${captureMode}" is not supported in MVP. Use "SHOT".`);
  }
  const shotRaw = asRecord(captureRaw.shot ?? {}, "capture.shot");
  const scale = asPositiveNumber(shotRaw.scale ?? DEFAULTS.shotScale, "capture.shot.scale");
  if (shotRaw.fullPage !== undefined && shotRaw.fullPage !== false) {
    throw new Error("capture.shot.fullPage must be false or omitted in MVP.");
  }

  const maxPages = asPositiveInteger(limitsRaw.maxPages ?? DEFAULTS.maxPages, "limits.maxPages");

  return {
    job: {
      name: jobName,
      outputDir,
    },
    browser: {
      debugPort: browserDebugPort,
      tabMatch: {
        type: tabMatchType,
        value: tabMatchValue,
      },
    },
    navigation: {
      type: "key",
      key: navigationKey,
    },
    detection: {
      type: "hashRegion",
      hashRegion: {
        x: hashRegionX,
        y: hashRegionY,
        w: hashRegionW,
        h: hashRegionH,
      },
      repeatThreshold,
      timeoutMs,
      initialWaitMs,
      settleMs,
    },
    capture: {
      mode: "SHOT",
      shot: {
        scale,
      },
    },
    limits: {
      maxPages,
    },
  };
}

export function applyRunOverrides(config: ProfileConfig, overrides: RunOverrides): ResolvedProfileConfig {
  const requestedMode = (overrides.mode ?? config.capture.mode).toUpperCase();
  if (requestedMode !== "SHOT") {
    throw new Error(`--mode "${requestedMode}" is not supported yet. Use SHOT.`);
  }

  const debugPort = overrides.debugPort ?? config.browser.debugPort ?? DEFAULTS.debugPort;
  const maxPages = overrides.maxPages ?? config.limits.maxPages ?? DEFAULTS.maxPages;
  const outputDir = path.resolve(config.job.outputDir ?? DEFAULTS.outputDir);

  if (!Number.isInteger(debugPort) || debugPort <= 0) {
    throw new Error(`Invalid debug port: ${debugPort}`);
  }
  if (!Number.isInteger(maxPages) || maxPages <= 0) {
    throw new Error(`Invalid max pages: ${maxPages}`);
  }

  return {
    ...config,
    job: {
      name: config.job.name,
      outputDir,
    },
    browser: {
      ...config.browser,
      debugPort,
    },
    capture: {
      mode: "SHOT",
      shot: {
        scale: config.capture.shot.scale,
        fullPage: false,
      },
    },
    limits: {
      maxPages,
    },
  };
}
