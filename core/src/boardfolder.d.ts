// SPDX-License-Identifier: MIT
import type {Board, State} from './types';

export interface BoardFolder {
    /** The folder's name: the board's and the day's. */
    folder: string;
    /** board.md and board.json, to write in the folder. */
    files: {name: string; text: string}[];
    /** The images to copy beside them from the history's store: name in the folder, stored path. */
    images: {name: string; path: string}[];
}

export function boardFolder(board: Board, now?: number): BoardFolder;
export function boardFromFolder(state: State, json: string, images: Record<string, string>, newId: () => string): State;
