import { MAX_PHOTO_BYTES, MAX_PHOTO_SIDE } from "./support";

export type Inspected = {
  mime: "image/jpeg" | "image/png" | "image/webp";
  width: number;
  height: number;
  /** The picture without embedded notes such as where it was taken. */
  bytes: Uint8Array;
};

const ascii = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));
const be16 = (b: Uint8Array, at: number) => ((b[at] ?? 0) << 8) | (b[at + 1] ?? 0);
const be32 = (b: Uint8Array, at: number) => (be16(b, at) * 65536 + be16(b, at + 2)) >>> 0;
const join = (parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};

function jpeg(b: Uint8Array): Inspected | null {
  const kept: Uint8Array[] = [b.subarray(0, 2)];
  let at = 2;
  let width = 0;
  let height = 0;
  while (at + 4 <= b.length) {
    if (b[at] !== 0xff) return null;
    const marker = b[at + 1] ?? 0;
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    if (marker === 0xda) {
      if (!width) return null;
      kept.push(b.subarray(at));
      return { mime: "image/jpeg", width, height, bytes: join(kept) };
    }
    const length = be16(b, at + 2);
    if (length < 2 || at + 2 + length > b.length) return null;
    const frame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (frame) {
      height = be16(b, at + 5);
      width = be16(b, at + 7);
    }
    // Camera details, location, captions and comments are left out.
    if (marker !== 0xe1 && marker !== 0xed && marker !== 0xfe) kept.push(b.subarray(at, at + 2 + length));
    at += 2 + length;
  }
  return null;
}

function png(b: Uint8Array): Inspected | null {
  if (b.length < 33 || ascii(b, 12, 4) !== "IHDR") return null;
  const kept: Uint8Array[] = [b.subarray(0, 8)];
  let at = 8;
  while (at + 12 <= b.length) {
    const length = be32(b, at);
    const type = ascii(b, at + 4, 4);
    const end = at + 12 + length;
    if (end > b.length) return null;
    if (!["eXIf", "tEXt", "iTXt", "zTXt", "tIME"].includes(type)) kept.push(b.subarray(at, end));
    at = end;
    if (type === "IEND") {
      return { mime: "image/png", width: be32(b, 16), height: be32(b, 20), bytes: join(kept) };
    }
  }
  return null;
}

function webp(b: Uint8Array): Inspected | null {
  if (b.length < 30) return null;
  const kind = ascii(b, 12, 4);
  const le16 = (at: number) => (b[at] ?? 0) | ((b[at + 1] ?? 0) << 8);
  let width = 0;
  let height = 0;
  if (kind === "VP8 ") {
    if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return null;
    width = le16(26) & 0x3fff;
    height = le16(28) & 0x3fff;
  } else if (kind === "VP8L") {
    if (b[20] !== 0x2f) return null;
    width = 1 + ((((b[22] ?? 0) & 0x3f) << 8) | (b[21] ?? 0));
    height = 1 + ((((b[24] ?? 0) & 0x0f) << 10) | ((b[23] ?? 0) << 2) | (((b[22] ?? 0) & 0xc0) >> 6));
  } else {
    // Extended files can carry camera details and animation; the app never produces them.
    return null;
  }
  return { mime: "image/webp", width, height, bytes: b };
}

/**
 * Decides from the file's own bytes (never its name or declared type) whether it is a JPEG, PNG or
 * WebP picture within the size limits. Null means it is refused.
 */
export function inspectImage(b: Uint8Array): Inspected | null {
  if (b.length < 12 || b.length > MAX_PHOTO_BYTES) return null;
  let found: Inspected | null = null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) found = jpeg(b);
  else if (be32(b, 0) === 0x89504e47 && be32(b, 4) === 0x0d0a1a0a) found = png(b);
  else if (ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP") found = webp(b);
  if (!found || found.width < 1 || found.height < 1) return null;
  if (found.width > MAX_PHOTO_SIDE || found.height > MAX_PHOTO_SIDE) return null;
  return found;
}

/**
 * Browser only: redraws a chosen photo at a sensible size as a JPEG, which also drops the camera's
 * hidden details. Null when this browser cannot open the file (for example some phone formats).
 */
export async function compressImage(file: Blob, maxSide = 1600): Promise<Blob | null> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return null;
  }
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
}
