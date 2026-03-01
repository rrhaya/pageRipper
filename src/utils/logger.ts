import fs from "fs-extra";
import pino, { type LevelWithSilent, type Logger } from "pino";

const VALID_LOG_LEVELS: ReadonlySet<string> = new Set([
  "fatal",
  "error",
  "warn",
  "info",
  "debug",
  "trace",
  "silent",
]);

function normalizeLogLevel(logLevel: string | undefined): LevelWithSilent {
  const normalized = (logLevel ?? "info").toLowerCase();
  if (!VALID_LOG_LEVELS.has(normalized)) {
    throw new Error(
      `Invalid --log-level "${logLevel}". Allowed: fatal,error,warn,info,debug,trace,silent.`,
    );
  }
  return normalized as LevelWithSilent;
}

export async function createLogger(logLevel: string | undefined, logFilePath: string): Promise<Logger> {
  await fs.ensureFile(logFilePath);
  const level = normalizeLogLevel(logLevel);
  const fileStream = pino.destination({
    dest: logFilePath,
    mkdir: true,
    sync: false,
  });

  return pino(
    {
      level,
      timestamp: pino.stdTimeFunctions.isoTime,
    },
    pino.multistream([{ stream: process.stdout }, { stream: fileStream }]),
  );
}
