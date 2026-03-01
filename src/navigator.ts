import type { Page } from "playwright";
import type { NavigationConfig } from "./types";

export interface Navigator {
  next(page: Page): Promise<void>;
}

export class KeyNavigator implements Navigator {
  public constructor(private readonly key: string) {}

  public async next(page: Page): Promise<void> {
    await page.keyboard.press(this.key);
  }
}

export function createNavigator(config: NavigationConfig): Navigator {
  if (config.type === "key") {
    return new KeyNavigator(config.key);
  }

  // TODO: Add ClickNavigator for sites that require clicking next button.
  throw new Error(`Unsupported navigator type: ${config.type}`);
}
