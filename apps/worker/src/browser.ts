import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const CHALLENGE_TITLE = /just a moment|трохи зачекайте|один момент|please wait|подождите/i;
const RESULTS_TITLE = /пошук|поиск|search/i;

/** pcshop.ua answers every HTTP client with a Cloudflare Turnstile page (FR-REL-004). */
export function needsChallengeBrowser(domain: string | undefined): boolean {
  return (domain ?? '').replace(/^www\./, '') === 'pcshop.ua';
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Open the URL in stable Chrome and do not attach a debugger until the challenge title is gone.
 * Playwright's own browser is detected and left on the wall. Headless Chromium is too.
 * A headed window under Xvfb, Kyiv time and a Ukrainian locale gets through.
 */
export async function readPastChallenge(url: string): Promise<string> {
  const port = 20000 + Math.floor(Math.random() * 20000);
  const profile = await mkdtemp(path.join(tmpdir(), 'pcshop-chrome-'));
  const chrome = process.env.CHROME_PATH || 'google-chrome';
  const chromeArgs = [
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--disable-gpu',
    '--lang=uk-UA',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--window-size=1366,900',
    url,
  ];
  const headed = Boolean(process.env.DISPLAY);
  const child = spawn(headed ? chrome : 'xvfb-run', headed ? chromeArgs : ['-a', chrome, ...chromeArgs], {
    detached: true,
    stdio: 'ignore',
    env: { ...process.env, TZ: 'Europe/Kyiv', LANG: 'uk_UA.UTF-8' },
  });
  try {
    const deadline = Date.now() + 35_000;
    let title = '';
    while (Date.now() < deadline) {
      await sleep(1000);
      try {
        const tabs = (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1500) }).then((response) =>
          response.json(),
        )) as Array<{ type?: string; title?: string; url?: string }>;
        const page = tabs.find((tab) => tab.type === 'page' && String(tab.url ?? '').startsWith('http'));
        title = page?.title ?? '';
        if (title && RESULTS_TITLE.test(title) && !CHALLENGE_TITLE.test(title)) break;
      } catch {
        // Chrome is still starting, or the debug port is not open yet.
      }
    }
    if (!title || CHALLENGE_TITLE.test(title)) throw new Error('challenge_timeout');
    const { chromium } = await import('playwright');
    const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
    try {
      const context = browser.contexts()[0];
      const page = context?.pages().find((item) => item.url().includes('pcshop.ua')) ?? context?.pages()[0];
      if (!page) throw new Error('challenge_no_page');
      const html = await page.content();
      // A results page is about a megabyte. An error or interstitial is much smaller.
      if (html.length < 100_000) throw new Error('challenge_incomplete');
      return html;
    } finally {
      await browser.close().catch(() => undefined);
    }
  } finally {
    if (child.pid) {
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {
        child.kill('SIGKILL');
      }
    }
    await rm(profile, { recursive: true, force: true }).catch(() => undefined);
  }
}

export interface BrowserWait {
  selector?: string | null;
  waitMs?: number;
  headers?: Record<string, string>;
}

/** FR-CON-002 / FR-SITE-002: sites flagged useBrowser need the rendered document, not the first byte stream. */
export async function readRenderedHtml(url: string, wait?: BrowserWait): Promise<string> {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    if (wait?.headers && Object.keys(wait.headers).length > 0) await page.setExtraHTTPHeaders(wait.headers);
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25000 });
    const selector = wait?.selector || '[data-cy="l-card"], [data-testid="ad-price"]';
    const timeout = Math.min(15_000, Math.max(wait?.waitMs || 0, wait?.selector ? 1000 : 8000));
    await page.waitForSelector(selector, { timeout }).catch(() => undefined);
    if (wait?.waitMs && wait.waitMs > 0) await new Promise((resolve) => setTimeout(resolve, wait.waitMs));
    return await page.content();
  } finally {
    await browser.close();
  }
}

/** FR-CON-002 server-side browser. Used by the worker when a screenshot is queued. */
export async function capturePage(url: string): Promise<{ imageBase64: string; boxes: unknown[] }> {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25000 });
    const image = await page.screenshot({ type: 'jpeg', quality: 55 });
    const boxes = await page.evaluate(() => {
      const root = (globalThis as { document?: { querySelectorAll: (selector: string) => ArrayLike<{ tagName: string; textContent: string | null; getBoundingClientRect: () => { x: number; y: number; width: number; height: number } }> } }).document;
      if (!root) return [];
      return Array.from(root.querySelectorAll('a, span, h1, h2, h3, img, time')).slice(0, 250).map((el) => {
        const rect = el.getBoundingClientRect();
        return { tag: el.tagName, text: (el.textContent || '').trim().slice(0, 80), x: rect.x, y: rect.y, w: rect.width, h: rect.height };
      });
    });
    return { imageBase64: Buffer.from(image).toString('base64'), boxes };
  } finally {
    await browser.close();
  }
}
