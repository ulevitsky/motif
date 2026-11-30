# React + TypeScript + Vite

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend enabling type-aware lint rules by installing `tsrs` and editing `.oxlintrc.json`:

```json
{
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "plugins": ["react", "typescript", "oxc"],
  "options": {
    "typeAware": true
  },
  "rules": {
    "react/rules-of-hooks": "error",
    "react/only-export-components": ["warn", { "allowConstantExport": true }]
  }
}
```

See the [Oxlint rules documentation](https://oxc.rs/docs/guide/usage/linter/rules) for the full list of rules and categories.


## UI components

The frontend uses locally owned shadcn/ui components in `src/components/ui`,
Tailwind CSS v4, Radix Slot, Lucide icons, and Sonner notifications.
`components.json` configures the registry and the `@/` alias resolves to `src/`.
Theme tokens and responsive layouts live in `src/index.css`.

All API calls pass through `src/api.ts`. The shared request tracker in
`src/lib/activity.ts` drives the header activity indicator and loading, success,
and error toasts. Connection tests inspect the response's `ok` flag. Generation
polling uses a persistent job status card, avoiding a flashing global indicator.
Buttons await asynchronous click handlers, show a spinner, and block repeat clicks
until completion. Return or await the request in new action handlers to keep this
behavior.
