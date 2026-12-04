import { PACKAGE_JSON_FILE_NAME } from '../constants';
import { ChalkUtilities, CPUtilities, FsUtilities, JsonUtilities, LogUtilities, PathUtilities, Path } from '../encapsulation';
import { mergeDeep } from '../utilities';
import { WorkspaceProject, WorkspaceUtilities } from '../workspace';
import { NpmPackage } from './npm-package.enum';
import { PackageJson } from './package-json.model';

/**
 * Options for running the npm init command.
 */
type NpmInitConfig = {
    /**
     * The scope of the project to initialize (eg. @project).
     */
    scope: string,
    /**
     * The path where the project should be initialized.
     */
    path: string
};

/**
 * Well known npm scripts that are frequently used.
 */
type FrequentlyUsedNpmScripts = 'build' | 'start' | 'test';

/**
 * Type for an npm script.
 * Provides autocomplete for frequently used scripts like "build", "start" or "test" but also provides support for any other string.
 */
export type NpmScript = FrequentlyUsedNpmScripts | Omit<string, FrequentlyUsedNpmScripts>;

/**
 * Utilities for the npm cli.
 */
export abstract class NpmUtilities {

    /**
     * Initializes a new npm project.
     * @param config - Configuration for how and where the project should be initialized.
     * @param output - Whether or not the output of the command should be logged.
     */
    static async init(config: 'root' | NpmInitConfig, output?: boolean): Promise<void> {
        if (config === 'root') {
            const rootPackageJson: Path = PathUtilities.resolve(PACKAGE_JSON_FILE_NAME);
            await CPUtilities.exec('npm init -y', output);
            const oldPackageJson: PackageJson = await FsUtilities.parseFileAs(rootPackageJson);
            await FsUtilities.updateFile(rootPackageJson, JsonUtilities.stringify(oldPackageJson), 'replace');
            return;
        }
        await CPUtilities.exec(
            `npm init -y --scope=${config.scope} -w ${config.path}`,
            output
        );
        const packageJsonPath: Path = PathUtilities.resolve(config.path, PACKAGE_JSON_FILE_NAME);
        const oldPackageJson: PackageJson = await FsUtilities.parseFileAs(packageJsonPath);
        await FsUtilities.updateFile(packageJsonPath, JsonUtilities.stringify(oldPackageJson), 'replace');
    }

    /**
     * Runs the given npm command in the project with the provided name.
     * @param projectName - The project to run the npm command in.
     * @param command - The npm script to run, or the native command.
     * @param isNativeCommand - Whether or not the npm command is native (like "install") or a custom script defined in the package.json.
     * @param args - What follows it: the arguments of the script, after "--" so npm does not read them, or those of npm
     * for a native command, like the package to install.
     */
    static async run(projectName: string, command: string, isNativeCommand: boolean, args: string[] = []): Promise<void> {
        const project: WorkspaceProject = await WorkspaceUtilities.findProjectOrFail(projectName, PathUtilities.resolve('.'));
        if (!isNativeCommand) {
            const scriptArgs: string = args.length ? ` -- ${args.join(' ')}` : '';
            await CPUtilities.exec(`npm run ${command} --workspace=${project.npmWorkspaceString}${scriptArgs}`);
            return;
        }
        await CPUtilities.exec(`npm ${[command, ...args].join(' ')} --workspace=${project.npmWorkspaceString}`);
    }

    /**
     * Runs the given script inside all projects that have it.
     * @param npmScript - The npm script to run.
     */
    static async runAll(npmScript: NpmScript): Promise<void> {
        await CPUtilities.exec(`npm run ${npmScript} --workspaces --if-present`);
    }

    /**
     * Installs the provided packages inside the project with the given name.
     * @param projectName - The name of the project to install the package in.
     * @param npmPackages - The packages to install.
     * @param development - Whether or not the packages will be installed with -D or not.
     */
    static async install(projectName: string, npmPackages: NpmPackage[], development: boolean = false): Promise<void> {
        const installCommand: string = development ? 'i -D' : 'i';
        await this.run(projectName, `${installCommand} ${npmPackages.join(' ')}`, true);
    }

    /**
     * Resolves the name of the package of a project, which other projects import it by.
     * @param project - The project.
     * @returns The name its package.json gives it, such as "@shop/api-contract".
     */
    static async resolvePackageName(project: WorkspaceProject): Promise<string> {
        return (await FsUtilities.parseFileAs<PackageJson>(PathUtilities.resolve(project.path, PACKAGE_JSON_FILE_NAME))).name;
    }

    /**
     * Installs a package of the workspace, like a library, into a project, which links it rather than downloading it.
     * @param projectName - The name of the project to install the package into.
     * @param packageName - The name of the package, as its package.json names it.
     */
    static async installFromWorkspace(projectName: string, packageName: string): Promise<void> {
        await this.run(projectName, `i ${packageName}`, true);
    }

    /**
     * Updates the packages of a scope the workspace has installed, such as "@angular", to the latest version the ranges
     * of its projects allow.
     * @param scope - The scope, such as "@angular".
     */
    static async updateScopeInRoot(scope: `@${string}`): Promise<void> {
        const scopePath: Path = PathUtilities.resolve('node_modules', scope);
        if (!await FsUtilities.exists(scopePath)) {
            return;
        }
        const names: string[] = (await FsUtilities.readdir(scopePath)).filter(d => d.isDirectory()).map(d => `${scope}/${d.name}`);
        if (names.length) {
            await CPUtilities.exec(`npm update ${names.join(' ')}`, false);
        }
    }

    /**
     * Updates the packages of the workspace with a known vulnerability to the version that fixes it, as far as the
     * ranges of the projects allow. A workspace keeps the versions of its package-lock.json, so a package that was
     * fixed after it was installed, like cross-spawn 7.1.0, would stay vulnerable in every project added later.
     * Warns, rather than failing, when a high or critical one is left, or npm cannot reach its registry.
     */
    static async fixVulnerabilities(): Promise<void> {
        LogUtilities.step('Updating the packages with known vulnerabilities');
        try {
            // a vulnerability below high whose fix needs a major version is left, as only the developer can take it
            await CPUtilities.exec('npm audit fix --audit-level=high', false);
        }
        catch {
            LogUtilities.warning(
                'Packages of the workspace have high or critical vulnerabilities npm could not fix within their versions. '
                + `Run ${ChalkUtilities.exampleUsage('npm audit')} to see them`
            );
        }
    }

    /**
     * Installs the provided packages inside the root directory.
     * @param npmPackages - The packages to install.
     * @param development - Whether or not the packages will be installed with -D or not.
     */
    static async installInRoot(npmPackages: NpmPackage[], development: boolean = false): Promise<void> {
        const installCommand: string = development ? 'npm i -D' : 'npm i';
        await CPUtilities.exec(`${installCommand} ${npmPackages.join(' ')}`, true);
    }

    /**
     * Updates the package.json of the project with the provided name.
     * @param projectName - The name of the project to update the package.json from.
     * @param data - The data to update the package.json with.
     */
    static async updatePackageJson(projectName: string, data: Partial<PackageJson>): Promise<void> {
        const project: WorkspaceProject = await WorkspaceUtilities.findProjectOrFail(projectName, PathUtilities.resolve('.'));
        const packageJsonPath: Path = PathUtilities.resolve(project.path, PACKAGE_JSON_FILE_NAME);
        await this.updatePackageJsonFile(packageJsonPath, data);
    }

    /**
     * Updates the root package.json of the monorepo.
     * @param data - The data to update the package.json with.
     */
    static async updateRootPackageJson(data: Partial<PackageJson>): Promise<void> {
        await this.updatePackageJsonFile(PathUtilities.resolve(PACKAGE_JSON_FILE_NAME), data);
    }

    /**
     * Updates the package.json at the given path.
     * @param path - The path of the package.json to update.
     * @param data - The data to update the package.json with.
     */
    static async updatePackageJsonFile(path: Path, data: Partial<PackageJson>): Promise<void> {
        const oldPackageJson: PackageJson = await FsUtilities.parseFileAs(path);
        const packageJson: PackageJson = mergeDeep(oldPackageJson, data);
        await FsUtilities.updateFile(path, JsonUtilities.stringify(packageJson), 'replace');
    }
}