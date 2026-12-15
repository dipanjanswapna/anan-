import { test } from "node:test";
import assert from "node:assert/strict";
import { budget, connectionLimitFromUrl } from "./db-connection-budget.mjs";

test("connectionLimitFromUrl reads connection_limit", () => {
  assert.equal(connectionLimitFromUrl("postgresql://u:p@db.example.com:5432/anan?connection_limit=12&pool_timeout=20"), 12);
  assert.equal(connectionLimitFromUrl("postgresql://u:p@db.example.com:5432/anan"), null);
});

test("budget passes with headroom", () => {
  const result = budget({ apiReplicas: 2, apiConnectionLimit: 10, workerConnections: 5, migrationConnections: 1, reservedConnections: 5, dbMaxConnections: 100 });
  assert.equal(result.ok, true);
  assert.equal(result.used, 31);
  assert.equal(result.headroom, 69);
});

test("budget fails when over the database limit", () => {
  const result = budget({ apiReplicas: 8, apiConnectionLimit: 20, workerConnections: 5, migrationConnections: 1, reservedConnections: 5, dbMaxConnections: 100 });
  assert.equal(result.ok, false);
  assert.ok(result.headroom < 0);
});
