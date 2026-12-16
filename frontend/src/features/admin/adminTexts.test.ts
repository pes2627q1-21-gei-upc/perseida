import * as ts from 'typescript';

import ca from '../../../locales/ca.json';

// TG-95: guards over the source of the admin panel. They read the code with the TypeScript
// parser (not with regular expressions), so generics and arrows are never taken for JSX.

// Jest gives every test file its folder; the project has no Node types to declare it.
declare const __dirname: string;
const SRC = ts.sys.resolvePath(`${__dirname}/../..`);
const PANEL_DIRS = ['app/(admin)', 'features/admin', 'features/reports'];
const isTest = (file: string) => /\.test\.tsx?$/.test(file);

function sourceFiles(dir: string, extensions: string[]): string[] {
  return ts.sys
    .readDirectory(`${SRC}/${dir}`, extensions)
    .filter((file) => !isTest(file) && !file.endsWith('.d.ts'));
}

function parse(file: string): ts.SourceFile {
  const text = ts.sys.readFile(file) ?? '';
  const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
}

function visit(node: ts.Node, onNode: (node: ts.Node) => void) {
  onNode(node);
  node.forEachChild((child) => visit(child, onNode));
}

const where = (source: ts.SourceFile, node: ts.Node) => {
  const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
  return `${source.fileName.slice(SRC.length + 1)}:${line + 1}`;
};

// ---------------------------------------------------------------------------------------------
// Criteri 1: no text of the panel is written in the code; every text goes through t().
// ---------------------------------------------------------------------------------------------

/** Words a person reads that are not translated: the name of the app (US #93). */
const NOT_TRANSLATED = new Set(['Perseida']);
/** Props whose value a person sees or a screen reader reads. */
const TEXT_PROPS = new Set([
  'accessibilityLabel',
  'accessibilityHint',
  'aria-label',
  'label',
  'title',
  'placeholder',
]);
const HAS_LETTERS = /\p{L}/u;

/** Every text of a file of the panel written as a literal, as `file:line «text»`. */
function literalTexts(source: ts.SourceFile): string[] {
  const found: string[] = [];
  const report = (node: ts.Node, text: string) => {
    const trimmed = text.trim().replace(/\s+/g, ' ');
    if (HAS_LETTERS.test(trimmed) && !NOT_TRANSLATED.has(trimmed)) {
      found.push(`${where(source, node)} «${trimmed}»`);
    }
  };
  visit(source, (node) => {
    if (ts.isJsxText(node)) report(node, node.text);
    if (ts.isJsxAttribute(node) && TEXT_PROPS.has(node.name.getText(source))) {
      const value = node.initializer;
      if (value && ts.isStringLiteral(value)) report(node, value.text);
      if (
        value &&
        ts.isJsxExpression(value) &&
        value.expression &&
        (ts.isStringLiteral(value.expression) ||
          ts.isNoSubstitutionTemplateLiteral(value.expression))
      ) {
        report(node, value.expression.text);
      }
    }
  });
  return found;
}

describe('texts of the admin panel are translated (TG-95 criteri 1)', () => {
  const files = PANEL_DIRS.flatMap((dir) => sourceFiles(dir, ['.tsx']));

  it('reads the screens of the panel', () => {
    // Guard: with a wrong path the check below would pass on no file at all.
    const names = files.map((file) => file.slice(SRC.length + 1));
    expect(names).toEqual(
      expect.arrayContaining([
        'features/admin/components/AdminShell.tsx',
        'features/admin/users/components/UsersScreen.tsx',
        'features/reports/components/ReportsQueue.tsx',
      ]),
    );
    expect(names.some((name) => name.startsWith('app/(admin)/'))).toBe(true);
  });

  it('finds a text written in the code (self-check of the guard)', () => {
    const sample = [
      'const a = <Text accessibilityLabel="Tanca">Hola</Text>;',
      `const b = <Pressable label={'Desa'} testID="desa"><Text>{t('x')} · 3</Text></Pressable>;`,
      'const c = <Text>Perseida</Text>;',
    ].join('\n');
    const source = ts.createSourceFile(
      `${SRC}/sample.tsx`,
      sample,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );

    expect(literalTexts(source)).toEqual([
      'sample.tsx:1 «Tanca»',
      'sample.tsx:1 «Hola»',
      'sample.tsx:2 «Desa»',
    ]);
  });

  it('TG-95 Criteri 1: no screen of the panel has a text written in the code', () => {
    const literals = files.flatMap((file) => literalTexts(parse(file)));

    expect(literals).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------
// Criteri 2: no text of the panel in the locales is left without use.
// ---------------------------------------------------------------------------------------------

/** Dotted path of every text in a locale file, e.g. `admin.users.title`. */
function keysOf(node: object, prefix = ''): string[] {
  return Object.entries(node).flatMap(([key, value]) =>
    typeof value === 'object' && value !== null
      ? keysOf(value, `${prefix}${key}.`)
      : [`${prefix}${key}`],
  );
}

const PLURAL = /_(zero|one|two|few|many|other)$/;

/**
 * Keys named in the code: whole keys (`'admin.users.title'`), prefixes of keys built at run
 * time (`` `admin.users.role.${role}` `` or `'admin.users.role.' + role`) and the contexts of
 * i18next (`t(key, { context: 'consonant' })` reads `key_consonant`).
 */
function keysInCode(): { whole: Set<string>; prefixes: string[]; contexts: Set<string> } {
  const whole = new Set<string>();
  const prefixes: string[] = [];
  const contexts = new Set<string>();
  for (const file of sourceFiles('.', ['.ts', '.tsx'])) {
    visit(parse(file), (node) => {
      if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
        if (node.text.endsWith('.')) prefixes.push(node.text);
        else whole.add(node.text);
      }
      if (ts.isTemplateExpression(node) && node.head.text) prefixes.push(node.head.text);
      if (ts.isPropertyAssignment(node) && node.name.getText() === 'context') {
        visit(node.initializer, (value) => {
          if (ts.isStringLiteral(value)) contexts.add(value.text);
        });
      }
    });
  }
  return { whole, prefixes, contexts };
}

describe('texts of the admin panel are all used (TG-95 criteri 2)', () => {
  it('TG-95 Criteri 2: every text admin.* of the locales is used by the code', () => {
    const { whole, prefixes, contexts } = keysInCode();
    const withoutContext = (key: string) => {
      const context = [...contexts].find((name) => key.endsWith(`_${name}`));
      return context ? key.slice(0, -context.length - 1) : key;
    };
    const used = (key: string) => {
      const base = withoutContext(key.replace(PLURAL, ''));
      return whole.has(base) || prefixes.some((prefix) => base.startsWith(prefix));
    };

    const orphans = keysOf(ca.admin, 'admin.').filter((key) => !used(key));

    expect(orphans).toEqual([]);
  });
});
