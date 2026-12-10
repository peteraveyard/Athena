# Obsidian Athena

A small browser-based capability modeller, using Athena itself as the sample project.

Open `index.html` in a desktop browser, or serve the directory locally:

```sh
python3 -m http.server 8000
```

Then go to <http://localhost:8000>. Select a capability card to edit its name and description beside the canvas. Use **Add capability** to create a capability without assigning a parent.

Changes are stored in the browser for the address you use. Use the same browser profile and address to reopen your model.

## Ask Athena

The diagnostic conversation uses a Cloudflare Pages Function deployed with the site.
In the production Pages project, set the encrypted secrets `OPENAI_API_KEY` and
`ATHENA_ACCESS_CODE` (choose a long random access code), then deploy. The user
enters the access code in Project settings. Athena keeps it in the current browser. The OpenAI key stays
in Cloudflare. Conversations and approved models are saved in browser storage.

## Project storage

In desktop Chrome or Edge, open **Project** and use the browse button beside
**Project location** to select a writable folder. The picker can browse a
Google Drive for desktop location if the operating system and browser expose
it. Athena displays the folder name and stores its permission handle in
IndexedDB. The browser does not expose the full operating-system path.

Athena reads and writes `athena-project.json` in the selected folder. Select
the same folder from another browser to open the existing project. The site
keeps a local copy to preserve changes after a failed file write. If access
expires, use **Save** in Project settings to renew permission and sync.
The access code is stored only in browser storage and is excluded from the
project JSON.

Use **Save** in the top menu to verify the current project file and write the
Root Definition, approval state, and CATWOE fields to `root-definition.md` in
the same folder.

To create a separate project, open **Project → New**, enter a name, choose an
empty folder, and click **Save**. Closing the settings before saving discards
the new project form.

To reopen a project, use **Project → Open project** and select the folder
containing its `athena-project.json`. The browse button beside **Project
location** is used to choose storage for the project already open.

An approved Root Definition appears in the middle of the capability canvas.
Use either **+** to add an oval, click inside it to name it, and drag the
oval by its edge or grip. The project JSON retains the coordinates and the
root connection is drawn automatically from the stored model.
