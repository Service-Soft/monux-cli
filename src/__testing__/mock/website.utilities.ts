import { ChildProcess, spawn } from 'node:child_process';

import { Browser, chromium, Page } from 'playwright-core';

import { CPUtilities, JsonUtilities, Path, PathUtilities } from '../../encapsulation';

const LIGHTHOUSE_DEBUGGING_PORT: number = 9333;
// a run takes about 20 seconds. One that takes this long is stuck, and fails the test rather than hanging it
const LIGHTHOUSE_TIMEOUT_IN_MS: number = 120_000;

/**
 * A built website, started for a test.
 */
export type RunningWebsite = {
    /**
     * Where the website answers.
     */
    url: string,
    /**
     * Stops the server of the website.
     */
    stop: () => void
};

/**
 * The scores of the categories lighthouse rates a page in, from 0 to 1.
 */
export type LighthouseScores = Record<LighthouseCategory, number>;

/**
 * Whether the consent dialog of a page is open, when a new visitor opens it.
 */
export type ConsentDialogStates = {
    /**
     * Once the page loaded, before the visitor did anything.
     */
    openOnLoad: boolean,
    /**
     * After the visitor moved the mouse.
     */
    openAfterInteraction: boolean
};

/**
 * A category lighthouse rates a page in.
 */
type LighthouseCategory = 'performance' | 'accessibility' | 'seo';

/**
 * How lighthouse rated a page.
 */
export type LighthouseRating = {
    /**
     * The scores of the categories.
     */
    scores: LighthouseScores,
    /**
     * The audits that cost the page points, as "category: audit (score) what it measured", so a failing test says why.
     */
    failedAudits: string[]
};

/**
 * What lighthouse writes as json, as far as a test reads it.
 */
type LighthouseResult = {
    /**
     * The categories, with their score and the audits it is made of.
     */
    categories: Record<LighthouseCategory, LighthouseResultCategory>,
    /**
     * Every audit, by its id.
     */
    audits: Record<string, LighthouseResultAudit>
};

/**
 * A category of a lighthouse report.
 */
type LighthouseResultCategory = {
    // eslint-disable-next-line jsdoc/require-jsdoc
    score: number,
    // eslint-disable-next-line jsdoc/require-jsdoc
    auditRefs: { id: string, weight: number }[]
};

/**
 * An audit of a lighthouse report.
 */
type LighthouseResultAudit = {
    // eslint-disable-next-line jsdoc/require-jsdoc
    score: number | null,
    // eslint-disable-next-line jsdoc/require-jsdoc
    displayValue?: string,
    /**
     * What the audit found, such as the element of the largest contentful paint.
     */
    details?: LighthouseResultAuditDetails
};

/**
 * The details of an audit of a lighthouse report, as far as a test reads them.
 */
type LighthouseResultAuditDetails = {
    // eslint-disable-next-line jsdoc/require-jsdoc
    items: LighthouseResultAuditItem[]
};

/**
 * An item of the details of an audit: an element for the largest contentful paint, a task for the long tasks.
 */
type LighthouseResultAuditItem = {
    // eslint-disable-next-line jsdoc/require-jsdoc
    items?: { node?: { snippet?: string } }[],
    /**
     * The script a long task ran.
     */
    url?: string,
    /**
     * How long a long task blocked the main thread, or the main thread worked on a group, in ms.
     */
    duration?: number,
    /**
     * What the main thread worked on, like script evaluation or style and layout.
     */
    groupLabel?: string,
    /**
     * How long the main thread ran a script, in ms.
     */
    scripting?: number,
    /**
     * How long the main thread parsed and compiled a script, in ms.
     */
    scriptParseCompile?: number
};

const LIGHTHOUSE_CATEGORIES: LighthouseCategory[] = ['performance', 'accessibility', 'seo'];

/**
 * Starts and measures the websites the tests generate, the way a visitor and a search engine get them.
 * Uses the chromium of playwright, which "npx playwright-core install chromium" installs, or the browser CHROME_PATH names.
 */
export abstract class WebsiteUtilities {
    /**
     * Starts the server of a built website, as its docker image does.
     * @param projectPath - The path of the website project.
     * @param name - The name of the website project.
     * @param port - The port to start it on.
     * @returns The running website, once it answers.
     */
    static async start(projectPath: Path, name: string, port: number): Promise<RunningWebsite> {
        const server: ChildProcess = spawn(process.execPath, [PathUtilities.resolve(projectPath, 'dist', name, 'server', 'server.mjs')], {
            env: { ...process.env, PORT: String(port), NG_ALLOWED_HOSTS: 'localhost' },
            stdio: 'ignore'
        });
        const url: string = `http://localhost:${port}`;
        for (let attempt: number = 0; attempt < 50; attempt++) {
            try {
                const response: Response = await fetch(`${url}/robots.txt`);
                if (response.ok) {
                    return { url, stop: () => server.kill() };
                }
            }
            catch {
                // not listening yet
            }
            await new Promise(resolve => setTimeout(resolve, 200));
        }
        server.kill();
        throw new Error(`The website did not start on ${url}`);
    }

    /**
     * Rates the page at the given url with lighthouse, on a throttled phone.
     * @param url - The url of the page.
     * @returns The scores of the page, and the audits that cost it points.
     */
    static async resolveLighthouseRating(url: string): Promise<LighthouseRating> {
        // the cli of Monux's own lighthouse, as lighthouse is an es module, which the tests of Monux cannot import. It
        // connects to the chromium playwright starts, which starts where the launcher of lighthouse does not find a port
        const lighthouse: Path = PathUtilities.resolve(__dirname, '..', '..', '..', 'node_modules', '.bin', 'lighthouse');
        // the whole chromium rather than the headless shell playwright starts by default, which lacks what lighthouse traces
        const browser: Browser = await this.launchBrowser('chromium', [`--remote-debugging-port=${LIGHTHOUSE_DEBUGGING_PORT}`]);
        try {
            const output: string = await CPUtilities.resolveOutput([
                lighthouse,
                url,
                `--port=${LIGHTHOUSE_DEBUGGING_PORT}`,
                // a browser that does not load the page fails the test here, rather than when the test times out
                '--max-wait-for-load=30000',
                '--quiet',
                '--output=json',
                '--only-categories=performance,accessibility,seo'
            ].join(' '), LIGHTHOUSE_TIMEOUT_IN_MS);
            const result: LighthouseResult = JsonUtilities.parse(output);
            return {
                scores: {
                    performance: result.categories.performance.score,
                    accessibility: result.categories.accessibility.score,
                    seo: result.categories.seo.score
                },
                failedAudits: LIGHTHOUSE_CATEGORIES.flatMap(category => result.categories[category].auditRefs
                    .filter(ref => ref.weight > 0 && (result.audits[ref.id].score ?? 1) < 1)
                    .map(ref => `${category}: ${ref.id} (${result.audits[ref.id].score}) ${result.audits[ref.id].displayValue ?? ''}`
                        + this.resolveAuditDetails(ref.id, result)))
            };
        }
        finally {
            await browser.close();
        }
    }

    /**
     * Finds every request the page at the given url makes to another origin, while it loads and settles, as a visitor
     * who has not agreed to anything yet.
     * @param url - The url of the page.
     * @returns The urls of the requests to other origins.
     */
    static async findThirdPartyRequests(url: string): Promise<string[]> {
        const browser: Browser = await this.launchBrowser(undefined, []);
        try {
            const page: Page = await browser.newPage();
            const origin: string = new URL(url).origin;
            const requests: string[] = [];
            page.on('request', request => {
                if (new URL(request.url()).origin !== origin) {
                    requests.push(request.url());
                }
            });
            await page.goto(url, { waitUntil: 'networkidle' });
            return requests;
        }
        finally {
            await browser.close();
        }
    }

    /**
     * Resolves when a new visitor of the page at the given url is asked for their consent: whether the dialog is open
     * once the page loaded, and whether it is open after they moved the mouse.
     * @param url - The url of the page.
     * @returns Whether the consent dialog is open before and after the first interaction.
     */
    static async resolveConsentDialog(url: string): Promise<ConsentDialogStates> {
        const browser: Browser = await this.launchBrowser(undefined, []);
        try {
            const page: Page = await browser.newPage();
            await page.goto(url, { waitUntil: 'networkidle' });
            const openOnLoad: boolean = await page.locator('dialog[open]').count() > 0;
            await page.mouse.move(100, 100);
            const openAfterInteraction: boolean = await page.locator('dialog[open]').waitFor({ timeout: 10_000 })
                .then(() => true)
                .catch(() => false);
            return { openOnLoad, openAfterInteraction };
        }
        finally {
            await browser.close();
        }
    }

    /**
     * Resolves what a failing audit needs to be understood, such as the element that was painted last for the
     * largest contentful paint.
     * @param auditId - The id of the audit.
     * @param result - The report of lighthouse.
     * @returns What to append to the line of the audit, or an empty string.
     */
    private static resolveAuditDetails(auditId: string, result: LighthouseResult): string {
        switch (auditId) {
            case 'largest-contentful-paint': {
                const element: string | undefined = result.audits['largest-contentful-paint-element']
                    ?.details
                    ?.items[0]
                    ?.items?.[0]
                    ?.node
                    ?.snippet;

                return element == undefined ? '' : `, the element: ${element}`;
            }
            case 'total-blocking-time': {
                // the tasks that blocked the main thread for 50ms or more, the longest first, as lighthouse lists them
                const tasks: string[] = (result.audits['long-tasks']?.details?.items ?? [])
                    .map(task => `${task.url} ${Math.round(task.duration ?? 0)} ms`);
                // what the main thread spent its time on, like script evaluation or style and layout, the most first
                const work: string[] = (result.audits['mainthread-work-breakdown']?.details?.items ?? [])
                    .map(group => `${group.groupLabel} ${Math.round(group.duration ?? 0)} ms`);
                // the scripts that kept it busy, with how much of it was running them and how much parsing them
                const scripts: string[] = (result.audits['bootup-time']?.details?.items ?? [])
                    .map(script => `${script.url} ${Math.round(script.scripting ?? 0)} ms running, `
                        + `${Math.round(script.scriptParseCompile ?? 0)} ms parsing`);
                return (tasks.length ? `, the long tasks: ${tasks.join(', ')}` : '')
                    + (work.length ? `, the main thread: ${work.join(', ')}` : '')
                    + (scripts.length ? `, the scripts: ${scripts.join(', ')}` : '');
            }
            default: {
                return '';
            }
        }
    }

    /**
     * Starts the browser of playwright, or the one CHROME_PATH names. Playwright supports its chromium on Ubuntu and
     * Debian only, so on another Linux CHROME_PATH can name the Chrome or Chromium the system installed.
     * @param channel - Which build of playwright's chromium to start without CHROME_PATH, the headless shell by default.
     * @param args - The arguments to start the browser with.
     * @returns The started browser.
     */
    private static async launchBrowser(channel: 'chromium' | undefined, args: string[]): Promise<Browser> {
        const executablePath: string | undefined = process.env['CHROME_PATH'];
        return executablePath
            ? await chromium.launch({ executablePath, args })
            : await chromium.launch({ channel, args });
    }
}