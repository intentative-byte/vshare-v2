// Creates (or corrects) the private bucket for VSHARES Originals, then proves
// that a stranger cannot read from it.
//
//   NEXT_PUBLIC_SUPABASE_URL=... NEXT_PUBLIC_SUPABASE_ANON_KEY=... SUPABASE_SERVICE_ROLE_KEY=... \
//     node scripts/setup-media-bucket.mjs --confirm
//
// It changes a project's storage settings, so it needs the owner's approval
// before it is run against anything hosted.
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
const bucket = process.env.MEDIA_BUCKET || "vshares-originals";

if (!url || !anon || !service || !process.argv.includes("--confirm")) {
  console.error("Set the three Supabase variables and pass --confirm.");
  process.exit(2);
}

const call = (path, key, method = "GET", body) =>
  fetch(`${url}/storage/v1/${path}`, {
    method,
    headers: { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

const settings = {
  public: false,
  file_size_limit: 50 * 1024 * 1024,
  allowed_mime_types: ["video/mp4", "image/png", "image/jpeg", "image/webp", "text/vtt"],
};

const exists = (await call(`bucket/${bucket}`, service)).ok;
const saved = exists
  ? await call(`bucket/${bucket}`, service, "PUT", settings)
  : await call("bucket", service, "POST", { id: bucket, name: bucket, ...settings });
if (!saved.ok) {
  console.error(`Could not save the bucket (${saved.status}).`);
  process.exit(1);
}

const now = await (await call(`bucket/${bucket}`, service)).json();
const listed = await call(`object/list/${bucket}`, anon, "POST", { prefix: "", limit: 1 });
const seen = listed.ok ? await listed.json() : [];
if (now.public !== false || seen.length > 0) {
  console.error("STOP: the bucket can be read by the public.");
  process.exit(1);
}
console.log(`${bucket} is ready: private, 50 MB per file, video, image and caption types only.`);
