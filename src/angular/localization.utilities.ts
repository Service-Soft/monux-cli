import { FsUtilities, JsonUtilities, LogUtilities, Path, PathUtilities, Question } from '../encapsulation';
import { NpmUtilities } from '../npm';
import { TemplatePlaceholders } from '../templates';
import { TsConfig, TsConfigUtilities } from '../tsconfig';
import { DeepPartial } from '../types';
import { AngularJson, AngularJsonLocale } from './angular-json.model';
import { AngularLanguage } from './angular-language.model';
import { AngularUtilities } from './angular.utilities';

const LANGUAGE_REGEX: RegExp = /^[a-z]{2}(-[A-Z]{2})?$/;

/**
 * What the port of the dev server of a language adds to the one before it: 4200, 14200, 24200.
 */
const LANGUAGE_PORT_OFFSET: number = 10_000;

/**
 * The highest port there is.
 */
const MAX_PORT: number = 65_535;

/**
 * The languages of the Angular projects Monux generates, the website and the app alike: Angular's i18n with a build of
 * every language, below its code, or at the root with one. The texts of the project and of the @service-soft libraries
 * are marked with $localize and i18n, and "npm run i18n" collects them into a translation of every other language.
 */
export abstract class LocalizationUtilities {
    /**
     * Resolves the question of mx add for the languages of a project, as a list separated by commas.
     * @param projectKind - What the project is, as the question names it, like "website".
     * @returns The question, whose answer is the codes of the languages.
     */
    static resolveLanguagesQuestion(projectKind: string): Question {
        return {
            type: 'input',
            name: 'languages',
            message: `Languages of the ${projectKind}, the one it is written in first, like "en, de"`,
            default: 'en',
            filter: (v: string) => this.splitLanguages(v),
            // given the input before or after the filter, depending on the prompt
            validate: (v?: string | string[]) => this.validateLanguages(typeof v === 'string' ? this.splitLanguages(v) : v)
        };
    }

    /**
     * Validates the languages of a project, the one it is written in first.
     * @param languages - The codes of the languages.
     * @returns True, or what is wrong with them.
     */
    static validateLanguages(languages?: string[]): true | string {
        if (!languages?.length) {
            return 'The project needs at least one language';
        }
        if (new Set(languages).size !== languages.length) {
            return 'Every language can only be given once';
        }
        const invalid: string | undefined = languages.find(language => !LANGUAGE_REGEX.test(language));
        return invalid == undefined ? true : `"${invalid}" is no code of a language like "en" or "de-AT"`;
    }

    /**
     * Validates that the dev server of every language of a project has a port: the one of the project plus 10000 for
     * each language before it.
     * @param port - The port of the project, the one of its first language.
     * @param languageCount - How many languages the project has.
     * @throws When the port of the last language is above the highest port.
     */
    static validatePorts(port: number, languageCount: number): void {
        const lastPort: number = port + ((languageCount - 1) * LANGUAGE_PORT_OFFSET);
        if (lastPort > MAX_PORT) {
            throw new Error(
                `The dev server of each language runs on the port of the project plus ${LANGUAGE_PORT_OFFSET} for each language `
                + `before it, which for ${languageCount} languages on ${port} is ${lastPort}. The port needs to be at most `
                + `${MAX_PORT - ((languageCount - 1) * LANGUAGE_PORT_OFFSET)}, or the project needs fewer languages`
            );
        }
    }

    /**
     * Resolves the port of the dev server of a language: the one of the project plus 10000 for each language before it.
     * @param port - The port of the project, the one of its first language.
     * @param index - The position of the language, 0 for the first.
     * @returns The port, like 14200 for the second language of a project on 4200.
     */
    static resolveDevPort(port: number, index: number): number {
        return port + (index * LANGUAGE_PORT_OFFSET);
    }

    /**
     * Resolves the urls of the dev servers of the languages after the first, which run on ports of their own, so that
     * the api of the project takes their requests in development.
     * @param port - The port of the project, the one of its first language.
     * @param languageCount - How many languages the project has.
     * @returns The urls, like "http://localhost:14200", none with a single language.
     */
    static resolveFurtherDevServerUrls(port: number, languageCount: number): string[] {
        return Array.from({ length: languageCount - 1 }, (_, index) => {
            return `http://localhost:${this.resolveDevPort(port, index + 1)}`;
        });
    }

    /**
     * Resolves the languages of a project: each other one below its code, where Angular builds it by default, and a
     * single one at the root. Each with its name in itself, which is how its speakers find it, like "Deutsch" for "de".
     * @param codes - The codes of the languages, the one the project is written in first.
     * @returns The languages.
     */
    static resolveLanguages(codes: string[]): AngularLanguage[] {
        return codes.map(code => {
            const name: string = new Intl.DisplayNames([code], { type: 'language' }).of(code) ?? code;
            return {
                code,
                subPath: codes.length > 1 ? code : '',
                label: name.charAt(0).toLocaleUpperCase(code) + name.slice(1)
            };
        });
    }

    /**
     * Resolves the placeholders of src/app/languages.ts of the angular template: the languages for the seo and the
     * server, and for the language switcher, one in each line.
     * @param languages - The languages of the project.
     * @returns The placeholders.
     */
    static resolveTemplatePlaceholders(languages: AngularLanguage[]): TemplatePlaceholders {
        const locales: string = languages.map(l => `{ code: '${l.code}', subPath: '${l.subPath}' }`).join(',\n    ');
        const switcherLanguages: string = languages.map(l => this.resolveSwitcherLanguage(l)).join(',\n    ');
        return { locales: `[\n    ${locales}\n]`, languages: `[\n    ${switcherLanguages}\n]` };
    }

    /**
     * Sets a project up for its languages, once its templates are written and its dependencies installed: the types of
     * $localize for the lint, the i18n of angular.json with a build of every language, and "npm run i18n".
     * @param root - The directory of the project.
     * @param name - The name of the project.
     * @param languages - The languages of the project.
     * @param port - The port of its dev server, the one of the first language.
     */
    static async configure(root: Path, name: string, languages: AngularLanguage[], port: number): Promise<void> {
        // the lint checks the code with the types of $localize, like the build
        const tsConfigPath: Path = PathUtilities.resolve(root, 'tsconfig.eslint.json');
        const tsConfig: TsConfig = await FsUtilities.parseFileAs(tsConfigPath);
        const types: string[] = [...tsConfig.compilerOptions.types ?? [], '@angular/localize'];
        await TsConfigUtilities.update(tsConfigPath, { compilerOptions: { types } });

        const [source, ...translated] = languages;
        const locales: [string, AngularJsonLocale][] = translated.map(l => {
            return [l.code, { translation: this.resolveTranslationPath(l), subPath: l.subPath }];
        });
        // the dev server builds one language: the first on the port of the project, each other one on that port plus
        // 10000 for each language before it, so a port tells which project and language it is, like 14200 the second
        // language of the project on 4200. Below its subPath, like the build, so the links of the language switcher
        // and of the pages are the ones of production. Each forwards the paths of the other languages to their dev
        // servers, so the switcher works while they all run, which "npm start" does, see scripts/start.mjs
        const devConfigurations: [string, AngularLanguage, number][] = [
            ['development', source, port],
            ...translated.map((l, index): [string, AngularLanguage, number] => [
                `development-${l.code}`,
                l,
                this.resolveDevPort(port, index + 1)
            ])
        ];
        if (translated.length) {
            for (const [, language] of devConfigurations) {
                await FsUtilities.createFile(
                    PathUtilities.resolve(root, this.resolveProxyFileName(language)),
                    JsonUtilities.stringify(Object.fromEntries(devConfigurations
                        .filter(([, other]) => other !== language)
                        .map(([, other, otherPort]) => [
                            `^/${other.subPath}(/|\\?|$)`,
                            { target: `http://localhost:${otherPort}`, ws: true }
                        ])))
                );
            }
        }
        const angularJson: DeepPartial<AngularJson> = {
            projects: {
                [name]: {
                    i18n: {
                        sourceLocale: { code: source.code, subPath: source.subPath },
                        locales: Object.fromEntries(locales)
                    },
                    architect: {
                        build: {
                            // a build of every language, each with its texts filled in
                            options: { localize: true },
                            configurations: Object.fromEntries(devConfigurations.map(([configuration, l]) => [
                                configuration,
                                {
                                    ...configuration === 'development'
                                        ? {}
                                        : { extractLicenses: false, optimization: false, sourceMap: true },
                                    localize: [l.code],
                                    baseHref: l.subPath === '' ? '/' : `/${l.subPath}/`
                                }
                            ]))
                        },
                        serve: {
                            // with localize, Angular fills in the texts while it builds and leaves out the runtime of
                            // $localize. The dependencies the dev server prebundles skip that build, so the texts of a
                            // library like ngx-navigation called a $localize that did not exist, and every page
                            // rendered on the server failed. Without prebundling, they are built like in production
                            options: { prebundle: false },
                            configurations: translated.length
                                ? Object.fromEntries(devConfigurations.map(([configuration, l]) => [
                                    configuration,
                                    { buildTarget: `${name}:build:${configuration}`, proxyConfig: this.resolveProxyFileName(l) }
                                ]))
                                : {}
                        }
                    }
                }
            }
        };
        await AngularUtilities.updateAngularJson(PathUtilities.resolve(root, 'angular.json'), angularJson);
        await NpmUtilities.updatePackageJson(name, {
            scripts: {
                // the texts marked for translation, into the translation of every other language, see
                // scripts/translations.mjs
                i18n: 'ng extract-i18n --output-path src/locale && node scripts/translations.mjs',
                // the dev server of every language at once. npm runs the prestart of the project once before
                ...translated.length
                    ? {
                        start: 'node scripts/start.mjs',
                        ...Object.fromEntries(devConfigurations.map(([configuration, l, languagePort]) => [
                            `start:${l.code}`,
                            `ng serve --port ${languagePort} --configuration ${configuration}`
                        ]))
                    }
                    : {}
            }
        });
    }

    /**
     * Extracts the texts the project and the libraries mark with i18n and $localize, and gives every other language a
     * translation of them, in the language the project is written in until someone translates it.
     * @param name - The name of the project.
     * @param languages - The languages of the project.
     */
    static async collectTexts(name: string, languages: AngularLanguage[]): Promise<void> {
        LogUtilities.step('Collecting the texts for the translations');
        await NpmUtilities.run(name, 'i18n', false);
        const translations: string[] = languages.slice(1).map(l => this.resolveTranslationPath(l));
        if (translations.length) {
            LogUtilities.warning(`Translate the texts in ${translations.join(', ')}. Until then they are in "${languages[0].code}"`);
        }
    }

    /**
     * Resolves the words the spell check of the project needs for its languages: the format of the translations, the
     * option of the dev server in angular.json, the script the start of a language runs first and the names of the
     * languages.
     * @param languages - The languages of the project.
     * @returns The words.
     */
    static resolveWords(languages: AngularLanguage[]): string[] {
        return ['xliff', 'prebundle', 'prestart', ...languages.map(l => l.label)];
    }

    private static splitLanguages(input: string): string[] {
        return input
            .split(',')
            .map(language => language.trim())
            .filter(language => language !== '');
    }

    private static resolveSwitcherLanguage(language: AngularLanguage): string {
        return `{ code: '${language.code}', label: '${language.label}', subPath: '${language.subPath}' }`;
    }

    private static resolveTranslationPath(language: AngularLanguage): string {
        return `src/locale/messages.${language.code}.xlf`;
    }

    // what the dev server of a language forwards to the ones of the other languages
    private static resolveProxyFileName(language: AngularLanguage): string {
        return `proxy.${language.code}.json`;
    }
}