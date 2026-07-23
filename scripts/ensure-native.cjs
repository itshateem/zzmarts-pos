#!/usr/bin/env node
/**
 * Points the native modules at the right ABI.
 *
 * `better-sqlite3` compiles against one Node ABI at a time, and this project
 * needs two:
 *
 *   Electron 33 -> NODE_MODULE_VERSION 130   (the app)
 *   Node 20     -> NODE_MODULE_VERSION 115   (vitest)
 *
 * `npm install` runs `electron-builder install-app-deps`, leaving the Electron
 * build in place — correct for the app, and the reason every database-backed
 * test failed with "compiled against a different Node.js version".
 *
 * Rather than making the developer remember, this runs automatically:
 *   pretest  -> ensure-native node       (before vitest)
 *   prebuild -> ensure-native electron   (before electron-builder)
 *
 * It only rebuilds when the ABI is actually wrong, so a correct tree costs a
 * single require() and nothing else.
 *
 * Usage: node scripts/ensure-native.cjs <node|electron>
 */
const { execSync } = require('node:child_process');

const target = process.argv[2];
if (target !== 'node' && target !== 'electron') {
  console.error('usage: ensure-native.cjs <node|electron>');
  process.exit(2);
}

const MODULE = 'better-sqlite3';

/**
 * Can this Node process actually USE the compiled binary?
 *
 * `require()` alone is not enough: better-sqlite3 loads its native addon
 * lazily, on first use, so requiring a module with a broken or wrong-ABI
 * binary succeeds and the failure only appears later, inside the tests.
 * Opening an in-memory database forces the load.
 *
 * Any failure counts as "needs rebuild". Being precise about the error text
 * is how the first version of this check passed a binary that was plainly
 * unusable — the message was "file too short", which no ABI pattern matches.
 */
function loadsUnderNode() {
  try {
    const Database = require(MODULE);
    new Database(':memory:').close();
    return true;
  } catch (error) {
    lastError = String((error && error.message) || error);
    return false;
  }
}

let lastError = '';

function run(command) {
  execSync(command, { stdio: 'inherit' });
}

if (target === 'node') {
  if (loadsUnderNode()) {
    console.log(`  ${MODULE} already matches this Node (ABI ${process.versions.modules}).`);
    process.exit(0);
  }
  console.log(`  ${MODULE} is not usable under this Node (ABI ${process.versions.modules}).`);
  console.log(`    ${lastError.split('\n')[0]}`);
  console.log(`  Rebuilding it so the tests can run...`);
  run(`npm rebuild ${MODULE}`);

  // Clear the require cache: the failed module object is memoised, so a
  // second check would otherwise report the stale result.
  for (const key of Object.keys(require.cache)) {
    if (key.includes(MODULE)) delete require.cache[key];
  }

  if (!loadsUnderNode()) {
    console.error(`  ${MODULE} still will not load under Node:`);
    console.error(`    ${lastError.split('\n')[0]}`);
    console.error('  Delete node_modules and package-lock.json, then reinstall.');
    process.exit(1);
  }
  console.log('  Ready.');
} else {
  // The app always needs the Electron build, whatever the tests left behind.
  //
  // `electron-builder install-app-deps` is NOT enough on its own: it sees a
  // compiled binary already present and reports "finished" without replacing
  // it. After `npm test` has swapped in the Node build, that means the
  // packaged app ships a binary it cannot load, and dies on launch with the
  // same NODE_MODULE_VERSION error the tests were fixed for.
  //
  // Force the rebuild, then VERIFY by the only reliable signal available:
  // a correct Electron build must NOT be loadable by plain Node.
  console.log('  Rebuilding native modules for Electron...');
  try {
    run(`npx --no-install electron-rebuild -f -w ${MODULE}`);
  } catch {
    console.log('  electron-rebuild failed; falling back to install-app-deps.');
    run('npx --no-install electron-builder install-app-deps');
  }

  for (const key of Object.keys(require.cache)) {
    if (key.includes(MODULE)) delete require.cache[key];
  }

  if (loadsUnderNode()) {
    console.error('');
    console.error(`  ${MODULE} still loads under plain Node, so it is NOT an`);
    console.error('  Electron build. Packaging it would produce an app that');
    console.error('  fails on launch. Try:');
    console.error(`    npm rebuild ${MODULE} --build-from-source`);
    console.error('    npx electron-rebuild -f');
    process.exit(1);
  }
  console.log('  Ready — the binary is an Electron build.');
}
