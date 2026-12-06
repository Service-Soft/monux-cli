import { describe, beforeEach, jest, test, afterEach, expect } from '@jest/globals';

import { defaultFilesToMock, FileMockUtilities, getMockConstants, MAX_INSTANT_TIME, MockConstants, inquireMock } from '../../__testing__';
import { InquirerUtilities } from '../../encapsulation';
import { PrepareCommand } from './prepare.command';

const mockConstants: MockConstants = getMockConstants('prepare-command');

describe('PrepareCommand', () => {
    beforeEach(async () => {
        await FileMockUtilities.setup(mockConstants);
        InquirerUtilities['inquire'] = jest.fn(inquireMock({
            fileName: 'dev.docker-compose.yaml'
        }));
    });

    test('should run', async () => {
        const command: PrepareCommand = new PrepareCommand();
        await command.start(['p']);
        expect(true).toEqual(true);
    }, MAX_INSTANT_TIME);

    test('offers stage only to a workspace that has it', async () => {
        await FileMockUtilities.setup(mockConstants, defaultFilesToMock.filter(f => f !== 'STAGE_DOCKER_COMPOSE_YAML'));
        const inquire: jest.Mock<ReturnType<typeof inquireMock>> = jest.fn(inquireMock({ fileName: 'dev.docker-compose.yaml' }));
        InquirerUtilities['inquire'] = inquire;

        const command: PrepareCommand = new PrepareCommand();
        await command.start(['p']);
        expect(inquire.mock.calls[0][0].choices).toEqual([
            { name: 'dev', value: 'dev.docker-compose.yaml' },
            { name: 'local', value: 'local.docker-compose.yaml' },
            { name: 'prod', value: 'docker-compose.yaml' }
        ]);
    }, MAX_INSTANT_TIME);

    afterEach(() => {
        jest.restoreAllMocks();
    });
});