'use strict';

const childProcess = require('child_process');
const fs = require('fs');
const path = require('path');

const sampleDirectory = path.resolve(__dirname, '../src/test/testfiles/segment_tree');

function findExecutable(command) {
  const candidates = command.includes(path.sep)
    ? [path.resolve(command)]
    : (process.env.PATH || '').split(path.delimiter).map(directory => path.join(directory, command));
  for (const candidate of candidates) {
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      if (fs.statSync(candidate).isFile()) return fs.realpathSync(candidate);
    } catch (_) {
      // Continue searching PATH.
    }
  }
  return undefined;
}

function query(command, args) {
  const result = childProcess.spawnSync(command, args, {encoding: 'utf8'});
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} failed: ${result.stderr || result.stdout}`);
  }
  return result.stdout.trim();
}

function findGnuCompiler() {
  const requested = process.env.CXX;
  const names = new Set();
  if (requested) {
    names.add(requested);
  } else {
    for (const directory of (process.env.PATH || '').split(path.delimiter)) {
      try {
        for (const name of fs.readdirSync(directory)) {
          if (/^g\+\+(?:-\d+)?$/.test(name)) names.add(name);
        }
      } catch (_) {
        // An inaccessible PATH entry is not a compiler candidate.
      }
    }
  }
  const candidates = [...names].sort((left, right) =>
    Number((right.match(/-(\d+)$/) || [])[1] || 0) -
    Number((left.match(/-(\d+)$/) || [])[1] || 0));
  for (const candidate of candidates) {
    const executable = findExecutable(candidate);
    if (!executable) continue;
    const version = query(executable, ['--version']);
    if (!/clang/i.test(version) && /Free Software Foundation/.test(version)) return executable;
  }
  throw new Error('GNU g++ is required for this sample and bits/stdc++.h. Install GCC (for example, brew install gcc), or set CXX to its driver path. Apple clang++ is not GNU g++.');
}

function prepareCppSample() {
  const compiler = findGnuCompiler();
  const major = query(compiler, ['-dumpversion']).split('.')[0];
  const target = query(compiler, ['-dumpmachine']);
  const includeDirectory = path.resolve(path.dirname(compiler), '../include/c++', major);
  const targetIncludes = path.join(includeDirectory, target);
  const includeDirectories = [includeDirectory, targetIncludes, path.join(includeDirectory, 'backward')]
    .filter(directory => fs.existsSync(directory));
  if (!includeDirectories.some(directory => fs.existsSync(path.join(directory, 'bits/stdc++.h')))) {
    throw new Error(`The GNU compiler's original bits/stdc++.h was not found under ${includeDirectory}. Set CXX to a complete GCC installation.`);
  }

  // Both GCC and clangd use only the explicit GNU C++ header directories.
  // Otherwise Apple clangd can mix libc++ wrappers into libstdc++ headers.
  const flags = ['-std=gnu++17', '-O2', '-nostdinc++'];
  if (process.platform === 'darwin') {
    // Prefer GCC's matching installed SDK unless SDKROOT explicitly overrides it.
    const compilerSdk = query(compiler, ['-print-sysroot']);
    const sdk = process.env.SDKROOT || (compilerSdk && fs.existsSync(compilerSdk) ? compilerSdk :
      query('xcrun', ['--sdk', 'macosx', '--show-sdk-path']));
    if (!fs.existsSync(sdk)) throw new Error(`The selected macOS SDK does not exist: ${sdk}`);
    flags.push('-isysroot', path.resolve(sdk));
  }
  // Explicit genuine libstdc++ paths also let F5's clangd parse GNU headers
  // without altering normal-profile settings or executing an untrusted driver.
  for (const directory of includeDirectories) flags.push('-isystem', directory);
  const source = path.join(sampleDirectory, 'main.cpp');
  const database = path.join(sampleDirectory, 'compile_commands.json');
  fs.writeFileSync(database, JSON.stringify([{
    directory: sampleDirectory,
    file: source,
    arguments: [compiler, ...flags, '-c', source, '-o', path.join(sampleDirectory, 'main.o')]
  }], null, 2) + '\n');
  console.log(`Prepared GNU C++17 sample: ${database}`);
  console.log(`Compiler: ${compiler}`);
}

try {
  prepareCppSample();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
