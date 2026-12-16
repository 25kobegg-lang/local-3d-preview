import path from 'node:path';
import fs from 'node:fs/promises';
import {makeFixture} from '../tests/fixture.mjs';
const to=path.resolve(process.argv[2]??'artifacts/fiberbench-synthetic-test.glb');
await fs.mkdir(path.dirname(to),{recursive:true});
await fs.writeFile(to,makeFixture(),{flag:'wx'});
console.log('Synthetic fixture written:',to);

