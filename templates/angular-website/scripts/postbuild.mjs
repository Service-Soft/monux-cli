// What the production build of the website does after "ng build": it makes what a visitor downloads smaller.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants as zlibConstants, gzipSync } from 'node:zlib';

import subsetFont from 'subset-font';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const browser = join(root, 'dist', '{{=name}}', 'browser');
const require = createRequire(import.meta.url);
// what a browser downloads as text. Fonts and images are compressed by their format already
const COMPRESSED_EXTENSIONS = ['.html', '.js', '.css', '.svg', '.txt', '.xml', '.json'];
// how much a page downloads before it is shown, its scripts and stylesheets raw, in kB of 1024 bytes like the budgets
// of angular.json, see the goals of the website. Angular, its router and hydration are about 370kB of it, the libraries
// and the pages the rest. The build fails beyond the error, so that a heavy dependency added to the first load does not
// go unnoticed. How fast the page is, is measured by lighthouse, not by this. Checked here rather than in angular.json,
// whose check runs before generateCss makes the stylesheet smaller, and warns about a size no visitor downloads
const INITIAL_BUDGET = { warning: 450, error: 550 };
// the files of the build a page loads before it is shown: its scripts, its stylesheets and the chunks it preloads.
// Without the ones of other servers, like a tracking, which the build doesn't hold
const INITIAL_FILE_REGEX = /<(?:script[^>]*\ssrc|link[^>]*\shref)="(?!\/\/)([^":]+\.(?:js|css))"/g;
const BASE_HREF_REGEX = /<base href="([^"]*)"/;

/**
 * The paths of the files below the given directory.
 * @param {string} directory - The directory to search.
 * @returns {string[]} The paths, including the ones in subdirectories.
 */
function findFiles(directory) {
    return readdirSync(directory, { withFileTypes: true, recursive: true })
        .filter(entry => entry.isFile())
        .map(entry => join(entry.parentPath, entry.name));
}

/**
 * The urls the build gave the files a stylesheet points to. The build copies a file like src/fonts/brand.woff2 into
 * media/ of every language, under a name with its hash, and points the stylesheet there, so it is found below the
 * path of the language. Tailwind keeps the url of the source, which only the dev server can answer.
 * @param {string} css - The stylesheet of the build.
 * @returns {Map<string, string>} The urls, like './media/brand-5KQ3V2PX.woff2', by the name of their file, like 'brand.woff2'.
 */
function findMediaUrls(css) {
    return new Map([...css.matchAll(/url\(["']?(\.\/media\/([^"')]+)-[A-Z0-9]{8}(\.\w+))["']?\)/g)]
        .map(([, url, name, extension]) => [`${name}${extension}`, url]));
}

/**
 * Generates the css again from the classes the build holds. Importing a library makes tailwind read all of its
 * components, this only keeps the ones the website uses. The result replaces the stylesheet under its hashed name.
 * A file the css points to, like a font, keeps the url the build gave it, see findMediaUrls.
 */
function generateCss() {
    // the cli only has a bin, which npm installs wherever the workspace hoisted it to
    const cliPackage = require.resolve('@tailwindcss/cli/package.json');
    const cli = join(dirname(cliPackage), JSON.parse(readFileSync(cliPackage, 'utf8')).bin.tailwindcss);
    // one in the folder of every language, or at the root of a website with one
    for (const stylesheet of findFiles(browser).filter(f => /^styles-.*\.css$/.test(basename(f)))) {
        const mediaUrls = findMediaUrls(readFileSync(stylesheet, 'utf8'));
        execFileSync(
            process.execPath,
            [cli, '-i', join(root, 'src', 'styles.production.css'), '-o', stylesheet, '--minify'],
            { cwd: root, stdio: 'inherit' }
        );
        const css = readFileSync(stylesheet, 'utf8').replaceAll(/url\(["']?([^"')]+)["']?\)/g, (url, path) => {
            const mediaUrl = mediaUrls.get(basename(path));
            return mediaUrl == undefined ? url : `url("${mediaUrl}")`;
        });
        writeFileSync(stylesheet, css);
    }
}

/**
 * Cuts every font down to the characters the website shows, the text of its pages and of its scripts.
 * A font that knows every character of every language is mostly characters nobody sees.
 */
async function subsetFonts() {
    const files = findFiles(browser);
    const fonts = files.filter(f => ['.woff2', '.woff', '.ttf', '.otf'].includes(extname(f)));
    if (!fonts.length) {
        return;
    }
    const text = files
        .filter(f => ['.html', '.js'].includes(extname(f)))
        .map(f => readFileSync(f, 'utf8'))
        .join('');
    const characters = [...new Set(text)].join('');
    const formats = { '.woff2': 'woff2', '.woff': 'woff', '.ttf': 'truetype', '.otf': 'truetype' };
    for (const font of fonts) {
        const subset = await subsetFont(readFileSync(font), characters, { targetFormat: formats[extname(font)] });
        writeFileSync(font, subset);
    }
}

/**
 * Compresses every file a browser downloads as text, once and as small as it gets, with brotli and with gzip for the
 * browsers without it. The server sends the one the browser takes, so nothing is compressed while a visitor waits.
 */
function compressFiles() {
    for (const file of findFiles(browser).filter(f => COMPRESSED_EXTENSIONS.includes(extname(f)))) {
        const content = readFileSync(file);
        const brotliParams = { [zlibConstants.BROTLI_PARAM_QUALITY]: zlibConstants.BROTLI_MAX_QUALITY };
        writeFileSync(`${file}.br`, brotliCompressSync(content, { params: brotliParams }));
        writeFileSync(`${file}.gz`, gzipSync(content, { level: zlibConstants.Z_BEST_COMPRESSION }));
    }
}

/**
 * Checks what every page loads before it is shown against INITIAL_BUDGET: the scripts, stylesheets and preloaded chunks
 * of its html, relative to its base href, like the folder of its language. A page beyond the warning is reported, one
 * beyond the error fails the build.
 * @throws {Error} When a page loads more than the error of the budget.
 */
function validateBudget() {
    const pages = findFiles(browser).filter(f => extname(f) === '.html');
    let failed = false;
    for (const page of pages) {
        const html = readFileSync(page, 'utf8');
        const base = join(browser, BASE_HREF_REGEX.exec(html)?.[1] ?? '/');
        const files = new Set([...html.matchAll(INITIAL_FILE_REGEX)]
            .map(([, file]) => file.startsWith('/') ? join(browser, file) : join(base, file)));
        const size = [...files].reduce((total, file) => total + statSync(file).size, 0) / 1024;
        const limit = size > INITIAL_BUDGET.error ? 'error' : size > INITIAL_BUDGET.warning ? 'warning' : undefined;
        if (limit != undefined) {
            const budget = `${limit} of the budget, ${INITIAL_BUDGET[limit]}kB`;
            process.stderr.write(`${relative(browser, page)} loads ${size.toFixed(1)}kB before it is shown, more than the ${budget}\n`);
            failed ||= limit === 'error';
        }
    }
    if (failed) {
        throw new Error('Pages of the website exceed the budget, see above');
    }
}

generateCss();
validateBudget();
await subsetFonts();
// last, as it compresses what the steps before wrote
compressFiles();
