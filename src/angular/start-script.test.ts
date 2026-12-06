import { beforeEach, describe, expect, test } from '@jest/globals';

import { getMockConstants, MAX_GEN_CODE_TIME, MockConstants } from '../__testing__';
import { CPUtilities, FsUtilities, JsonUtilities, Path, PathUtilities } from '../encapsulation';
import { TemplateUtilities } from '../templates';
import { LocalizationUtilities } from './localization.utilities';

const mockConstants: MockConstants = getMockConstants('start-script');
const websitePath: Path = PathUtilities.resolve(mockConstants.PROJECT_DIR, 'website');
const startScriptPath: Path = PathUtilities.resolve(websitePath, 'scripts', 'start.mjs');

// the start scripts of the languages, with a process in place of the dev server that writes what it serves
async function createPackageJson(scripts: Record<string, string>): Promise<void> {
    await FsUtilities.createFile(PathUtilities.resolve(websitePath, 'package.json'), JsonUtilities.stringify({ name: 'website', scripts }));
}

async function writeTemplate(codes: string[]): Promise<void> {
    await TemplateUtilities.write(
        'angular',
        websitePath,
        { name: 'website', ...LocalizationUtilities.resolveTemplatePlaceholders(LocalizationUtilities.resolveLanguages(codes)) },
        { multilingual: codes.length > 1 }
    );
}

describe('start.mjs of the angular template', () => {
    beforeEach(async () => {
        await FsUtilities.rm(websitePath);
    });

    test('a project of one language gets none, its "npm start" is the dev server', async () => {
        await writeTemplate(['en']);
        expect(await FsUtilities.exists(startScriptPath)).toBe(false);
    }, MAX_GEN_CODE_TIME);

    test('starts the dev server of every language, or the ones given, each line named by its language', async () => {
        await writeTemplate(['en', 'de']);
        // they keep serving for a while, as the first one to stop stops the others
        await createPackageJson({
            'start:en': 'node -e "console.log(\'serving en\'); setTimeout(() => {}, 2000)"',
            'start:de': 'node -e "console.log(\'serving de\'); setTimeout(() => {}, 2000)"'
        });

        const output: string = await CPUtilities.resolveOutput(`node ${startScriptPath}`);
        expect(output.split('\n').toSorted()).toEqual(['[de] serving de', '[en] serving en']);

        expect(await CPUtilities.resolveOutput(`node ${startScriptPath} de`)).toBe('[de] serving de');
        await expect(CPUtilities.resolveOutput(`node ${startScriptPath} fr`))
            .rejects.toThrow('No dev server for fr. The languages are en, de');
    }, MAX_GEN_CODE_TIME);

    test('stops every dev server when one of them stops, with its exit code', async () => {
        await writeTemplate(['en', 'de']);
        await createPackageJson({
            'start:en': 'node -e "process.exit(3)"',
            // a dev server that would run until it is stopped, behind a shell that does not hand over to it,
            // so stopping npm alone leaves it running
            'start:de': 'node -e "setInterval(() => {}, 1000)"; true'
        });

        await expect(CPUtilities.resolveOutput(`node ${startScriptPath}`, MAX_GEN_CODE_TIME / 2))
            .rejects.toMatchObject({ code: 3 });
    }, MAX_GEN_CODE_TIME);

    test('validatePorts refuses a port whose last language would be above the highest port', () => {
        expect(() => LocalizationUtilities.validatePorts(4200, 7)).not.toThrow();
        expect(() => LocalizationUtilities.validatePorts(55_536, 2))
            .toThrow('The port needs to be at most 55535, or the project needs fewer languages');
    });
});