// A disposable LOCAL copy of the services VSHARES runs on: PostgreSQL, auth,
// the REST API and private object storage, from the vendor's own images.
//
// It exists so the authenticated and media tests exercise the real services
// instead of stand-ins. It never contacts a hosted project: every address is
// 127.0.0.1, and every key is generated here, for this run only.
//
// Usage:
//   node scripts/local-stack.mjs up [--upgrade-from=<n>]   start, migrate, seed the taxonomy (0: an empty project)
//   node scripts/local-stack.mjs env                       print the variables to export
//   node scripts/local-stack.mjs gateway                   (internal) the single-origin proxy
//   node scripts/local-stack.mjs down                      stop and delete everything
//
// Requires Docker and psql.
import { execFileSync, spawn } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { join } from "node:path";

const dir = ".local-stack";
const stateFile = join(dir, "state.json");
const ports = { db: 55432, auth: 55499, rest: 55430, storage: 55500, storageAdmin: 55501, gateway: 54321 };
const images = {
  db: "supabase/postgres:17.12.0.013",
  auth: "supabase/gotrue:v2.200.0",
  rest: "postgrest/postgrest:v12.2.3",
  storage: "supabase/storage-api:v1.112.46",
};
const containers = Object.keys(images).map((name) => `vshares-local-${name}`);
const origin = `http://127.0.0.1:${ports.gateway}`;

const run = (command, args, options = {}) =>
  execFileSync(command, args, { encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], ...options });

function mint(role, secret) {
  const part = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const body = `${part({ alg: "HS256", typ: "JWT" })}.${part({ iss: "supabase", role, iat: now, exp: now + 86400 * 7 })}`;
  return `${body}.${createHmac("sha256", secret).update(body).digest("base64url")}`;
}

function databaseUrl(state, user = "postgres") {
  return `postgresql://${user}:${state.password}@127.0.0.1:${ports.db}/postgres`;
}

function psql(state, args, user) {
  return run("psql", ["-X", "-q", "-tA", "-v", "ON_ERROR_STOP=1", databaseUrl(state, user), ...args]);
}

async function until(what, check, seconds = 40) {
  for (let i = 0; i < seconds * 2; i += 1) {
    try {
      if (await check()) return;
    } catch {
      // Not ready yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`${what} did not become ready`);
}

const answers = (url) => async () => (await fetch(url)).status < 500;

function start(name, env, extra = [], command = []) {
  const flags = Object.entries(env).flatMap(([key, value]) => ["-e", `${key}=${value}`]);
  run("docker", ["run", "-d", "--name", `vshares-local-${name}`, "--network", "host", ...flags, ...extra, images[name], ...command]);
}

function down() {
  if (existsSync(stateFile)) {
    const { gatewayPid } = JSON.parse(readFileSync(stateFile, "utf8"));
    try {
      if (gatewayPid) process.kill(gatewayPid);
    } catch {
      // Already gone.
    }
  }
  for (const container of containers) {
    try {
      run("docker", ["rm", "-f", "-v", container]);
    } catch {
      // Was not running.
    }
  }
  rmSync(dir, { recursive: true, force: true });
}

export function migrationFiles() {
  return readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort();
}

async function up() {
  down();
  mkdirSync(dir, { recursive: true });
  const secret = randomBytes(32).toString("hex");
  const state = {
    password: randomBytes(16).toString("hex"),
    secret,
    anonKey: mint("anon", secret),
    serviceKey: mint("service_role", secret),
  };

  start("db", { POSTGRES_PASSWORD: state.password, PGPORT: ports.db, POSTGRES_PORT: ports.db }, [], [
    "postgres", "-c", "config_file=/etc/postgresql/postgresql.conf", "-c", `port=${ports.db}`,
    "-c", "listen_addresses=127.0.0.1",
  ]);
  await until("database", () => psql(state, ["-c", "select 1"]).trim() === "1");
  await new Promise((resolve) => setTimeout(resolve, 2000));
  for (const role of ["authenticator", "supabase_auth_admin", "supabase_storage_admin"]) {
    psql(state, ["-c", `alter user ${role} with password '${state.password}'`], "supabase_admin");
  }

  start("auth", {
    GOTRUE_API_HOST: "127.0.0.1", GOTRUE_API_PORT: ports.auth, API_EXTERNAL_URL: `${origin}/auth/v1`,
    GOTRUE_DB_DRIVER: "postgres", GOTRUE_DB_DATABASE_URL: databaseUrl(state, "supabase_auth_admin"),
    GOTRUE_SITE_URL: "http://127.0.0.1:3100", GOTRUE_URI_ALLOW_LIST: "http://127.0.0.1:3100/**",
    GOTRUE_JWT_SECRET: secret, GOTRUE_JWT_AUD: "authenticated", GOTRUE_JWT_EXP: 3600,
    GOTRUE_JWT_ADMIN_ROLES: "service_role", GOTRUE_JWT_DEFAULT_GROUP_NAME: "authenticated",
    GOTRUE_EXTERNAL_EMAIL_ENABLED: true, GOTRUE_MAILER_AUTOCONFIRM: true,
    GOTRUE_EXTERNAL_ANONYMOUS_USERS_ENABLED: true, GOTRUE_RATE_LIMIT_ANONYMOUS_USERS: 10000, GOTRUE_RATE_LIMIT_EMAIL_SENT: 10000,
  });
  start("rest", {
    PGRST_DB_URI: databaseUrl(state, "authenticator"), PGRST_DB_SCHEMAS: "public",
    PGRST_DB_ANON_ROLE: "anon", PGRST_JWT_SECRET: secret, PGRST_SERVER_PORT: ports.rest,
    PGRST_SERVER_HOST: "127.0.0.1",
  });
  start("storage", {
    SERVER_HOST: "127.0.0.1", SERVER_PORT: ports.storage, SERVER_ADMIN_PORT: ports.storageAdmin,
    ANON_KEY: state.anonKey, SERVICE_KEY: state.serviceKey, AUTH_JWT_SECRET: secret, PGRST_JWT_SECRET: secret,
    DATABASE_URL: databaseUrl(state, "supabase_storage_admin"), POSTGREST_URL: `http://127.0.0.1:${ports.rest}`,
    STORAGE_BACKEND: "file", FILE_STORAGE_BACKEND_PATH: "/var/lib/storage", FILE_SIZE_LIMIT: 52428800,
    TENANT_ID: "local", REGION: "local", GLOBAL_S3_BUCKET: "local", ENABLE_IMAGE_TRANSFORMATION: false,
  }, ["--tmpfs", "/var/lib/storage"]);

  const log = openSync(join(dir, "gateway.log"), "a");
  const gateway = spawn(process.execPath, ["scripts/local-stack.mjs", "gateway"], {
    detached: true, stdio: ["ignore", log, log],
  });
  gateway.unref();
  writeFileSync(stateFile, JSON.stringify({ ...state, gatewayPid: gateway.pid }), { mode: 0o600 });

  await Promise.all([
    until("auth", answers(`http://127.0.0.1:${ports.auth}/health`)),
    until("rest", answers(`http://127.0.0.1:${ports.rest}/`)),
    until("storage", answers(`http://127.0.0.1:${ports.storage}/status`)),
    until("gateway", answers(`${origin}/auth/v1/health`)),
  ]);

  const stopAfter = Number(process.argv.find((a) => a.startsWith("--upgrade-from="))?.split("=")[1] ?? Infinity);
  for (const file of migrationFiles().slice(0, stopAfter)) {
    psql(state, ["-1", "-f", join("supabase/migrations", file)]);
    console.log(`  applied ${file}`);
  }
  if (stopAfter > 0) psql(state, ["-f", "supabase/seed/010_taxonomy.sql"]);
  psql(state, ["-c", "notify pgrst, 'reload schema'"]);
  console.log(`Local stack ready at ${origin}`);
}

function gateway() {
  const routes = { "/auth/v1": ports.auth, "/rest/v1": ports.rest, "/storage/v1": ports.storage };
  http
    .createServer((request, response) => {
      const prefix = Object.keys(routes).find((p) => request.url.startsWith(p));
      if (!prefix) {
        response.writeHead(404).end();
        return;
      }
      const headers = { ...request.headers };
      // The hosted gateway falls back to the project key when no session is sent.
      headers.authorization ??= headers.apikey ? `Bearer ${headers.apikey}` : undefined;
      if (!headers.authorization) delete headers.authorization;
      const upstream = http.request(
        { host: "127.0.0.1", port: routes[prefix], method: request.method, path: request.url.slice(prefix.length) || "/", headers },
        (reply) => {
          response.writeHead(reply.statusCode, reply.headers);
          reply.pipe(response);
        },
      );
      upstream.on("error", () => (response.headersSent ? response.destroy() : response.writeHead(502).end()));
      response.on("close", () => upstream.destroy());
      request.pipe(upstream);
    })
    .listen(ports.gateway, "127.0.0.1");
}

function printEnv() {
  const state = JSON.parse(readFileSync(stateFile, "utf8"));
  const values = {
    NEXT_PUBLIC_SUPABASE_URL: origin,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: state.anonKey,
    SUPABASE_SERVICE_ROLE_KEY: state.serviceKey,
    E2E_LOCAL_SUPABASE: "1",
    E2E_SUPABASE_URL: origin,
    E2E_SUPABASE_SERVICE_KEY: state.serviceKey,
    LOCAL_DATABASE_URL: databaseUrl(state),
  };
  for (const [key, value] of Object.entries(values)) console.log(`export ${key}='${value}'`);
}

const command = process.argv[2];
if (command === "up") await up();
else if (command === "down") down();
else if (command === "env") printEnv();
else if (command === "gateway") gateway();
else {
  console.error("Usage: node scripts/local-stack.mjs up|env|down");
  process.exit(2);
}
