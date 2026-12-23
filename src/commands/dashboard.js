import { createServer } from 'node:http';
import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { latestBenchmark } from '../benchmark.js';
import { Chats } from '../chats.js';
import { defaultModels, editableConfig, saveConfig } from '../config.js';
import { listStyles } from '../design.js';
import { repoRoot } from '../git.js';
import { addProject, pickFolder, savedProjects } from '../projects.js';
import { orchHome, readSharedUsage, readUsage } from '../usage.js';
import { agentSetup } from './setup.js';

const dist = fileURLToPath(new URL('../../dashboard/dist/', import.meta.url));
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.webp': 'image/webp' };
const MAX_BODY = 64 * 1024;

async function readJson(req) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > MAX_BODY) throw Object.assign(new Error('Too large.'), { invalid: true });
  }
  try {
    return JSON.parse(body);
  } catch {
    throw Object.assign(new Error('Send JSON.'), { invalid: true });
  }
}

// root: the repository the dashboard was started in, or null. scope: which view opens first, 'repo' or 'all'.
// Requests that change something, and the methods each path accepts.
const WRITES = [
  [/^\/api\/config$/, 'PUT'],
  [/^\/api\/projects\/pick$/, 'POST'],
  [/^\/api\/chats$/, 'POST'],
  [/^\/api\/chats\/[\w-]+\/stop$/, 'POST'],
];

// Projects a chat may run in: every repository orch has recorded usage for, those added with the folder picker,
// and the one the dashboard was started in.
export async function knownProjects(root, home) {
  const list = (await readSharedUsage(home)).projects.map(({ name, path: p }) => ({ name, path: p }));
  for (const p of savedProjects(home)) if (!list.some((k) => k.path === p.path)) list.push(p);
  if (root && !list.some((p) => p.path === root)) list.unshift({ name: path.basename(root), path: root });
  return list;
}

export function dashboardServer({ root, home = orchHome(), scope = root ? 'repo' : 'all', assets = dist, setup = agentSetup, chats, pick = pickFolder }) {
  const usage = (which) => (which === 'repo' && root ? readUsage(path.join(root, '.orch', 'runs')) : readSharedUsage(home));
  const projects = () => knownProjects(root, home);
  chats ||= new Chats({ home, projects });
  return createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.headers.host !== '127.0.0.1:' + req.socket.localPort) {
      res.writeHead(403).end();
      return;
    }
    const url = new URL(req.url, 'http://127.0.0.1');
    const json = (data, status = 200) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
    const write = WRITES.find(([re]) => re.test(url.pathname));
    const writing = write && req.method === write[1];
    if (req.method !== 'GET' && !writing) {
      res.writeHead(405, { Allow: write ? (url.pathname.endsWith('/stop') ? 'POST' : `GET, ${write[1]}`) : 'GET' }).end();
      return;
    }
    try {
      if (writing) {
        // Only this page may write: another site's script carries its own Origin, and JSON forces a CORS preflight it cannot pass.
        if (req.headers.origin !== 'http://' + req.headers.host || !/^application\/json\b/.test(req.headers['content-type'] || '')) {
          res.writeHead(403).end();
          return;
        }
        const body = await readJson(req);
        if (url.pathname === '/api/config') {
          if (!root) {
            json({ error: 'Start the dashboard inside a repository to change its settings.' }, 409);
            return;
          }
          json({ config: saveConfig(root, body), setup: setup(root) });
        } else if (url.pathname === '/api/projects/pick') {
          const folder = await pick();
          json(folder ? { project: await addProject(folder, home), projects: await projects() } : { project: null });
        } else if (url.pathname === '/api/chats') {
          json(await chats.send(body || {}), 201);
        } else {
          chats.stop(url.pathname.split('/')[3]);
          json({ stopping: true });
        }
      } else if (url.pathname === '/api/chats') {
        json({ projects: await projects(), chats: chats.list() });
      } else if (/^\/api\/chats\/[\w-]+$/.test(url.pathname)) {
        json(await chats.view(url.pathname.split('/')[3]));
      } else if (url.pathname === '/api/config') {
        json({
          available: Boolean(root),
          config: root ? editableConfig(root) : null,
          styles: listStyles().map(({ name, summary }) => ({ name, summary })),
          defaults: defaultModels(),
        });
      } else if (url.pathname === '/api/usage') {
        const which = url.searchParams.get('scope') || scope;
        if (!['repo', 'all'].includes(which)) {
          res.writeHead(400).end();
          return;
        }
        json(await usage(which));
      } else if (url.pathname === '/api/info') {
        json({ scope, repo: root ? { name: path.basename(root), path: root } : null, setup: setup(root), benchmark: latestBenchmark() });
      } else if (url.pathname === '/' || /^\/assets\/[\w.-]+\.(js|css|webp)$/.test(url.pathname) || /^\/[\w-]+\.png$/.test(url.pathname)) {
        const file = path.join(assets, url.pathname === '/' ? 'index.html' : url.pathname.slice(1));
        const body = await readFile(file);
        res.writeHead(200, { 'Content-Type': types[path.extname(file)] }).end(body);
      } else {
        res.writeHead(404).end();
      }
    } catch (e) {
      if (e.invalid) json({ error: e.message }, 400);
      else if (e.missing) json({ error: e.message }, 404);
      else res.writeHead(e.code === 'ENOENT' ? 404 : 500).end('Unable to load dashboard data or assets.');
    }
  });
}

async function currentRepo() {
  try {
    return await repoRoot(process.cwd());
  } catch {
    return null;
  }
}

export async function dashboard(flags = {}) {
  const root = await currentRepo();
  if (!root && !flags.all) throw new Error('Not inside a git repository. Run it from a repository, or use "orch dashboard --all" for every project.');
  try {
    await access(path.join(dist, 'index.html'));
  } catch {
    throw new Error('Build the dashboard in the orch installation with npm install --prefix dashboard and npm run build --prefix dashboard.');
  }
  const server = dashboardServer({ root, scope: flags.all ? 'all' : 'repo' });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  console.log('Token usage dashboard: http://127.0.0.1:' + server.address().port + '/');
  return 0;
}
