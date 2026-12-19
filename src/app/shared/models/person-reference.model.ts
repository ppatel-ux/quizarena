import { isRecord, isPositiveInteger } from './api-validation';

export interface PersonReference {
  readonly id: number;
  readonly name: string;
}

export function parsePersonReference(value: unknown): PersonReference | null | undefined {
  if (value === null) {
    return null;
  }
  if (!isRecord(value) || !isPositiveInteger(value['id']) || typeof value['name'] !== 'string') {
    return undefined;
  }
  return { id: value['id'], name: value['name'] };
}
