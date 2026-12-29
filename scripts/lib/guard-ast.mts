/** Reading a parsed source file, shared by the static guards. */

import ts from 'typescript';

const parsedSources = new Map<string, { readonly text: string; readonly file: ts.SourceFile }>();

/**
 * Parse one source, or return its tree from the last call. The text decides:
 * a guard's test seeds a violation into a copy of a file it has parsed before,
 * and that copy must be parsed again.
 */
export function parseSource(relPath: string, text: string): ts.SourceFile {
  const parsed = parsedSources.get(relPath);
  if (parsed?.text === text) return parsed.file;
  const file = ts.createSourceFile(relPath, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  parsedSources.set(relPath, { text, file });
  return file;
}

export function visit(node: ts.Node, callback: (node: ts.Node) => void): void {
  callback(node);
  node.forEachChild((child) => visit(child, callback));
}

export interface UnwrapOptions {
  /** Open `await x` as well: the caller asks what is imported, not what the value is. */
  readonly awaited?: boolean;
}

/** The expression inside parentheses, type assertions and `!`. */
export function unwrapExpression(
  expression: ts.Expression,
  { awaited = false }: UnwrapOptions = {},
): ts.Expression {
  let current = expression;
  while (
    ts.isParenthesizedExpression(current) ||
    ts.isAsExpression(current) ||
    ts.isSatisfiesExpression(current) ||
    ts.isNonNullExpression(current) ||
    ts.isTypeAssertionExpression(current) ||
    (awaited && ts.isAwaitExpression(current))
  ) {
    current = current.expression;
  }
  return current;
}

/** Name of a property access (`a.b`) or string-keyed element access (`a['b']`). */
export function memberName(node: ts.Node): string | null {
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)) {
    return node.argumentExpression.text;
  }
  return null;
}

/** Last identifier of a receiver: `window.history` -> `history`, `this` -> `this`. */
export function receiverName(expression: ts.Expression): string | null {
  const current = unwrapExpression(expression);
  if (ts.isIdentifier(current)) return current.text;
  if (current.kind === ts.SyntaxKind.ThisKeyword) return 'this';
  return memberName(current);
}

export function isAssignmentTarget(node: ts.Node): boolean {
  const parent = node.parent;
  return (
    ts.isBinaryExpression(parent) &&
    parent.left === node &&
    parent.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
    parent.operatorToken.kind <= ts.SyntaxKind.LastAssignment
  );
}

export function propertyNameText(name: ts.PropertyName): string {
  if (ts.isIdentifier(name) || ts.isPrivateIdentifier(name)) return name.text;
  if (ts.isStringLiteralLike(name) || ts.isNumericLiteral(name)) return name.text;
  return name.getText();
}
