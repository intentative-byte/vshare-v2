import { crc32 } from "node:zlib";
import example from "../../../docs/intake/from-the-tiniest-sprout.json";
import type { Manifest } from "@/modules/originals/manifest";

/** Files built in memory, so no media is stored in the repository. */

const be32 = (n: number) => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
};

export function png(width = 1080, height = 1350, extra: Array<[string, Buffer]> = []): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    return Buffer.concat([be32(data.length), body, be32(crc32(body))]);
  };
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk("IHDR", Buffer.concat([be32(width), be32(height), Buffer.from([8, 2, 0, 0, 0])])),
    ...extra.map(([type, data]) => chunk(type, data)),
    chunk("IDAT", Buffer.from("not a real picture")),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const box = (type: string, ...parts: Buffer[]) => {
  const body = Buffer.concat(parts);
  return Buffer.concat([be32(body.length + 8), Buffer.from(type, "latin1"), body]);
};

function track(kind: "vide" | "soun" | "tmcd", codec: string, width = 0, height = 0): Buffer {
  const entry = Buffer.alloc(78);
  entry.writeUInt16BE(width, 24);
  entry.writeUInt16BE(height, 26);
  return box(
    "trak",
    box(
      "mdia",
      box("hdlr", Buffer.alloc(8), Buffer.from(kind, "latin1"), Buffer.alloc(13)),
      box("minf", box("stbl", box("stsd", be32(0), be32(1), box(codec, entry)))),
    ),
  );
}

export function mp4(options: { seconds?: number; codec?: string; audio?: string; extraTrack?: boolean; indexLast?: boolean } = {}): Buffer {
  const { seconds = 30, codec = "avc1", audio = "mp4a", extraTrack = false, indexLast = false } = options;
  const moov = box(
    "moov",
    box("mvhd", be32(0), be32(0), be32(0), be32(1000), be32(seconds * 1000), Buffer.alloc(80)),
    track("vide", codec, 720, 1280),
    track("soun", audio),
    ...(extraTrack ? [track("tmcd", "tmcd")] : []),
  );
  const mdat = box("mdat", Buffer.from("frames"));
  return Buffer.concat([box("ftyp", Buffer.from("isom\0\0\0\0isom", "latin1")), ...(indexLast ? [mdat, moov] : [moov, mdat])]);
}

export const vtt = (text: string, end = "00:29.000") => Buffer.from(`WEBVTT\n\n1\n00:00.000 --> ${end}\n${text}\n`);

/** The published example, which must itself always be valid. */
export const manifest = (change: (draft: Manifest) => void = () => {}): Manifest => {
  const draft = structuredClone(example) as unknown as Manifest;
  change(draft);
  return draft;
};
