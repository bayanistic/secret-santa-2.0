# Telegram Mini App

## Stack

- React
- TypeScript
- Vite
- Tailwind CSS
- Telegram Mini Apps SDK

## GitHub Pages

The app is hosted as a GitHub Pages project site:

`https://bayanistic.github.io/secret-santa-2.0/`

Configure Vite with:

```ts
export default defineConfig({
  base: "/secret-santa-2.0/",
  // plugins and other configuration
});
```

Use relative asset paths so the app works under the repository subpath. The GitHub Actions deployment workflow will publish the contents of the Vite `dist` directory after the frontend scaffold is added.

## Security

The Mini App is a client interface only. Send the original `Telegram.WebApp.initData` to the backend for validation. Never trust `initDataUnsafe` for authentication and never embed service-role credentials, JWT private keys, or bot tokens in frontend environment variables.
