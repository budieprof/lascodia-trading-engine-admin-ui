import { Input, Output, type Type } from '@angular/core';

/**
 * Legacy fallback for fixtures without compiler-generated metadata. The component runner now
 * uses Angular's JIT transform, so new specs can use setInput and template bindings directly.
 * Never shadow the compiler's metadata (especially input aliases and two-way model outputs).
 */
const declared = new WeakMap<object, Set<string>>();

export function declareSignalIo(
  type: Type<unknown>,
  io: { inputs?: readonly string[]; outputs?: readonly string[] },
): void {
  if (Object.hasOwn(type, 'propDecorators')) return;
  const proto = type.prototype as object;
  let seen = declared.get(proto);
  if (!seen) {
    seen = new Set<string>();
    declared.set(proto, seen);
  }
  for (const name of io.inputs ?? []) {
    if (seen.has(`in:${name}`)) continue;
    seen.add(`in:${name}`);
    // `isSignal` is the internal flag the JIT transform sets; it is not on the public type.
    (Input as unknown as (opts: object) => PropertyDecorator)({
      isSignal: true,
      alias: name,
      required: false,
    })(proto, name);
  }
  for (const name of io.outputs ?? []) {
    if (seen.has(`out:${name}`)) continue;
    seen.add(`out:${name}`);
    (Output as unknown as (alias?: string) => PropertyDecorator)(name)(proto, name);
  }
}
