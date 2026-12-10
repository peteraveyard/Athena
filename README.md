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
