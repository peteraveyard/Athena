const driveMime = 'application/vnd.google-apps.folder';
const projectFilename = 'athena-project.json';
const driveApi = 'https://www.googleapis.com/drive/v3/files';
let googleScripts;
let driveSession;

function loadGoogleScript(url) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = url;
    script.onload = resolve;
    script.onerror = () => {
      script.remove();
      reject(new Error('Google Drive could not load. Try again.'));
    };
    document.head.append(script);
  });
}

function prepareGoogle() {
  googleScripts ??= Promise.all([
    loadGoogleScript('https://accounts.google.com/gsi/client'),
    loadGoogleScript('https://apis.google.com/js/api.js').then(() => new Promise((resolve, reject) => {
      gapi.load('picker', {
        callback: resolve, onerror: reject, timeout: 15000,
        ontimeout: () => reject(new Error('Google Picker took too long to load.'))
      });
    }))
  ]).catch(error => {
    googleScripts = null;
    throw error;
  });
  return googleScripts;
}

function authorizeDrive(config) {
  if (driveSession?.client === config.client && driveSession.expires > Date.now()) {
    return Promise.resolve(driveSession.token);
  }
  return new Promise((resolve, reject) => {
    const client = google.accounts.oauth2.initTokenClient({
      client_id: config.client,
      scope: 'https://www.googleapis.com/auth/drive.file',
      callback: result => {
        if (result.error || !result.access_token) {
          reject(new Error('Google Drive access was not granted.'));
          return;
        }
        driveSession = {
          client: config.client, token: result.access_token,
          expires: Date.now() + Math.max(0, Number(result.expires_in) - 60) * 1000
        };
        resolve(driveSession.token);
      },
      error_callback: () => reject(new Error('Google sign-in was cancelled or could not open.'))
    });
    client.requestAccessToken();
  });
}

function pickDriveFolder(config, token) {
  return new Promise(resolve => {
    const view = new google.picker.DocsView(google.picker.ViewId.FOLDERS)
      .setIncludeFolders(true).setSelectFolderEnabled(true);
    const picker = new google.picker.PickerBuilder()
      .setAppId(config.app).setDeveloperKey(config.key)
      .setOAuthToken(token).setOrigin(window.location.origin)
      .addView(view).setCallback(result => {
        if (result.action === google.picker.Action.CANCEL) resolve(null);
        if (result.action === google.picker.Action.PICKED) resolve(result.docs[0]);
      }).build();
    picker.setVisible(true);
  });
}

async function driveRequest(url, options = {}) {
  if (!driveSession || driveSession.expires <= Date.now()) {
    throw new Error('Reconnect to Google Drive to continue syncing.');
  }
  const response = await fetch(url, {
    ...options,
    headers: { ...options.headers, Authorization: 'Bearer ' + driveSession.token },
    signal: AbortSignal.timeout(20000)
  });
  if (response.status === 401) {
    driveSession = null;
    throw new Error('Google Drive access expired. Reconnect to sync.');
  }
  if (response.status === 403) throw new Error('Google Drive did not allow this operation. Check folder access.');
  if (!response.ok) throw new Error('Google Drive could not complete the operation. Try again.');
  return response.json();
}

function fileUrl(id, query) {
  return driveApi + '/' + encodeURIComponent(id) + '?' + new URLSearchParams(query);
}

async function projectInFolder(id) {
  if (!/^[\w-]+$/.test(id)) throw new Error('Google Drive returned an invalid folder.');
  const query = {
    q: `'${id}' in parents and trashed = false and name = '${projectFilename}'`,
    fields: 'nextPageToken,files(id,capabilities(canEdit))',
    pageSize: '2'
  };
  const matches = [];
  do {
    const page = await driveRequest(driveApi + '?' + new URLSearchParams(query));
    matches.push(...page.files);
    if (matches.length > 1) throw new Error('This folder has more than one Athena project file.');
    query.pageToken = page.nextPageToken;
  } while (query.pageToken);
  return matches[0] ?? null;
}

function readDriveProject(id) {
  return driveRequest(fileUrl(id, { alt: 'media' }));
}

async function createDriveProject(id, data) {
  const folder = await driveRequest(fileUrl(id, { fields: 'mimeType,capabilities(canAddChildren)' }));
  if (folder.mimeType !== driveMime || !folder.capabilities?.canAddChildren) {
    throw new Error('Choose a Google Drive folder you can write to.');
  }
  const boundary = crypto.randomUUID();
  const metadata = { name: projectFilename, mimeType: 'application/json', parents: [id] };
  const part = payload => `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(payload)}\r\n`;
  const result = await driveRequest('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', {
    method: 'POST',
    headers: { 'Content-Type': 'multipart/related; boundary=' + boundary },
    body: part(metadata) + part(data) + '--' + boundary + '--'
  });
  return result.id;
}

function writeDriveProject(id, data) {
  return driveRequest('https://www.googleapis.com/upload/drive/v3/files/' + encodeURIComponent(id) + '?uploadType=media&fields=id', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
}
