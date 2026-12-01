/**
 * Analisador estático lexical/sintático (zero dependências externas) para proteger
 * objetos SQL manuais do CineMatch em migrations geradas/revisadas.
 *
 * Limitações conhecidas da análise estática (mitigadas em tempo de execução pelas
 * Suítes PostgreSQL 01 e 04):
 * - Comandos montados dinamicamente em strings passadas a `EXECUTE '...'` dentro de blocos PL/pgSQL.
 * - Cadeias indiretas de `ALTER ... RENAME TO` em múltiplos passos ou redirecionamento via `SET search_path`.
 * - Alteração de corpo de função via `CREATE OR REPLACE FUNCTION` que esvazie o comportamento sem dropar.
 * - Efeitos colaterais em cascata de `DROP TABLE` / `DROP SCHEMA ... CASCADE`.
 */
import {
  EXPECTED_CHECK_CONSTRAINTS,
  EXPECTED_GIN_INDEXES,
  EXPECTED_NOT_NULL_ARRAYS,
  EXPECTED_TRIGGER_FUNCTION_NAME,
  EXPECTED_TRIGGER_NAME,
  PROTECTED_FUNCTIONS,
  PROTECTED_MANUAL_INDEXES,
} from './pg-test-harness';

export type ManualObjectType = 'INDEX' | 'NOT_NULL' | 'CHECK' | 'TRIGGER' | 'FUNCTION';

export interface ParsedAuthorizations {
  allowedObjects: Set<string>;
  malformedAuthorizations: string[];
}

type TokenKind = 'word' | 'ident' | 'string' | 'dollar_string' | 'punct' | 'other';

interface SqlToken {
  kind: TokenKind;
  value: string;
}

interface LineComment {
  line: number;
  text: string;
}

interface TokenizeResult {
  tokens: SqlToken[];
  lineComments: LineComment[];
}

interface QualifiedName {
  schema: string | null;
  nameToken: SqlToken;
  nextIndex: number;
}

const KNOWN_PROTECTED_KEYS: Set<string> = new Set([
  ...PROTECTED_MANUAL_INDEXES.map((idx) => `INDEX:${idx}`),
  ...EXPECTED_NOT_NULL_ARRAYS.map((arr) => `NOT_NULL:${arr.table}.${arr.column}`),
  ...EXPECTED_CHECK_CONSTRAINTS.map((chk) => `CHECK:${chk.table}.${chk.name}`),
  `TRIGGER:${EXPECTED_TRIGGER_NAME}`,
  ...PROTECTED_FUNCTIONS.map((fn) => `FUNCTION:${fn}`),
]);

const TRIVIAL_REASONS = new Set([
  'todo',
  'tbd',
  'n/a',
  'na',
  'none',
  'ok',
  'test',
  'teste',
  'fix',
  'temp',
  'placeholder',
  'ignore',
]);

const AUTH_PREFIX_REGEX = /^\s*--\s*cinematch-allow-manual-drop\b/i;
const STRICT_AUTH_LINE_REGEX =
  /^\s*--\s*cinematch-allow-manual-drop:\s*(INDEX|NOT_NULL|CHECK|TRIGGER|FUNCTION):([A-Za-z0-9_.]+)\s+reason=(.+)$/;

function decodeUnicodeEscapes(raw: string, escapeChar = '\\'): string {
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    if (raw[i] === escapeChar) {
      if (raw[i + 1] === escapeChar) {
        out += escapeChar;
        i += 1;
        continue;
      }
      if (raw[i + 1] === '+') {
        const hex6 = raw.slice(i + 2, i + 8);
        if (/^[0-9a-fA-F]{6}$/.test(hex6)) {
          out += String.fromCodePoint(parseInt(hex6, 16));
          i += 7;
          continue;
        }
      }
      const hex4 = raw.slice(i + 1, i + 5);
      if (/^[0-9a-fA-F]{4}$/.test(hex4)) {
        out += String.fromCodePoint(parseInt(hex4, 16));
        i += 4;
        continue;
      }
    }
    out += raw[i];
  }
  return out;
}

function readSingleQuoted(sql: string, startIndex: number, escapeBackslash: boolean): [string, number] {
  let i = startIndex;
  const len = sql.length;
  let val = '';
  while (i < len) {
    if (escapeBackslash && sql[i] === '\\' && i + 1 < len) {
      val += sql[i + 1];
      i += 2;
    } else if (sql[i] === "'") {
      if (sql[i + 1] === "'") {
        val += "'";
        i += 2;
      } else {
        return [val, i + 1];
      }
    } else {
      val += sql[i];
      i += 1;
    }
  }
  return [val, len];
}

function readDoubleQuoted(sql: string, startIndex: number): [string, number] {
  let i = startIndex;
  const len = sql.length;
  let ident = '';
  while (i < len) {
    if (sql[i] === '"') {
      if (sql[i + 1] === '"') {
        ident += '"';
        i += 2;
      } else {
        return [ident, i + 1];
      }
    } else {
      ident += sql[i];
      i += 1;
    }
  }
  return [ident, len];
}

function maybeReadUescape(sql: string, indexAfterLiteral: number): [string, number] {
  const uescapeRegex = /\s+UESCAPE\s+'([^'])'/iy;
  uescapeRegex.lastIndex = indexAfterLiteral;
  const m = uescapeRegex.exec(sql);
  if (m) {
    return [m[1], uescapeRegex.lastIndex];
  }
  return ['\\', indexAfterLiteral];
}

function tokenizeSql(sql: string): TokenizeResult {
  const tokens: SqlToken[] = [];
  const lineComments: LineComment[] = [];
  const len = sql.length;
  let i = 0;
  let lineNum = 1;

  const dollarTagSticky = /\$([A-Za-z_][A-Za-z0-9_]*)?\$/y;
  const wordSticky = /[A-Za-z_][A-Za-z0-9_$]*/y;

  const advanceLineCount = (start: number, end: number): void => {
    for (let k = start; k < end; k += 1) {
      if (sql[k] === '\n') {
        lineNum += 1;
      }
    }
  };

  while (i < len) {
    const ch = sql[i];

    if (/\s/.test(ch)) {
      if (ch === '\n') {
        lineNum += 1;
      }
      i += 1;
      continue;
    }

    // Line comment: -- ... (recorded only in top-level lexical position, outside strings/block comments)
    if (ch === '-' && sql[i + 1] === '-') {
      const start = i;
      i += 2;
      while (i < len && sql[i] !== '\n' && sql[i] !== '\r') {
        i += 1;
      }
      lineComments.push({ line: lineNum, text: sql.slice(start, i) });
      continue;
    }

    // Nested block comment: /* ... /* ... */ ... */
    if (ch === '/' && sql[i + 1] === '*') {
      let depth = 1;
      i += 2;
      while (i < len && depth > 0) {
        if (sql[i] === '\n') {
          lineNum += 1;
          i += 1;
        } else if (sql[i] === '/' && sql[i + 1] === '*') {
          depth += 1;
          i += 2;
        } else if (sql[i] === '*' && sql[i + 1] === '/') {
          depth -= 1;
          i += 2;
        } else {
          i += 1;
        }
      }
      continue;
    }

    // Dollar-quoted string: $$...$$ or $tag$...$tag$
    if (ch === '$') {
      dollarTagSticky.lastIndex = i;
      const tagMatch = dollarTagSticky.exec(sql);
      if (tagMatch) {
        const delim = tagMatch[0];
        const bodyStart = i + delim.length;
        const end = sql.indexOf(delim, bodyStart);
        if (end === -1) {
          advanceLineCount(bodyStart, len);
          tokens.push({ kind: 'dollar_string', value: sql.slice(bodyStart) });
          i = len;
        } else {
          advanceLineCount(bodyStart, end);
          tokens.push({ kind: 'dollar_string', value: sql.slice(bodyStart, end) });
          i = end + delim.length;
        }
        continue;
      }
    }

    // Unicode-escaped identifier U&"..." or string U&'...'
    if ((ch === 'u' || ch === 'U') && sql[i + 1] === '&') {
      if (sql[i + 2] === '"') {
        const [rawIdent, nextIdx] = readDoubleQuoted(sql, i + 3);
        const [esc, finalIdx] = maybeReadUescape(sql, nextIdx);
        advanceLineCount(i + 3, finalIdx);
        tokens.push({ kind: 'ident', value: decodeUnicodeEscapes(rawIdent, esc) });
        i = finalIdx;
        continue;
      }
      if (sql[i + 2] === "'") {
        const [rawStr, nextIdx] = readSingleQuoted(sql, i + 3, false);
        const [esc, finalIdx] = maybeReadUescape(sql, nextIdx);
        advanceLineCount(i + 3, finalIdx);
        tokens.push({ kind: 'string', value: decodeUnicodeEscapes(rawStr, esc) });
        i = finalIdx;
        continue;
      }
    }

    // E'...' escaped string literal
    if ((ch === 'e' || ch === 'E') && sql[i + 1] === "'") {
      const [val, nextIdx] = readSingleQuoted(sql, i + 2, true);
      advanceLineCount(i + 2, nextIdx);
      tokens.push({ kind: 'string', value: val });
      i = nextIdx;
      continue;
    }

    // Standard single-quoted string literal '...'
    if (ch === "'") {
      const [val, nextIdx] = readSingleQuoted(sql, i + 1, false);
      advanceLineCount(i + 1, nextIdx);
      tokens.push({ kind: 'string', value: val });
      i = nextIdx;
      continue;
    }

    // Double-quoted identifier "..."
    if (ch === '"') {
      const [ident, nextIdx] = readDoubleQuoted(sql, i + 1);
      advanceLineCount(i + 1, nextIdx);
      tokens.push({ kind: 'ident', value: ident });
      i = nextIdx;
      continue;
    }

    // Unquoted keyword or identifier (folded to lowercase like PostgreSQL)
    if (/[A-Za-z_]/.test(ch)) {
      wordSticky.lastIndex = i;
      const wordMatch = wordSticky.exec(sql);
      if (wordMatch) {
        tokens.push({ kind: 'word', value: wordMatch[0].toLowerCase() });
        i += wordMatch[0].length;
        continue;
      }
    }

    // Punctuation
    if (ch === ';' || ch === ',' || ch === '.' || ch === '(' || ch === ')' || ch === '*') {
      tokens.push({ kind: 'punct', value: ch });
      i += 1;
      continue;
    }

    tokens.push({ kind: 'other', value: ch });
    i += 1;
  }

  return { tokens, lineComments };
}

function splitStatements(tokens: SqlToken[]): SqlToken[][] {
  const statements: SqlToken[][] = [];
  let current: SqlToken[] = [];

  for (const tok of tokens) {
    if (tok.kind === 'punct' && tok.value === ';') {
      if (current.length > 0) {
        statements.push(current);
        current = [];
      }
    } else {
      current.push(tok);
    }
  }
  if (current.length > 0) {
    statements.push(current);
  }
  return statements;
}

const DDL_START_WORDS = new Set(['drop', 'alter', 'create', 'do']);

function stripPlpgsqlPrefixes(stmt: SqlToken[]): SqlToken[] {
  let idx = 0;

  while (idx < stmt.length) {
    if (DDL_START_WORDS.has(stmt[idx]?.kind === 'word' ? stmt[idx].value : '')) {
      return stmt.slice(idx);
    }

    // Strip PL/pgSQL <<label>>
    if (
      stmt[idx]?.kind === 'other' &&
      stmt[idx].value === '<' &&
      stmt[idx + 1]?.kind === 'other' &&
      stmt[idx + 1].value === '<'
    ) {
      let k = idx + 2;
      while (k + 1 < stmt.length) {
        if (stmt[k]?.value === '>' && stmt[k + 1]?.value === '>') {
          idx = k + 2;
          break;
        }
        k += 1;
      }
      if (k + 1 >= stmt.length) {
        break;
      }
      continue;
    }

    // Strip DECLARE ... BEGIN / BEGIN / ELSE / LOOP
    if (isWord(stmt[idx], 'begin') || isWord(stmt[idx], 'else') || isWord(stmt[idx], 'loop')) {
      idx += 1;
      continue;
    }

    // Strip IF <cond> THEN / ELSIF <cond> THEN / WHEN <cond> THEN
    if (
      isWord(stmt[idx], 'if') ||
      isWord(stmt[idx], 'elsif') ||
      isWord(stmt[idx], 'when') ||
      isWord(stmt[idx], 'exception')
    ) {
      let k = idx + 1;
      while (k < stmt.length && !isWord(stmt[k], 'then')) {
        k += 1;
      }
      if (k < stmt.length && isWord(stmt[k], 'then')) {
        idx = k + 1;
        continue;
      }
      break;
    }

    // Strip FOR ... LOOP / WHILE ... LOOP
    if (isWord(stmt[idx], 'for') || isWord(stmt[idx], 'while')) {
      let k = idx + 1;
      while (k < stmt.length && !isWord(stmt[k], 'loop')) {
        k += 1;
      }
      if (k < stmt.length && isWord(stmt[k], 'loop')) {
        idx = k + 1;
        continue;
      }
      break;
    }

    break;
  }

  return stmt;
}

function expandStatementsRecursive(tokens: SqlToken[], depth: number, inPlpgsql: boolean): SqlToken[][] {
  const topStatements = splitStatements(tokens);
  const result: SqlToken[][] = [];

  for (const rawStmt of topStatements) {
    const stmt = inPlpgsql
      ? stripPlpgsqlPrefixes(rawStmt)
      : isWord(rawStmt[0], 'begin') && DDL_START_WORDS.has(rawStmt[1]?.value ?? '')
        ? rawStmt.slice(1)
        : rawStmt;

    result.push(stmt);

    if (depth < 8 && isWord(stmt[0], 'do')) {
      for (const tok of stmt) {
        if (tok.kind === 'dollar_string' || tok.kind === 'string') {
          const inner = tokenizeSql(tok.value).tokens;
          result.push(...expandStatementsRecursive(inner, depth + 1, true));
        }
      }
    }
  }

  return result;
}

function isWord(tok: SqlToken | undefined, expectedLower: string): boolean {
  return tok?.kind === 'word' && tok.value === expectedLower;
}

function isPunct(tok: SqlToken | undefined, ch: string): boolean {
  return tok?.kind === 'punct' && tok.value === ch;
}

function isIdentifierToken(tok: SqlToken | undefined): tok is SqlToken {
  return tok?.kind === 'word' || tok?.kind === 'ident';
}

function isPublicOrUnqualified(schema: string | null): boolean {
  return schema === null || schema === 'public';
}

function matchesIdentifier(tok: SqlToken | undefined, expectedExact: string): boolean {
  if (!tok) {
    return false;
  }
  if (tok.kind === 'ident' || tok.kind === 'word') {
    return tok.value === expectedExact;
  }
  return false;
}

function parseQualifiedName(tokens: SqlToken[], startIdx: number): QualifiedName | null {
  const parts: SqlToken[] = [];
  let idx = startIdx;

  while (parts.length < 3 && isIdentifierToken(tokens[idx])) {
    parts.push(tokens[idx]);
    idx += 1;
    if (parts.length < 3 && isPunct(tokens[idx], '.') && isIdentifierToken(tokens[idx + 1])) {
      idx += 1;
      continue;
    }
    break;
  }

  if (parts.length === 0) {
    return null;
  }
  if (parts.length === 1) {
    return { schema: null, nameToken: parts[0], nextIndex: idx };
  }
  if (parts.length === 2) {
    return { schema: parts[0].value, nameToken: parts[1], nextIndex: idx };
  }
  // 3-part name: catalog.schema.object -> schema is parts[1], object is parts[2]
  return { schema: parts[1].value, nameToken: parts[2], nextIndex: idx };
}

function splitTopLevelCommaActions(tokens: SqlToken[]): SqlToken[][] {
  const actions: SqlToken[][] = [];
  let current: SqlToken[] = [];
  let parenDepth = 0;

  for (const tok of tokens) {
    if (isPunct(tok, '(')) {
      parenDepth += 1;
      current.push(tok);
    } else if (isPunct(tok, ')')) {
      parenDepth = Math.max(0, parenDepth - 1);
      current.push(tok);
    } else if (isPunct(tok, ',') && parenDepth === 0) {
      if (current.length > 0) {
        actions.push(current);
        current = [];
      }
    } else {
      current.push(tok);
    }
  }

  if (current.length > 0) {
    actions.push(current);
  }
  return actions;
}

function skipBalancedParens(tokens: SqlToken[], startIdx: number): number {
  if (!isPunct(tokens[startIdx], '(')) {
    return startIdx;
  }
  let depth = 0;
  let i = startIdx;
  while (i < tokens.length) {
    if (isPunct(tokens[i], '(')) {
      depth += 1;
    } else if (isPunct(tokens[i], ')')) {
      depth -= 1;
      if (depth === 0) {
        return i + 1;
      }
    }
    i += 1;
  }
  return tokens.length;
}

function parseDropIndexTargets(stmt: SqlToken[]): QualifiedName[] | null {
  if (!isWord(stmt[0], 'drop') || !isWord(stmt[1], 'index')) {
    return null;
  }
  let idx = 2;
  if (isWord(stmt[idx], 'concurrently')) {
    idx += 1;
  }
  if (isWord(stmt[idx], 'if') && isWord(stmt[idx + 1], 'exists')) {
    idx += 2;
  }

  const targets: QualifiedName[] = [];
  while (idx < stmt.length) {
    const qname = parseQualifiedName(stmt, idx);
    if (!qname) {
      return null;
    }
    targets.push(qname);
    idx = qname.nextIndex;
    if (isPunct(stmt[idx], ',')) {
      idx += 1;
      continue;
    }
    break;
  }

  if (targets.length === 0) {
    return null;
  }

  if (idx < stmt.length) {
    if ((isWord(stmt[idx], 'cascade') || isWord(stmt[idx], 'restrict')) && idx + 1 === stmt.length) {
      return targets;
    }
    return null;
  }

  return targets;
}

function parseAlterTableHeader(
  stmt: SqlToken[],
): { table: QualifiedName; actionTokens: SqlToken[] } | null {
  if (!isWord(stmt[0], 'alter') || !isWord(stmt[1], 'table')) {
    return null;
  }
  let idx = 2;
  if (isWord(stmt[idx], 'if') && isWord(stmt[idx + 1], 'exists')) {
    idx += 2;
  }
  if (isWord(stmt[idx], 'only')) {
    idx += 1;
  }

  const table = parseQualifiedName(stmt, idx);
  if (!table) {
    return null;
  }
  idx = table.nextIndex;

  if (isPunct(stmt[idx], '*')) {
    idx += 1;
  }

  return { table, actionTokens: stmt.slice(idx) };
}

function parseDropNotNullColumn(action: SqlToken[]): SqlToken | null {
  if (!isWord(action[0], 'alter')) {
    return null;
  }
  let idx = 1;
  if (isWord(action[idx], 'column')) {
    idx += 1;
  }
  const col = action[idx];
  if (!isIdentifierToken(col)) {
    return null;
  }
  if (
    isWord(action[idx + 1], 'drop') &&
    isWord(action[idx + 2], 'not') &&
    isWord(action[idx + 3], 'null') &&
    idx + 4 === action.length
  ) {
    return col;
  }
  return null;
}

function parseDropColumnAction(action: SqlToken[]): SqlToken | null {
  if (!isWord(action[0], 'drop')) {
    return null;
  }
  let idx = 1;
  if (isWord(action[idx], 'column')) {
    idx += 1;
  } else if (isWord(action[idx], 'constraint') || isWord(action[idx], 'trigger')) {
    return null;
  }
  if (isWord(action[idx], 'if') && isWord(action[idx + 1], 'exists')) {
    idx += 2;
  }
  const col = action[idx];
  return isIdentifierToken(col) ? col : null;
}

function parseDropConstraintAction(action: SqlToken[]): SqlToken | null {
  if (!isWord(action[0], 'drop') || !isWord(action[1], 'constraint')) {
    return null;
  }
  let idx = 2;
  if (isWord(action[idx], 'if') && isWord(action[idx + 1], 'exists')) {
    idx += 2;
  }
  const con = action[idx];
  return isIdentifierToken(con) ? con : null;
}

function isContentTriggerResetCreateStatement(stmt: SqlToken[] | undefined): boolean {
  if (!stmt || !isWord(stmt[0], 'create')) {
    return false;
  }
  let idx = 1;
  if (isWord(stmt[idx], 'or') && isWord(stmt[idx + 1], 'replace')) {
    idx += 2;
  }
  if (!isWord(stmt[idx], 'trigger')) {
    return false;
  }
  idx += 1;
  if (!matchesIdentifier(stmt[idx], EXPECTED_TRIGGER_NAME)) {
    return false;
  }
  idx += 1;
  if (!isWord(stmt[idx], 'before') || !isWord(stmt[idx + 1], 'delete')) {
    return false;
  }
  idx += 2;
  if (!isWord(stmt[idx], 'on')) {
    return false;
  }
  idx += 1;
  const qtable = parseQualifiedName(stmt, idx);
  if (!qtable || !isPublicOrUnqualified(qtable.schema) || !matchesIdentifier(qtable.nameToken, 'Content')) {
    return false;
  }
  idx = qtable.nextIndex;

  // Strictly require FOR [EACH] ROW and forbid WHEN (...) or any other clause before EXECUTE
  if (!isWord(stmt[idx], 'for')) {
    return false;
  }
  idx += 1;
  if (isWord(stmt[idx], 'each')) {
    idx += 1;
  }
  if (!isWord(stmt[idx], 'row')) {
    return false;
  }
  idx += 1;

  if (!isWord(stmt[idx], 'execute')) {
    return false;
  }
  idx += 1;
  if (!isWord(stmt[idx], 'function') && !isWord(stmt[idx], 'procedure')) {
    return false;
  }
  idx += 1;

  const qfn = parseQualifiedName(stmt, idx);
  if (
    !qfn ||
    !isPublicOrUnqualified(qfn.schema) ||
    !matchesIdentifier(qfn.nameToken, EXPECTED_TRIGGER_FUNCTION_NAME)
  ) {
    return false;
  }
  idx = qfn.nextIndex;
  return isPunct(stmt[idx], '(') && isPunct(stmt[idx + 1], ')') && idx + 2 === stmt.length;
}

export function isAllowedManualDiffStatement(statement: string): boolean {
  const stmts = splitStatements(tokenizeSql(statement).tokens);
  if (stmts.length !== 1) {
    return false;
  }
  const stmt = stmts[0];

  const dropIndexes = parseDropIndexTargets(stmt);
  if (dropIndexes) {
    return dropIndexes.every(
      (q) =>
        isPublicOrUnqualified(q.schema) &&
        PROTECTED_MANUAL_INDEXES.some((idxName) => matchesIdentifier(q.nameToken, idxName)),
    );
  }

  const alterTable = parseAlterTableHeader(stmt);
  if (alterTable && isPublicOrUnqualified(alterTable.table.schema)) {
    const actions = splitTopLevelCommaActions(alterTable.actionTokens);
    if (actions.length === 0) {
      return false;
    }
    return actions.every((action) => {
      const col = parseDropNotNullColumn(action);
      if (!col) {
        return false;
      }
      return EXPECTED_NOT_NULL_ARRAYS.some(
        (pair) =>
          matchesIdentifier(alterTable.table.nameToken, pair.table) &&
          matchesIdentifier(col, pair.column),
      );
    });
  }

  return false;
}

export function parseManualDropAuthorizations(sql: string): ParsedAuthorizations {
  const allowedObjects = new Set<string>();
  const malformedAuthorizations: string[] = [];

  const { lineComments } = tokenizeSql(sql);
  for (const comment of lineComments) {
    if (!AUTH_PREFIX_REGEX.test(comment.text)) {
      continue;
    }

    const match = comment.text.match(STRICT_AUTH_LINE_REGEX);
    if (!match) {
      malformedAuthorizations.push(
        `Linha ${comment.line}: autorização malformada ou genérica (${comment.text.trim()}). Formato exigido: -- cinematch-allow-manual-drop: <INDEX|NOT_NULL|CHECK|TRIGGER|FUNCTION>:<ALVO> reason=<justificativa >= 10 chars>`,
      );
      continue;
    }

    const [, objectType, target, rawReason] = match;
    const key = `${objectType}:${target}`;
    if (!KNOWN_PROTECTED_KEYS.has(key)) {
      malformedAuthorizations.push(
        `Linha ${comment.line}: alvo desconhecido ou não protegido '${key}' na autorização.`,
      );
      continue;
    }

    const trimmedReason = rawReason.trim();
    const compactReason = trimmedReason.replace(/\s+/g, '');
    if (
      compactReason.length < 10 ||
      TRIVIAL_REASONS.has(trimmedReason.toLowerCase()) ||
      /[*]/.test(trimmedReason)
    ) {
      malformedAuthorizations.push(
        `Linha ${comment.line}: justificativa insuficiente ou genérica em '${key}' (reason='${trimmedReason}').`,
      );
      continue;
    }

    allowedObjects.add(key);
  }

  return { allowedObjects, malformedAuthorizations };
}

export function validateMigrationSqlGuardrail(sql: string, fileLabel: string): string[] {
  const violations: string[] = [];
  const { allowedObjects, malformedAuthorizations } = parseManualDropAuthorizations(sql);

  for (const err of malformedAuthorizations) {
    violations.push(`[${fileLabel}] ${err}`);
  }

  const { tokens } = tokenizeSql(sql);
  const statements = expandStatementsRecursive(tokens, 0, false);

  for (let stmtIdx = 0; stmtIdx < statements.length; stmtIdx += 1) {
    const stmt = statements[stmtIdx];

    // 1. DROP INDEX [CONCURRENTLY] [IF EXISTS] <qname> [, ...]
    const dropIndexes = parseDropIndexTargets(stmt);
    if (dropIndexes) {
      for (const q of dropIndexes) {
        if (!isPublicOrUnqualified(q.schema)) {
          continue;
        }
        for (const idxName of PROTECTED_MANUAL_INDEXES) {
          const key = `INDEX:${idxName}`;
          if (!allowedObjects.has(key) && matchesIdentifier(q.nameToken, idxName)) {
            violations.push(
              `[${fileLabel}] Remoção não autorizada do índice protegido '${idxName}' (${key}).`,
            );
          }
        }
      }
      continue;
    }

    // 2. ALTER INDEX [IF EXISTS] <qname> RENAME TO ...
    if (isWord(stmt[0], 'alter') && isWord(stmt[1], 'index')) {
      let idx = 2;
      if (isWord(stmt[idx], 'if') && isWord(stmt[idx + 1], 'exists')) {
        idx += 2;
      }
      const q = parseQualifiedName(stmt, idx);
      if (q && isPublicOrUnqualified(q.schema) && isWord(stmt[q.nextIndex], 'rename')) {
        for (const idxName of PROTECTED_MANUAL_INDEXES) {
          const key = `INDEX:${idxName}`;
          if (!allowedObjects.has(key) && matchesIdentifier(q.nameToken, idxName)) {
            violations.push(
              `[${fileLabel}] Renomeação não autorizada do índice protegido '${idxName}' (${key}).`,
            );
          }
        }
      }
      continue;
    }

    // 3. ALTER TABLE ... (DROP NOT NULL, DROP COLUMN, DROP CONSTRAINT, RENAME, DISABLE TRIGGER)
    const alterTable = parseAlterTableHeader(stmt);
    if (alterTable && isPublicOrUnqualified(alterTable.table.schema)) {
      const actions = splitTopLevelCommaActions(alterTable.actionTokens);
      for (const action of actions) {
        const dropNotNullCol = parseDropNotNullColumn(action);
        const dropCol = parseDropColumnAction(action);
        const affectedCol = dropNotNullCol ?? dropCol;
        if (affectedCol) {
          for (const arr of EXPECTED_NOT_NULL_ARRAYS) {
            const key = `NOT_NULL:${arr.table}.${arr.column}`;
            if (
              !allowedObjects.has(key) &&
              matchesIdentifier(alterTable.table.nameToken, arr.table) &&
              matchesIdentifier(affectedCol, arr.column)
            ) {
              violations.push(
                `[${fileLabel}] Alteração destrutiva não autorizada de NOT NULL/coluna em '${arr.table}.${arr.column}' (${key}).`,
              );
            }
          }
        }

        // RENAME [COLUMN] <col> TO ...
        if (isWord(action[0], 'rename')) {
          let rIdx = 1;
          if (isWord(action[rIdx], 'column')) {
            rIdx += 1;
            const colTok = action[rIdx];
            for (const arr of EXPECTED_NOT_NULL_ARRAYS) {
              const key = `NOT_NULL:${arr.table}.${arr.column}`;
              if (
                !allowedObjects.has(key) &&
                matchesIdentifier(alterTable.table.nameToken, arr.table) &&
                matchesIdentifier(colTok, arr.column)
              ) {
                violations.push(
                  `[${fileLabel}] Renomeação não autorizada da coluna protegida '${arr.table}.${arr.column}' (${key}).`,
                );
              }
            }
          } else if (isWord(action[rIdx], 'constraint')) {
            rIdx += 1;
            const conTok = action[rIdx];
            for (const chk of EXPECTED_CHECK_CONSTRAINTS) {
              const key = `CHECK:${chk.table}.${chk.name}`;
              if (
                !allowedObjects.has(key) &&
                matchesIdentifier(alterTable.table.nameToken, chk.table) &&
                matchesIdentifier(conTok, chk.name)
              ) {
                violations.push(
                  `[${fileLabel}] Renomeação não autorizada da CHECK constraint '${chk.table}.${chk.name}' (${key}).`,
                );
              }
            }
          }
        }

        const dropConstraint = parseDropConstraintAction(action);
        if (dropConstraint) {
          for (const chk of EXPECTED_CHECK_CONSTRAINTS) {
            const key = `CHECK:${chk.table}.${chk.name}`;
            if (
              !allowedObjects.has(key) &&
              matchesIdentifier(alterTable.table.nameToken, chk.table) &&
              matchesIdentifier(dropConstraint, chk.name)
            ) {
              violations.push(
                `[${fileLabel}] Remoção não autorizada da CHECK constraint '${chk.table}.${chk.name}' (${key}).`,
              );
            }
          }
        }

        if (
          isWord(action[0], 'disable') &&
          isWord(action[1], 'trigger') &&
          matchesIdentifier(alterTable.table.nameToken, 'Content')
        ) {
          const trgKey = `TRIGGER:${EXPECTED_TRIGGER_NAME}`;
          const targetTok = action[2];
          if (
            !allowedObjects.has(trgKey) &&
            (matchesIdentifier(targetTok, EXPECTED_TRIGGER_NAME) ||
              isWord(targetTok, 'all') ||
              isWord(targetTok, 'user'))
          ) {
            violations.push(
              `[${fileLabel}] Desativação não autorizada da trigger '${EXPECTED_TRIGGER_NAME}' (${trgKey}).`,
            );
          }
        }
      }
      continue;
    }

    // 4. DROP TRIGGER / ALTER TRIGGER ... RENAME
    if (isWord(stmt[0], 'drop') && isWord(stmt[1], 'trigger')) {
      let idx = 2;
      if (isWord(stmt[idx], 'if') && isWord(stmt[idx + 1], 'exists')) {
        idx += 2;
      }
      const trgTok = stmt[idx];
      if (isWord(stmt[idx + 1], 'on')) {
        const qtable = parseQualifiedName(stmt, idx + 2);
        if (
          qtable &&
          isPublicOrUnqualified(qtable.schema) &&
          matchesIdentifier(qtable.nameToken, 'Content') &&
          matchesIdentifier(trgTok, EXPECTED_TRIGGER_NAME)
        ) {
          const trgKey = `TRIGGER:${EXPECTED_TRIGGER_NAME}`;
          const isImmediateRecreate = isContentTriggerResetCreateStatement(statements[stmtIdx + 1]);
          if (!allowedObjects.has(trgKey) && !isImmediateRecreate) {
            violations.push(
              `[${fileLabel}] Remoção não autorizada da trigger '${EXPECTED_TRIGGER_NAME}' sem recriação válida imediata (${trgKey}).`,
            );
          }
        }
      }
      continue;
    }

    if (isWord(stmt[0], 'alter') && isWord(stmt[1], 'trigger')) {
      const trgTok = stmt[2];
      if (isWord(stmt[3], 'on')) {
        const qtable = parseQualifiedName(stmt, 4);
        if (
          qtable &&
          isPublicOrUnqualified(qtable.schema) &&
          matchesIdentifier(qtable.nameToken, 'Content') &&
          matchesIdentifier(trgTok, EXPECTED_TRIGGER_NAME) &&
          isWord(stmt[qtable.nextIndex], 'rename')
        ) {
          const trgKey = `TRIGGER:${EXPECTED_TRIGGER_NAME}`;
          if (!allowedObjects.has(trgKey)) {
            violations.push(
              `[${fileLabel}] Renomeação não autorizada da trigger '${EXPECTED_TRIGGER_NAME}' (${trgKey}).`,
            );
          }
        }
      }
      continue;
    }

    // 5. DROP FUNCTION / DROP ROUTINE & ALTER FUNCTION ... RENAME
    if (isWord(stmt[0], 'drop') && (isWord(stmt[1], 'function') || isWord(stmt[1], 'routine'))) {
      let idx = 2;
      if (isWord(stmt[idx], 'if') && isWord(stmt[idx + 1], 'exists')) {
        idx += 2;
      }
      while (idx < stmt.length) {
        const qfn = parseQualifiedName(stmt, idx);
        if (!qfn) {
          break;
        }
        if (isPublicOrUnqualified(qfn.schema)) {
          for (const fnName of PROTECTED_FUNCTIONS) {
            const key = `FUNCTION:${fnName}`;
            if (!allowedObjects.has(key) && matchesIdentifier(qfn.nameToken, fnName)) {
              violations.push(
                `[${fileLabel}] Remoção não autorizada da função protegida '${fnName}' (${key}).`,
              );
            }
          }
        }
        idx = skipBalancedParens(stmt, qfn.nextIndex);
        if (isPunct(stmt[idx], ',')) {
          idx += 1;
          continue;
        }
        break;
      }
      continue;
    }

    if (isWord(stmt[0], 'alter') && isWord(stmt[1], 'function')) {
      const qfn = parseQualifiedName(stmt, 2);
      if (qfn && isPublicOrUnqualified(qfn.schema)) {
        const afterArgsIdx = skipBalancedParens(stmt, qfn.nextIndex);
        if (isWord(stmt[afterArgsIdx], 'rename')) {
          for (const fnName of PROTECTED_FUNCTIONS) {
            const key = `FUNCTION:${fnName}`;
            if (!allowedObjects.has(key) && matchesIdentifier(qfn.nameToken, fnName)) {
              violations.push(
                `[${fileLabel}] Renomeação não autorizada da função protegida '${fnName}' (${key}).`,
              );
            }
          }
        }
      }
      continue;
    }

    // 6. DROP EXTENSION (unaccent / pg_trgm — derruba em cascata índices GIN e immutable_unaccent)
    if (isWord(stmt[0], 'drop') && isWord(stmt[1], 'extension')) {
      let idx = 2;
      if (isWord(stmt[idx], 'if') && isWord(stmt[idx + 1], 'exists')) {
        idx += 2;
      }
      const extNames: string[] = [];
      while (idx < stmt.length) {
        const ext = stmt[idx];
        if (!isIdentifierToken(ext)) {
          break;
        }
        extNames.push(ext.value);
        idx += 1;
        if (isPunct(stmt[idx], ',')) {
          idx += 1;
          continue;
        }
        break;
      }
      const isCascade = isWord(stmt[idx], 'cascade');
      for (const extName of extNames) {
        if (extName === 'pg_trgm') {
          const unauthTrgmIndexes = EXPECTED_GIN_INDEXES.filter(
            (n) => n.endsWith('_trgm_idx') && !allowedObjects.has(`INDEX:${n}`),
          );
          if (isCascade || unauthTrgmIndexes.length > 0) {
            violations.push(
              `[${fileLabel}] Remoção da extensão 'pg_trgm' compromete os índices GIN trigram protegidos.`,
            );
          }
        }
        if (extName === 'unaccent') {
          const fnOk = allowedObjects.has('FUNCTION:immutable_unaccent');
          const unauthGin = EXPECTED_GIN_INDEXES.filter((n) => !allowedObjects.has(`INDEX:${n}`));
          if (isCascade || !fnOk || unauthGin.length > 0) {
            violations.push(
              `[${fileLabel}] Remoção da extensão 'unaccent' compromete 'immutable_unaccent' e os 7 índices GIN.`,
            );
          }
        }
      }
    }
  }

  return violations;
}
