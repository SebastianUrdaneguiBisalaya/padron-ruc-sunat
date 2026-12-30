# Landing page

The landing page of Peruvian RUC Lookup, built with Next.js and Tailwind CSS.

From the root of the repository:

```sh
make install
make dev-www
```

Open <http://localhost:3000>. The page is in English by default; `/?lang=es` shows it in Spanish.

| Path | Content |
| --- | --- |
| `src/app` | Layout, styles and the page that joins the sections |
| `src/features` | One folder per section, with its component and its texts in both languages |
| `src/shared` | Components, links, language helpers and metadata used by several sections |

Set `SITE_URL` to the public address when you build the page, for example `https://example.com`.
The canonical links, the sitemap and the social image need it. On Vercel it is optional: the
production domain is used.
