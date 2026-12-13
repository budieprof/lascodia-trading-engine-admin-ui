import type { PermissionDefinition } from '../src/app/core/auth/permissions.generated';

export const CATALOG_PATH: string;
export const OUTPUT_PATH: string;
export function validateCatalog(raw: unknown): PermissionDefinition[];
export function identifierFor(key: string): string;
export function renderModule(entries: readonly PermissionDefinition[]): string;
export function generate(): Promise<string>;
