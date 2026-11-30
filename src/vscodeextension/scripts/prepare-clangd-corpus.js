'use strict';

// Explicit validation setup only. Outputs live outside the checkout; no build runs.
// SCV_CPYTHON_ROOT and SCV_CPYTHON_BUILD select an already configured CPython tree.
const fs = require('fs');
const os = require('os');
const path = require('path');
const {execFileSync} = require('child_process');

function quote(value) {
  return "'" + value.replace(/'/g, "'\\''") + "'";
}

function prepare() {
  const source = fs.realpathSync(process.env.SCV_CPYTHON_ROOT || path.resolve(__dirname, '../../../..', 'cpython'));
  const build = fs.realpathSync(process.env.SCV_CPYTHON_BUILD || '');
  if (!fs.existsSync(path.join(build, 'pyconfig.h')) || !fs.existsSync(path.join(build, 'Makefile'))) {
    throw new Error('SCV_CPYTHON_BUILD must name a completed out-of-tree CPython configure directory.');
  }
  const revision = execFileSync('git', ['-C', source, 'rev-parse', 'HEAD'], {encoding: 'utf8'}).trim();
  const files = execFileSync('git', ['-C', source, 'ls-files', '-z', '--', '*.c', '*.h'], {encoding: 'utf8'})
    .split('\0').filter(file => file && fs.existsSync(path.join(source, file)));
  if (files.length === 0) { throw new Error('No tracked CPython C/header files found.'); }
  const configuredDatabase = path.join(build, 'compile_commands.json');
  const commands = JSON.parse(fs.readFileSync(configuredDatabase, 'utf8'));
  if (!Array.isArray(commands) || !commands.length
      || commands.some(entry => !entry.directory || !entry.file || (!entry.arguments && !entry.command))) {
    throw new Error('Configured CPython compile_commands.json is missing or invalid.');
  }
  const configuredTranslationUnits = commands.length;
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'scv-corpus-'));
  const fixtures = path.join(directory, 'cpp');
  fs.mkdirSync(fixtures);
  const fixtureInput = path.resolve(__dirname, '../src/test/testfiles/clangd_cpp');
  const fixtureFiles = fs.readdirSync(fixtureInput).filter(file => /\.(?:c|cpp|h|hpp)$/.test(file));
  for (const file of fixtureFiles) {
    fs.copyFileSync(path.join(fixtureInput, file), path.join(fixtures, file));
  }
  for (const file of fixtureFiles) {
    const c = /\.(?:c|h)$/.test(file);
    commands.push({directory: fixtures, file: path.join(fixtures, file),
      command: '/usr/bin/clang' + (c ? ' -std=c17 -x c' : ' -std=c++20 -x c++')
        + ' -I' + quote(fixtures) + ' -c ' + quote(path.join(fixtures, file))});
  }
  fs.writeFileSync(path.join(directory, 'compile_commands.json'), JSON.stringify(commands));
  const configuration = {revision, source, build, files: files.length,
    configuredTranslationUnits, configuredDatabase,
    note: 'Original configured compiler invocations retained unchanged; other files use clangd command inference. No platform emulation or visualizer macro expansion.',
    directory, fixtures};
  fs.writeFileSync(path.join(directory, 'configuration.json'), JSON.stringify(configuration, null, 2) + '\n');
  return configuration;
}

module.exports = {prepare};
if (require.main === module) {
  try { console.log(JSON.stringify(prepare(), null, 2)); }
  catch (error) { console.error(error); process.exitCode = 1; }
}
