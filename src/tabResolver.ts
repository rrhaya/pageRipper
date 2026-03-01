import type { BrowserContext, Page } from "playwright";
import type { Logger } from "pino";
import type { TabMatchConfig } from "./types";

interface PageCandidate {
  page: Page;
  index: number;
  url: string;
  title: string;
  focused: boolean;
}

async function inspectPage(page: Page, index: number): Promise<PageCandidate> {
  const url = page.url();
  let title = "(unavailable)";
  let focused = false;

  try {
    title = await page.title();
  } catch {
    title = "(title unavailable)";
  }

  try {
    focused = await page.evaluate(() => document.hasFocus());
  } catch {
    focused = false;
  }

  return {
    page,
    index,
    url,
    title,
    focused,
  };
}

function isMatch(candidate: PageCandidate, tabMatch: TabMatchConfig): boolean {
  if (tabMatch.type === "urlContains") {
    return candidate.url.includes(tabMatch.value);
  }
  return candidate.title.includes(tabMatch.value);
}

function formatTabList(candidates: PageCandidate[]): string {
  return candidates
    .map(
      (candidate) =>
        `#${candidate.index} focused=${candidate.focused} title="${candidate.title}" url="${candidate.url}"`,
    )
    .join("\n");
}

export async function resolveTargetPage(
  context: BrowserContext,
  tabMatch: TabMatchConfig,
  logger: Logger,
): Promise<Page> {
  const pages = context.pages();
  if (pages.length === 0) {
    throw new Error("No tabs found in the Chrome context.");
  }

  const inspected = await Promise.all(pages.map((page, index) => inspectPage(page, index)));
  const matched = inspected.filter((candidate) => isMatch(candidate, tabMatch));

  if (matched.length === 0) {
    const tabList = formatTabList(inspected);
    logger.error(
      {
        tabMatch,
        tabCount: inspected.length,
      },
      "No matching tab found",
    );
    throw new Error(
      `No tab matched browser.tabMatch (${tabMatch.type}: "${tabMatch.value}").\n` +
        "Open the target tab and adjust tabMatch.\nCurrent tabs:\n" +
        tabList,
    );
  }

  const focusedMatches = matched.filter((candidate) => candidate.focused);
  const selected = focusedMatches.length > 0 ? focusedMatches[focusedMatches.length - 1] : matched[0];

  logger.info(
    {
      matchedTabs: matched.length,
      selectedIndex: selected.index,
      selectedUrl: selected.url,
      selectedTitle: selected.title,
    },
    "Target tab resolved",
  );

  return selected.page;
}
