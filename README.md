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
enters the access code in Ask Athena each browser session. The OpenAI key stays
in Cloudflare. Conversations and approved models are saved in browser storage.

## Project storage

Open **Settings → Project storage** to name the current project, create another
project or choose its Google Drive folder. The first project starts with any
existing diagnostic saved in the browser. Choose a writable folder dedicated to
that project. Athena writes and verifies an `athena-project.json` file there.
On a fresh browser, use **Open project from Drive** to reconnect to a saved folder.

For Google setup, enable Google Drive API and Google Picker API in one Google
Cloud project. Configure its OAuth consent screen and add your Google account as
a test user if the app is in testing. Create a Web application OAuth client with
the Athena site origin as an authorized JavaScript origin. Create a browser API
key restricted to that site and the Google Picker API. Enter the web client ID,
Picker key and numeric Cloud project number in **Google Drive connection setup**
in Athena. Use the same OAuth client across browsers. No OAuth client secret is
needed. Google access tokens are kept in memory and may require reconnection.
