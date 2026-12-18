import fs from 'node:fs';
import path from 'node:path';
import { repoRoot } from './git.js';
import { run } from './proc.js';
import { orchHome } from './usage.js';

// Projects added from the dashboard's folder picker, kept until orch has usage for them.
export function savedProjects(home = orchHome()) {
  try {
    const list = JSON.parse(fs.readFileSync(path.join(home, 'projects.json'), 'utf8'));
    return Array.isArray(list) ? list.filter((p) => typeof p?.path === 'string' && typeof p?.name === 'string') : [];
  } catch {
    return [];
  }
}

// Adds the repository that contains folder; a folder outside git is refused, because orch needs git to see what agents change.
export async function addProject(folder, home = orchHome()) {
  let root;
  try {
    root = await repoRoot(folder);
  } catch {
    throw Object.assign(new Error(`${folder} is not inside a git repository. Run "git init" there first.`), { invalid: true });
  }
  const project = { name: path.basename(root), path: root };
  const list = savedProjects(home);
  if (!list.some((p) => p.path === root)) {
    fs.mkdirSync(home, { recursive: true });
    fs.writeFileSync(path.join(home, 'projects.json'), `${JSON.stringify([...list, project], null, 2)}\n`);
  }
  return project;
}

// The operating system's own folder dialog, opened by the local server: a web page cannot learn a folder's path.
// Resolves to the chosen folder, or null when the dialog is cancelled.
const DIALOGS = {
  win32: [
    'powershell',
    [
      '-NoProfile',
      '-STA',
      '-Command',
      "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Add-Type -AssemblyName System.Windows.Forms; $d=New-Object System.Windows.Forms.FolderBrowserDialog; $d.Description='Choose a project folder for orch'; $d.ShowNewFolderButton=$false; $o=New-Object System.Windows.Forms.Form -Property @{TopMost=$true}; if($d.ShowDialog($o) -eq 'OK'){[Console]::Out.Write($d.SelectedPath)}",
    ],
  ],
  darwin: ['osascript', ['-e', 'POSIX path of (choose folder with prompt "Choose a project folder for orch")']],
  linux: ['zenity', ['--file-selection', '--directory', '--title=Choose a project folder for orch']],
};

export async function pickFolder(platform = process.platform, exec = run) {
  const dialog = DIALOGS[platform];
  if (!dialog) throw Object.assign(new Error('This system has no folder dialog orch can open.'), { invalid: true });
  const res = await exec(dialog[0], dialog[1], {});
  const chosen = res.stdout.trim();
  if (res.code === 127) throw Object.assign(new Error(`Could not open the folder dialog: ${dialog[0]} is not available.`), { invalid: true });
  return chosen ? chosen.replace(/[\\/]$/, '') || chosen : null;
}
