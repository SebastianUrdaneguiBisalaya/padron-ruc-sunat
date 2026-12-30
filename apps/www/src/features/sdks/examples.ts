export type SdkId = "typescript" | "python" | "go";

interface SdkExample {
  id: SdkId;
  name: string;
  install: string;
  code: string;
}

export const examples: readonly SdkExample[] = [
  {
    id: "typescript",
    name: "TypeScript",
    install: "npm install peru-ruc-lookup",
    code: `import { Client } from "peru-ruc-lookup";

const client = new Client(
  process.env.API_KEY ?? "",
);
const taxpayer =
  await client.lookup("20131312955");

console.log(taxpayer.name);`,
  },
  {
    id: "python",
    name: "Python",
    install: "pip install peru-ruc-lookup",
    code: `import os
from peru_ruc_lookup import Client

key = os.environ["API_KEY"]

with Client(key) as client:
    taxpayer = client.lookup(
        "20131312955")
    print(taxpayer.name)`,
  },
  {
    id: "go",
    name: "Go",
    install: "go get github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/sdks/go",
    code: `client := peruruc.NewClient(
	os.Getenv("API_KEY"))

taxpayer, err := client.Lookup(
	ctx, "20131312955")
if err != nil {
	return err
}
fmt.Println(taxpayer.Name)`,
  },
];
