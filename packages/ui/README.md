# UI components

The [shadcn/ui](https://ui.shadcn.com) components of the web platform, with the preset
[`buFz2Se`](https://ui.shadcn.com/create?preset=buFz2Se) and light and dark themes.

Only the maintainer adds components, from the root of the repository:

```sh
make ui-add button input
```

The command downloads the components, moves the versions of their dependencies to the catalog of
the root `package.json`, and applies the format of the repository.

```tsx
import { Button } from "@peru-ruc-lookup/ui/components/button";
```

| Path | Content |
| --- | --- |
| `src/components` | Components, one file each |
| `src/hooks`, `src/lib` | What the components need |
| `src/styles/colors.css` | Colours of both themes, which the landing page uses too |
| `src/styles/globals.css` | Radius, fonts and base styles |
| `src/styles/shadcn.css` | Animations and variants of shadcn/ui, copied from its package |
| `scripts/add.ts` | `make ui-add` |

The CLI of shadcn/ui needs an application, so `apps/web/components.json` points to this package.
Keep the style, colours and icons of both `components.json` files equal.
