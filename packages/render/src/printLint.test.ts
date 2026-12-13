import { RuleTester } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, it } from 'vitest';
import rule from '../eslint/no-print-transparency.js';

RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;

const tester = new RuleTester({
  languageOptions: { parser: tseslint.parser, parserOptions: { ecmaFeatures: { jsx: true } } },
});

const err = [{ messageId: 'forbidden' }];

tester.run('no-print-transparency', rule, {
  valid: [
    "const css = '.a { color: #1f1f1f; background: #ffffff; }';",
    'const css = `.b { border: 0.3mm dashed #8a8a8a; }`;',
    'const x = [1, 2].filter((n) => n > 1);',
    "const s = { color: '#fff', background: 'rgb(10, 20, 30)' };",
    "const id = 'p001#abc';",
  ],
  invalid: [
    { code: "const css = '.a { opacity: 0.5 }';", errors: err },
    { code: 'const css = `.a { color: rgba(0, 0, 0, 0.4); }`;', errors: err },
    { code: "const c = 'rgb(0 0 0 / 50%)';", errors: err },
    { code: "const c = 'transparent';", errors: err },
    { code: "const c = '#00000080';", errors: err },
    { code: "const c = '#0008';", errors: err },
    { code: 'const css = `.a { box-shadow: 0 0 1mm #000; }`;', errors: err },
    { code: "const css = '.a { filter: blur(2px) }';", errors: err },
    { code: "const css = '.a { mix-blend-mode: multiply }';", errors: err },
    { code: 'const s = { opacity: 0.9 };', errors: err },
    { code: "const s = { boxShadow: '0 0 0 #000' };", errors: err },
    { code: "const s = { filter: 'none' };", errors: err },
    { code: 'const el = <div style={{ mixBlendMode: "multiply" }} />;', errors: err },
  ],
});
