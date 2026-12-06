import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';

import { FileMockUtilities, getMockConstants, MAX_ADD_TIME, MockConstants, inquireMock } from '../../__testing__';
import { GIT_IGNORE_FILE_NAME, STAGE_DOCKER_COMPOSE_FILE_NAME } from '../../constants';
import { TRAEFIK_BASIC_AUTH_FILE_NAME } from '../../docker/docker-traefik.utilities';
import { FsUtilities, InquirerUtilities, PathUtilities } from '../../encapsulation';
import { DefaultEnvKeys } from '../../env';
import { InitCommand } from './init.command';

const mockConstants: MockConstants = getMockConstants('init-command');

describe('InitCommand', () => {
    beforeEach(async () => {
        await FileMockUtilities.setup(mockConstants, []);
        InquirerUtilities['inquire'] = jest.fn(inquireMock({
            prodRootDomain: 'test.com',
            hasStage: true,
            stageRootDomain: 'test-staging.com',
            email: 'user@test.com',
            setupGithubActions: true
        }));
    });

    test('should run', async () => {
        const command: InitCommand = new InitCommand();
        await command.start(['i']);

        // the workflow runs on the Node the workspace is built for, rather than on what the runner has
        const workflow: string = await FsUtilities.readFile(PathUtilities.resolve(mockConstants.GITHUB_WORKFLOW_DIR, 'main.yml'));
        expect(workflow).toContain('uses: actions/setup-node@v4');
        expect(workflow).toMatch(/node-version: '?24'?\n/);
        expect(workflow.indexOf('setup-node')).toBeLessThan(workflow.indexOf('npm ci'));

        expect(await FsUtilities.exists(mockConstants.STAGE_DOCKER_COMPOSE_YAML)).toBe(true);
        expect(await FsUtilities.readFile(mockConstants.ENV_PUBLIC)).toContain(`${DefaultEnvKeys.STAGE_ROOT_DOMAIN}=test-staging.com`);
        expect(await FsUtilities.readFile(mockConstants.GLOBAL_ENV_MODEL)).toContain(`'${STAGE_DOCKER_COMPOSE_FILE_NAME}'`);
    }, MAX_ADD_TIME);

    test('initializes a workspace without stage', async () => {
        // no answer for the root domain of stage, as it is not asked
        InquirerUtilities['inquire'] = jest.fn(inquireMock({
            prodRootDomain: 'test.com',
            hasStage: false,
            email: 'user@test.com',
            setupGithubActions: false
        }));
        const command: InitCommand = new InitCommand();
        await command.start(['i']);

        expect(await FsUtilities.exists(mockConstants.STAGE_DOCKER_COMPOSE_YAML)).toBe(false);
        expect(await FsUtilities.exists(mockConstants.DOCKER_COMPOSE_YAML)).toBe(true);
        expect(await FsUtilities.readFile(mockConstants.ENV)).toBe('');
        expect(await FsUtilities.readFile(mockConstants.ENV_PUBLIC)).toBe(`${DefaultEnvKeys.PROD_ROOT_DOMAIN}=test.com`);

        const model: string = await FsUtilities.readFile(mockConstants.GLOBAL_ENV_MODEL);
        expect(model).not.toContain(STAGE_DOCKER_COMPOSE_FILE_NAME);
        expect(model).not.toContain(DefaultEnvKeys.STAGE_ROOT_DOMAIN);
        expect(model).not.toContain(DefaultEnvKeys.BASIC_AUTH_USER);
        expect(model).not.toContain(DefaultEnvKeys.BASIC_AUTH_PASSWORD);

        const gitIgnore: string[] = await FsUtilities.readFileLines(PathUtilities.resolve(mockConstants.PROJECT_DIR, GIT_IGNORE_FILE_NAME));
        expect(gitIgnore).not.toContain(TRAEFIK_BASIC_AUTH_FILE_NAME);
    }, MAX_ADD_TIME);

    afterEach(() => {
        jest.restoreAllMocks();
    });
});