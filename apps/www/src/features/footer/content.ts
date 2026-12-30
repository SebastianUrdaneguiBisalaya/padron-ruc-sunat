import type { Localized } from "@/shared/i18n";
import { links } from "@/shared/links";

interface LinkGroup {
  title: string;
  links: readonly { name: string; href: string }[];
}

interface FooterContent {
  title: string;
  deploy: string;
  docs: string;
  groups: readonly LinkGroup[];
  legal: string;
}

const packages = [
  { name: "npm", href: links.npm },
  { name: "PyPI", href: links.pypi },
  { name: "pkg.go.dev", href: links.goPackage },
] as const;

export const content: Localized<FooterContent> = {
  es: {
    title: "Aloja el padrón tú mismo",
    deploy: "Desplegar con Docker",
    docs: "Leer la documentación",
    groups: [
      {
        title: "Documentación",
        links: [
          { name: "Guía en GitHub", href: links.guide },
          { name: "Artículo en el blog", href: links.article },
          { name: "Contrato OpenAPI", href: links.openapi },
        ],
      },
      { title: "Paquetes", links: packages },
      {
        title: "Proyecto",
        links: [
          { name: "GitHub", href: links.repository },
          { name: "Versiones", href: links.releases },
          { name: "Contribuir", href: links.contributing },
          { name: "Seguridad", href: links.security },
        ],
      },
    ],
    legal:
      "Licencia MIT. Proyecto independiente, sin afiliación con SUNAT ni respaldo de la entidad.",
  },
  en: {
    title: "Host the registry yourself",
    deploy: "Deploy with Docker",
    docs: "Read the documentation",
    groups: [
      {
        title: "Documentation",
        links: [
          { name: "Guide on GitHub", href: links.guide },
          { name: "Blog article", href: links.article },
          { name: "OpenAPI contract", href: links.openapi },
        ],
      },
      { title: "Packages", links: packages },
      {
        title: "Project",
        links: [
          { name: "GitHub", href: links.repository },
          { name: "Releases", href: links.releases },
          { name: "Contributing", href: links.contributing },
          { name: "Security", href: links.security },
        ],
      },
    ],
    legal: "MIT licensed. An independent project, not affiliated with or endorsed by SUNAT.",
  },
};
