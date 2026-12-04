import json5 from 'json5';

import { customTsStringToValue, CustomTsValues, customTsValueToString } from './custom-ts.resolver';

/**
 * The comments at the start of an entry of an object, line and block comments alike, with the whitespace around them.
 */
const LEADING_COMMENTS: RegExp = /^(?:\s*(?:\/\/[^\n]*|\/\*[\s\S]*?\*\/))*\s*/;

/**
 * Utilities for parsing and stringifying json.
 */
export abstract class JsonUtilities {

    private static readonly indent: number = 4;

    /**
     * Parses the given string as an object of type T.
     * @param value - The raw string to parse.
     * @returns The parsed object.
     * @throws When the given value could not be parsed.
     */
    static parse<T>(value: string): T {
        try {
            return json5.parse(value);
        }
        catch (error) {
            throw new Error(`Could not parse value:\n ${value}\n${error}`);
        }
    }

    /**
     * Stringifies the given value into a json string.
     * @param value - The value to stringify.
     * @returns The json string, formatted with 4 spaces.
     * @throws
     */
    static stringify<T>(value: T): string {
        try {
            return JSON.stringify(value, undefined, this.indent);
        }
        catch (error) {
            throw new Error(`Could not stringify value:\n ${value}\n${error}`);
        }
    }

    /**
     * Parses the given string as typescript.
     * @param value - The string to parse.
     * @returns The parsed typescript.
     */
    static parseAsTs<T>(value: string): T {
        const strippedValue: string = value.trim();

        if (strippedValue === 'null') {
            // eslint-disable-next-line unicorn/no-null
            return null as T;
        }
        if (strippedValue === 'undefined' || strippedValue === '') {
            return undefined as T;
        }

        if (this.isCustomTsValue(strippedValue)) {
            return customTsStringToValue[strippedValue] as T;
        }

        // Handle import functions
        if (/^\(\) => import\(.+\)\.then\(.+\)$/.test(strippedValue)) {
            return eval(strippedValue) as T;
        }

        // Handle arrow functions
        if (/^(\(\s*(\w+\s*(,\s*\w+\s*)*)?\)|\w+)\s*=>/.test(strippedValue)) {
            return eval(strippedValue) as T;
        }

        if (strippedValue.startsWith('[') && strippedValue.endsWith(']')) {
            return this.parseArrayAsTs(strippedValue) as T;
        }

        // Handle objects
        if (strippedValue.startsWith('{') && strippedValue.endsWith('}')) {
            return this.parseObjectAsTs(strippedValue) as T;
        }

        // a quoted string without its quotes
        return (this.isQuotedString(strippedValue) ? strippedValue.slice(1, -1) : strippedValue) as T;
    }

    private static formatFunctionBody(strippedValue: string, currentIndent: number): string {
        const lines: string[] = strippedValue.split('\n');

        let minIndent: number = Number.MAX_VALUE;
        for (const line of lines.slice(1)) {
            const lineIndent: number = line.match(/^\s*/)?.[0].length ?? 0;
            if (lineIndent < minIndent) {
                minIndent = lineIndent;
            }
        }

        // Calculate how many spaces to remove from each line (after the first one)
        const indentToRemove: number = minIndent - (currentIndent - 4);

        // Format lines: remove the calculated indentation from each line (except the first)
        const formattedLines: string[] = lines.map((line, index) => {
            return index === 0 ? line : ' '.repeat(currentIndent) + line.slice(indentToRemove);
        });

        return formattedLines.join('\n');
    }

    /**
     * Stringifies the given value into a ts string.
     * @param value - The value to stringify.
     * @param currentIndent - The current indentation level in spaces. Defaults to zero.
     * @returns The ts string, formatted with 4 spaces.
     * @throws When the type of the given value is not known.
     */
    static stringifyAsTs<T>(value: T, currentIndent: number = 0): string {
        if (value === null || value === undefined) {
            return `${value}`;
        }

        switch (typeof value) {
            case 'string': {
                return this.stringToTsString(value);
            }
            case 'function': {
                return this.functionToTsString(value, currentIndent);
            }
            case 'object': {
                return Array.isArray(value) ? this.arrayToTsString(value, currentIndent) : this.objectToTsString(value, currentIndent);
            }
            case 'boolean':
            case 'number':
            case 'bigint':
            case 'symbol': {
                return String(value);
            }
            case 'undefined':
            default: {
                throw new Error(`Could not stringify property with type ${typeof value}:\n ${value}`);
            }
        }
    }

    private static isQuotedString(strippedValue: string): boolean {
        return (strippedValue.startsWith('\'') && strippedValue.endsWith('\''))
            || (strippedValue.startsWith('"') && strippedValue.endsWith('"'));
    }

    private static parseObjectAsTs(strippedValue: string): Record<string, unknown> {
        const innerContent: string = strippedValue.slice(1, -1).trim();
        const objectEntries: string[] = this.splitIntoEntries(innerContent);
        const res: Record<string, unknown> = {};
        for (const entry of objectEntries) {
            // the comments above an entry are no part of its key
            const property: string = entry.replace(LEADING_COMMENTS, '');
            const separatorIndex: number = property.indexOf(':');
            const key: string = property.slice(0, separatorIndex).trim();
            const val: string = property.slice(separatorIndex + 1).trim();
            if (key && val) {
                res[key] = this.parseAsTs(val);
            }
        }
        return res;
    }

    private static parseArrayAsTs(strippedValue: string): unknown[] {
        const innerContent: string = strippedValue.slice(1, -1).trim();
        if (innerContent === '') {
            return [];
        }
        const arrayValues: unknown[] = this.splitIntoEntries(innerContent).map(item => this.parseAsTs(item.trim()));
        return arrayValues;
    }

    // eslint-disable-next-line sonar/cognitive-complexity
    private static splitIntoEntries(value: string): string[] {
        const result: string[] = [];
        let currentEntry: string = '';
        // the quote that opened the string the current character is in, so a ' inside "…" or `…` does not end it
        let stringDelimiter: string | undefined;
        // the characters that end the comment the current character is in: a new line or */
        let commentEnd: string | undefined;
        let nestingLevel: number = 0; // Track object/array nesting levels
        let parenLevel: number = 0; // Track function headers

        for (let i: number = 0; i < value.length; i++) {
            const char: string = value[i];
            const nextChar: string | undefined = value[i + 1];

            if (stringDelimiter != undefined) {
                // an escaped character, such as \', never ends the string
                const length: number = char === '\\' ? 2 : 1;
                currentEntry += value.slice(i, i + length);
                i += length - 1;
                stringDelimiter = char === stringDelimiter ? undefined : stringDelimiter;
                continue;
            }

            if (commentEnd != undefined) {
                const isEnd: boolean = value.startsWith(commentEnd, i);
                currentEntry += isEnd ? commentEnd : char;
                i += isEnd ? commentEnd.length - 1 : 0;
                commentEnd = isEnd ? undefined : commentEnd;
                continue;
            }

            // a comment holds anything, quotes, commas and colons included, so it is detected before all of them
            if (char === '/' && (nextChar === '/' || nextChar === '*')) {
                commentEnd = nextChar === '/' ? '\n' : '*/';
                currentEntry += `${char}${nextChar}`;
                i++;
                continue;
            }

            if (char === '\'' || char === '"' || char === '`') {
                stringDelimiter = char;
                currentEntry += char;
                continue;
            }

            if (char === '(') {
                parenLevel++;
                currentEntry += char;
                continue;
            }
            if (char === ')') {
                parenLevel--;
                currentEntry += char;
                continue;
            }

            if (this.isStartOfArrayOrObject(char)) {
                nestingLevel++;
                currentEntry += char;
                continue;
            }
            if (this.isEndOfArrayOrObject(char)) {
                nestingLevel--;
                currentEntry += char;
                continue;
            }

            if (this.isEndOfRootLevelEntry(char, nestingLevel, parenLevel)) {
                result.push(currentEntry.trim());
                currentEntry = '';
                continue;
            }

            currentEntry += char;
        }

        result.push(currentEntry.trim());
        return result;
    }

    private static isEndOfArrayOrObject(char: string): boolean {
        return char === ']' || char === '}';
    }

    private static isStartOfArrayOrObject(char: string): boolean {
        return char === '[' || char === '{';
    }

    private static isEndOfRootLevelEntry(char: string, nestingLevel: number, parenLevel: number): boolean {
        return char === ',' && nestingLevel === 0 && parenLevel === 0;
    }

    private static objectToTsString(value: object, currentIndent: number): string {
        const currentSpacing: string = ' '.repeat(currentIndent);
        const nextSpacing: string = ' '.repeat(currentIndent + this.indent);

        const entries: [string, unknown][] = Object.entries(value);
        if (!entries.length) {
            return '{}';
        }
        const props: string = entries
            .map(([key, val]) => `${key}: ${this.stringifyAsTs(val, currentIndent + this.indent)}`)
            .join(`,\n${nextSpacing}`);
        return `{\n${nextSpacing}${props}\n${currentSpacing}}`;
    }

    private static arrayToTsString(value: unknown[], currentIndent: number): string {
        const currentSpacing: string = ' '.repeat(currentIndent);
        const nextSpacing: string = ' '.repeat(currentIndent + this.indent);
        if (!value.length) {
            return '[]';
        }
        const items: string = value.map(item => this.stringifyAsTs(item, currentIndent + this.indent)).join(`,\n${nextSpacing}`);
        return `[\n${nextSpacing}${items}\n${currentSpacing}]`;
    }

    private static functionToTsString(value: Function, currentIndent: number): string {
        const funcString: string = value.toString();
        if (!funcString.includes('__importStar(require(')) {
            return this.formatFunctionBody(funcString, currentIndent);
        }

        const modulePath: string | undefined = funcString.match(/require\(["'`](.*)["'`]\)/)?.[1];
        const component: string | undefined = funcString.match(/m => m\.(\w+)/)?.[1];

        return !modulePath || !component
            ? this.formatFunctionBody(funcString, currentIndent)
            : `() => import('${modulePath}').then(m => m.${component})`;
    }

    private static stringToTsString(value: string): string {
        if (this.isCustomTsString(value)) {
            return customTsValueToString[value];
        }
        // a template literal stays as it is, any other string is quoted, with its single quotes escaped
        return /^`.*`$/.test(value) ? value : `'${value.replaceAll('\'', '\\\'')}'`;
    }

    private static isCustomTsString(value: string): value is CustomTsValues {
        return value in customTsValueToString;
    }

    private static isCustomTsValue(value: string): boolean {
        return Object.values(customTsValueToString).includes(value);
    }
}