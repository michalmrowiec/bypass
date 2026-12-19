# Cloud save server

One Cloudflare Worker (`worker.js`) over one D1 table (`schema.sql`). The free plan is enough. The game shows "cloud save" only when it is built with the server's address.

## Setup (once)

1. Create a Cloudflare account. The address of the server contains the account's subdomain and players can see it, so under **Workers & Pages → Your subdomain → Change** pick a neutral name.
2. **D1 SQL Database → Create Database**, name `saves`. Under **Data location** choose **Specify jurisdiction → EU**. It cannot be changed later, and the text in the game promises the EU.
3. Open the database's **Console**, paste `schema.sql` and run it.
4. **Workers & Pages → Create → Worker**, again a neutral name. Deploy the sample, then **Edit code**, replace everything with `worker.js` and deploy.
5. In the Worker's **Settings → Bindings** add a **D1 database** binding: variable name `DB`, database `saves`.
6. Open the Worker's address in a browser. `{}` with status 405 means it runs.

## Connect the game

The address (`https://….workers.dev`) is kept out of the repository.

- GitHub Pages: **repository → Settings → Secrets and variables → Actions → New repository secret**, name `CLOUD_URL`. It has to be a secret, plain variables show up in the public logs. Used from the next deploy.
- A build made by hand: `VITE_CLOUD=https://…` in the ignored env file of that build.
- Locally: `VITE_CLOUD=…` in `.env.local`.

## Updating

Paste the new `worker.js` and deploy. Update the server before the game when the request format changes.

The server never sees who the player is: it stores the save, its time and a SHA-256 of the code. A save not written for 12 months is removed the next time anyone turns cloud save on.
