// What "npm run i18n" does after "ng extract-i18n": it brings the texts of the project into the translation of every
// other language, the files of the locales in angular.json. A new text gets its source as its translation, marked as
// new, so the page shows it until someone translates it. A text whose source changed keeps its translation, marked
// for review, and a text the project no longer has is removed.
// A text of a library, like an error message of @service-soft/ui, gets the translation the library ships, named in the
// "translations" of its package.json, marked with a note that names the library. The note keeps it up to date with the
// library; a translation changed in the project, without the note, is the project's from then on. Only the texts the
// project has are taken: the ones of the library it doesn't use never get into it.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const UNIT_REGEX = /<trans-unit id="([^"]+)"[\s\S]*?<\/trans-unit>/g;
const SOURCE_REGEX = /<source>([\s\S]*?)<\/source>/;
const TARGET_REGEX = /<target[^>]*>[\s\S]*?<\/target>/;
const TARGET_TEXT_REGEX = /<target[^>]*>([\s\S]*?)<\/target>/;
// the note of a translation taken from a library, which names the library
const LIBRARY_NOTE_REGEX = /<note from="library">[^<]*<\/note>/;
const PLACEHOLDER_REGEX = /<x id="([^"]+)"[^>]*\/>/g;
// an element of index.html whose text is translated, like <noscript i18n="@@index.noscript">, see localize-index.mjs
const MARKED_REGEX = /<(\w+)[^>]*?\s+i18n="@@([^"]+)"[^>]*>([\s\S]*?)<\/\1>/g;

/**
 * The texts of src/index.html marked for translation, as units of xliff 1.2. ng extract-i18n leaves them out, as
 * Angular copies index.html as it is, and scripts/localize-index.mjs puts their translations into the build.
 * @returns {string[]} The units.
 */
function findIndexUnits() {
    const indexPath = join(root, 'src', 'index.html');
    if (!existsSync(indexPath)) {
        return [];
    }
    return [...readFileSync(indexPath, 'utf8').matchAll(MARKED_REGEX)].map(([, , id, text]) => [
        `      <trans-unit id="${id}" datatype="html">`,
        `        <source>${text}</source>`,
        '        <context-group purpose="location">',
        '          <context context-type="sourcefile">src/index.html</context>',
        '        </context-group>',
        '      </trans-unit>'
    ].join('\n'));
}

// the texts as "ng extract-i18n --output-path src/locale" writes them, in the language the project is written in, and
// the ones of index.html
const sourcePath = join(root, 'src', 'locale', 'messages.xlf');
const extracted = readFileSync(sourcePath, 'utf8');
// once, also when the script runs again without ng extract-i18n before
const indexUnits = findIndexUnits().filter(unit => !extracted.includes(unit.split('\n')[0].trim()));
const source = indexUnits.length
    ? extracted.replace(/\n(\s*)<\/body>/, (_, indentation) => `\n${indexUnits.join('\n')}\n${indentation}</body>`)
    : extracted;
writeFileSync(sourcePath, source);

/**
 * The units of a file of xliff 1.2, by their id.
 * @param {string} xliff - The content of the file.
 * @returns {Map<string, string>} Each unit as the file holds it.
 */
function findUnits(xliff) {
    return new Map([...xliff.matchAll(UNIT_REGEX)].map(([unit, id]) => [id, unit]));
}

/**
 * The package.json of a dependency, in the node_modules of the project or of a folder above it, like the root of a
 * workspace the dependency is installed in.
 * @param {string} name - The name of the dependency.
 * @returns {string | undefined} Its path, undefined when it isn't installed.
 */
function findManifest(name) {
    for (let directory = root; ; directory = dirname(directory)) {
        const manifest = join(directory, 'node_modules', name, 'package.json');
        if (existsSync(manifest)) {
            return manifest;
        }
        if (dirname(directory) === directory) {
            return undefined;
        }
    }
}

/**
 * The translations the dependencies of the project ship for a language, named in the "translations" of their
 * package.json, like `"translations": { "de": "./locale/messages.de.xlf" }`.
 * @param {string} code - The code of the language, like 'de'.
 * @returns {Map<string, { library: string, unit: string }>} Their units by id, with the library that ships each.
 */
function findLibraryUnits(code) {
    const projectManifest = join(root, 'package.json');
    const { dependencies } = existsSync(projectManifest) ? JSON.parse(readFileSync(projectManifest, 'utf8')) : {};
    const units = new Map();
    for (const library of Object.keys(dependencies ?? {})) {
        const manifest = findManifest(library);
        const translation = manifest == undefined ? undefined : JSON.parse(readFileSync(manifest, 'utf8')).translations?.[code];
        if (translation == undefined) {
            continue;
        }
        for (const [id, unit] of findUnits(readFileSync(join(dirname(manifest), translation), 'utf8'))) {
            units.set(id, { library, unit });
        }
    }
    return units;
}

/**
 * A text without what its placeholders say about the code they come from, which the extraction of a library and the
 * one of the project write differently.
 * @param {string} text - The text, with placeholders like <x id="INTERPOLATION" equiv-text="{{ name }}"/>.
 * @returns {string} The text with placeholders like <x id="INTERPOLATION"/>.
 */
function resolveComparable(text) {
    return text.replaceAll(PLACEHOLDER_REGEX, (_, id) => `<x id="${id}"/>`);
}

/**
 * The translation a library ships for a text of the project, if it has one for exactly that text, with the
 * placeholders of the project.
 * @param {string} text - The source of the text in the project.
 * @param {{ library: string, unit: string } | undefined} shipped - The unit the library ships for its id.
 * @returns {string | undefined} The target with the note that names the library, undefined without a translation.
 */
function resolveLibraryTarget(text, shipped) {
    const shippedText = shipped == undefined ? undefined : SOURCE_REGEX.exec(shipped.unit)?.[1];
    const shippedTarget = shipped == undefined ? undefined : TARGET_TEXT_REGEX.exec(shipped.unit)?.[1];
    if (shippedText == undefined || shippedTarget == undefined || resolveComparable(shippedText) !== resolveComparable(text)) {
        return undefined;
    }
    const placeholders = new Map([...text.matchAll(PLACEHOLDER_REGEX)].map(([placeholder, id]) => [id, placeholder]));
    const target = shippedTarget.replaceAll(PLACEHOLDER_REGEX, (placeholder, id) => placeholders.get(id) ?? placeholder);
    return `<target state="translated">${target}</target>\n        <note from="library">${shipped.library}</note>`;
}

/**
 * The translation of a unit: the one of its library while the project hasn't translated it itself, the one it has,
 * marked for review when its source changed, or its source, marked as new.
 * @param {string} unit - The unit of the source.
 * @param {string | undefined} translated - The unit as the translation holds it, undefined for a new text.
 * @param {{ library: string, unit: string } | undefined} shipped - The unit a library ships for its id, if any.
 * @returns {string} The target of the unit.
 */
function resolveTarget(unit, translated, shipped) {
    const text = SOURCE_REGEX.exec(unit)?.[1] ?? '';
    const target = translated == undefined ? undefined : TARGET_REGEX.exec(translated)?.[0];
    // new, untranslated, or taken from the library before: the library's, kept up to date with it
    const isOwnedByLibrary = target == undefined || target.startsWith('<target state="new">') || LIBRARY_NOTE_REGEX.test(translated ?? '');
    const libraryTarget = isOwnedByLibrary ? resolveLibraryTarget(text, shipped) : undefined;
    if (libraryTarget != undefined) {
        return libraryTarget;
    }
    if (target == undefined) {
        return `<target state="new">${text}</target>`;
    }
    const translatedText = SOURCE_REGEX.exec(translated ?? '')?.[1];
    return translatedText === text ? target : target.replace(/^<target[^>]*>/, '<target state="needs-review-translation">');
}

const angularJson = JSON.parse(readFileSync(join(root, 'angular.json'), 'utf8'));
for (const project of Object.values(angularJson.projects)) {
    for (const [code, locale] of Object.entries(project.i18n?.locales ?? {})) {
        const file = join(root, locale.translation);
        const translated = existsSync(file) ? findUnits(readFileSync(file, 'utf8')) : new Map();
        const shipped = findLibraryUnits(code);
        const translation = source
            .replace(/source-language="([^"]+)"/, `source-language="$1" target-language="${code}"`)
            // replaced by functions, as a text may hold a $ that a replacement string would read as a pattern
            .replaceAll(UNIT_REGEX, (unit, id) => {
                const target = resolveTarget(unit, translated.get(id), shipped.get(id));
                return unit.replace(/<\/source>/, () => `</source>\n        ${target}`);
            });
        writeFileSync(file, translation);
    }
}
