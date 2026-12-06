{{#multilingual}}
// What "npm start" runs: the dev server of every language at once, each one the "start:<code>" script of package.json
// with the port of its language. Angular's dev server builds one language, and each one forwards the paths of the
// others to their dev servers (proxy.<code>.json), so the language switcher works like in production.
// "npm start -- de" starts only the given languages. npm runs "prestart" once before, for all of them.
// Ctrl+C stops every dev server, and when one of them stops, the others are stopped with it.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PREFIX = 'start:';

const { scripts } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const available = Object.keys(scripts)
    .filter(name => name.startsWith(PREFIX))
    .map(name => name.slice(PREFIX.length));
const requested = process.argv.slice(2);
const unknown = requested.filter(code => !available.includes(code));
if (unknown.length) {
    process.stderr.write(`No dev server for ${unknown.join(', ')}. The languages are ${available.join(', ')}\n`);
    process.exit(1);
}

/**
 * Starts the dev server of a language, each line it writes named by the language, as they all write at the same time.
 * @param code - The code of the language.
 * @returns The process of the dev server.
 */
function startDevServer(code) {
    // npm is npm.cmd on Windows, which only a shell runs
    const server = spawn('npm', ['run', '--silent', `${PREFIX}${code}`], {
        cwd: root,
        shell: process.platform === 'win32',
        // a process group of its own, so the dev server can be stopped with what npm started for it, see stopDevServer
        detached: process.platform !== 'win32',
        env: { ...process.env, FORCE_COLOR: '1' }
    });
    for (const [input, output] of [[server.stdout, process.stdout], [server.stderr, process.stderr]]) {
        createInterface({ input }).on('line', line => output.write(`[${code}] ${line}\n`));
    }
    return server;
}

const servers = (requested.length ? requested : available).map(code => startDevServer(code));
let stopping = false;

/**
 * Stops a dev server together with every process npm started for it.
 * @param server - The process of the dev server.
 */
function stopDevServer(server) {
    if (process.platform === 'win32') {
        server.kill();
        return;
    }
    // stopping npm alone can leave the dev server running, depending on the shell npm runs it with
    try {
        process.kill(-server.pid);
    }
    catch {
        // every process of the group has stopped already
    }
}

/**
 * Stops every dev server once the first one stopped, and exits with the first exit code that is not 0.
 * @param exitCode - The exit code of the dev server that stopped, null when it was stopped.
 */
function stopAll(exitCode) {
    process.exitCode ||= exitCode ?? 0;
    if (stopping) {
        return;
    }
    stopping = true;
    for (const server of servers) {
        stopDevServer(server);
    }
}

for (const server of servers) {
    server.on('exit', stopAll);
}
// in process groups of their own, the dev servers do not get the Ctrl+C of the terminal
for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => stopAll(null));
}
{{/multilingual}}