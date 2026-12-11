import { readFileSync, writeFileSync } from 'node:fs';

const authorship = JSON.parse(readFileSync(new URL('../authorship.json', import.meta.url), 'utf8'));
const packageInfo = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const release = {
  ...authorship,
  version: packageInfo.version,
  source: authorship.officialRepository + '/tree/v' + packageInfo.version,
};
writeFileSync(process.argv[2], JSON.stringify(release, null, 2) + '\n');
