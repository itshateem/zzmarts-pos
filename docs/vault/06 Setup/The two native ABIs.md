# The two native ABIs

`better-sqlite3` compiles against **one** Node ABI at a time, and this project needs two:

| Runtime | NODE_MODULE_VERSION | Used by |
|---|---|---|
| Electron 33 | **130** | the application |
| Node 20 | **115** | vitest |

`npm install` runs `electron-builder install-app-deps` in `postinstall`, which leaves the **Electron** build in place. Correct for the app — and the reason every database-backed test failed with:

```
The module ... was compiled against a different Node.js version using
NODE_MODULE_VERSION 130. This version of Node.js requires
NODE_MODULE_VERSION 115.
```

56 of 136 tests, all one cause. Nothing to do with Windows; it would happen anywhere.

## The fix

`scripts/ensure-native.cjs` switches the binary to whichever ABI is about to be needed, wired into npm's own lifecycle so nobody has to remember:

```jsonc
"pretest":  "node scripts/ensure-native.cjs node",      // before vitest
"prebuild": "node scripts/ensure-native.cjs electron",  // before packaging
```

`npm test` and `npm run build` now both just work, in any order, however many times.

It rebuilds **only when the ABI is actually wrong**, so a correct tree costs one `require()` and nothing more. Both directions are downloads of prebuilt binaries, not compilations — Visual Studio is not involved.

## Detecting "wrong" is subtler than it looks

The first version of this check called `require('better-sqlite3')` and treated success as proof. It reported a plainly broken binary as fine.

**better-sqlite3 loads its native addon lazily, on first use.** Requiring the module succeeds; the failure surfaces later, inside the tests. The check now opens an in-memory database to force the load:

```js
const Database = require('better-sqlite3');
new Database(':memory:').close();
```

It also treats **any** failure as needing a rebuild, rather than matching error text. The first version looked for `NODE_MODULE_VERSION` and missed a binary whose actual error was `file too short` — being precise about the message is how it passed something unusable.

After a rebuild the require cache is cleared, or the memoised failure would be re-reported.

## If it still fails

```
better-sqlite3 still will not load under Node
```

means the rebuild itself failed. Delete `node_modules` and `package-lock.json` and reinstall. Check the Node version is 20–22 first — see [[When the install fails]].

Related: [[Building the installer]], [[When the install fails]]
