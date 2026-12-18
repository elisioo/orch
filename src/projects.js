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
// On Windows: the Explorer-style folder picker (IFileOpenDialog), not the old Browse For Folder tree, which reads
// every drive, OneDrive and network location before it shows. It is owned by the window in front, the browser
// the user just clicked in, so it opens on top of it instead of behind.
const WINDOWS_PICKER = `
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class OrchFolderPicker {
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")] class FileOpenDialogClass {}
  [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IShellItem {
    void BindToHandler(IntPtr pbc, ref Guid bhid, ref Guid riid, out IntPtr ppv);
    void GetParent(out IShellItem ppsi);
    void GetDisplayName(uint sigdnName, out IntPtr ppszName);
  }
  [ComImport, Guid("42f85136-db7e-439c-85f1-e4075d135fc8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IFileOpenDialog {
    [PreserveSig] int Show(IntPtr hwndOwner);
    void SetFileTypes(uint c, IntPtr f);
    void SetFileTypeIndex(uint i);
    void GetFileTypeIndex(out uint i);
    void Advise(IntPtr p, out uint c);
    void Unadvise(uint c);
    void SetOptions(uint fos);
    void GetOptions(out uint fos);
    void SetDefaultFolder(IShellItem psi);
    void SetFolder(IShellItem psi);
    void GetFolder(out IShellItem psi);
    void GetCurrentSelection(out IShellItem psi);
    void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string name);
    void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string name);
    void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string title);
    void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string text);
    void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string label);
    void GetResult(out IShellItem psi);
  }
  public static string Pick(string title) {
    var dialog = (IFileOpenDialog)new FileOpenDialogClass();
    dialog.SetOptions(0x20 | 0x40); // pick folders, file-system folders only
    dialog.SetTitle(title);
    if (dialog.Show(GetForegroundWindow()) != 0) return null; // cancelled
    IShellItem item;
    dialog.GetResult(out item);
    IntPtr name;
    item.GetDisplayName(0x80058000, out name); // the file-system path
    string path = Marshal.PtrToStringUni(name);
    Marshal.FreeCoTaskMem(name);
    return path;
  }
}
'@
$chosen = [OrchFolderPicker]::Pick('Choose a project folder for orch')
if ($chosen) { [Console]::Out.Write($chosen) }
`;

const DIALOGS = {
  win32: ['powershell', ['-NoProfile', '-NonInteractive', '-STA', '-Command', WINDOWS_PICKER]],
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
