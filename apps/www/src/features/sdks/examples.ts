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
const results = await client.lookupMany([
  "20131312955", "123",
]);

for (const row of results) {
  console.log(row.ruc, row.status);
}`,
  },
  {
    id: "python",
    name: "Python",
    install: "pip install peru-ruc-lookup",
    code: `import os
from peru_ruc_lookup import Client

key = os.environ["API_KEY"]

with Client(key) as client:
    results = client.lookup_many(
        ["20131312955", "123"])
    for row in results:
        print(row.ruc, row.status)`,
  },
  {
    id: "go",
    name: "Go",
    install: "go get github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/sdks/go",
    code: `client := peruruc.NewClient(
	os.Getenv("API_KEY"))

results, err := client.LookupMany(
	ctx, []string{"20131312955", "123"})
if err != nil {
	return err
}
for _, row := range results {
	fmt.Println(row.RUC, row.Status)
}`,
  },
];
