/**
 * Unit tests for scripts/install-plugin-deps.js.
 *
 * The script runs top to bottom and shells out to npm, so each test copies
 * it into a temp "repo" next to a root package.json and plugin-package.json,
 * puts a stub `npm` first on PATH and checks which specs the stub was asked
 * to install. Nothing is downloaded and the live source tree is untouched.
 */

import { test, expect } from '@playwright/test';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const REPO_ROOT = path.resolve(__dirname, '../..');
const SCRIPT = path.join(REPO_ROOT, 'scripts', 'install-plugin-deps.js');

// The stub npm is a shell script.
test.skip(process.platform === 'win32', 'uses a POSIX stub for npm');

let tmp;

test.beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mmgis-install-plugin-deps-'));
    fs.mkdirSync(path.join(tmp, 'scripts'));
    fs.mkdirSync(path.join(tmp, 'bin'));
    fs.copyFileSync(SCRIPT, path.join(tmp, 'scripts', 'install-plugin-deps.js'));
    fs.writeFileSync(
        path.join(tmp, 'bin', 'npm'),
        '#!/bin/sh\nprintf \'%s\\n\' "$@" > "$(dirname "$0")/../npm-args.txt"\n',
        { mode: 0o755 }
    );
});

test.afterEach(() => {
    fs.rmSync(tmp, { recursive: true, force: true });
});

// Runs the script against the given root package.json fields and plugin
// deps. `installed` is the list of specs passed to npm (empty if npm was
// never called).
function run(rootPkg, pluginDeps, nodeArgs = []) {
    const argsFile = path.join(tmp, 'npm-args.txt');
    fs.rmSync(argsFile, { force: true });
    fs.writeFileSync(
        path.join(tmp, 'package.json'),
        JSON.stringify({ name: 'root', version: '1.0.0', ...rootPkg })
    );
    fs.writeFileSync(
        path.join(tmp, 'plugin-package.json'),
        JSON.stringify({ dependencies: pluginDeps })
    );
    const res = spawnSync(
        process.execPath,
        [...nodeArgs, path.join(tmp, 'scripts', 'install-plugin-deps.js')],
        {
            encoding: 'utf8',
            timeout: 15000,
            env: {
                ...process.env,
                PATH: path.join(tmp, 'bin') + path.delimiter + process.env.PATH,
                // The copied script still needs the repo's node_modules.
                NODE_PATH: path.join(REPO_ROOT, 'node_modules'),
            },
        }
    );
    const args = fs.existsSync(argsFile)
        ? fs.readFileSync(argsFile, 'utf8').split('\n').filter(Boolean)
        : [];
    return {
        exitCode: res.status,
        stdout: res.stdout || '',
        stderr: res.stderr || '',
        installed: args.filter((a) => a !== 'install' && !a.startsWith('--')),
    };
}

const AJV_OVERRIDES = { 'ajv@^6': '^6.14.0', 'ajv@^8': '^8.18.0' };

test.describe('install-plugin-deps root overrides', () => {
    test('installs a plugin dep with no root override', () => {
        const r = run({ overrides: AJV_OVERRIDES }, { gifshot: '^0.4.5' });
        expect(r.exitCode).toBe(0);
        expect(r.installed).toEqual(['gifshot@^0.4.5']);
        expect(r.stderr).toBe('');
    });

    test('installs a dep whose range no versioned override covers', () => {
        const r = run({ overrides: AJV_OVERRIDES }, { ajv: '^7.0.0' });
        expect(r.exitCode).toBe(0);
        expect(r.installed).toEqual(['ajv@^7.0.0']);
        expect(r.stderr).toBe('');
    });

    test('installs a dep that asks for exactly what the override sets', () => {
        const r = run({ overrides: AJV_OVERRIDES }, { ajv: '^8.18.0' });
        expect(r.exitCode).toBe(0);
        expect(r.installed).toEqual(['ajv@^8.18.0']);
        expect(r.stderr).toBe('');
    });

    test('skips a dep a versioned override would change, with a warning', () => {
        const r = run(
            { overrides: AJV_OVERRIDES },
            { ajv: '^8.17.1', gifshot: '^0.4.5' }
        );
        expect(r.exitCode).toBe(0);
        expect(r.installed).toEqual(['gifshot@^0.4.5']);
        expect(r.stderr).toContain('ajv@^8.17.1');
        expect(r.stderr).toContain('"ajv@^8": "^8.18.0"');
    });

    test('a bare-name override applies to every requested range', () => {
        const r = run({ overrides: { lodash: '^4.17.24' } }, { lodash: '^3.0.0' });
        expect(r.exitCode).toBe(0);
        expect(r.installed).toEqual([]);
        expect(r.stderr).toContain('lodash@^3.0.0');
        expect(r.stdout).not.toContain('already satisfied');
    });

    test('versioned overrides on scoped packages keep the scoped name', () => {
        const overrides = { '@scope/pkg@^1': '^1.2.3' };
        const r = run({ overrides }, { '@scope/pkg': '^2.0.0', scope: '^1.0.0' });
        expect(r.exitCode).toBe(0);
        expect(r.installed).toEqual(['@scope/pkg@^2.0.0', 'scope@^1.0.0']);

        const covered = run({ overrides }, { '@scope/pkg': '^1.0.0' });
        expect(covered.installed).toEqual([]);
        expect(covered.stderr).toContain('@scope/pkg@^1.0.0');
    });

    test('still skips deps the root package.json already declares', () => {
        const r = run(
            { dependencies: { gifshot: '^0.4.5' }, overrides: AJV_OVERRIDES },
            { gifshot: '^0.4.5' }
        );
        expect(r.exitCode).toBe(0);
        expect(r.installed).toEqual([]);
        expect(r.stdout).toContain('already satisfied');
        expect(r.stderr).toBe('');
    });

    test('quotes specs on Windows, where cmd.exe drops an unquoted caret', () => {
        // Report win32 and print the spawnSync call instead of running it.
        const preload = path.join(tmp, 'win32.js');
        fs.writeFileSync(
            preload,
            `Object.defineProperty(process, 'platform', { value: 'win32' });
            require('child_process').spawnSync = (cmd, args, { shell }) => {
                console.log('CALL ' + JSON.stringify({ cmd, args, shell }));
                return { status: 0 };
            };`
        );
        const r = run(
            { overrides: AJV_OVERRIDES },
            { ajv: '^8.18.0', gifshot: '>=0.4.5 <1' },
            ['--require', preload]
        );
        expect(r.exitCode).toBe(0);
        const call = JSON.parse(r.stdout.match(/^CALL (.*)$/m)[1]);
        expect(call).toEqual({
            cmd: 'npm.cmd',
            args: [
                'install',
                '--no-save',
                '--ignore-scripts',
                '"ajv@^8.18.0"',
                '"gifshot@>=0.4.5 <1"',
            ],
            shell: true,
        });
    });
});
