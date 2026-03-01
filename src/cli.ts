#!/usr/bin/env node

import yargs from "yargs";
import { hideBin } from "yargs/helpers";
import type { Argv, Arguments } from "yargs";
import { runPageripper } from "./runner";
import { formatError } from "./utils/errors";

interface RunCommandArgs {
  config: string;
  "debug-port": number;
  mode: string;
  "max-pages": number;
  "log-level": string;
}

async function main(): Promise<void> {
  await yargs(hideBin(process.argv))
    .scriptName("pageripper")
    .command<RunCommandArgs>(
      "run",
      "Run pageRipper in SHOT mode.",
      (builder: Argv) =>
        builder
          .option("config", {
            type: "string",
            demandOption: true,
            describe: "Path to profile.yaml",
          })
          .option("debug-port", {
            type: "number",
            default: 9222,
            describe: "Chrome remote debugging port",
          })
          .option("mode", {
            type: "string",
            default: "SHOT",
            describe: "Capture mode. MVP supports SHOT only.",
          })
          .option("max-pages", {
            type: "number",
            default: 600,
            describe: "Maximum number of pages to capture in this run",
          })
          .option("log-level", {
            type: "string",
            default: "info",
            describe: "Log level: fatal|error|warn|info|debug|trace|silent",
          }),
      async (argv: Arguments<RunCommandArgs>) => {
        await runPageripper({
          configPath: argv.config,
          debugPort: argv["debug-port"],
          mode: argv.mode,
          maxPages: argv["max-pages"],
          logLevel: argv["log-level"],
        });
      },
    )
    .demandCommand(1)
    .strict()
    .help()
    .parseAsync();
}

main().catch((error) => {
  console.error(`[pageRipper] ${formatError(error)}`);
  process.exitCode = 1;
});
