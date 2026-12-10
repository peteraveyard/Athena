const projectsKey = 'obsidian-athena.projects.v1';
const googleConfigKey = 'obsidian-athena.google-config.v1';
const settings = byId('settings');
const locationLabel = byId('storage-location');
const storageMessage = byId('storage-message');
const projectList = byId('project-list');
const projectName = byId('project-name');
const syncLabel = byId('project-sync');
const pendingWrites = new Map();
let storageBusy = false;
let pickerConfig;

function blankDiagnostic() {
  return { turns: [], root: null, rootApproved: false, draft: null, approved: null };
}

function newProject(name, diagnostic) {
  return { id: crypto.randomUUID(), name, diagnostic, revision: crypto.randomUUID(), drive: null };
}

const imported = newProject('Untitled project', diagnosticState);
let workspace = { active: imported.id, projects: { [imported.id]: imported } };
try {
  const saved = JSON.parse(localStorage.getItem(projectsKey));
  if (saved?.projects?.[saved.active]) workspace = saved;
  pickerConfig = JSON.parse(localStorage.getItem(googleConfigKey));
} catch {
  storageMessage.textContent = 'Some browser storage settings could not be read.';
}

function activeProject() {
  return workspace.projects[workspace.active];
}

function putProject(project, active = workspace.active) {
  const next = { active, projects: { ...workspace.projects, [project.id]: project } };
  localStorage.setItem(projectsKey, JSON.stringify(next));
  workspace = next;
}

function documentFor(project) {
  const { id, name, diagnostic, revision } = project;
  return { format: 'obsidian-athena-project', version: 1, id, name, revision, diagnostic };
}

function validateDocument(value) {
  const diagnostic = value?.diagnostic;
  const capabilityList = list => list === null || (Array.isArray(list) && list.every(item =>
    typeof item?.name === 'string' && typeof item.description === 'string'));
  if (value?.format !== 'obsidian-athena-project' || value.version !== 1 ||
      !/^[\w-]{1,100}$/.test(value.id) || typeof value.name !== 'string' || !value.name.trim() ||
      typeof value.revision !== 'string' || !Array.isArray(diagnostic?.turns) ||
      !diagnostic.turns.every(turn => typeof turn?.message === 'string' && typeof turn.speaker === 'string') ||
      typeof diagnostic.rootApproved !== 'boolean' ||
      (diagnostic.root !== null && typeof diagnostic.root?.definition !== 'string') ||
      (diagnostic.rootApproved && !diagnostic.root?.definition) ||
      !capabilityList(diagnostic.draft) || !capabilityList(diagnostic.approved)) {
    throw new Error('This folder contains an unreadable Athena project file.');
  }
  return value;
}

function renderStorage() {
  const project = activeProject();
  projectList.replaceChildren(...Object.values(workspace.projects).map(item => new Option(item.name, item.id)));
  projectList.value = project.id;
  projectName.value = project.name;
  const drive = project.drive;
  locationLabel.textContent = drive ? 'Google Drive / ' + drive.name : 'This browser';
  byId('retry-drive').hidden = !drive;
  syncLabel.hidden = !drive;
  if (drive) {
    syncLabel.textContent = drive.syncedRevision === project.revision
      ? 'Saved to Google Drive / ' + drive.name
      : 'Saved in this browser. Google Drive changes are pending. Open Settings to reconnect or retry.';
  }
}

function reflectProject() {
  if (showingDiagnosticModel) byId('view-original-model').click();
  diagnosticState = activeProject().diagnostic;
  renderDiagnostic();
  if (diagnosticState.approved) showDiagnosticModel();
  renderStorage();
}

function enqueueSync(id) {
  const previous = pendingWrites.get(id) ?? Promise.resolve();
  const operation = previous.catch(() => {}).then(async () => {
    const project = workspace.projects[id];
    const drive = project.drive;
    if (!drive || drive.syncedRevision === project.revision) return;
    const remote = validateDocument(await readDriveProject(drive.file));
    if (remote.id !== id || (remote.revision !== drive.syncedRevision && remote.revision !== project.revision)) {
      throw new Error('The Drive copy changed elsewhere. Your local changes are still saved.');
    }

    const data = documentFor(project);
    if (remote.revision !== project.revision) await writeDriveProject(drive.file, data);
    const verified = validateDocument(await readDriveProject(drive.file));
    if (JSON.stringify(verified) !== JSON.stringify(data)) {
      throw new Error('The Drive save could not be verified. Your local changes are still saved.');
    }
    const latest = workspace.projects[id];
    if (latest.drive?.file === drive.file) {
      putProject({ ...latest, drive: { ...latest.drive, syncedRevision: project.revision } });
      renderStorage();
    }
  });
  pendingWrites.set(id, operation);
  operation.catch(error => {
    if (workspace.active === id) storageMessage.textContent = error.message;
  }).finally(() => {
    if (pendingWrites.get(id) === operation) pendingWrites.delete(id);
  });
  return operation;
}

function saveProject(project, changes) {
  const next = { ...project, ...changes };
  if (JSON.stringify(documentFor(next)) === JSON.stringify(documentFor(project))) return;
  putProject({ ...next, revision: crypto.randomUUID() });
  renderStorage();
  enqueueSync(project.id);
}

window.athenaProjects = {
  save(diagnostic) {
    saveProject(activeProject(), { diagnostic });
  }
};

function captureDraft() {
  if (!saveDiagnostic({
    ...diagnosticState,
    root: rootForm.hidden ? null : currentRoot(),
    draft: currentDraft()
  })) throw new Error('Athena could not save the current draft in this browser.');
}

function runStorage(action) {
  if (storageBusy || requesting || !editor.hidden) {
    storageMessage.textContent = 'Finish the current request or capability edit first.';
    return;
  }
  storageBusy = true;
  storageMessage.textContent = '';
  Promise.resolve().then(action).catch(error => {
    storageMessage.textContent = error.message;
  }).finally(() => { storageBusy = false; });
}

function connectFolder(openExisting) {
  runStorage(async () => {
    if (!pickerConfig) {
      byId('drive-setup').open = true;
      throw new Error('Save the Google Drive configuration first.');
    }
    await prepareGoogle();
    const token = await authorizeDrive(pickerConfig);
    // The Picker is mounted outside our dialog and needs its own focus.
    const shell = document.querySelector('.shell');
    settings.close();
    shell.inert = true;
    let folder;
    try {
      folder = await pickDriveFolder(pickerConfig, token);
    } finally {
      shell.inert = false;
      settings.showModal();
    }
    if (!folder) return;
    const existing = await projectInFolder(folder.id);
    const project = activeProject();
    if (openExisting) {
      if (!existing) throw new Error('This folder has no Athena project file.');
      const remote = validateDocument(await readDriveProject(existing.id));
      const local = workspace.projects[remote.id];
      if (local && local.drive?.syncedRevision !== local.revision && local.revision !== remote.revision) {
        throw new Error('This project has unsynced changes in this browser. Reconnect and sync it first.');
      }
      captureDraft();
      putProject({ ...remote, drive: {
        id: folder.id, name: folder.name, file: existing.id, syncedRevision: remote.revision
      } }, remote.id);
      reflectProject();
      storageMessage.textContent = 'Project opened from Google Drive.';
      return;
    }
    if (existing && (!project.drive || project.drive.file !== existing.id)) {
      throw new Error('This folder already contains an Athena project. Use Open project from Drive or choose a different folder.');
    }
    const name = projectName.value.trim();
    if (!name) throw new Error('Enter a project name first.');
    if (pendingWrites.has(project.id)) await pendingWrites.get(project.id).catch(() => {});
    captureDraft();
    const current = activeProject();
    const next = { ...current, name, revision: crypto.randomUUID() };
    if (existing) {
      saveProject(current, { name });
      await enqueueSync(current.id);
    } else {
      const data = documentFor(next);
      const file = await createDriveProject(folder.id, data);
      const verified = validateDocument(await readDriveProject(file));
      if (JSON.stringify(verified) !== JSON.stringify(data)) {
        throw new Error('The first Drive save could not be verified. The browser copy is still active.');
      }
      putProject({ ...next, drive: { id: folder.id, name: folder.name, file, syncedRevision: next.revision } });
    }
    renderStorage();
    storageMessage.textContent = 'Project saved and verified in Google Drive.';
  });
}

byId('open-settings').addEventListener('click', () => {
  renderStorage();
  settings.showModal();
  if (pickerConfig) prepareGoogle().catch(error => { storageMessage.textContent = error.message; });
});
byId('save-project-name').addEventListener('click', () => runStorage(() => {
  const name = projectName.value.trim();
  if (!name) throw new Error('Enter a project name.');
  saveProject(activeProject(), { name });
  storageMessage.textContent = 'Project name saved.';
}));
byId('new-project').addEventListener('click', () => runStorage(() => {
  captureDraft();
  const project = newProject('Untitled project', blankDiagnostic());
  putProject(project, project.id);
  reflectProject();
  projectName.focus();
}));
projectList.addEventListener('change', () => {
  const id = projectList.value;
  runStorage(() => {
    captureDraft();
    putProject(workspace.projects[id], id);
    reflectProject();
  });
});
byId('choose-folder').addEventListener('click', () => connectFolder(false));
byId('open-drive-project').addEventListener('click', () => connectFolder(true));
byId('retry-drive').addEventListener('click', () => runStorage(async () => {
  if (!pickerConfig) throw new Error('Save the Google Drive configuration first.');
  await prepareGoogle();
  await authorizeDrive(pickerConfig);
  await enqueueSync(workspace.active);
  storageMessage.textContent = 'Project is up to date in Google Drive.';
}));
byId('save-drive-config').addEventListener('click', () => runStorage(async () => {
  const config = {
    client: byId('google-client-id').value.trim(),
    key: byId('google-api-key').value.trim(),
    app: byId('google-app-id').value.trim()
  };
  if (!config.client.endsWith('.apps.googleusercontent.com') || !config.key || !/^\d+$/.test(config.app)) {
    throw new Error('Enter a Google OAuth web client ID, Picker API key and numeric project number.');
  }
  localStorage.setItem(googleConfigKey, JSON.stringify(config));
  pickerConfig = config;
  driveSession = null;
  await prepareGoogle();
  storageMessage.textContent = 'Google configuration saved. You can now choose a Drive folder.';
}));
settings.addEventListener('cancel', event => {
  if (storageBusy) event.preventDefault();
});
settings.querySelector('form').addEventListener('submit', event => {
  if (storageBusy) event.preventDefault();
});
if (pickerConfig) {
  byId('google-client-id').value = pickerConfig.client;
  byId('google-api-key').value = pickerConfig.key;
  byId('google-app-id').value = pickerConfig.app;
}
reflectProject();
