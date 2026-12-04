// SPDX-License-Identifier: MIT
import type {Board, Item, Kind, Origin, PasteContent, Source, SourceApp, State} from './types';

export type {Board, Item, Kind, Origin, PasteContent, Source, SourceApp, State};
export const DEFAULT_BOARD_ID: string;
export const HISTORY_SIZE: number;
export const ORIGINS_KEPT: number;
export function emptyState(): State;
export function addItem(state: State, item: Item, maxSize?: number): State;
export function recordPaste(state: State, id: string, now: number, options?: {forgetOneTime?: boolean}): State;
export function forgetApp(state: State, bundle: string): State;
export function forgetDay(state: State, ts: number): State;
export function addSavedSearch(state: State, id: string, name: string, query: string): State;
export function boardItems(state: State, board: Board, now?: number): Item[];
export function removeItem(state: State, id: string): State;
export function removeItems(state: State, ids: string[]): State;
export function editItem(state: State, id: string, text: string, hash: string): State;
export function clearHistory(state: State): State;
export function setOcr(state: State, id: string, ocrText: string): State;
export function addBoard(state: State, id: string, name: string): State;
export function removeBoard(state: State, id: string): State;
export function pinToBoard(state: State, boardId: string, item: Item, newId: string): State;
export function unpinFromBoard(state: State, boardId: string, itemId: string): State;
/** Kept copies become favourites; the same state when none is kept. */
export function adoptKept(state: State, newId: () => string): State;
export function unpinItems(state: State, boardId: string, itemIds: string[]): State;
export function moveInBoard(state: State, boardId: string, itemId: string, to: number): State;
export function referencedImages(state: State): Set<string>;
export function exportBoard(board: Board): {format: 'pastille-board'; version: 1; name: string; items: Omit<Item, 'id' | 'imagePath'>[]};
export function importBoard(state: State, data: unknown, newId: () => string): State;
export function loadState(json: string): State;
