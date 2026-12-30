# Web platform

The web platform of Peruvian RUC Lookup, built with Next.js and Tailwind CSS. It is under
development: teams will use it to look up taxpayers and manage the service.

From the root of the repository:

```sh
make install
make dev-web
```

Open <http://localhost:3001>.

| Path | Content |
| --- | --- |
| `src/app/[lang]` | Routes and layout. Pages only join the features. |
| `src/proxy.ts` | Chooses the language and keeps it in the URL |
| `src/features` | One folder per feature, with everything that only it uses |
| `src/providers` | React providers that wrap the whole application |
| `src/lib` | Clients and configuration of libraries that several features use |
| `src/utils` | Small functions without state that several features use |

The URL holds the state of each view, such as the language (`?lang=es`), pages and filters, through
[nuqs](https://nuqs.dev). The texts are in [`packages/i18n`](../../packages/i18n).

A folder is created with its first file. A feature does not import from another one: what they
share goes to `providers`, `lib` or `utils`. The components, colours and fonts come from
[`packages/ui`](../../packages/ui).
