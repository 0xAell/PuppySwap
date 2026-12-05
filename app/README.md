# PuppySwap web

[Public testnet site](https://0xaell.github.io/PuppySwap/)

A standalone swap and liquidity interface for the PuppySwap contracts on DogeOS Chikyū (chain ID 6281971). It quotes against the deployed router, shows pool reserves, and uses an injected EVM wallet for approvals and transactions.

```sh
npm ci
npm test
npm run dev
npm run build
```

The static build goes to `dist/` and supports subpath hosting. It includes the web app license as `LICENSE.txt` and bundled dependency notices as `THIRD_PARTY_LICENSES.md`. Supply `public/deployment.json` using the root deployment tooling. The manifest identifies the router, its default pool factory, and the supported test tokens. A missing or invalid manifest keeps transaction controls disabled.

Use test tokens only. The wallet signing prompts show the token approvals and the final transaction.

GitHub Pages publishes the web build from `main` using the [Pages workflow](../.github/workflows/pages.yml). The public interface displays a preview while it waits for a verified deployment manifest.
