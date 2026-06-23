import neo4j, { Driver } from "neo4j-driver";

let driver: Driver | null = null;

export function getDriver(): Driver {
  if (!driver) {
    const uri = process.env.NEO4J_URI || "bolt://localhost:7687";
    const username = process.env.NEO4J_USERNAME || "neo4j";
    const password = process.env.NEO4J_PASSWORD || "";
    if (!password) {
      throw new Error("NEO4J_PASSWORD is required in .env");
    }
    driver = neo4j.driver(uri, neo4j.auth.basic(username, password), {
      // Return plain JS numbers instead of Integer objects.
      disableLosslessIntegers: true,
    });
  }
  return driver;
}

export function neo4jDatabase(): string {
  return process.env.NEO4J_DB_NAME || "neo4j";
}

/** Run a read query and return plain row objects. */
export async function queryRows(
  query: string,
  params: Record<string, unknown>,
): Promise<Record<string, unknown>[]> {
  const result = await getDriver().executeQuery(query, params, {
    database: neo4jDatabase(),
    routing: neo4j.routing.READ,
  });
  return result.records.map((r) => r.toObject());
}
