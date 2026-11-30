'use strict';

const childProcess = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {resolveCliArgsFromVSCodeExecutablePath} = require('@vscode/test-electron');

const extensionRoot = path.resolve(__dirname, '..');
const clangdExtension = 'llvm-vs-code-extensions.vscode-clangd';
const clangdVersion = '0.6.0';

const cachedExtensionsDir = path.join(extensionRoot, '.vscode-test', 'clangd-extensions');

function prepareClangdProfile(userDataDir, vscodeExecutablePath, {validation = false} = {}) {
  const extensionsDir = path.resolve(process.env.SCV_CLANGD_EXTENSIONS_DIR || cachedExtensionsDir);
  const settingsDir = path.join(userDataDir, 'User');
  fs.mkdirSync(settingsDir, {recursive: true});
  const clangdArguments = validation ? ['--background-index=false'] : [];
  if (process.env.SCV_CLANGD_COMPILE_COMMANDS_DIR) {
    clangdArguments.push(`--compile-commands-dir=${path.resolve(process.env.SCV_CLANGD_COMPILE_COMMANDS_DIR)}`);
  }
  fs.writeFileSync(path.join(settingsDir, 'settings.json'), JSON.stringify({
    'clangd.path': process.env.CLANGD_PATH || (process.platform === 'darwin' ? '/usr/bin/clangd' : 'clangd'),
    'clangd.arguments': clangdArguments,
    'clangd.checkUpdates': false,
    'clangd.detectExtensionConflicts': false,
    'extensions.autoUpdate': false,
    'extensions.autoCheckUpdates': false,
    'workbench.startupEditor': 'none',
    'update.mode': 'none'
  }, null, 2) + '\n');
  return ensureClangd(userDataDir, extensionsDir, vscodeExecutablePath);
}

// F5 borrows the running VS Code process. Install into a private cache but
// load clangd by development path; never redirect that process's registry.
function ensureClangd(userDataDir, extensionsDir, vscodeExecutablePath) {
  const profileArgs = ['--user-data-dir', userDataDir, '--extensions-dir', extensionsDir];

  const installedManifest = path.join(extensionsDir, `${clangdExtension}-${clangdVersion}`, 'package.json');
  if (!fs.existsSync(installedManifest)) {
    const [cliPath, ...cliArgs] = resolveCliArgsFromVSCodeExecutablePath(
      vscodeExecutablePath, {reuseMachineInstall: true});
    const installation = childProcess.spawnSync(cliPath, [
      ...cliArgs, ...profileArgs, '--install-extension', `${clangdExtension}@${clangdVersion}`, '--force'
    ], {stdio: 'inherit', shell: process.platform === 'win32'});
    if (installation.error) throw installation.error;
    if (installation.status !== 0) {
      throw new Error(`Isolated clangd installation failed: ${installation.status}`);
    }
  }
  const installed = JSON.parse(fs.readFileSync(installedManifest, 'utf8'));
  if (installed.publisher + '.' + installed.name !== clangdExtension || installed.version !== clangdVersion) {
    throw new Error(`Expected ${clangdExtension}@${clangdVersion} in ${extensionsDir}`);
  }
  return profileArgs;
}

module.exports = {prepareClangdProfile};

if (require.main === module) {
  try {
    const userDataDir = process.argv[2] || path.join(os.tmpdir(), 'scv-clangd-debug');
    const executable = process.argv[3] || process.env.VSCODE_EXECUTABLE_PATH;
    if (!executable) throw new Error('Pass the VS Code executable as the second argument.');
    if (process.argv[4] === '--validation') {
      prepareClangdProfile(userDataDir, executable, {validation: true});
    } else {
      ensureClangd(userDataDir, cachedExtensionsDir, executable);
    }
    console.log(`Prepared clangd ${clangdVersion}`);
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
}
