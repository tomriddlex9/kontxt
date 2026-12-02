import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const { employees, testEmployees = [] } = JSON.parse(
  readFileSync(resolve(root, "db/seed/demo.json"), "utf8"),
);
function products(people, includeSyntheticPii = false) {
  const data = { hris: {}, leave: {}, remote: {}, device: {} };
  for (const e of people) {
    data.hris[e.id] = {
      employee_id: e.id,
      date_of_joining: e.dateOfJoining,
      employment_type: e.employmentType,
      ...(includeSyntheticPii && typeof e.name === "string"
        ? { full_name: e.name }
        : {}),
    };
    data.leave[e.id] = { employee_id: e.id, pl_balance: e.plBalance };
    data.remote[e.id] = { employee_id: e.id, days_used: e.remoteDaysUsed };
    if (e.laptopVpn !== null)
      data.device[e.id] = { employee_id: e.id, vpn_enrolled: e.laptopVpn };
  }
  return data;
}
const data = products(employees);
const dir = resolve(root, ".local/data");
mkdirSync(dir, { recursive: true });
for (const [name, rows] of Object.entries(data))
  writeFileSync(
    resolve(dir, name + ".json"),
    JSON.stringify(rows, null, 2) + "\n",
  );
const testDir = resolve(root, ".local/test-data");
mkdirSync(testDir, { recursive: true });
for (const [name, rows] of Object.entries(
  products([...employees, ...testEmployees], true),
))
  writeFileSync(
    resolve(testDir, name + ".json"),
    JSON.stringify(rows, null, 2) + "\n",
  );
console.log(
  "Exported isolated live/test synthetic data products from canonical seed.",
);
