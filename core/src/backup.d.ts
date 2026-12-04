// SPDX-License-Identifier: MIT
import type {Board, Item} from './types';

export interface BackupContent {
    state: {items: Item[]; boards: Board[]};
    settings: Record<string, unknown>;
    /** PNG bytes by the image path the history gives them. */
    images: Record<string, Uint8Array>;
}

export const BACKUP_COST: Readonly<{logN: number; r: number; p: number}>;
export class BackupError extends Error {
    readonly code: 'password' | 'damaged';
}
export function sealBackup(payload: {state: unknown; settings: unknown; images: Record<string, Uint8Array>}, password: string,
    cost?: {logN?: number}, random?: (n: number) => Uint8Array): Promise<Uint8Array>;
export function openBackup(bytes: Uint8Array, password: string): Promise<BackupContent>;
