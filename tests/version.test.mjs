/* Fails when app files changed but VERSION in sw.js did not.
   Installed apps load every file from the service worker cache; without a new VERSION they never see a change
   (e.g. js/config.js after the push setup). Compares the working tree with the last commit that changed VERSION.
   Run: node tests/version.test.mjs */
import { execFileSync } from 'child_process';
import { readFileSync } from 'fs';

const ROOT = new URL('..', import.meta.url);
const APP = ['index.html', 'manifest.webmanifest', 'sw.js', 'css', 'js', 'img', 'icons'];
const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const versionOf = src => (/const VERSION = '([^']+)'/.exec(src) || [])[1];

let last;
try { last = git('log', '-1', '--format=%H', '-G', "^const VERSION", '--', 'sw.js'); }
catch (e) { console.log('skip   no git here'); process.exit(0); }
if (!last) { console.log('skip   no commit with a VERSION yet'); process.exit(0); }

const now = versionOf(readFileSync(new URL('sw.js', ROOT), 'utf8'));
const then = versionOf(git('show', last + ':sw.js'));
if (!now) { console.log('FAIL   no VERSION found in sw.js'); process.exit(1); }
if (now !== then) { console.log(`ok     VERSION changed (${then} → ${now})`); process.exit(0); }

// same VERSION: nothing in the app may differ from that commit (committed later or not committed yet)
const changed = git('diff', '--name-only', last, '--', ...APP).split('\n')
  .concat(git('ls-files', '--others', '--exclude-standard', '--', ...APP).split('\n'))
  .filter(Boolean);
if (changed.length) {
  console.log(`FAIL   app files changed since VERSION ${now} was set, bump VERSION in sw.js:\n       ` + [...new Set(changed)].join('\n       '));
  process.exit(1);
}
console.log(`ok     no app file changed since VERSION ${now}`);
