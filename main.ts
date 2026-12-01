// main.ts — entry point of the Rubik's Cube solver entry.
//
// The harness drops one directory per scrambled cube into the input folder,
// each holding a cube.txt with the cube's 54 facelets. For every one of them
// this program writes a solution.txt with a short solving move string,
// produced by the two-phase solver in solver.mjs. Input and output folders
// default to /input and /output and can be overridden with the MAKEFUN_*
// environment variables, which is how the kit's practice set is run locally:
//   MAKEFUN_INPUT_DIR=<kit>/practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { solve } from './solver.mjs';

const inputDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// One line of bookkeeping per cube: its id and the length of the answer, so
// a local run shows at a glance that every instance was answered and how
// short the answers are.
function reportLine(id: string, moves: string): string {
  const count = moves === '' ? 0 : moves.split(' ').length;
  return `${id}: ${count} moves`;
}

const ids = readdirSync(inputDir).sort();
const lines: string[] = [];
for (const id of ids) {
  const facelets = readFileSync(join(inputDir, id, 'cube.txt'), 'utf8');
  const moves = solve(facelets);
  mkdirSync(join(outputDir, id), { recursive: true });
  writeFileSync(join(outputDir, id, 'solution.txt'), moves === '' ? '\n' : moves + '\n');
  lines.push(reportLine(id, moves));
}
console.log(lines.join('\n'));
