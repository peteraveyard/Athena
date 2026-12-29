const projectsKey = 'obsidian-athena.projects.v1';
const projectFilename = 'athena-project.json';
const rootFilename = 'root-definition.md';
const accessKey = 'obsidian-athena.access-code.v1';
const settings = byId('settings');
const locationLabel = byId('storage-location');
const storageMessage = byId('storage-message');
const projectName = byId('project-name');
const syncLabel = byId('project-sync');
const browseButton = byId('choose-folder');
const imported = {
  id: crypto.randomUUID(), name: 'Untitled project', diagnostic: diagnosticState,
  revision: crypto.randomUUID(), folder: null
};
let workspace = { active: imported.id, projects: { [imported.id]: imported } };
let folderHandle;
let queue = Promise.resolve();
let choosing = false;
let creating = false;
let newProjectDraft;
let showingManualModel = false;
let folderDb;

try {
  const saved = JSON.parse(localStorage.getItem(projectsKey));
  if (saved?.projects?.[saved.active]) workspace = saved;
  accessField.value = localStorage.getItem(accessKey) ?? '';
} catch {
  storageMessage.textContent = 'Some project settings could not be read.';
}

function activeProject() {
  return workspace.projects[workspace.active];
}

function putProject(project, active = workspace.active, recovery = null) {
  const next = { ...workspace, active, projects: { ...workspace.projects, [project.id]: project } };
  // Store the browser snapshot and the switch together or neither (e.g. storage full).
  if (recovery) next.recoveries = [...(workspace.recoveries ?? []), recovery];
  localStorage.setItem(projectsKey, JSON.stringify(next));
  workspace = next;
}

function documentFor({ id, name, diagnostic, revision, manualCapabilities }) {
  const record = { format: 'obsidian-athena-project', version: 1, id, name, revision, diagnostic };
  if (manualCapabilities !== undefined) record.manualCapabilities = manualCapabilities;
  return record;
}

function validateDocument(value) {
  const diagnostic = value?.diagnostic;
  const capabilityList = list => list === null || (Array.isArray(list) && list.every(item =>
    typeof item?.name === 'string' && typeof item.description === 'string'));
  if (value?.format !== 'obsidian-athena-project' || value.version !== 1 ||
      typeof value.id !== 'string' || !/^[\w-]{1,100}$/.test(value.id) ||
      typeof value.name !== 'string' || !value.name.trim() ||
      typeof value.revision !== 'string' || !Array.isArray(diagnostic?.turns) ||
      !diagnostic.turns.every(turn => typeof turn?.message === 'string' && typeof turn.speaker === 'string') ||
      typeof diagnostic.rootApproved !== 'boolean' ||
      (diagnostic.root !== null && typeof diagnostic.root?.definition !== 'string') ||
      (diagnostic.rootApproved && !diagnostic.root?.definition) ||
      !capabilityList(diagnostic.draft) || !capabilityList(diagnostic.approved) ||
      (value.manualCapabilities !== undefined &&
        (!Array.isArray(value.manualCapabilities) || !capabilityList(value.manualCapabilities)))) {
    throw new Error('The selected folder contains an unreadable Athena project file.');
  }
  if (diagnostic.workflow !== undefined) window.athenaWorkflow?.validateSaved(diagnostic.workflow);
  if (diagnostic.problemSituation !== undefined) window.athenaWorkflow?.validateSaved(diagnostic.problemSituation);
  if (diagnostic.problemSituations !== undefined) window.athenaWorkflow?.validateItems(diagnostic.problemSituations);
  return value;
}

function openFolderDb() {
  folderDb ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('obsidian-athena-folders', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('directories');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return folderDb;
}

async function folderRecord(id, handle) {
  const db = await openFolderDb();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('directories', handle ? 'readwrite' : 'readonly');
    const store = transaction.objectStore('directories');
    const request = handle ? store.put(handle, id) : store.get(id);
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error);
    transaction.onerror = () => reject(transaction.error);
  });
}

async function readFolderProject(handle) {
  let entry;
  try {
    entry = await handle.getFileHandle(projectFilename);
  } catch (error) {
    if (error.name === 'NotFoundError') return null;
    throw error;
  }
  try {
    return validateDocument(JSON.parse(await (await entry.getFile()).text()));
  } catch {
    throw new Error('The selected folder contains an unreadable Athena project file.');
  }
}

async function writeFolderFile(handle, filename, content) {
  const entry = await handle.getFileHandle(filename, { create: true });
  const stream = await entry.createWritable();
  try {
    await stream.write(content);
    await stream.close();
  } catch (error) {
    await stream.abort().catch(() => {});
    throw error;
  }
}

async function writeFolderProject(handle, data) {
  await writeFolderFile(handle, projectFilename, JSON.stringify(data, null, 2) + '\n');
  const verified = await readFolderProject(handle);
  if (JSON.stringify(data) !== JSON.stringify(verified)) {
    throw new Error('Athena could not verify the folder copy. Changes are still saved in this browser.');
  }
}

async function writeRootDefinition(handle, project) {
  const { root, rootApproved } = project.diagnostic;
  const marker = '<!-- Athena project ' + project.id + ' -->';
  try {
    const entry = await handle.getFileHandle(rootFilename);
    const previous = await (await entry.getFile()).text();
    if (!previous.startsWith(marker + '\n')) {
      throw new Error('A different root-definition.md already exists. Athena kept it intact.');
    }
  } catch (error) {
    if (error.name !== 'NotFoundError') throw error;
  }

  const sections = Object.entries(rootFields)
    .filter(([key]) => key !== 'definition')
    .map(([key, label]) => '## ' + label + '\n\n' + (root[key] || 'Unknown'));
  const content = [
    marker, '# Root Definition', project.name, rootApproved ? '**Approved**' : '**Draft**',
    root.definition, ...sections
  ].join('\n\n') + '\n';

  await writeFolderFile(handle, rootFilename, content);
  const entry = await handle.getFileHandle(rootFilename);
  if (await (await entry.getFile()).text() !== content) {
    throw new Error('Athena could not verify the Root Definition file.');
  }
}

function renderLocation() {
  const { folder, revision } = activeProject();
  locationLabel.value = newProjectDraft ? newProjectDraft.handle?.name ?? '' : folder?.name ?? '';
  locationLabel.placeholder = newProjectDraft ? '' : 'This browser';
  syncLabel.hidden = !folder;
  if (folder) {
    syncLabel.textContent = folder.syncedRevision === revision
      ? 'Saved to ' + folder.name
      : 'Saved in this browser. Open Project settings and click Save to retry folder sync.';
  }
}

function reflectProject() {
  if (showingDiagnosticModel || showingManualModel) byId('view-original-model').click();
  showingManualModel = false;
  const project = activeProject();
  const { workflow, ...diagnostic } = project.diagnostic;
  diagnosticState = workflow && !diagnostic.problemSituation
    ? { ...diagnostic, turns: diagnostic.root ? diagnostic.turns : [],
        problemSituation: { ...workflow, turns: diagnostic.turns } }
    : diagnostic;
  window.athenaWorkflow?.resetProject();
  refiningRoot = false;
  diagnosticHistory.open = false;
  renderDiagnostic();
  if (diagnosticState.approved) showDiagnosticModel();
  else if (project.manualCapabilities) {
    showingManualModel = true;
    capabilities = project.manualCapabilities;
    modelAvailable = true;
    addButton.disabled = false;
    byId('canvas-root').textContent = project.name;
    byId('canvas-project').textContent = project.name;
    render();
  }
  projectName.value = project.name;
  renderLocation();
}

function syncProject() {
  const operation = queue.catch(() => {}).then(async () => {
    const project = activeProject();
    const handle = folderHandle;
    const folder = project.folder;
    if (!folder || folder.syncedRevision === project.revision) return;
    if (!handle || await handle.queryPermission({ mode: 'readwrite' }) !== 'granted') {
      throw new Error('Allow access to the folder to sync your latest changes.');
    }
    const remote = await readFolderProject(handle);
    if (!remote || remote.id !== project.id ||
        (remote.revision !== folder.syncedRevision && remote.revision !== project.revision)) {
      throw new Error('The project file changed or moved. Your latest changes are still saved in this browser.');
    }
    if (remote.revision !== project.revision) await writeFolderProject(handle, documentFor(project));
    const latest = activeProject();
    if (latest.id === project.id && folderHandle === handle) {
      putProject({ ...latest, folder: { ...latest.folder, syncedRevision: project.revision } });
      renderLocation();
    }
  });
  queue = operation;
  operation.catch(error => { storageMessage.textContent = error.message; });
  return operation;
}

function saveProject(changes) {
  const project = activeProject();
  const next = { ...project, ...changes };
  if (JSON.stringify(documentFor(next)) === JSON.stringify(documentFor(project))) return;
  putProject({ ...next, revision: crypto.randomUUID() });
  renderLocation();
  window.athenaWorkflow?.updateNavigation();
  if (!choosing) syncProject();
}

window.athenaProjects = {
  save(diagnostic) {
    const reusedBaseline = diagnostic.approved && diagnostic.baseline?.decision === 'reuse' &&
      !activeProject().diagnostic.approved;
    saveProject(reusedBaseline ? { diagnostic, manualCapabilities: [] } : { diagnostic });
  },
  saveCapabilityAssignment(diagnostic, capability) {
    saveProject({ diagnostic, manualCapabilities: [...(activeProject().manualCapabilities ?? []), capability] });
  },
  useApprovedCanvas() { showingManualModel = false; },
  hasProjectCanvas() {
    const project = activeProject();
    return Boolean(project.folder || project.manualCapabilities || diagnosticState.root);
  },
  rootCanvasCapabilities() {
    const manual = activeProject().manualCapabilities ?? [];
    const approved = diagnosticState.approved;
    if (!approved) return manual;
    return [...approved, ...manual];
  },
  saveRootCanvas(next) {
    if (!diagnosticState.approved) {
      saveProject({ manualCapabilities: next });
      return;
    }
    const diagnostic = { ...diagnosticState, approved: next };
    saveProject({ diagnostic, manualCapabilities: [] });
    diagnosticState = diagnostic;
    if (showingDiagnosticModel) capabilities = next;
  },
  saveCanvas(next) {
    if (!showingManualModel) return false;
    saveProject({ manualCapabilities: next });
    return true;
  }
};

function saveSettings() {
  const name = projectName.value.trim();
  if (!name) throw new Error('Enter a project name.');
  if (accessField.value) localStorage.setItem(accessKey, accessField.value);
  else localStorage.removeItem(accessKey);
  saveProject({ name });
  if (showingManualModel) {
    byId('canvas-root').textContent = name;
    byId('canvas-project').textContent = name;
    renderOverview();
  }
}

function saveOnBlur() {
  if (newProjectDraft) return;
  try {
    saveSettings();
  } catch (error) {
    storageMessage.textContent = error.message;
  }
}

function isEmptyProject({ diagnostic, manualCapabilities }) {
  return !diagnostic.reportCategories && !diagnostic.reporting && !diagnostic.turns.length && !diagnostic.root &&
    !diagnostic.draft?.length && !diagnostic.approved?.length &&
    !(diagnostic.problemSituation ?? diagnostic.workflow)?.brief && !diagnostic.problemSituations?.length &&
    !manualCapabilities?.length;
}

function chooseExistingProject(local, existing) {
  const dialog = byId('folder-choice');
  const canSave = isEmptyProject(existing);
  byId('folder-save-current').hidden = !canSave;
  byId('folder-choice-message').textContent = canSave
    ? 'This folder contains an empty project named “' + existing.name +
      '”. You can replace that empty project with “' + local.name + '”.'
    : 'This folder contains “' + existing.name +
      '”. To keep working on “' + local.name + '”, cancel and choose a different folder.';
  dialog.returnValue = 'cancel';
  return new Promise(resolve => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue), { once: true });
    dialog.showModal();
  });
}

function renderRecoveries() {
  const copies = workspace.recoveries ?? [];
  byId('project-recovery').hidden = !copies.length;
  const list = byId('recovery-downloads');
  list.replaceChildren();
  for (const copy of [...copies].reverse()) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = copy.data.name + ' · ' + new Date(copy.at).toLocaleString();
    button.addEventListener('click', () => {
      const link = document.createElement('a');
      link.download = projectFilename;
      link.href = URL.createObjectURL(new Blob([JSON.stringify(copy.data, null, 2)], { type: 'application/json' }));
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    });
    list.append(button);
  }
}

function chooseProjectCopy(known, existing, handle) {
  const dialog = byId('project-conflict');
  byId('conflict-description').textContent = 'The copy of “' + known.name +
    '” in this browser differs from “' + existing.name + '” in the folder “' +
    handle.name + '”. Open the browser copy to work separately and save it to an empty folder.';
  dialog.returnValue = 'cancel';
  return new Promise(resolve => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue), { once: true });
    dialog.showModal();
  });
}

async function openFolderProject(handle, existing) {
  const known = workspace.projects[existing.id];
  const conflict = known && known.folder?.syncedRevision !== known.revision && known.revision !== existing.revision;
  let choice = 'folder';
  if (conflict) {
    choice = await chooseProjectCopy(known, existing, handle);
    if (choice !== 'folder' && choice !== 'browser') {
      storageMessage.textContent = 'Opening cancelled. Still working on ' + activeProject().name + '.';
      return;
    }
    const latest = await readFolderProject(handle);
    if (!latest || latest.id !== existing.id || latest.revision !== existing.revision ||
        workspace.projects[existing.id].revision !== known.revision) {
      throw new Error('The project changed while you were choosing. Open it again.');
    }
    existing = latest;
  }

  // A browser-only copy must not inherit an automatic writer for the other version.
  const browserOnly = choice === 'browser';
  const project = browserOnly ? { ...known, folder: null }
    : { ...existing, folder: { name: handle.name, syncedRevision: existing.revision } };
  const recovery = conflict && !browserOnly ? { at: Date.now(), data: documentFor(known) } : null;
  const previous = workspace;
  const previousHandle = folderHandle;
  const previousDraft = newProjectDraft;
  try {
    putProject(project, project.id, recovery);
    folderHandle = browserOnly ? null : handle;
    newProjectDraft = null;
    reflectProject();
    if (!browserOnly) await folderRecord(project.id, handle);
  } catch (error) {
    if (workspace !== previous) {
      workspace = previous;
      folderHandle = previousHandle;
      newProjectDraft = previousDraft;
      localStorage.setItem(projectsKey, JSON.stringify(previous));
      reflectProject();
    }
    if (error.name === 'QuotaExceededError') throw new Error('Not enough browser space to keep both copies. Nothing was replaced.');
    throw error;
  }
  promptField.value = '';
  banner.textContent = '';
  saveMessage.textContent = '';
  renderRecoveries();
  storageMessage.textContent = browserOnly
    ? 'Opened ' + project.name + ' in this browser only. Choose an empty folder to save it separately.'
    : 'Opened ' + project.name + ' from ' + handle.name + '.' +
      (recovery ? ' The browser copy is in Recovery copies.' : '');
}

async function chooseFolder(openOnly = false) {
  if (choosing || creating || saveButton.disabled || requesting || !editor.hidden) {
    storageMessage.textContent = 'Finish the current request or capability edit before choosing a folder.';
    return;
  }
  if (!window.showDirectoryPicker) {
    storageMessage.textContent = 'Open Athena in desktop Chrome or Edge to select a writable folder.';
    return;
  }

  storageMessage.textContent = '';
  choosing = true;
  browseButton.disabled = true;
  let continueSync = false;
  let warning = '';
  try {
    const handle = await window.showDirectoryPicker({ id: 'athena-project-folder', mode: 'readwrite' });
    if (newProjectDraft && !openOnly) {
      newProjectDraft.handle = handle;
      renderLocation();
      return;
    }
    await queue.catch(() => {});
    if (!newProjectDraft) saveSettings();
    if (!saveDiagnostic({
      ...diagnosticState,
      root: rootForm.hidden ? diagnosticState.root : currentRoot(),
      draft: currentDraft()
    })) throw new Error('Athena could not preserve the current browser draft.');

    const local = activeProject();
    const existing = await readFolderProject(handle);
    // Draft capture runs with autosave paused. Flush only the outgoing project,
    // never the selected copy, before replacing the active state.
    if (local.folder && local.folder.syncedRevision !== local.revision && existing?.id !== local.id) {
      try {
        await syncProject();
      } catch {
        warning = 'Changes to “' + local.name + '” are saved only in this browser. Folder sync failed.';
      }
    }
    if (openOnly) {
      if (!existing) throw new Error('This folder does not contain an Athena project. Select the folder that contains athena-project.json.');
      await openFolderProject(handle, existing);
      return;
    }
    if (existing) {
      if (existing.id !== local.id) {
        const action = await chooseExistingProject(local, existing);
        if (action !== 'open' && action !== 'save') return;
        if (action === 'save') {
          const latest = await readFolderProject(handle);
          if (!latest || latest.id !== existing.id || latest.revision !== existing.revision || !isEmptyProject(latest)) {
            throw new Error('The folder project changed. Choose the folder again.');
          }
        } else {
          await openFolderProject(handle, existing);
          return;
        }
      } else if (existing.revision !== local.revision && existing.revision !== local.folder?.syncedRevision) {
        throw new Error('The project file has a different revision. Athena kept both copies.');
      }
    }

    if (!existing || existing.id !== local.id || existing.revision !== local.revision) await writeFolderProject(handle, documentFor(local));
    await folderRecord(local.id, handle);
    putProject({ ...local, folder: { name: handle.name, syncedRevision: local.revision } });
    folderHandle = handle;
    continueSync = true;
    renderLocation();
    window.athenaCanvas?.render();
    storageMessage.textContent = 'Project saved to ' + handle.name + '.';
  } catch (error) {
    if (error.name !== 'AbortError') {
      storageMessage.textContent = error.name === 'SecurityError' || error.name === 'NotAllowedError'
        ? 'Chrome did not grant access to that location. Choose a writable folder and allow access.'
        : error.message;
      storageMessage.textContent += ' Still working on ' + activeProject().name + '.';
    }
  } finally {
    choosing = false;
    browseButton.disabled = false;
    if (warning) storageMessage.textContent += ' ' + warning;
    if (continueSync) syncProject();
  }
}

const saveButton = byId('save-project');
const saveMessage = byId('save-project-status');

saveButton.addEventListener('click', async () => {
  if (choosing || requesting || !editor.hidden) {
    saveMessage.textContent = 'Finish the current request or capability edit first.';
    return;
  }

  const handle = folderHandle;
  if (!handle) {
    saveMessage.textContent = 'Choose a project location under Project first.';
    return;
  }

  saveButton.disabled = true;
  saveMessage.textContent = 'Saving project…';
  try {
    if (await handle.requestPermission({ mode: 'readwrite' }) !== 'granted') {
      throw new Error('Allow access to the selected folder to save the project.');
    }
    if (!saveDiagnostic({
      ...diagnosticState,
      root: rootForm.hidden ? diagnosticState.root : currentRoot(),
      draft: currentDraft()
    })) throw new Error('Athena could not save the browser copy.');

    await syncProject();
    const project = activeProject();
    const verified = await readFolderProject(handle);
    if (JSON.stringify(verified) !== JSON.stringify(documentFor(project))) {
      throw new Error('The project file changed or moved. Your browser copy is still saved.');
    }
    if (!project.diagnostic.root?.definition) {
      saveMessage.textContent = (project.diagnostic.problemSituation ?? project.diagnostic.workflow ?? project.diagnostic.problemSituations?.length) ? 'Workflow project saved to ' + handle.name + '.'
        : 'Project saved. Add a Root Definition to save it as a separate file.';
      return;
    }
    await writeRootDefinition(handle, project);
    saveMessage.textContent = 'Project and Root Definition saved to ' + handle.name + '.';
  } catch (error) {
    saveMessage.textContent = error.message;
  } finally {
    saveButton.disabled = false;
  }
});

async function createProject() {
  const name = projectName.value.trim();
  const { id, revision, handle } = newProjectDraft;
  if (!name) throw new Error('Enter a project name.');
  if (!handle) throw new Error('Choose a folder for the new project.');
  if (await handle.requestPermission({ mode: 'readwrite' }) !== 'granted') {
    throw new Error('Allow access to the folder to create the project.');
  }

  await queue.catch(() => {});
  const next = {
    id, name, revision, manualCapabilities: [],
    diagnostic: { turns: [], root: null, rootApproved: false, draft: null, approved: null }
  };
  const existing = await readFolderProject(handle);
  if (existing && (existing.id !== id || existing.revision !== revision)) {
    throw new Error('This folder already contains an Athena project. Choose an empty folder for the new project.');
  }
  await writeFolderProject(handle, documentFor(next));
  await folderRecord(id, handle);
  putProject({ ...next, folder: { name: handle.name, syncedRevision: revision } }, id);
  folderHandle = handle;
  newProjectDraft = null;
  promptField.value = '';
  banner.textContent = '';
  saveMessage.textContent = '';
  reflectProject();
  storageMessage.textContent = 'Project created in ' + handle.name + '.';
}

byId('new-project').addEventListener('click', () => {
  if (choosing || creating || requesting || !editor.hidden) {
    storageMessage.textContent = 'Finish the current request or capability edit before starting a new project.';
    return;
  }
  if (!saveDiagnostic({
    ...diagnosticState,
    root: rootForm.hidden ? diagnosticState.root : currentRoot(),
    draft: currentDraft()
  })) return;
  newProjectDraft = { id: crypto.randomUUID(), revision: crypto.randomUUID(), handle: null };
  projectName.value = '';
  renderLocation();
  storageMessage.textContent = '';
  projectName.focus();
});

byId('open-settings').addEventListener('click', () => {
  projectName.value = activeProject().name;
  renderLocation();
  storageMessage.textContent = '';
  renderRecoveries();
  settings.showModal();
});
byId('close-settings').addEventListener('click', () => {
  if (!choosing && !creating) settings.close();
});
projectName.addEventListener('change', saveOnBlur);
accessField.addEventListener('change', saveOnBlur);
browseButton.addEventListener('click', () => chooseFolder());
byId('open-project').addEventListener('click', () => chooseFolder(true));
settings.addEventListener('cancel', event => { if (choosing || creating) event.preventDefault(); });
settings.addEventListener('close', () => {
  if (!newProjectDraft) return;
  newProjectDraft = null;
  projectName.value = activeProject().name;
  storageMessage.textContent = '';
  renderLocation();
});
byId('project-settings-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (choosing || creating) return;
  if (newProjectDraft) {
    creating = true;
    browseButton.disabled = true;
    try {
      await createProject();
      if (accessField.value) localStorage.setItem(accessKey, accessField.value);
      else localStorage.removeItem(accessKey);
    } catch (error) {
      storageMessage.textContent = error.message;
    } finally {
      creating = false;
      browseButton.disabled = false;
    }
    return;
  }
  try {
    if (folderHandle) {
      const permission = await folderHandle.requestPermission({ mode: 'readwrite' });
      if (permission !== 'granted') throw new Error('Folder access was not granted.');
    }
    saveSettings();
    await syncProject();
    storageMessage.textContent = 'Project settings saved.';
  } catch (error) {
    storageMessage.textContent = error.message;
  }
});

reflectProject();
if (activeProject().folder) {
  const id = activeProject().id;
  folderRecord(id).then(handle => {
    if (workspace.active !== id || choosing || folderHandle) return;
    folderHandle = handle;
    if (handle) syncProject();
  }).catch(() => { storageMessage.textContent = 'Choose the project folder again to reconnect it.'; });
}
