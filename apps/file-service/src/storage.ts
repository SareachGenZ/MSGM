import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { z } from "zod";
import type { FileObject } from "../generated/prisma/index.js";
import type { ServiceEnv } from "./config/env.js";

export const digest = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
export class FileError extends Error {
  constructor(readonly status: number) {
    super("File operation failed");
  }
}

export function matchesType(bytes: Buffer, mime: string) {
  const starts = (hex: string) => bytes.subarray(0, hex.length / 2).equals(Buffer.from(hex, "hex"));
  switch (mime) {
    case "image/jpeg":
      return starts("ffd8ff") && bytes.subarray(-2).toString("hex") === "ffd9";
    case "image/png":
      return (
        starts("89504e470d0a1a0a0000000d49484452") &&
        bytes.subarray(-12).toString("hex") === "0000000049454e44ae426082"
      );
    case "image/webp":
      return (
        bytes.length >= 20 &&
        starts("52494646") &&
        bytes.readUInt32LE(4) === bytes.length - 8 &&
        /^WEBPVP8[ LX]$/.test(bytes.toString("latin1", 8, 16))
      );
    case "application/pdf":
      return (
        /^%PDF-[12]\.\d/.test(bytes.toString("latin1", 0, 8)) &&
        bytes.subarray(-32).toString("latin1").trimEnd().endsWith("%%EOF")
      );
    default:
      return false;
  }
}

async function bounded(res: Response, max: number) {
  const reader = res.body?.getReader();
  if (!reader) throw new FileError(503);
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > max) {
      await reader.cancel();
      throw new FileError(422);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

export type Inspection = { state: "UPLOADED" | "QUARANTINED" | "READY"; generation: string };
export class PrivateStorage {
  constructor(
    private readonly env: ServiceEnv,
    private readonly transport: typeof fetch = fetch,
  ) {}
  private async request(url: string, payload?: string, method = payload ? "POST" : "GET") {
    const { GCS_TOKEN_FILE: path } = this.env;
    if (!path) throw new FileError(503);
    const token = (await readFile(path, "utf8")).trim();
    if (!token || /\s/.test(token)) throw new FileError(503);
    return this.transport(url, {
      method,
      headers: {
        authorization: "Bearer " + token,
        ...(payload ? { "content-type": "application/json" } : {}),
      },
      body: payload,
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(4500),
    });
  }
  private async bucket() {
    const { GCS_BUCKET: bucket, GCS_SIGNER_EMAIL: signer } = this.env;
    if (!bucket || !signer) throw new FileError(503);
    const base = "https://storage.googleapis.com/storage/v1/b/" + bucket;
    const res = await this.request(base + "?fields=iamConfiguration");
    if (!res.ok) throw new FileError(503);
    const iam = (await res.json()).iamConfiguration;
    if (
      iam?.publicAccessPrevention !== "enforced" ||
      iam.uniformBucketLevelAccess?.enabled !== true
    )
      throw new FileError(503);
    return { base, bucket, signer };
  }
  async sign(file: FileObject, deadline: Date) {
    const { bucket, signer } = await this.bucket();
    const now = Date.now();
    const seconds = Math.min(300, Math.floor((deadline.getTime() - now) / 1000));
    if (seconds < 1) throw new FileError(410);
    const stamp = new Date(now).toISOString().replace(/[:-]|\.\d{3}/g, "");
    const scope = stamp.slice(0, 8) + "/auto/storage/goog4_request";
    const host = "storage.googleapis.com",
      path = "/" + bucket + "/" + file.objectKey;
    const headers = {
      "content-length": String(file.sizeBytes),
      "content-type": file.mimeType,
      host,
      "x-goog-if-generation-match": "0",
    };
    const signed = Object.keys(headers).join(";");
    const canonical = Object.entries(headers)
      .map(([k, v]) => k + ":" + v + "\n")
      .join("");
    const algorithm = "GOOG4-RSA-SHA256";
    const query = Object.entries({
      "X-Goog-Algorithm": algorithm,
      "X-Goog-Credential": signer + "/" + scope,
      "X-Goog-Date": stamp,
      "X-Goog-Expires": seconds,
      "X-Goog-SignedHeaders": signed,
    })
      .map(([k, v]) => k + "=" + encodeURIComponent(v))
      .join("&");
    const hash = digest(["PUT", path, query, canonical, signed, "UNSIGNED-PAYLOAD"].join("\n"));
    const payload = Buffer.from([algorithm, stamp, scope, hash].join("\n")).toString("base64");
    const res = await this.request(
      "https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/" +
        encodeURIComponent(signer) +
        ":signBlob",
      JSON.stringify({ payload }),
    );
    if (!res.ok) throw new FileError(503);
    const signature = z
      .base64()
      .min(128)
      .parse((await res.json()).signedBlob);
    return {
      uploadUrl:
        "https://" +
        host +
        path +
        "?" +
        query +
        "&X-Goog-Signature=" +
        Buffer.from(signature, "base64").toString("hex"),
      uploadExpiresAt: new Date(Math.floor(now / 1000) * 1000 + seconds * 1000).toISOString(),
      headers: { "Content-Type": file.mimeType, "x-goog-if-generation-match": "0" },
    };
  }
  async download(file: FileObject) {
    const { base } = await this.bucket();
    if (!file.generation) throw new FileError(409);
    const media = await this.request(
      base +
        "/o/" +
        encodeURIComponent(file.objectKey) +
        "?alt=media&generation=" +
        encodeURIComponent(file.generation),
    );
    if (media.status === 404) throw new FileError(410);
    if (media.status !== 200) throw new FileError(503);
    const bytes = await bounded(media, file.sizeBytes);
    if (
      bytes.length !== file.sizeBytes ||
      digest(bytes) !== file.checksum ||
      !matchesType(bytes, file.mimeType)
    )
      throw new FileError(422);
    return bytes;
  }

  async remove(file: FileObject) {
    const { base, bucket } = await this.bucket();
    if (
      file.evidenceHold ||
      !["DELETED", "EXPIRED"].includes(file.status) ||
      file.objectKey !== "uploads/" + file.id
    )
      throw new FileError(409);
    const object = base + "/o/" + encodeURIComponent(file.objectKey);
    let generation = file.generation;
    if (!generation) {
      const metadata = await this.request(object);
      if (metadata.status === 404) return;
      if (!metadata.ok) throw new FileError(503);
      const meta = await metadata.json();
      if (meta.name !== file.objectKey || meta.bucket !== bucket) throw new FileError(409);
      generation = z
        .string()
        .regex(/^[1-9]\d{0,24}$/)
        .parse(meta.generation);
    }
    const version = encodeURIComponent(generation);
    const res = await this.request(
      object + "?generation=" + version + "&ifGenerationMatch=" + version,
      undefined,
      "DELETE",
    );
    if (res.status !== 204 && res.status !== 404) throw new FileError(503);
  }
  async inspect(file: FileObject): Promise<Inspection> {
    const { base, bucket } = await this.bucket();
    const object = base + "/o/" + encodeURIComponent(file.objectKey);
    const metadata = await this.request(object);
    if (metadata.status === 404) throw new FileError(409);
    if (!metadata.ok) throw new FileError(503);
    const meta = await metadata.json();
    const generation = z
      .string()
      .regex(/^[1-9]\d{0,24}$/)
      .parse(meta.generation);
    const reject = { state: "QUARANTINED", generation } as const;
    if (
      meta.name !== file.objectKey ||
      meta.bucket !== bucket ||
      meta.size !== String(file.sizeBytes) ||
      meta.contentType !== file.mimeType ||
      meta.contentEncoding ||
      (file.generation && file.generation !== generation)
    )
      return reject;
    const media = await this.request(object + "?alt=media&generation=" + generation);
    if (media.status !== 200) throw new FileError(503);
    const bytes = await bounded(media, file.sizeBytes);
    if (
      bytes.length !== file.sizeBytes ||
      digest(bytes) !== file.checksum ||
      !matchesType(bytes, file.mimeType)
    )
      return reject;
    // Only the independent scanner may write this prefix. Never trust uploader-controlled metadata.
    const verdict = await this.request(
      base +
        "/o/" +
        encodeURIComponent("verdicts/" + file.id + "/" + generation + ".json") +
        "?alt=media",
    );
    if (verdict.status === 404) return { state: "UPLOADED", generation };
    if (verdict.status !== 200) throw new FileError(503);
    const result = JSON.parse((await bounded(verdict, 4096)).toString("utf8"));
    if (
      result.generation !== generation ||
      result.sha256 !== file.checksum ||
      result.mimeType !== file.mimeType ||
      result.clean !== true
    )
      return reject;
    return { state: "READY", generation };
  }
}
