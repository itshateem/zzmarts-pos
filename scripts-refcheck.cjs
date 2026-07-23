// Catches JSX components and top-level identifiers that are used but never
// defined or imported — the class of bug plain syntax parsing cannot see.
const ts = require('/home/claude/node_modules/typescript');
const fs = require('fs'), path = require('path');

function walk(d, out = []) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) {
      if (!['node_modules','dist','dist-electron','release','docs'].includes(e.name)) walk(p, out);
    } else if (/\.tsx?$/.test(e.name)) out.push(p);
  }
  return out;
}

const GLOBALS = new Set(['React','JSX','console','window','document','process','Math','JSON','Number','String','Boolean','Object','Array','Date','Promise','Set','Map','Error','Buffer','URL','encodeURIComponent','decodeURIComponent','setTimeout','clearTimeout','setInterval','clearInterval','NodeJS','globalThis','Intl','isNaN','parseInt','parseFloat','structuredClone','fetch','AbortController','TextEncoder','TextDecoder']);

let problems = 0;
for (const file of walk('.')) {
  const src = fs.readFileSync(file, 'utf8');
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.ES2022, true,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);

  const defined = new Set(GLOBALS);
  const used = new Map();

  const collect = (node) => {
    if (ts.isImportDeclaration(node) && node.importClause) {
      const c = node.importClause;
      if (c.name) defined.add(c.name.text);
      if (c.namedBindings) {
        if (ts.isNamedImports(c.namedBindings)) for (const el of c.namedBindings.elements) defined.add(el.name.text);
        else defined.add(c.namedBindings.name.text);
      }
    }
    if (ts.isFunctionDeclaration(node) && node.name) defined.add(node.name.text);
    if (ts.isClassDeclaration(node) && node.name) defined.add(node.name.text);
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) defined.add(node.name.text);
    if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node) || ts.isEnumDeclaration(node)) defined.add(node.name.text);

    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(sf);
      if (/^[A-Z]/.test(tag)) {
        const root = tag.split('.')[0];
        const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
        if (!used.has(root)) used.set(root, line + 1);
      }
    }
    ts.forEachChild(node, collect);
  };
  ts.forEachChild(sf, collect);

  for (const [name, line] of used) {
    if (!defined.has(name)) {
      console.log(`UNDEFINED  ${file}:${line}  <${name}>`);
      problems++;
    }
  }
}
console.log(problems === 0 ? '\nno undefined JSX components' : `\n${problems} undefined reference(s)`);
