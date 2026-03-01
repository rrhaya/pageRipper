export type TabMatchType = "urlContains" | "titleContains";

export interface TabMatchConfig {
  type: TabMatchType;
  value: string;
}

export interface JobConfig {
  name: string;
  outputDir?: string;
}

export interface BrowserConfig {
  debugPort?: number;
  tabMatch: TabMatchConfig;
}

export interface NavigationConfig {
  type: "key";
  key: string;
}

export interface HashRegion {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface DetectionConfig {
  type: "hashRegion";
  hashRegion: HashRegion;
  repeatThreshold: number;
  timeoutMs: number;
  initialWaitMs: number;
  settleMs: number;
}

export interface CaptureConfig {
  mode: "SHOT";
  shot: {
    scale: number;
    fullPage?: false;
  };
}

export interface LimitsConfig {
  maxPages: number;
}

export interface ProfileConfig {
  job: JobConfig;
  browser: BrowserConfig;
  navigation: NavigationConfig;
  detection: DetectionConfig;
  capture: CaptureConfig;
  limits: LimitsConfig;
}

export interface ResolvedProfileConfig extends ProfileConfig {
  job: {
    name: string;
    outputDir: string;
  };
  browser: BrowserConfig & {
    debugPort: number;
  };
  capture: {
    mode: "SHOT";
    shot: {
      scale: number;
      fullPage: false;
    };
  };
  limits: {
    maxPages: number;
  };
}
