import "server-only";

import { getEnv, requireDatabaseEnv, requireServiceRoleKey } from "@/platform/env";

/**
 * Private object storage.
 *
 * Four operations on a bucket nobody else can read: there is no public
 * address and no signed link, so the only way to a file is through a route
 * that has just checked the viewer. Replacing the storage vendor means
 * rewriting this file (docs/VSHARES_ARCHITECTURE.md section 9).
 */

export type StoredObject = {
  status: 200 | 206 | 416;
  body: ReadableStream<Uint8Array> | null;
  contentLength: string | null;
  contentRange: string | null;
};

function address(path: string): { url: string; headers: Record<string, string> } {
  const key = requireServiceRoleKey();
  return {
    url: `${requireDatabaseEnv().url}/storage/v1/${path}`,
    headers: { apikey: key, authorization: `Bearer ${key}` },
  };
}

const object = (key: string) => `${getEnv().MEDIA_BUCKET}/${key.split("/").map(encodeURIComponent).join("/")}`;

async function failed(what: string, response: Response): Promise<Error> {
  await response.body?.cancel();
  return new Error(`storage ${what} failed with ${response.status}`);
}

export async function putObject(key: string, bytes: Uint8Array<ArrayBuffer>, contentType: string): Promise<void> {
  const { url, headers } = address(`object/${object(key)}`);
  const response = await fetch(url, {
    method: "POST",
    // Keys carry the content's hash, so writing one twice writes the same bytes.
    headers: { ...headers, "content-type": contentType, "x-upsert": "true" },
    body: bytes,
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw await failed("write", response);
  await response.body?.cancel();
}

export async function openObject(key: string, range: string | null, signal?: AbortSignal): Promise<StoredObject> {
  const { url, headers } = address(`object/authenticated/${object(key)}`);
  const response = await fetch(url, {
    headers: range ? { ...headers, range } : headers,
    cache: "no-store",
    signal,
  });
  if (response.status !== 200 && response.status !== 206 && response.status !== 416) throw await failed("read", response);
  return {
    status: response.status,
    body: response.body,
    contentLength: response.headers.get("content-length"),
    contentRange: response.headers.get("content-range"),
  };
}

export async function readObject(key: string): Promise<Uint8Array> {
  const { url, headers } = address(`object/authenticated/${object(key)}`);
  const response = await fetch(url, { headers, cache: "no-store", signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw await failed("read", response);
  return new Uint8Array(await response.arrayBuffer());
}

export async function removeObjects(keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  const { url, headers } = address(`object/${getEnv().MEDIA_BUCKET}`);
  const response = await fetch(url, {
    method: "DELETE",
    headers: { ...headers, "content-type": "application/json" },
    body: JSON.stringify({ prefixes: keys }),
  });
  if (!response.ok) throw await failed("delete", response);
}
