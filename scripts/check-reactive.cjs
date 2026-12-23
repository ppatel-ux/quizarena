const ts = require('typescript');
const fs = require('node:fs');

let subscriptions = 0;
let violations = 0;
for (const file of ts.sys.readDirectory('src', ['.ts'])) {
  const source = ts.createSourceFile(
    file,
    fs.readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  );
  function report(node, message) {
    const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
    console.error(file + ':' + line + ' ' + message);
    violations++;
  }

  function visit(node) {
    if (ts.isCallExpression(node)) {
      const fn = node.expression;
      const name = ts.isPropertyAccessExpression(fn) ? fn.name.text : fn.getText();
      if (name === 'subscribe') {
        subscriptions++;
        const owner = ts.findAncestor(node, ts.isFunctionLike);
        if (
          !owner ||
          !(
            ts.isConstructorDeclaration(owner) ||
            (ts.isMethodDeclaration(owner) && owner.name.getText() === 'ngOnInit')
          )
        ) {
          report(node, 'Subscribe only in a constructor or ngOnInit.');
        }
      }
      if (['firstValueFrom', 'lastValueFrom', 'toPromise', 'then'].includes(name)) {
        report(node, 'Use an RxJS pipeline instead.');
      }
    }
    if (
      node.kind === ts.SyntaxKind.AsyncKeyword ||
      ts.isAwaitExpression(node) ||
      (ts.isIdentifier(node) && node.text === 'Promise')
    ) {
      report(node, 'Keep asynchronous application logic in RxJS.');
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
}
console.log(subscriptions + ' subscriptions checked, ' + violations + ' violations.');
if (violations) process.exitCode = 1;
