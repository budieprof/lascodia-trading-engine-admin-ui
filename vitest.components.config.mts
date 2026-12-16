/// <reference types="vitest" />
import { angularJitApplicationTransform } from '@angular/compiler-cli';
import path from 'node:path';
import ts from 'typescript';
import { defineConfig } from 'vitest/config';

// Vite normally strips the TypeScript before Angular sees it. Run the CLI's JIT transform
// first so nested components get their real input, output, model and query metadata too.
// A one-file program gives Angular the import symbols it needs without loading the whole
// application in each worker. Vite still owns dependency resolution and watch invalidation.
function compileComponent(code: string, id: string) {
  if (!id.endsWith('.ts') || !id.startsWith(`${import.meta.dirname}/src/`)) return;
  if (!code.includes('@Component(') && !code.includes('@Directive(')) return;

  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ES2022,
    experimentalDecorators: true,
    isolatedModules: true,
    importHelpers: true,
    noResolve: true,
    noLib: true,
    types: [],
    sourceMap: true,
    inlineSources: true,
  };
  const host = ts.createCompilerHost(options);
  host.readFile = (file) => (file === id ? code : undefined);
  const program = ts.createProgram([id], options, host);
  let js: string | undefined;
  let map: string | undefined;
  program.emit(
    undefined,
    (file, text) => {
      if (file.endsWith('.js')) js = text;
      if (file.endsWith('.js.map')) map = text;
    },
    undefined,
    false,
    { before: [angularJitApplicationTransform(program)] },
  );
  if (!js) throw new Error(`Angular JIT did not emit ${id}`);
  return { code: js, map };
}

export default defineConfig(({ mode }) => ({
  plugins: [{ name: 'angular-jit', enforce: 'pre', transform: compileComponent }],
  resolve: {
    alias: [
      { find: '@core', replacement: path.resolve(import.meta.dirname, 'src/app/core') },
      { find: '@shared', replacement: path.resolve(import.meta.dirname, 'src/app/shared') },
      { find: '@features', replacement: path.resolve(import.meta.dirname, 'src/app/features') },
      { find: '@env', replacement: path.resolve(import.meta.dirname, 'src/environments') },
    ],
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['src/test-setup.components.ts'],
    include: ['src/**/*.component.spec.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      reportsDirectory: 'coverage-components',
      include: ['src/app/**/*.component.ts'],
    },
  },
  define: {
    'import.meta.vitest': mode !== 'production',
  },
}));
