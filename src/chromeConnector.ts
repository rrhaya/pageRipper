import { chromium, type Browser, type BrowserContext } from "playwright";
import type { Logger } from "pino";
import { formatError } from "./utils/errors";

export interface ChromeSession {
  browser: Browser;
  context: BrowserContext;
  endpoint: string;
}

export async function connectToChrome(debugPort: number, logger: Logger): Promise<ChromeSession> {
  const endpoint = `http://127.0.0.1:${debugPort}`;

  try {
    logger.info({ endpoint }, "Connecting to existing Chrome via CDP");
    const browser = await chromium.connectOverCDP(endpoint);
    const context = browser.contexts()[0];

    if (!context) {
      throw new Error(
        "Connected to Chrome, but no browser context was found. Open at least one normal tab in that Chrome profile.",
      );
    }

    return { browser, context, endpoint };
  } catch (error) {
    throw new Error(
      `Failed to connect to Chrome at ${endpoint}. Start Chrome with --remote-debugging-port=${debugPort}. ` +
        `Original error: ${formatError(error)}`,
    );
  }
}
