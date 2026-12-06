/* eslint-disable jsdoc/require-jsdoc */
import { AngularJson } from '../../angular';
import { DEV_DOCKER_COMPOSE_FILE_NAME, LOCAL_DOCKER_COMPOSE_FILE_NAME, PROD_DOCKER_COMPOSE_FILE_NAME, STAGE_DOCKER_COMPOSE_FILE_NAME } from '../../constants';
import { DockerUtilities } from '../../docker';
import { CPUtilities, FsUtilities, JsonUtilities, PathUtilities } from '../../encapsulation';
import { EnvUtilities } from '../../env';
import { EslintUtilities } from '../../eslint';
import { TemplateUtilities } from '../../templates';
import { TsConfigUtilities } from '../../tsconfig';
import { WorkspaceUtilities } from '../../workspace';
import { MockConstants, FileMockConstants, DirMockConstants } from './constants';

// the email the letsencrypt of the compose files of a test workspace would register with
const MOCK_EMAIL: string = 'test@test.com';

export const defaultFilesToMock: (keyof FileMockConstants)[] = [
    'WORKSPACE_JSON',
    'BASE_TS_CONFIG_JSON',
    'ROOT_ESLINT_CONFIG_MJS',
    'THEME_CSS',
    'ENV',
    'ENV_PUBLIC',
    'GLOBAL_ENV_MODEL',
    'ROOT_PACKAGE_JSON',
    'DOCKER_COMPOSE_YAML',
    'DEV_DOCKER_COMPOSE_YAML',
    'LOCAL_DOCKER_COMPOSE_YAML',
    'STAGE_DOCKER_COMPOSE_YAML'
] as const;

export const defaultFoldersToMock: (keyof DirMockConstants)[] = [
    'LIBS_DIR',
    'APPS_DIR',
    'PROJECT_DIR'
] as const;

export abstract class FileMockUtilities {

    private static readonly mockMethodForFile: Record<
        keyof FileMockConstants,
        (mockConstants: MockConstants, entry: keyof MockConstants) => void | Promise<void>
    > = {
        // the compose files of mx init, with their traefik, so that a test can start what it generated
        DOCKER_COMPOSE_YAML: async () => await DockerUtilities.createComposeFile(PROD_DOCKER_COMPOSE_FILE_NAME, MOCK_EMAIL),
        DEV_DOCKER_COMPOSE_YAML: async () => await DockerUtilities.createComposeFile(DEV_DOCKER_COMPOSE_FILE_NAME, MOCK_EMAIL),
        LOCAL_DOCKER_COMPOSE_YAML: async () => await DockerUtilities.createComposeFile(LOCAL_DOCKER_COMPOSE_FILE_NAME, MOCK_EMAIL),
        STAGE_DOCKER_COMPOSE_YAML: async () => await DockerUtilities.createComposeFile(STAGE_DOCKER_COMPOSE_FILE_NAME, MOCK_EMAIL),
        ANGULAR_ESLINT_CONFIG_MJS: this.createEmptyFile,
        ANGULAR_PACKAGE_JSON: this.createAngularPackageJson,
        ANGULAR_APP_COMPONENT_TS: this.createAppComponentTsFile,
        ANGULAR_APP_COMPONENT_HTML: this.createEmptyFile,
        ANGULAR_APP_ROUTES_TS: this.createAppRoutesTs,
        ANGULAR_ROUTES_TS: this.createEmptyFile,
        ANGULAR_APP_ROUTES_SERVER_TS: this.createAppRoutesServerTs,
        ANGULAR_SERVER_ROUTES_TS: this.createEmptyFile,
        ANGULAR_APP_CONFIG_TS: this.createAppConfig,
        ANGULAR_APP_CONFIG_SERVER_TS: this.createAppConfigServer,
        ANGULAR_JSON: this.createAngularJson,
        ANGULAR_ENVIRONMENT_MODEL: this.createEmptyFile,
        ANGULAR_ENVIRONMENT: this.createEmptyFile,
        TS_LIBRARY_PACKAGE_JSON: this.createEmptyFile,
        ROOT_PACKAGE_JSON: this.createRootPackageJson,
        ENV: this.createEnv,
        ENV_PUBLIC: this.createEnvPublic,
        GLOBAL_ENV_MODEL: this.createGlobalEnvModel,
        WORKSPACE_JSON: WorkspaceUtilities.createConfig,
        BASE_TS_CONFIG_JSON: TsConfigUtilities.createBaseTsConfig,
        ROOT_ESLINT_CONFIG_MJS: EslintUtilities.setupRootEslint,
        THEME_CSS: async () => await TemplateUtilities.write('workspace', PathUtilities.resolve('.'), {})
    };

    static async setup(
        mockConstants: MockConstants,
        filesToMock: (keyof FileMockConstants)[] = defaultFilesToMock,
        contentOverrides: Partial<Record<keyof FileMockConstants, string | string[]>> = {},
        foldersToMock: (keyof DirMockConstants)[] = defaultFoldersToMock
    ): Promise<void> {
        await FsUtilities.rm(mockConstants.PROJECT_DIR);
        CPUtilities['cwd'] = mockConstants.PROJECT_DIR;
        await this.mockFolders(foldersToMock, mockConstants);
        await this.mockFiles(filesToMock, contentOverrides, mockConstants);
    }

    private static async mockFolders(foldersToMock: (keyof DirMockConstants)[], mockConstants: MockConstants): Promise<void> {
        for (const entry of foldersToMock) {
            await FsUtilities.mkdir(mockConstants[entry], true);
        }
    }

    private static async mockFiles(
        filesToMock: (keyof FileMockConstants)[],
        contentOverrides: Partial<Record<keyof FileMockConstants, string | string[]>>,
        mockConstants: MockConstants
    ): Promise<void> {
        for (const entry of filesToMock) {
            const hasContentOverride: boolean = Object.keys(contentOverrides).includes(entry);
            const content: string | string[] | undefined = hasContentOverride
                ? contentOverrides[entry]
                : undefined;
            await this.mockFile(mockConstants, entry, hasContentOverride, content);
        }
    }

    private static async mockFile(
        mockConstants: MockConstants,
        entry: keyof FileMockConstants,
        hasContentOverride: boolean,
        content: string | string[] = ''
    ): Promise<void> {
        if (hasContentOverride) {
            await FsUtilities.createFile(PathUtilities.resolve(mockConstants[entry]), content, true);
            return;
        }
        await this.mockMethodForFile[entry](mockConstants, entry);
    }

    private static async createEmptyFile(mockConstants: MockConstants, entry: keyof MockConstants): Promise<void> {
        await FsUtilities.createFile(PathUtilities.resolve(mockConstants[entry]), '', true);
    }

    private static async createAngularJson(mockConstants: MockConstants): Promise<void> {
        const data: AngularJson = {
            $schema: '',
            version: 1,
            newProjectRoot: '',
            projects: {
                website: {
                    projectType: 'application',
                    schematics: {
                        '@schematics/angular:component': {
                            style: 'css',
                            type: 'component'
                        },
                        '@schematics/angular:service': {
                            type: 'service'
                        },
                        '@schematics/angular:pipe': {
                            typeSeparator: '.'
                        },
                        '@schematics/angular:guard': {
                            typeSeparator: '.'
                        }
                    },
                    root: '',
                    sourceRoot: 'src',
                    prefix: 'app'
                }
            }
        };
        await FsUtilities.createFile(mockConstants.ANGULAR_JSON, JsonUtilities.stringify(data));
    }

    private static async createAngularPackageJson(mockConstants: MockConstants): Promise<void> {
        await FsUtilities.createFile(mockConstants.ANGULAR_PACKAGE_JSON, '{}', true);
    }

    private static async createRootPackageJson(mockConstants: MockConstants): Promise<void> {
        await FsUtilities.createFile(mockConstants.ROOT_PACKAGE_JSON, [
            '{',
            '    "name": "sandbox",',
            '    "version": "1.0.0",',
            '    "main": "index.js",',
            '    "scripts": {',
            '        "test": "echo \\\"Error: no test specified\\\" && exit 1"',
            '    },',
            '    "keywords": [],',
            '    "author": "",',
            '    "license": "ISC",',
            '    "description": "",',
            '    "devDependencies": {',
            '        "autoprefixer": "^10.4.21",',
            '        "eslint": "^9.25.1",',
            '        "@service-soft/eslint-config": "^2.2.2",',
            '        "postcss": "^8.5.3",',
            '        "tailwindcss": "^4.1.4"',
            '    },',
            '    "workspaces": [',
            '        "apps/*",',
            '        "libs/*"',
            '    ]',
            '}'
        ], true);
    }

    private static async createAppComponentTsFile(mockConstants: MockConstants): Promise<void> {
        await FsUtilities.createFile(mockConstants.ANGULAR_APP_COMPONENT_TS, [
            'import { Component } from \'@angular/core\';',
            'import { RouterOutlet } from \'@angular/router\';',
            '',
            '@Component({',
            '\tselector: \'app-root\',',
            '\tstandalone: true,',
            '\timports: [RouterOutlet],',
            '\ttemplateUrl: \'./app.html\',',
            '\tstyleUrl: \'./app.css\'',
            '})',
            'export class AppComponent {}'
        ], true);
    }

    private static async createAppRoutesTs(mockConstants: MockConstants): Promise<void> {
        await FsUtilities.createFile(mockConstants.ANGULAR_APP_ROUTES_TS, [
            'import { Routes } from \'@angular/router\';',
            '',
            'export const routes: Routes = [];'
        ], true);
    }

    private static async createAppRoutesServerTs(mockConstants: MockConstants): Promise<void> {
        await FsUtilities.createFile(mockConstants.ANGULAR_APP_ROUTES_SERVER_TS, [
            'import { RenderMode, ServerRoute } from \'@angular/ssr\';',
            '',
            'export const serverRoutes: ServerRoute[] = [',
            '\t{',
            '\t\tpath: \'**\',',
            '\t\trenderMode: RenderMode.Prerender',
            '\t}',
            '];'
        ], true);
    }

    private static async createAppConfig(mockConstants: MockConstants): Promise<void> {
        await FsUtilities.createFile(mockConstants.ANGULAR_APP_CONFIG_TS, [
            'import { ApplicationConfig, provideZoneChangeDetection } from \'@angular/core\';',
            'import { provideClientHydration, withEventReplay } from \'@angular/platform-browser\';',
            'import { provideRouter } from \'@angular/router\';',
            '',
            'import { routes } from \'./app.routes\';',
            '',
            'export const appConfig: ApplicationConfig = {',
            '\tproviders: [',
            '\t\tprovideZoneChangeDetection({ eventCoalescing: true }),',
            '\t\tprovideRouter(routes),',
            '\t\tprovideClientHydration(withEventReplay())',
            '\t]',
            '};'
        ], true);
    }

    private static async createAppConfigServer(mockConstants: MockConstants): Promise<void> {
        await FsUtilities.createFile(mockConstants.ANGULAR_APP_CONFIG_SERVER_TS, [
            'import { mergeApplicationConfig, ApplicationConfig } from \'@angular/core\';',
            'import { provideServerRendering, withRoutes } from \'@angular/ssr\';',
            '',
            'import { appConfig } from \'./app.config\';',
            'import { serverRoutes } from \'./app.routes.server\';',
            '',
            'const serverConfig: ApplicationConfig = {',
            '\tproviders: [provideServerRendering(withRoutes(serverRoutes))]',
            '};',
            '',
            'export const config: ApplicationConfig = mergeApplicationConfig(appConfig, serverConfig);'
        ], true);
    }

    private static async createGlobalEnvModel(): Promise<void> {
        // the files mocked by default are the ones of a workspace with stage
        await EnvUtilities['createGlobalEnvironmentModel'](true);
    }

    private static async createEnv(mockConstants: MockConstants): Promise<void> {
        await FsUtilities.createFile(
            mockConstants.ENV,
            ['basic_auth_user=user', 'basic_auth_password=password']
        );
    }

    private static async createEnvPublic(mockConstants: MockConstants): Promise<void> {
        await FsUtilities.createFile(
            mockConstants.ENV_PUBLIC,
            ['prod_root_domain=test.com', 'stage_root_domain=test-staging.com']
        );
    }
}