import { AddType } from '../commands/add/models/add-type.enum';
import { DEV_DOCKER_COMPOSE_FILE_NAME, ENV_FILE_NAME, ENV_PUBLIC_FILE_NAME, ENVIRONMENT_MODEL_TS_FILE_NAME, ENVIRONMENT_TS_FILE_NAME, GLOBAL_ENVIRONMENT_MODEL_FILE_NAME, LOCAL_DOCKER_COMPOSE_FILE_NAME, PROD_DOCKER_COMPOSE_FILE_NAME, STAGE_DOCKER_COMPOSE_FILE_NAME } from '../constants';
import { DockerComposeFileName } from '../docker';
import { FileLine, FsUtilities, JsonUtilities, PathUtilities, Path } from '../encapsulation';
import { ParseObjectResult, TsUtilities } from '../ts';
import { KeyValue, OmitStrict } from '../types';
import { filterAsync } from '../utilities';
import { WorkspaceProject, WorkspaceUtilities } from '../workspace';
import { DefaultEnvKeys } from './default-environment-keys';
import { EnvironmentVariableKey } from './environment-variable-key.model';
import { RUNTIME_ENVIRONMENT_READERS, SERVER_PROJECT_TYPES } from './runtime-environment-readers';

/**
 * The possible types an environment variable can have.
 */
type EnvValue = string | number | boolean | undefined;

/**
 * Definition for variable keys, split into static and calculated.
 */
type VariableKeys = {
    /**
     * All static variable keys.
     */
    static: EnvironmentVariableKey[] | undefined,
    /**
     * All calculated variable keys.
     */
    calculated: EnvironmentVariableKey[] | undefined
};

/**
 * The full data of an environment variable.
 */
export type EnvVariable = {
    /**
     * The key of the environment variable.
     */
    key: EnvironmentVariableKey,
    /**
     * The actual value of the variable.
     */
    value: EnvValue,
    /**
     * Whether or not the environment variable is required.
     */
    required: boolean,
    /**
     * The type of the environment variable.
     */
    type: 'string' | 'number' | 'boolean'
};

/**
 * The full data of an calculated environment variable.
 */
export type CalculatedEnvVariable = OmitStrict<EnvVariable, 'value'> & {
    /**
     * The value function used to calculate the actual value.
     */
    value: (env: Record<string, EnvValue>, fileName: DockerComposeFileName) => EnvValue
};

/**
 * Possible validation error messages for environment variables.
 */
export enum EnvValidationErrorMessage {
    FILE_DOES_NOT_EXIST = 'File does not exist',
    REQUIRED = 'should not be empty',
    REQUIRED_WHERE_DEPLOYED = 'should not be empty on stage and prod',
    NUMBER = 'should be a valid number',
    BOOLEAN = 'should be a valid boolean'
}

// the optional variables a workspace that defines them needs where it is deployed, and a machine of a developer does
// without: the mail server, which a zibri api sends its mails with only on stage and prod, see SENDS_MAILS in its env.ts.
// Its user and password stay optional, as a mail server may take mails without them
const REQUIRED_WHERE_DEPLOYED_KEYS: EnvironmentVariableKey[] = [DefaultEnvKeys.WEBSERVER_MAIL_HOST, DefaultEnvKeys.WEBSERVER_MAIL_PORT];

// the case for stage.docker-compose.yaml in a calculation of the global environment model: with the comment line above
// it, which is the eslint-disable of that line, and with its block, unless it falls through to the next case
const STAGE_CALCULATION_CASE: RegExp = /(\n[\t ]*\/\/[^\n]*)?\n([\t ]*)case 'stage\.docker-compose\.yaml':( \{\n[\s\S]*?\n\2\})?/g;

/**
 * Provides functionality around handling environment variables.
 */
export abstract class EnvUtilities {

    /**
     * Builds the environment files based on the model and the root .env file.
     * @param fileName - The docker compose file to build the variables for.
     * @param rootDir - The directory of the Monux monorepo.
     */
    static async buildEnvironmentFiles(fileName: DockerComposeFileName, rootDir: string): Promise<void> {
        // the apps that declare the values they read. One without, like Nextcloud, gets its values from its compose service
        const apps: WorkspaceProject[] = await filterAsync(
            await WorkspaceUtilities.getProjects('apps', rootDir),
            a => FsUtilities.exists(PathUtilities.resolve(a.path, 'src', 'environment', ENVIRONMENT_MODEL_TS_FILE_NAME))
        );
        await Promise.all(apps.map(a => this.buildEnvironmentFileForApp(a, true, fileName, rootDir)));
    }

    /**
     * Builds an environment file for the provided app.
     * @param app - The app to build the environment file for.
     * @param failOnMissingVariable - Whether or not the build should fail when a variable is missing.
     * @param fileName - The docker compose file to build the variables for.
     * @param rootDir - The directory of the Monux monorepo.
     */
    static async buildEnvironmentFileForApp(
        app: WorkspaceProject,
        failOnMissingVariable: boolean,
        fileName: DockerComposeFileName,
        rootDir: string
    ): Promise<void> {
        const environmentFolder: string = PathUtilities.resolve(app.path, 'src', 'environment');
        const variableKeys: EnvironmentVariableKey[] = await this.getProjectVariableKeys(
            PathUtilities.resolve(environmentFolder, ENVIRONMENT_MODEL_TS_FILE_NAME)
        );

        await FsUtilities.rm(PathUtilities.resolve(environmentFolder, ENVIRONMENT_TS_FILE_NAME));
        await this.createProjectEnvironmentFile(app.path, variableKeys, failOnMissingVariable, fileName, rootDir);
    }

    /**
     * Adds a variable key to a project.
     * @param name - The name of the project to add the key to.
     * @param environmentModelPath - The path of the projects environment model.
     * @param variable - The variable to add.
     * @param failOnMissingVariable - Whether or not the build should fail when a variable is missing.
     * @param rootDir - The directory of the Monux monorepo.
     */
    static async addProjectVariableKey(
        name: string,
        environmentModelPath: Path,
        variable: EnvironmentVariableKey,
        failOnMissingVariable: boolean,
        rootDir: string
    ): Promise<void> {
        const lines: string[] = await FsUtilities.readFileLines(environmentModelPath);
        const firstLine: FileLine = await FsUtilities.findLineWithContent(lines, 'defineVariables(');

        // eslint-disable-next-line sonar/no-duplicate-string
        const oldValue: string = firstLine.content.includes('defineVariables([]') ? 'defineVariables([]' : 'defineVariables([';
        // eslint-disable-next-line stylistic/max-len
        const newValue: string = firstLine.content.includes('defineVariables([]') ? `defineVariables(['${variable}']` : `defineVariables(['${variable}', `;
        await FsUtilities.replaceInFile(environmentModelPath, oldValue, newValue);

        const app: WorkspaceProject = await WorkspaceUtilities.findProjectOrFail(name, rootDir);
        await this.buildEnvironmentFileForApp(app, failOnMissingVariable, 'dev.docker-compose.yaml', rootDir);
    }

    private static async getProjectVariableKeys(environmentModelPath: Path): Promise<EnvironmentVariableKey[]> {
        const lines: string[] = await FsUtilities.readFileLines(environmentModelPath);
        const firstLine: FileLine = await FsUtilities.findLineWithContent(lines, 'defineVariables(');
        const lastLine: FileLine = await FsUtilities.findLineWithContent(lines, ']', firstLine.index);
        if (firstLine.index === lastLine.index) {
            const content: string = firstLine.content.split('defineVariables([')[1].split(']')[0];
            const tsArrayString: string = `[${content}]`;
            return await JsonUtilities.parseAsTs(tsArrayString);
        }
        const contentLines: FileLine[] = FsUtilities.getFileLines(lines, firstLine.index + 1, lastLine.index - 1);
        const contentString: string = `[\n${contentLines.map(l => l.content).join('\n')}\n]`;
        return await JsonUtilities.parseAsTs(contentString);
    }

    /**
     * Sets up environment variables inside a project.
     * @param projectPath - The path to the project root.
     * @param disableCommentRule - Whether or not "eslint-disable jsdoc/require-jsdoc" needs to be at the start of the model.
     */
    static async setupProjectEnvironment(projectPath: string, disableCommentRule: boolean): Promise<void> {
        await FsUtilities.createFile(
            PathUtilities.resolve(projectPath, 'src', 'environment', ENVIRONMENT_MODEL_TS_FILE_NAME),
            [
                // eslint-disable-next-line stylistic/max-len
                (disableCommentRule ? '/* eslint-disable jsdoc/require-jsdoc */\n' : '') + 'import { GlobalEnvironment } from \'../../../../global-environment.model\';',
                '',
                '// eslint-disable-next-line typescript/typedef, unusedImports/no-unused-vars',
                'const variables = defineVariables([] as const);',
                '',
                'export type Environment = {',
                '\t[key in (typeof variables)[number]]: GlobalEnvironment[key];',
                '};',
                '',
                'function defineVariables<T extends (keyof GlobalEnvironment)[]>(keys: readonly [...T]): readonly [...T] {',
                '\treturn keys;',
                '}'
            ]
        );
        await this.createProjectEnvironmentFile(projectPath, [], true, 'dev.docker-compose.yaml', '.');
    }

    private static async createProjectEnvironmentFile(
        projectPath: string,
        variableKeys: EnvironmentVariableKey[],
        failOnMissingVariable: boolean,
        fileName: DockerComposeFileName,
        rootDir: string
    ): Promise<void> {
        const variables: EnvVariable[] = await this.getEnvVariables(variableKeys, failOnMissingVariable, fileName, rootDir);
        const environmentTsPath: Path = PathUtilities.resolve(projectPath, 'src', 'environment', ENVIRONMENT_TS_FILE_NAME);
        const type: AddType | undefined = await WorkspaceUtilities.findProjectType(PathUtilities.getName(projectPath), rootDir);
        if (type == undefined || !SERVER_PROJECT_TYPES.includes(type)) {
            await FsUtilities.createFile(
                environmentTsPath,
                [
                    '/* eslint-disable cspell/spellchecker */',
                    'import { Environment } from \'./environment.model\';',
                    '',
                    `export const environment: Environment = {${variables.map(v => this.stringifyEnvKeyValue(v)).join(',')}\n};`
                ]
            );
            return;
        }
        // a server reads its values when it starts, so that no secret is compiled into its build or its image. A value
        // the .env does not have yet is read all the same: the server then fails at its start naming it, where leaving
        // it out failed its compile against a type that has it
        const unset: EnvVariable[] = await this.findUnsetStaticVariables(variableKeys, variables, rootDir);
        await FsUtilities.createFile(environmentTsPath, this.resolveRuntimeEnvironmentTs([...variables, ...unset]));
        await FsUtilities.rm(PathUtilities.resolve(projectPath, ENV_FILE_NAME));
        await FsUtilities.createFile(PathUtilities.resolve(projectPath, ENV_FILE_NAME), this.resolveDotEnv(variables));
    }

    private static async findUnsetStaticVariables(
        variableKeys: EnvironmentVariableKey[],
        variables: EnvVariable[],
        rootDir: string
    ): Promise<EnvVariable[]> {
        const definitions: OmitStrict<EnvVariable, 'value'>[] = await this.getVariableDefinitions(
            PathUtilities.resolve(rootDir, GLOBAL_ENVIRONMENT_MODEL_FILE_NAME),
            // eslint-disable-next-line sonar/no-duplicate-string
            'StaticGlobalEnvironment = {'
        );
        return definitions
            .filter(d => variableKeys.includes(d.key) && !variables.some(v => v.key === d.key))
            .map(d => ({ ...d, value: undefined }));
    }

    private static resolveRuntimeEnvironmentTs(variables: EnvVariable[]): string[] {
        const readers: Map<string, string[]> = new Map();
        const properties: string[] = variables.map(v => {
            const reader: string = this.resolveRuntimeReader(v);
            readers.set(reader, RUNTIME_ENVIRONMENT_READERS[reader]);
            const values: string = v.key === DefaultEnvKeys.ENV ? ', [\'dev\', \'local\', \'stage\', \'prod\']' : '';
            return `\t${v.key}: ${reader}('${v.key}'${values})`;
        });
        return [
            'import { existsSync, readFileSync } from \'node:fs\';',
            'import { parseEnv } from \'node:util\';',
            '',
            'import { Environment } from \'./environment.model\';',
            '',
            '// written by "mx prepare" next to the project, for the environment it was run for. A container gets the same',
            '// values from docker compose instead, and the file is not part of its image.',
            'if (existsSync(\'.env\')) {',
            '\tfor (const [key, value] of Object.entries(parseEnv(readFileSync(\'.env\', \'utf8\')))) {',
            '\t\t// a variable the environment already sets wins over the file',
            '\t\tprocess.env[key] ??= value;',
            '\t}',
            '}',
            '',
            'export const environment: Environment = {',
            properties.join(',\n'),
            '};',
            ...[...readers.values()].flatMap(lines => ['', ...lines])
        ];
    }

    private static resolveRuntimeReader(variable: EnvVariable): string {
        if (variable.key === DefaultEnvKeys.ENV) {
            return 'readOneOf';
        }
        const optional: string = variable.required ? '' : 'Optional';
        switch (variable.type) {
            case 'string': {
                return `read${optional}String`;
            }
            case 'number': {
                return `read${optional}Number`;
            }
            case 'boolean': {
                return `read${optional}Boolean`;
            }
        }
    }

    private static resolveDotEnv(variables: EnvVariable[]): string[] {
        return variables
            .filter(v => v.value != undefined)
            .map(v => {
                const value: string = String(v.value);
                if (value.includes('\n')) {
                    throw new Error(`The value of the environment variable "${v.key}" needs to be a single line.`);
                }
                // node and docker compose both read a value as it is, unless a "#" makes the rest of it a comment
                // or spaces around it are trimmed. Single quotes keep those, and cannot themselves be escaped.
                if (!/[\s#'"]/.test(value)) {
                    return `${v.key}=${value}`;
                }
                if (value.includes('\'')) {
                    throw new Error(
                        `The value of the environment variable "${v.key}" needs to be without "'" when it holds "#" or spaces.`
                    );
                }
                return `${v.key}='${value}'`;
            });
    }

    private static stringifyEnvKeyValue(v: EnvVariable): string {
        let q: string = '';
        if (
            v.type === 'string'
            || ['dev', 'local', 'stage', 'prod'].includes(v.value as string)
        ) {
            q = '\'';
        }
        return `\n\t${v.key}: ${q}${v.value}${q}`;
    }

    private static async getEnvVariables(
        variableKeys: EnvironmentVariableKey[] | undefined,
        failOnMissingVariable: boolean,
        fileName: DockerComposeFileName,
        rootDir: string
    ): Promise<EnvVariable[]> {
        if (variableKeys != undefined && !variableKeys.length) {
            return [];
        }
        const keys: VariableKeys = await this.splitVariableKeys(variableKeys, failOnMissingVariable, rootDir);
        const staticVariables: EnvVariable[] = await this.getStaticEnvVariables(keys.static, failOnMissingVariable, rootDir);
        const calculatedVariables: EnvVariable[] = await this.getCalculatedEnvVariables(
            keys.calculated,
            failOnMissingVariable,
            fileName,
            rootDir
        );
        return [...staticVariables, ...calculatedVariables];
    }

    private static async splitVariableKeys(
        variableKeys: EnvironmentVariableKey[] | undefined,
        failOnMissingVariable: boolean,
        rootDir: string
    ): Promise<VariableKeys> {
        if (variableKeys == undefined) {
            return { static: undefined, calculated: undefined };
        }
        if (!variableKeys.length) {
            return { static: [], calculated: [] };
        }

        const staticVariableDefinitions: OmitStrict<EnvVariable, 'value'>[] = await this.getVariableDefinitions(
            PathUtilities.resolve(rootDir, GLOBAL_ENVIRONMENT_MODEL_FILE_NAME),
            'StaticGlobalEnvironment = {'
        );
        const calculatedVariableDefinitions: OmitStrict<EnvVariable, 'value'>[] = await this.getVariableDefinitions(
            PathUtilities.resolve(rootDir, GLOBAL_ENVIRONMENT_MODEL_FILE_NAME),
            // eslint-disable-next-line sonar/no-duplicate-string
            'CalculatedGlobalEnvironment = {'
        );
        const res: VariableKeys = { static: [], calculated: [] };
        for (const key of variableKeys) {
            if (staticVariableDefinitions.map(v => v.key).includes(key)) {
                res.static?.push(key);
                continue;
            }
            if (calculatedVariableDefinitions.map(v => v.key).includes(key)) {
                res.calculated?.push(key);
                continue;
            }
            if (failOnMissingVariable) {
                throw new Error(`Unknown environment variable key ${key}`);
            }
        }
        return res;
    }

    // eslint-disable-next-line sonar/cognitive-complexity
    private static async getCalculatedEnvVariables(
        variableKeys: EnvironmentVariableKey[] | undefined,
        failOnMissingVariable: boolean,
        fileName: DockerComposeFileName,
        rootDir: string
    ): Promise<EnvVariable[]> {
        const staticVariables: EnvVariable[] = await this.getStaticEnvVariables(undefined, failOnMissingVariable, rootDir);
        const staticVariableObject: Record<string, EnvValue> = staticVariables.reduce((p, c) => p = { ...p, [c.key]: c.value }, {});

        const calculatedVariableDefinitions: OmitStrict<EnvVariable, 'value'>[] = await this.getVariableDefinitions(
            PathUtilities.resolve(rootDir, GLOBAL_ENVIRONMENT_MODEL_FILE_NAME),
            'CalculatedGlobalEnvironment = {'
        );

        const definition: ParseObjectResult<
            Record<
                string,
                (env: Record<string, EnvValue>, fileName: DockerComposeFileName) => EnvValue
            >
        > = await TsUtilities.getObjectStartingWith(PathUtilities.resolve(rootDir, GLOBAL_ENVIRONMENT_MODEL_FILE_NAME), '> = {');

        const res: EnvVariable[] = [];
        for (const key in definition.result) {
            if (variableKeys != undefined && !variableKeys.includes(key as EnvironmentVariableKey)) {
                continue;
            }

            const calculate: (env: Record<string, EnvValue>, fileName: DockerComposeFileName) => EnvValue = definition.result[key];
            const v: EnvValue = calculate(staticVariableObject, fileName);

            const def: OmitStrict<EnvVariable, 'value'> | undefined = calculatedVariableDefinitions.find(d => d.key === key);
            if (def == undefined) {
                throw new Error(`Could not find definition for variable "${key}"`);
            }
            //                     this allows 0, as that might be a valid value
            if (!def.required && (v == undefined || v === '' || v === 'undefined')) {
                res.push({ key: key as EnvironmentVariableKey, value: undefined, type: def.type, required: def.required });
                continue;
            }
            if (def.type === 'boolean' && (v === 'true' || v === 'false')) {
                res.push({ key: key as EnvironmentVariableKey, value: Boolean(v), type: def.type, required: def.required });
                continue;
            }
            if (def.type === 'number' && !Number.isNaN(Number(v))) {
                res.push({ key: key as EnvironmentVariableKey, value: Number(v), type: def.type, required: def.required });
                continue;
            }
            res.push({ key: key as EnvironmentVariableKey, value: v, type: def.type, required: def.required });
        }
        const foundVariableKeys: string[] = res.map(v => v.key);
        const missingVariable: string | undefined = variableKeys?.find(k => !foundVariableKeys.includes(k));
        if (missingVariable && failOnMissingVariable) {
            throw new Error(`Could not find variable ${missingVariable}`);
        }
        return res;
    }

    // eslint-disable-next-line sonar/cognitive-complexity
    private static async getStaticEnvVariables(
        variableKeys: EnvironmentVariableKey[] | undefined,
        failOnMissingVariable: boolean,
        rootDir: string
    ): Promise<EnvVariable[]> {
        const lines: string[] = [
            ...await FsUtilities.readFileLines(PathUtilities.resolve(rootDir, ENV_FILE_NAME)),
            ...await FsUtilities.readFileLines(PathUtilities.resolve(rootDir, ENV_PUBLIC_FILE_NAME))
        ];
        const staticVariableDefinitions: OmitStrict<EnvVariable, 'value'>[] = await this.getVariableDefinitions(
            PathUtilities.resolve(rootDir, GLOBAL_ENVIRONMENT_MODEL_FILE_NAME),
            'StaticGlobalEnvironment = {'
        );
        const res: EnvVariable[] = [];
        for (const line of lines.filter(l => l.includes('='))) {
            const [key, ...value] = line.split('=');
            if (variableKeys != undefined && !variableKeys.includes(key as EnvironmentVariableKey)) {
                continue;
            }
            const v: EnvValue = value.join('=');
            const def: OmitStrict<EnvVariable, 'value'> | undefined = staticVariableDefinitions.find(d => d.key === key);
            if (def == undefined) {
                throw new Error(`Could not find definition for variable "${key}"`);
            }
            //                     this allows 0, as that might be a valid value
            if (!def.required && (v == undefined || v === '' || v === 'undefined')) {
                res.push({ key: key as EnvironmentVariableKey, value: undefined, type: def.type, required: def.required });
                continue;
            }
            if (def.type === 'boolean' && (v === 'true' || v === 'false')) {
                res.push({ key: key as EnvironmentVariableKey, value: v === 'true', type: def.type, required: def.required });
                continue;
            }
            if (def.type === 'number' && !Number.isNaN(Number(v))) {
                res.push({ key: key as EnvironmentVariableKey, value: Number(v), type: def.type, required: def.required });
                continue;
            }
            res.push({ key: key as EnvironmentVariableKey, value: v, type: def.type, required: def.required });
        }
        // an optional variable without a line is one without a value, as with an empty line: the model says it may be
        // missing, so only a required one fails
        for (const def of staticVariableDefinitions.filter(d => !d.required && variableKeys?.includes(d.key) === true)) {
            if (!res.some(v => v.key === def.key)) {
                res.push({ key: def.key, value: undefined, type: def.type, required: def.required });
            }
        }
        const foundVariableKeys: EnvironmentVariableKey[] = res.map(v => v.key);
        const missingVariable: EnvironmentVariableKey | undefined = variableKeys?.find(k => !foundVariableKeys.includes(k));
        if (missingVariable && failOnMissingVariable) {
            throw new Error(`Could not find variable ${missingVariable}`);
        }
        return res;
    }

    /**
     * Gets the value for the given environment variable.
     * @param variable - The variable to get the value of.
     * @param fileName - The docker compose file to build the variables for.
     * @param rootDir - The directory of the Monux monorepo.
     * @returns The value of the provided variable.
     */
    static async getEnvVariable<T extends EnvValue>(
        variable: EnvironmentVariableKey,
        fileName: DockerComposeFileName,
        rootDir: string
    ): Promise<T> {
        const envValues: EnvVariable[] = await this.getEnvVariables([variable], false, fileName, rootDir);
        if (!envValues.length) {
            throw new Error(`Could not find env value ${variable}`);
        }
        return envValues[0].value as T;
    }

    /**
     * Initializes environment variables inside the monorepo.
     * @param prodRootDomain - The root domain used in prod.
     * @param stageRootDomain - The root domain used on stage, undefined for a workspace without a stage environment.
     * @param basicAuthUser - The basic auth username, only written for a workspace with a stage environment.
     * @param basicAuthPassword - The basic auth password, only written for a workspace with a stage environment.
     */
    static async init(
        prodRootDomain: string,
        stageRootDomain: string | undefined,
        basicAuthUser: string,
        basicAuthPassword: string
    ): Promise<void> {
        await this.createEnvFiles(prodRootDomain, stageRootDomain, basicAuthUser, basicAuthPassword);
        await this.createGlobalEnvironmentModel(stageRootDomain != undefined);
    }

    private static async createGlobalEnvironmentModel(hasStage: boolean): Promise<void> {
        const staticVariableKeys: EnvironmentVariableKey[] = [
            DefaultEnvKeys.PROD_ROOT_DOMAIN,
            ...hasStage ? [DefaultEnvKeys.STAGE_ROOT_DOMAIN, DefaultEnvKeys.BASIC_AUTH_USER, DefaultEnvKeys.BASIC_AUTH_PASSWORD] : []
        ];
        const composeFileNames: DockerComposeFileName[] = [
            PROD_DOCKER_COMPOSE_FILE_NAME,
            DEV_DOCKER_COMPOSE_FILE_NAME,
            LOCAL_DOCKER_COMPOSE_FILE_NAME,
            ...hasStage ? [STAGE_DOCKER_COMPOSE_FILE_NAME] : []
        ];
        const composeFileNameUnion: string = composeFileNames.map(f => `'${f}'`).join(' | ');
        await FsUtilities.createFile(
            PathUtilities.resolve(GLOBAL_ENVIRONMENT_MODEL_FILE_NAME),
            [
                '/**',
                '* Defines all static environment variables that need to be set in the .env-file.',
                '* This is also used by the "mx prepare" command to validate the .env-file and create the project environment.ts files',
                '*/',
                'type StaticGlobalEnvironment = {',
                staticVariableKeys.map(k => `\t${k}: string`).join(',\n'),
                '};',
                '',
                '/**',
                '* Defines all environment variables which should be calculated based on the StaticGlobalEnvironment values.',
                '* This is also used by Monux sometimes, eg. to define baseUrls that consist of',
                // eslint-disable-next-line stylistic/max-len
                '* the subdomain environment variable + baseDomain environment variable + http/https, based on the used docker compose file.',
                '*/',
                'type CalculatedGlobalEnvironment = {',
                `\t${DefaultEnvKeys.ENV}: Env`,
                '};',
                '',
                'export type GlobalEnvironment = StaticGlobalEnvironment & CalculatedGlobalEnvironment;',
                '',
                `type DockerComposeFileName = ${composeFileNameUnion};`,
                // a workspace without stage keeps it as an environment its projects know, as the templates compare with
                // it, such as a website that keeps crawlers out on stage. Nothing calculates it there.
                'type Env = \'dev\' | \'local\' | \'stage\' | \'prod\';',
                '',
                '/**',
                '* Defines how the CalculatedGlobalEnvironment values should be calculated.',
                '* This is used by the "mx prepare" command.',
                '* DON\'T CHANGE THE NAME ("calculationSchemaFor") OR FORMATTING. Otherwise Monux might not be able to detect it.',
                '*/',
                'const calculationSchemaFor: Record<',
                '\tkeyof CalculatedGlobalEnvironment,',
                // eslint-disable-next-line stylistic/max-len
                '\t(env: StaticGlobalEnvironment, fileName: DockerComposeFileName) => CalculatedGlobalEnvironment[keyof CalculatedGlobalEnvironment]',
                '> = {',
                `\t${DefaultEnvKeys.ENV}: (env, fileName) => {`,
                '\t\tswitch (fileName) {',
                `\t\t\tcase '${DEV_DOCKER_COMPOSE_FILE_NAME}': {`,
                '\t\t\t\treturn \'dev\';',
                '\t\t\t}',
                `\t\t\tcase '${LOCAL_DOCKER_COMPOSE_FILE_NAME}': {`,
                '\t\t\t\treturn \'local\';',
                '\t\t\t}',
                ...hasStage
                    ? [
                        `\t\t\tcase '${STAGE_DOCKER_COMPOSE_FILE_NAME}': {`,
                        '\t\t\t\treturn \'stage\';',
                        '\t\t\t}'
                    ]
                    : [],
                `\t\t\tcase '${PROD_DOCKER_COMPOSE_FILE_NAME}': {`,
                '\t\t\t\treturn \'prod\';',
                '\t\t\t}',
                '\t\t}',
                '\t}',
                '};'
            ]
        );
    }

    private static async createEnvFiles(
        prodRootDomain: string,
        stageRootDomain: string | undefined,
        basicAuthUser: string,
        basicAuthPassword: string
    ): Promise<void> {
        // the basic auth is the one of stage, so a workspace without stage starts with an empty .env
        await FsUtilities.createFile(
            PathUtilities.resolve(ENV_FILE_NAME),
            stageRootDomain == undefined
                ? []
                : [`${DefaultEnvKeys.BASIC_AUTH_USER}=${basicAuthUser}`, `${DefaultEnvKeys.BASIC_AUTH_PASSWORD}=${basicAuthPassword}`]
        );
        await FsUtilities.createFile(PathUtilities.resolve(ENV_PUBLIC_FILE_NAME), [
            `${DefaultEnvKeys.PROD_ROOT_DOMAIN}=${prodRootDomain}`,
            ...stageRootDomain == undefined ? [] : [`${DefaultEnvKeys.STAGE_ROOT_DOMAIN}=${stageRootDomain}`]
        ]);
    }

    /**
     * Validates the .env files for the environment of a docker compose file.
     * @param rootDir - The directory of the Monux monorepo.
     * @param fileName - The docker compose file the environment is for, as stage and prod need more than the others.
     * @returns An array of error messages mapped to the keys that caused them.
     */
    static async validate(rootDir: string, fileName: DockerComposeFileName): Promise<KeyValue<EnvValidationErrorMessage>[]> {
        const isDeployment: boolean = fileName === STAGE_DOCKER_COMPOSE_FILE_NAME || fileName === PROD_DOCKER_COMPOSE_FILE_NAME;
        if (!await FsUtilities.exists(PathUtilities.resolve(rootDir, ENV_FILE_NAME))) {
            return [
                {
                    key: ENV_FILE_NAME,
                    value: EnvValidationErrorMessage.FILE_DOES_NOT_EXIST
                }
            ];
        }
        if (!await FsUtilities.exists(PathUtilities.resolve(rootDir, ENV_PUBLIC_FILE_NAME))) {
            return [
                {
                    key: ENV_PUBLIC_FILE_NAME,
                    value: EnvValidationErrorMessage.FILE_DOES_NOT_EXIST
                }
            ];
        }

        const envValues: EnvVariable[] = await this.getStaticEnvVariables(undefined, true, rootDir);

        const staticVariableDefinitions: OmitStrict<EnvVariable, 'value'>[] = await this.getVariableDefinitions(
            PathUtilities.resolve(rootDir, GLOBAL_ENVIRONMENT_MODEL_FILE_NAME),
            'StaticGlobalEnvironment = {'
        );

        const res: KeyValue<EnvValidationErrorMessage>[] = [];
        for (const d of staticVariableDefinitions) {
            const foundValue: EnvValue | undefined = envValues.find(v => v.key === d.key)?.value;
            const error: EnvValidationErrorMessage | undefined = this.resolveValidationError(d, foundValue, isDeployment);
            if (error != undefined) {
                res.push({ key: d.key, value: error });
            }
        }
        return res;
    }

    private static resolveValidationError(
        definition: OmitStrict<EnvVariable, 'value'>,
        value: EnvValue | undefined,
        isDeployment: boolean
    ): EnvValidationErrorMessage | undefined {
        const isEmpty: boolean = value == undefined || value === '' || value === 'undefined';
        if (definition.required && isEmpty) {
            return EnvValidationErrorMessage.REQUIRED;
        }
        if (isDeployment && isEmpty && REQUIRED_WHERE_DEPLOYED_KEYS.includes(definition.key)) {
            return EnvValidationErrorMessage.REQUIRED_WHERE_DEPLOYED;
        }
        // an optional variable without a value, like the mail server of a workspace that sends no mails, has no
        // type to check
        if (isEmpty) {
            return undefined;
        }
        if (definition.type === 'number' && typeof value !== 'number') {
            return EnvValidationErrorMessage.NUMBER;
        }
        return definition.type === 'boolean' && typeof value !== 'boolean' ? EnvValidationErrorMessage.BOOLEAN : undefined;
    }

    private static async getVariableDefinitions(
        globalEnvModelPath: Path,
        firstLineIdentifier: 'StaticGlobalEnvironment = {' | 'CalculatedGlobalEnvironment = {'
    ): Promise<OmitStrict<EnvVariable, 'value'>[]> {
        const lines: string[] = await FsUtilities.readFileLines(globalEnvModelPath);
        const firstLine: FileLine = await FsUtilities.findLineWithContent(lines, firstLineIdentifier);
        const lastLine: FileLine = await FsUtilities.findLineWithContent(lines, '}', firstLine.index);

        if (firstLine.index === lastLine.index) {
            return [];
        }

        const res: OmitStrict<EnvVariable, 'value'>[] = [];
        const contentLines: FileLine[] = FsUtilities.getFileLines(lines, firstLine.index + 1, lastLine.index - 1);
        for (const l of contentLines) {
            const trimmed: string = l.content.trim();
            // a comment documents the variable below it, and an empty line separates groups of them
            if (trimmed === '' || trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*')) {
                continue;
            }
            if (l.content.includes('?')) {
                const [key, ...type] = l.content.split('?: ');
                res.push({
                    key: key.trim() as EnvironmentVariableKey,
                    type: type.join('').split(',')[0] as 'string' | 'number' | 'boolean',
                    required: false
                });
                continue;
            }
            const [key, ...type] = l.content.split(': ');
            res.push({
                key: key.trim() as EnvironmentVariableKey,
                type: type.join('').split(',')[0] as 'string' | 'number' | 'boolean',
                required: true
            });
        }
        return res;
    }

    /**
     * Whether the workspace defines the static variable with the given key, such as one several projects share.
     * @param key - The key of the variable.
     * @returns True when it is defined in the global environment model.
     */
    static async hasStaticVariable(key: EnvironmentVariableKey): Promise<boolean> {
        const definitions: OmitStrict<EnvVariable, 'value'>[] = await this.getVariableDefinitions(
            PathUtilities.resolve(GLOBAL_ENVIRONMENT_MODEL_FILE_NAME),
            'StaticGlobalEnvironment = {'
        );
        return definitions.some(d => d.key === key);
    }

    /**
     * Adds a variable to the .env file.
     * @param variable - The variable to add.
     * @param isPublic - Whether or not the variable should be public (checked into git).
     */
    static async addStaticVariable(variable: EnvVariable, isPublic: boolean): Promise<void> {
        const environmentFilePath: Path = PathUtilities.resolve(ENV_FILE_NAME);
        const publicEnvironmentFilePath: Path = PathUtilities.resolve(ENV_PUBLIC_FILE_NAME);
        if ((await FsUtilities.readFile(environmentFilePath)).includes(`${variable.key}=`)) {
            throw new Error(`The variable ${variable.key} has already been set.`);
        }
        if ((await FsUtilities.readFile(publicEnvironmentFilePath)).includes(`${variable.key}=`)) {
            throw new Error(`The variable ${variable.key} has already been set.`);
        }

        await FsUtilities.updateFile(
            isPublic ? publicEnvironmentFilePath : environmentFilePath,
            `${variable.key}=${variable.value ?? ''}`,
            'append'
        );

        const environmentModelFilePath: Path = PathUtilities.resolve(GLOBAL_ENVIRONMENT_MODEL_FILE_NAME);

        const lines: string[] = await FsUtilities.readFileLines(environmentModelFilePath);
        const firstLine: FileLine = await FsUtilities.findLineWithContent(lines, 'StaticGlobalEnvironment = {');
        const lastLine: FileLine = await FsUtilities.findLineWithContent(lines, '}', firstLine.index);
        const q: string = variable.required ? '' : '?';

        if (firstLine.index === lastLine.index) {
            await FsUtilities.replaceInFile(
                environmentModelFilePath,
                'StaticGlobalEnvironment = {}',
                `StaticGlobalEnvironment = {\n\t${variable.key}${q}: ${variable.type}\n}`
            );
            return;
        }

        const contentLines: FileLine[] = FsUtilities.getFileLines(lines, firstLine.index + 1, lastLine.index - 1);
        const contentString: string = contentLines.map(l => l.content).join('\n');
        const newContentString: string = `${contentString},\n\t${variable.key}${q}: ${variable.type}`;

        await FsUtilities.replaceInFile(
            environmentModelFilePath,
            contentString,
            newContentString,
            firstLine.index
        );
    }

    /**
     * Adds a calculated variable to the global-environment.model.ts file.
     * @param variable - The variable to add.
     */
    static async addCalculatedVariable(variable: CalculatedEnvVariable): Promise<void> {
        const environmentModelFilePath: Path = PathUtilities.resolve(GLOBAL_ENVIRONMENT_MODEL_FILE_NAME);
        if ((await FsUtilities.readFile(environmentModelFilePath)).includes(`${variable.key}: `)) {
            throw new Error(`The variable ${variable.key} has already been set.`);
        }

        const lines: string[] = await FsUtilities.readFileLines(environmentModelFilePath);
        const firstLine: FileLine = await FsUtilities.findLineWithContent(lines, 'CalculatedGlobalEnvironment = {');
        const lastLine: FileLine = await FsUtilities.findLineWithContent(lines, '}', firstLine.index);
        const q: string = variable.required ? '' : '?';

        if (firstLine.index === lastLine.index) {
            await FsUtilities.replaceInFile(
                environmentModelFilePath,
                'CalculatedGlobalEnvironment = {}',
                `CalculatedGlobalEnvironment = {\n\t${variable.key}${q}: ${variable.type}\n}`
            );
        }
        else {
            const contentLines: FileLine[] = FsUtilities.getFileLines(lines, firstLine.index + 1, lastLine.index - 1);
            const contentString: string = contentLines.map(l => l.content).join('\n');
            const newContentString: string = `${contentString},\n\t${variable.key}${q}: ${variable.type}`;

            await FsUtilities.replaceInFile(
                environmentModelFilePath,
                contentString,
                newContentString,
                firstLine.index
            );
        }

        const definition: ParseObjectResult<
            Record<
                string,
                (env: Record<string, EnvValue>, fileName: DockerComposeFileName) => EnvValue
            >
        > = await TsUtilities.getObjectStartingWith(environmentModelFilePath, '> = {');

        const calculation: string = `${variable.key}: ${JsonUtilities.stringifyAsTs(variable.value, 4)}`;
        // the calculations of Monux have a case for stage. The DockerComposeFileName of a workspace without stage has no
        // stage.docker-compose.yaml, so that case would not compile there, and it reads variables the workspace lacks
        const entry: string = await WorkspaceUtilities.hasStage()
            ? calculation
            : calculation.replaceAll(STAGE_CALCULATION_CASE, '');

        // only the new entry is written: the calculations already there are the developer's, comments included, which a
        // round trip through the parsed object would lose
        const isEmpty: boolean = Object.keys(definition.result).length === 0;
        const lastNewLine: number = definition.contentString.lastIndexOf('\n');
        const entries: string = definition.contentString.slice(0, lastNewLine).trimEnd();
        const calculations: string = isEmpty
            ? ` {\n    ${entry}\n};`
            : `${entries}${entries.endsWith(',') ? '' : ','}\n    ${entry}${definition.contentString.slice(lastNewLine)}`;

        await FsUtilities.replaceInFile(
            environmentModelFilePath,
            definition.contentString,
            calculations
        );
    }
}