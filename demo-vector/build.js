#!/usr/bin/env node
// Vector demo game (demo-vector/README.md): thin wrapper around the generic dbew builder tools/js/cli/dbew-build.js with
// the project demo-vector/game.toml (all game data in one file since 2026-12-01, phase E0 of docs/specs/E1-dbew-editor.md).
//   node demo-vector/build.js [--blitz] [--nosprites] [--nostyles] [--nocolor] [--keys STRING] [--view FILE] [--out DIR] [--no-index]
//   (options: see dbew-build.js; same as node tools/js/cli/dbew-build.js demo-vector/game.toml ...)
// Every build from the command line gets the next build index (demo-vector/.build-index) unless --no-index; build()
// (tests: wire/test/vice_demo.js --game demo-vector) takes none: the test builds keep their fixed names.
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as B from '../tools/js/cli/dbew-build.js';
import { loadProject } from '../tools/js/cli/dbew-project.js';

const HERE = dirname(fileURLToPath(import.meta.url));
export const PROJECT = join(HERE, 'game.toml');
export const OUT = B.outDirOf(PROJECT);                  // build/demo-vector
export const LIBDIR = B.LIBDIR;
export const { links } = B;                            // E0 / E1 level links (upgrade only; the game uses link events since E2)

/** Next build index (demo-vector/.build-index holds the last one). */
export const nextIndex = () => B.nextIndex(PROJECT);

/** Builds all files of the vector demo (options as dbew-build.js build()); returns {disk, files, cfg, dwg, map, maps, sw, sprites, index, mem}. */
export const build = (opts = {}) => B.build({ project: PROJECT, ...opts });

/** Levels of the demo: [DMP file on the disk, map id of game.toml]; index 0 = the main level (start). */
export const MAPS = loadProject(PROJECT).project.levels();

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) B.cli(PROJECT, process.argv.slice(2));
