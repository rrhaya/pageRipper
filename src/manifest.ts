import fs from "fs-extra";
import path from "node:path";

export interface ManifestPageEntry {
  index: number;
  status: "ok" | "fail";
  hash: string;
  file: string;
  error?: string;
}

export interface ManifestStopped {
  reason: string;
  repeatCount?: number;
  pageIndex?: number;
  error?: string;
}

export interface ManifestData {
  jobId: string;
  startedAt: string;
  config: Record<string, unknown>;
  pages: ManifestPageEntry[];
  stopped?: ManifestStopped;
}

export interface OutputLayout {
  jobId: string;
  jobDir: string;
  pagesDir: string;
  manifestPath: string;
  logPath: string;
  pdfPath: string;
}

function pad2(value: number): string {
  return value.toString().padStart(2, "0");
}

export function createJobId(date = new Date()): string {
  const year = date.getFullYear();
  const month = pad2(date.getMonth() + 1);
  const day = pad2(date.getDate());
  const hour = pad2(date.getHours());
  const minute = pad2(date.getMinutes());
  const second = pad2(date.getSeconds());
  return `${year}${month}${day}-${hour}${minute}${second}`;
}

export async function createOutputLayout(baseOutputDir: string, jobId = createJobId()): Promise<OutputLayout> {
  const jobDir = path.join(path.resolve(baseOutputDir), jobId);
  const pagesDir = path.join(jobDir, "pages");
  const manifestPath = path.join(jobDir, "manifest.json");
  const logPath = path.join(jobDir, "run.log");
  const pdfPath = path.join(jobDir, "output.pdf");

  await fs.ensureDir(pagesDir);

  return {
    jobId,
    jobDir,
    pagesDir,
    manifestPath,
    logPath,
    pdfPath,
  };
}

export class RunManifestStore {
  private readonly data: ManifestData;

  public constructor(jobId: string, startedAt: string, configSummary: Record<string, unknown>) {
    this.data = {
      jobId,
      startedAt,
      config: configSummary,
      pages: [],
    };
  }

  public addPage(page: ManifestPageEntry): void {
    this.data.pages.push(page);
  }

  public setStopped(stopped: ManifestStopped): void {
    this.data.stopped = stopped;
  }

  public get pageCount(): number {
    return this.data.pages.length;
  }

  public async save(filePath: string): Promise<void> {
    await fs.writeJson(filePath, this.data, { spaces: 2 });
  }
}
