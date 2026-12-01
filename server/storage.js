// Where admin-edited data lives.
// Production: DigitalOcean Spaces (S3-compatible) – App Platform's disk is wiped on every deploy.
// Local dev (no SPACES_* env): the .data/ folder, served at /media.
import fs from "node:fs/promises";
import path from "node:path";
import { S3Client, GetObjectCommand, PutObjectCommand, DeleteObjectCommand, ListObjectsV2Command } from "@aws-sdk/client-s3";

const { SPACES_KEY, SPACES_SECRET, SPACES_BUCKET, SPACES_REGION, SPACES_CDN_URL } = process.env;
const PREFIX = (process.env.SPACES_PREFIX || "").replace(/\/?$/, "/").replace(/^\/$/, "");

function spaces() {
  const s3 = new S3Client({
    region: "us-east-1", // required by the SDK, ignored by Spaces
    endpoint: `https://${SPACES_REGION}.digitaloceanspaces.com`,
    credentials: { accessKeyId: SPACES_KEY, secretAccessKey: SPACES_SECRET },
  });
  const publicBase = (SPACES_CDN_URL || `https://${SPACES_BUCKET}.${SPACES_REGION}.digitaloceanspaces.com`).replace(/\/$/, "");
  const k = key => PREFIX + key;
  return {
    kind: "spaces",
    publicBase,
    async readJSON(key) {
      try {
        const r = await s3.send(new GetObjectCommand({ Bucket: SPACES_BUCKET, Key: k(key) }));
        return JSON.parse(await r.Body.transformToString());
      } catch (e) {
        if (e.name === "NoSuchKey" || e.$metadata?.httpStatusCode === 404) return null;
        throw e;
      }
    },
    async writeJSON(key, data, { isPublic = false } = {}) {
      await s3.send(new PutObjectCommand({
        Bucket: SPACES_BUCKET, Key: k(key), Body: JSON.stringify(data, null, 2),
        ContentType: "application/json; charset=utf-8", ACL: isPublic ? "public-read" : "private",
      }));
    },
    async putImage(key, buf) {
      await s3.send(new PutObjectCommand({
        Bucket: SPACES_BUCKET, Key: k(key), Body: buf, ContentType: "image/webp",
        ACL: "public-read", CacheControl: "public, max-age=31536000, immutable",
      }));
      return `${publicBase}/${k(key)}`;
    },
    async remove(key) {
      await s3.send(new DeleteObjectCommand({ Bucket: SPACES_BUCKET, Key: k(key) }));
    },
    // Keys (without PREFIX) under a folder, e.g. list("orders/2026-11/").
    async list(folder) {
      const keys = [];
      let ContinuationToken;
      do {
        const r = await s3.send(new ListObjectsV2Command({ Bucket: SPACES_BUCKET, Prefix: k(folder), ContinuationToken }));
        for (const o of r.Contents || []) keys.push(o.Key.slice(PREFIX.length));
        ContinuationToken = r.IsTruncated ? r.NextContinuationToken : undefined;
      } while (ContinuationToken);
      return keys;
    },
  };
}

function local() {
  const root = path.resolve(".data");
  const file = key => {
    const p = path.resolve(root, key);
    if (!p.startsWith(root + path.sep)) throw new Error("bad key");
    return p;
  };
  return {
    kind: "local",
    root,
    publicBase: "/media",
    async readJSON(key) {
      try { return JSON.parse(await fs.readFile(file(key), "utf8")); }
      catch (e) { if (e.code === "ENOENT") return null; throw e; }
    },
    async writeJSON(key, data) {
      await fs.mkdir(path.dirname(file(key)), { recursive: true });
      await fs.writeFile(file(key), JSON.stringify(data, null, 2));
    },
    async putImage(key, buf) {
      await fs.mkdir(path.dirname(file(key)), { recursive: true });
      await fs.writeFile(file(key), buf);
      return `/media/${key}`;
    },
    async remove(key) { await fs.rm(file(key), { force: true }); },
    async list(folder) {
      try { return (await fs.readdir(file(folder))).map(f => folder + f); }
      catch (e) { if (e.code === "ENOENT") return []; throw e; }
    },
  };
}

const configured = SPACES_KEY && SPACES_SECRET && SPACES_BUCKET && SPACES_REGION;
// In production, local disk is wiped on every deploy – refuse to start rather than lose data silently.
if (!configured && process.env.NODE_ENV === "production") {
  const missing = Object.entries({ SPACES_KEY, SPACES_SECRET, SPACES_BUCKET, SPACES_REGION }).filter(([, v]) => !v).map(([k]) => k);
  console.error(`Refusing to start: Spaces storage not configured (missing ${missing.join(", ")}). Set these env vars in DigitalOcean.`);
  process.exit(1);
}
export const storage = configured ? spaces() : local();

// Key of an image we own (uploaded through admin), or null for repo images like /img/x.webp.
export function ownedKey(url) {
  const base = `${storage.publicBase}/${PREFIX}`;
  return typeof url === "string" && url.startsWith(base) ? url.slice(base.length) : null;
}
