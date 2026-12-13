#!/usr/bin/env node
// Publish dist/ to the gh-pages branch (GitHub Pages "deploy from a branch").
//   npm run deploy          -> vite build, then this script
// Each deploy is a single orphan commit force-pushed to gh-pages, so the branch only ever holds the current site.
// dist/ itself is left untouched (the local launchd server keeps serving it).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const BRANCH = 'gh-pages';
const git = (args, cwd = ROOT) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
const gitOpt = (args) => { try { return git(args); } catch { return ''; } };

if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error('dist/index.html missing: run `npm run build` first');
if (fs.readFileSync(path.join(DIST, 'CNAME'), 'utf8').trim() !== 'xinghespace.cn') throw new Error('dist/CNAME must be xinghespace.cn');

const remote = git(['remote', 'get-url', 'origin']);
const source = gitOpt(['rev-parse', '--short', 'HEAD']) || 'uncommitted';
const dirty = gitOpt(['status', '--porcelain']) ? ' (+ local changes)' : '';
const name = gitOpt(['config', 'user.name']) || 'xinghe-deploy';
const email = gitOpt(['config', 'user.email']) || 'xinghe-deploy@users.noreply.github.com';
let asOf = '';
try { asOf = JSON.parse(fs.readFileSync(path.join(DIST, 'data/spacecraft.json'), 'utf8')).asOf; } catch {}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'xinghe-gh-pages-'));
try {
  fs.cpSync(DIST, tmp, { recursive: true });
  fs.writeFileSync(path.join(tmp, '.nojekyll'), '');
  git(['init', '-q', '-b', BRANCH], tmp);
  git(['add', '-A'], tmp);
  git(['-c', `user.name=${name}`, '-c', `user.email=${email}`, 'commit', '-q', '-m', `Deploy site from ${source}${dirty}${asOf ? ` · data as of ${asOf}` : ''}`], tmp);
  execFileSync('git', ['push', '--force', remote, `HEAD:${BRANCH}`], { cwd: tmp, stdio: 'inherit' });
  console.log(`Deployed ${source}${dirty} to ${BRANCH}. Pages rebuilds in ~1 min: https://xinghespace.cn/`);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
