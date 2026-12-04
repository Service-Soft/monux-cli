import { describe, expect, test } from '@jest/globals';

import { LocalizationUtilities } from './localization.utilities';

describe('LocalizationUtilities', () => {
    test('resolveFurtherDevServerUrls is the dev server of each language after the first', () => {
        expect(LocalizationUtilities.resolveFurtherDevServerUrls(4201, 3)).toEqual(['http://localhost:14201', 'http://localhost:24201']);
    });

    test('resolveFurtherDevServerUrls is none for a single language', () => {
        expect(LocalizationUtilities.resolveFurtherDevServerUrls(4201, 1)).toEqual([]);
    });
});
