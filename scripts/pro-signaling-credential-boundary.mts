import ts from 'typescript';

function unwrapExpression(expression: ts.Expression): ts.Expression {
  let current = expression;
  while (
    ts.isParenthesizedExpression(current) ||
    ts.isAsExpression(current) ||
    ts.isTypeAssertionExpression(current) ||
    ts.isNonNullExpression(current) ||
    ts.isSatisfiesExpression(current)
  ) {
    current = current.expression;
  }
  return current;
}

function walk(node: ts.Node, visitor: (node: ts.Node) => void): void {
  visitor(node);
  ts.forEachChild(node, (child) => walk(child, visitor));
}

function literalPropertyName(
  expression: ts.Expression,
  constantStrings: ReadonlyMap<string, string>,
): string | null {
  const current = unwrapExpression(expression);
  if (ts.isPropertyAccessExpression(current)) return current.name.text;
  if (!ts.isElementAccessExpression(current) || !current.argumentExpression) return null;
  return staticStringValue(current.argumentExpression, constantStrings);
}

function staticStringValue(
  expression: ts.Expression,
  constantStrings: ReadonlyMap<string, string>,
): string | null {
  const current = unwrapExpression(expression);
  if (ts.isStringLiteral(current) || ts.isNoSubstitutionTemplateLiteral(current)) {
    return current.text;
  }
  if (ts.isIdentifier(current)) return constantStrings.get(current.text) ?? null;
  if (ts.isBinaryExpression(current) && current.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = staticStringValue(current.left, constantStrings);
    const right = staticStringValue(current.right, constantStrings);
    return left === null || right === null ? null : `${left}${right}`;
  }
  return null;
}

/** Names that hold URL search parameters: direct aliases, destructured ones and aliases of those. */
function searchParamsAliases(
  sourceFile: ts.SourceFile,
  constantStrings: ReadonlyMap<string, string>,
): ReadonlySet<string> {
  const aliases = new Set<string>();
  const assignments: Array<{ name: string; expression: ts.Expression }> = [];
  walk(sourceFile, (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      assignments.push({ name: node.name.text, expression: node.initializer });
    } else if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isIdentifier(node.left)
    ) {
      assignments.push({ name: node.left.text, expression: node.right });
    } else if (
      ts.isBindingElement(node) &&
      ts.isObjectBindingPattern(node.parent) &&
      ts.isIdentifier(node.name)
    ) {
      const property = node.propertyName ?? node.name;
      const propertyName = ts.isComputedPropertyName(property)
        ? staticStringValue(property.expression, constantStrings)
        : property.text;
      if (propertyName === 'searchParams') aliases.add(node.name.text);
    }
  });

  let changed = true;
  while (changed) {
    changed = false;
    for (const { name, expression } of assignments) {
      if (aliases.has(name) || !isSearchParams(expression, aliases, constantStrings)) continue;
      aliases.add(name);
      changed = true;
    }
  }
  return aliases;
}

function isSearchParams(
  expression: ts.Expression,
  aliases: ReadonlySet<string>,
  constantStrings: ReadonlyMap<string, string>,
): boolean {
  const current = unwrapExpression(expression);
  if (ts.isIdentifier(current)) return aliases.has(current.text);
  return literalPropertyName(current, constantStrings) === 'searchParams';
}

function analyzeWorker(workerSource: string): {
  readsTicketQuery: boolean;
  credentialReaderBody: string;
  transportImports: Set<string>;
} {
  const sourceFile = ts.createSourceFile(
    'signaling-worker.ts',
    workerSource,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.JS,
  );
  const constantAssignments: Array<{ name: string; expression: ts.Expression }> = [];
  const constantStrings = new Map<string, string>();

  walk(sourceFile, (node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer &&
      ts.isVariableDeclarationList(node.parent) &&
      (node.parent.flags & ts.NodeFlags.Const) !== 0
    ) {
      constantAssignments.push({ name: node.name.text, expression: node.initializer });
    }
  });

  let changed = true;
  while (changed) {
    changed = false;
    for (const assignment of constantAssignments) {
      if (constantStrings.has(assignment.name)) continue;
      const value = staticStringValue(assignment.expression, constantStrings);
      if (value !== null) {
        constantStrings.set(assignment.name, value);
        changed = true;
      }
    }
  }

  const paramsAliases = searchParamsAliases(sourceFile, constantStrings);
  const transportImports = new Set<string>();
  for (const statement of sourceFile.statements) {
    if (
      !ts.isImportDeclaration(statement) ||
      !ts.isStringLiteral(statement.moduleSpecifier) ||
      statement.moduleSpecifier.text !== './signaling-transport.ts' ||
      statement.importClause?.isTypeOnly
    )
      continue;
    const bindings = statement.importClause?.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) continue;
    for (const binding of bindings.elements) {
      if (!binding.isTypeOnly && !binding.propertyName) transportImports.add(binding.name.text);
    }
  }
  let readsTicketQuery = false;
  let credentialReaderBody = '';
  walk(sourceFile, (node) => {
    if (
      ts.isFunctionDeclaration(node) &&
      node.name?.text === 'readProSignalingCredential' &&
      node.body
    ) {
      credentialReaderBody = node.body.getText(sourceFile);
    }
    if (!ts.isCallExpression(node) || node.arguments.length < 1) return;
    const callable = unwrapExpression(node.expression);
    if (!ts.isPropertyAccessExpression(callable) && !ts.isElementAccessExpression(callable)) {
      return;
    }
    const method = literalPropertyName(callable, constantStrings);
    if (method !== 'get' && method !== 'getAll' && method !== 'has') return;
    const argument = node.arguments[0];
    if (argument === undefined) return;
    const key = staticStringValue(argument, constantStrings);
    if (
      key === 'ticket' ||
      (key === null && isSearchParams(callable.expression, paramsAliases, constantStrings))
    ) {
      readsTicketQuery = true;
    }
  });

  return { readsTicketQuery, credentialReaderBody, transportImports };
}

/**
 * Permanently pin the PRO WebSocket credential to the two-token subprotocol
 * contract. URL query credentials and their retired rollout machinery must
 * never return through a later refactor.
 */
export function validateProSignalingCredentialBoundary({
  workerSource,
  transportSource,
}: {
  workerSource: string;
  transportSource: string;
}): string[] {
  const errors: string[] = [];
  const { readsTicketQuery, credentialReaderBody, transportImports } = analyzeWorker(workerSource);

  if (readsTicketQuery) {
    errors.push('PRO signaling must never read a ticket credential from URL search parameters');
  }
  if (
    !transportImports.has('PRO_SIGNALING_WEBSOCKET_PROTOCOL') ||
    !credentialReaderBody.includes('PRO_SIGNALING_WEBSOCKET_PROTOCOL') ||
    !transportSource.includes(
      "export const PRO_SIGNALING_WEBSOCKET_PROTOCOL = 'mxqr.pro-signaling.v1';",
    )
  ) {
    errors.push('PRO signaling must retain the stable WebSocket protocol marker');
  }
  if (
    !transportImports.has('PRO_SIGNALING_TICKET_PROTOCOL_PREFIX') ||
    !credentialReaderBody.includes('PRO_SIGNALING_TICKET_PROTOCOL_PREFIX') ||
    !transportSource.includes("export const PRO_SIGNALING_TICKET_PROTOCOL_PREFIX = 'mxqr.ticket.';")
  ) {
    errors.push('PRO signaling must retain the dedicated ticket subprotocol prefix');
  }
  if (!credentialReaderBody.includes("request.headers.get('Sec-WebSocket-Protocol')")) {
    errors.push('PRO signaling credentials must come from Sec-WebSocket-Protocol');
  }
  if (!credentialReaderBody.includes('url.search || url.hash')) {
    errors.push('PRO signaling credential parsing must reject every URL query or fragment');
  }
  if (!credentialReaderBody.includes('protocols.length !== 2')) {
    errors.push('PRO signaling must require exactly the stable marker and one ticket token');
  }
  if (/PRO_SIGNALING_[A-Z0-9_]*QUERY[A-Z0-9_]*UNTIL/u.test(workerSource)) {
    errors.push('PRO signaling must not retain a dated query-credential cutoff');
  }
  if (/PRO_SIGNALING_[A-Z0-9_]*UPDATE_REQUIRED/u.test(workerSource)) {
    errors.push('PRO signaling must not retain retired client-refresh compatibility');
  }
  return errors;
}
