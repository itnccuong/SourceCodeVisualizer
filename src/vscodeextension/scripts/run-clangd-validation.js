'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const {downloadAndUnzipVSCode, runTests} = require('@vscode/test-electron');
const {prepareClangdProfile} = require('./prepare-clangd-profile');

async function main() {
  const extensionRoot = path.resolve(__dirname, '..');
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scv-clangd-'));
  try {
    const installedCode = '/Applications/Visual Studio Code.app/Contents/MacOS/Code';
    const vscodeExecutablePath = process.env.VSCODE_EXECUTABLE_PATH
      || (process.platform === 'darwin' && fs.existsSync(installedCode)
        ? installedCode : await downloadAndUnzipVSCode('stable'));
    const profileArgs = prepareClangdProfile(userDataDir, vscodeExecutablePath, {validation: true});
    const workspace = process.env.SCV_CLANGD_WORKSPACE || process.env.SCV_CLANGD_FIXTURE_ROOT;
    const launchArgs = [
      ...(workspace ? [path.resolve(workspace)] : []),
      ...profileArgs,
      '--skip-welcome', '--skip-release-notes', '--disable-workspace-trust',
      '--disable-extension=ms-vscode.cpptools',
      '--disable-extension=visualprogrammingx.sourcecodevisualizer-local'
    ];
    if (process.env.SCV_CLANGD_REMOTE_DEBUGGING_PORT) {
      launchArgs.push(`--remote-debugging-port=${process.env.SCV_CLANGD_REMOTE_DEBUGGING_PORT}`);
    }
    await runTests({
      vscodeExecutablePath,
      extensionDevelopmentPath: extensionRoot,
      extensionTestsPath: path.resolve(process.env.SCV_CLANGD_TEST_ENTRY
        || path.join(extensionRoot, 'out/test/clangd_validation/index')),
      extensionTestsEnv: {...process.env},
      launchArgs
    });
  } finally {
    fs.rmSync(userDataDir, {recursive: true, force: true});
  }
}

main().catch(error => {
  console.error('Clangd validation failed:', error);
  process.exitCode = 1;
});
