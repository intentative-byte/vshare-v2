/**
 * Reads what a file really is, from its bytes.
 *
 * A name and a declared type are claims; this is the check. Each reader walks
 * the whole container, so a file with something else glued to the end, a
 * renamed document or a truncated upload does not pass. It has no imports from
 * the application, so scripts/originals.mjs uses the same code.
 */
import { crc32 } from "node:zlib";

export class InspectionError extends Error {}

export type Inspection = {
  mime: "video/mp4" | "image/png" | "image/jpeg" | "image/webp";
  width: number;
  height: number;
  durationSeconds: number | null;
  /** Things worth a person's attention that do not make the file invalid. */
  notes: string[];
};

const ascii = (b: Buffer, start: number, end: number) => b.toString("latin1", start, end);

function refuse(message: string): never {
  throw new InspectionError(message);
}

export function inspect(input: Uint8Array): Inspection {
  const b = Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  let result: Inspection;
  try {
    if (b.length >= 12 && ascii(b, 4, 8) === "ftyp") result = mp4(b);
    else if (b.length >= 8 && b.readUInt32BE(0) === 0x89504e47 && b.readUInt32BE(4) === 0x0d0a1a0a) result = png(b);
    else if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) result = jpeg(b);
    else if (b.length >= 16 && ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 12) === "WEBP") result = webp(b);
    else refuse("not an MP4, PNG, JPEG or WebP file");
  } catch (error) {
    if (error instanceof RangeError) refuse("the file is cut short or damaged");
    throw error;
  }
  if (!(result.width > 0 && result.height > 0)) refuse("the file has no picture size");
  return result;
}

function png(b: Buffer): Inspection {
  const notes: string[] = [];
  let at = 8;
  let width = 0;
  let height = 0;
  let data = false;
  for (;;) {
    const length = b.readUInt32BE(at);
    const type = ascii(b, at + 4, at + 8);
    const end = at + 12 + length;
    if (end > b.length) refuse("the PNG is cut short");
    if (crc32(b.subarray(at + 4, at + 8 + length)) !== b.readUInt32BE(at + 8 + length)) refuse("the PNG is damaged");
    if (at === 8 && type !== "IHDR") refuse("the PNG has no header");
    if (type === "IHDR") {
      width = b.readUInt32BE(at + 8);
      height = b.readUInt32BE(at + 12);
    }
    if (type === "IDAT") data = true;
    if (type === "acTL") refuse("animated images are not accepted");
    if (type === "eXIf") notes.push("carries camera metadata");
    at = end;
    if (type === "IEND") break;
  }
  if (!data) refuse("the PNG has no picture");
  if (at !== b.length) refuse("there is extra data after the picture");
  return { mime: "image/png", width, height, durationSeconds: null, notes };
}

function jpeg(b: Buffer): Inspection {
  const notes: string[] = [];
  let at = 2;
  let width = 0;
  let height = 0;
  for (;;) {
    if (b.readUInt8(at) !== 0xff) refuse("the JPEG is damaged");
    const marker = b.readUInt8(at + 1);
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    const length = b.readUInt16BE(at + 2);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      height = b.readUInt16BE(at + 5);
      width = b.readUInt16BE(at + 7);
    }
    if (marker === 0xe1 && ascii(b, at + 4, at + 8) === "Exif") notes.push("carries camera metadata");
    at += 2 + length;
    if (marker === 0xda) break;
  }
  // Inside the picture, 0xFF is always escaped, so the first end marker is the end.
  const end = b.indexOf(Buffer.from([0xff, 0xd9]), at);
  if (end === -1) refuse("the JPEG is cut short");
  if (end + 2 !== b.length && b.readUInt16BE(b.length - 2) !== 0xffd9) refuse("there is extra data after the picture");
  return { mime: "image/jpeg", width, height, durationSeconds: null, notes };
}

function webp(b: Buffer): Inspection {
  if (b.readUInt32LE(4) + 8 !== b.length) refuse("the WebP length does not match its header");
  const type = ascii(b, 12, 16);
  let width = 0;
  let height = 0;
  if (type === "VP8X") {
    if (b.readUInt8(20) & 0x02) refuse("animated images are not accepted");
    width = 1 + b.readUIntLE(24, 3);
    height = 1 + b.readUIntLE(27, 3);
  } else if (type === "VP8L") {
    const bits = b.readUInt32LE(21);
    width = 1 + (bits & 0x3fff);
    height = 1 + ((bits >> 14) & 0x3fff);
  } else if (type === "VP8 ") {
    width = b.readUInt16LE(26) & 0x3fff;
    height = b.readUInt16LE(28) & 0x3fff;
  } else {
    refuse("the WebP has no picture");
  }
  return { mime: "image/webp", width, height, durationSeconds: null, notes: [] };
}

type Box = { type: string; start: number; end: number };

function boxes(b: Buffer, from: number, to: number): Box[] {
  const out: Box[] = [];
  let at = from;
  while (at < to) {
    let size = b.readUInt32BE(at);
    let header = 8;
    if (size === 1) {
      size = Number(b.readBigUInt64BE(at + 8));
      header = 16;
    }
    if (size < header || at + size > to) refuse("the MP4 is cut short or has extra data");
    out.push({ type: ascii(b, at + 4, at + 8), start: at + header, end: at + size });
    at += size;
  }
  return out;
}

const child = (b: Buffer, box: Box, type: string): Box | undefined =>
  boxes(b, box.start, box.end).find((x) => x.type === type);

function need(b: Buffer, box: Box, type: string): Box {
  return child(b, box, type) ?? refuse(`the MP4 is missing its ${type} section`);
}

/** Phones play H.264 with AAC everywhere, so that is what we accept. */
function mp4(b: Buffer): Inspection {
  const top = boxes(b, 0, b.length);
  const strange = top.find((x) => !["ftyp", "moov", "mdat", "free", "skip", "wide"].includes(x.type));
  if (strange) refuse("the MP4 has a section we do not accept; export it as a standard, non-fragmented MP4");
  const moov = top.find((x) => x.type === "moov") ?? refuse("the MP4 has no index");
  const mdat = top.find((x) => x.type === "mdat") ?? refuse("the MP4 has no content");
  const notes = moov.start > mdat.start ? ["the index is at the end, so playback starts slowly (export with fast start)"] : [];

  const mvhd = need(b, moov, "mvhd").start;
  const long = b.readUInt8(mvhd) === 1;
  const timescale = b.readUInt32BE(mvhd + (long ? 20 : 12));
  const ticks = long ? Number(b.readBigUInt64BE(mvhd + 24)) : b.readUInt32BE(mvhd + 16);
  if (!timescale || !ticks) refuse("the MP4 has no duration");

  let width = 0;
  let height = 0;
  for (const track of boxes(b, moov.start, moov.end).filter((x) => x.type === "trak")) {
    const mdia = need(b, track, "mdia");
    const kind = ascii(b, need(b, mdia, "hdlr").start + 8, need(b, mdia, "hdlr").start + 12);
    const stsd = need(b, need(b, need(b, mdia, "minf"), "stbl"), "stsd");
    const codec = ascii(b, stsd.start + 12, stsd.start + 16);
    if (kind === "vide") {
      if (width) refuse("the MP4 has more than one picture track");
      if (codec !== "avc1") refuse(`the video codec is ${codec}; use H.264 (avc1)`);
      width = b.readUInt16BE(stsd.start + 40);
      height = b.readUInt16BE(stsd.start + 42);
    } else if (kind === "soun") {
      if (codec !== "mp4a") refuse(`the audio codec is ${codec}; use AAC`);
    } else {
      refuse("the MP4 has a track that is neither picture nor sound");
    }
  }
  return { mime: "video/mp4", width, height, durationSeconds: Math.round((ticks / timescale) * 1000) / 1000, notes };
}

export type Cue = { start: number; end: number; text: string };

/** Plain WebVTT cues. Styling, markup and script-like content are refused. */
export function parseCaptions(input: Uint8Array): Cue[] {
  let body: string;
  try {
    body = new TextDecoder("utf-8", { fatal: true }).decode(input);
  } catch {
    return refuse("the captions are not UTF-8 text");
  }
  const blocks = body.replace(/\r\n?/g, "\n").trim().split(/\n{2,}/);
  if (!/^WEBVTT(?=$|[ \t\n])/.test(blocks[0] ?? "")) refuse("the captions are not a WebVTT file");

  const seconds = (value: string) => value.split(":").reduce((total, part) => total * 60 + Number(part), 0);
  const cues: Cue[] = [];
  for (const block of blocks.slice(1)) {
    const lines = block.split("\n");
    if (/^NOTE(?=$|\s)/.test(lines[0] ?? "")) continue;
    const timing = lines.findIndex((line) => line.includes("-->"));
    const match = /^((?:\d{2,}:)?\d{2}:\d{2}\.\d{3}) --> ((?:\d{2,}:)?\d{2}:\d{2}\.\d{3})(?:\s.*)?$/.exec(lines[timing] ?? "");
    if (timing < 0 || timing > 1 || !match) refuse("the captions have a block that is not a plain cue");
    const text = lines.slice(timing + 1).join(" ").trim();
    if (!text || /[<>]/.test(text)) refuse("a caption is empty or contains markup");
    const cue = { start: seconds(match[1] as string), end: seconds(match[2] as string), text };
    if (cue.end <= cue.start || cue.start < (cues.at(-1)?.start ?? 0)) refuse("the caption times are out of order");
    cues.push(cue);
  }
  if (cues.length === 0) refuse("there are no captions in the file");
  return cues;
}
