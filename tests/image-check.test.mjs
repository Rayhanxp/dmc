// Server-side image checks (src/lib/media/image-check.ts): type from magic bytes, size, square dimensions per role.
// Headers are built here byte by byte (no photo is stored in git); real browser output is checked in the storage test.
import { checkImage, dimensions, sniff, MAX_BYTES } from "../src/lib/media/image-check.ts";
import { mediaPaths } from "../src/lib/media/paths.ts";

let pass = 0, fail = 0;
const check = (n, c, x = "") => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + JSON.stringify(x))); };
const pad = (b, n) => { const o = new Uint8Array(Math.max(n, b.length)); o.set(b); return o; };
const str = (s) => [...s].map((c) => c.charCodeAt(0));
const le16 = (v) => [v & 0xff, (v >> 8) & 0xff], le24 = (v) => [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff];

const webpVP8 = (w, h, size = 2000) => pad(new Uint8Array([...str("RIFF"), 0, 0, 0, 0, ...str("WEBP"), ...str("VP8 "), 0, 0, 0, 0,
  0x10, 0x02, 0x00, 0x9d, 0x01, 0x2a, ...le16(w), ...le16(h)]), size);
const webpVP8L = (w, h) => { const bits = (w - 1) | ((h - 1) << 14);
  return pad(new Uint8Array([...str("RIFF"), 0, 0, 0, 0, ...str("WEBP"), ...str("VP8L"), 0, 0, 0, 0, 0x2f,
    bits & 0xff, (bits >>> 8) & 0xff, (bits >>> 16) & 0xff, (bits >>> 24) & 0xff, 0, 0, 0, 0, 0]), 2000); };
const webpVP8X = (w, h) => pad(new Uint8Array([...str("RIFF"), 0, 0, 0, 0, ...str("WEBP"), ...str("VP8X"), 10, 0, 0, 0,
  0x10, 0, 0, 0, ...le24(w - 1), ...le24(h - 1)]), 2000);
const jpeg = (w, h, size = 3000) => pad(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, ...str("JFIF"), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0,
  0xff, 0xdb, 0x00, 0x04, 0, 0, 0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 0xff, w >> 8, w & 0xff, 3]), size);
const png = (w, h) => { const b = pad(new Uint8Array([0x89, ...str("PNG"), 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, ...str("IHDR")]), 800);
  const dv = new DataView(b.buffer); dv.setUint32(16, w); dv.setUint32(20, h); return b; };

check("sniff webp", sniff(webpVP8(512, 512)) === "webp");
check("sniff jpeg", sniff(jpeg(512, 512)) === "jpeg");
check("sniff png", sniff(png(128, 128)) === "png");
check("sniff gif → null", sniff(new Uint8Array([...str("GIF89a"), 0, 0])) === null);
check("sniff text pretending to be an image → null", sniff(new TextEncoder().encode("<svg xmlns=...>")) === null);
check("webp VP8 dimensions", JSON.stringify(dimensions(webpVP8(512, 384), "webp")) === '{"w":512,"h":384}');
check("webp VP8L dimensions", JSON.stringify(dimensions(webpVP8L(96, 96), "webp")) === '{"w":96,"h":96}');
check("webp VP8X dimensions", JSON.stringify(dimensions(webpVP8X(256, 256), "webp")) === '{"w":256,"h":256}');
check("jpeg dimensions (after APP0 and DQT)", JSON.stringify(dimensions(jpeg(400, 300), "jpeg")) === '{"w":400,"h":300}');
check("png dimensions", JSON.stringify(dimensions(png(128, 128), "png")) === '{"w":128,"h":128}');

check("main 512 webp ok", checkImage(webpVP8(512, 512), "main").ok);
check("main 512 jpeg ok (Safari fallback)", checkImage(jpeg(512, 512), "main").ok);
check("main png refused (wrong type)", checkImage(png(512, 512), "main").error === "wrong_type");
check("main not square → bad_size", checkImage(webpVP8(512, 400), "main").error === "bad_size");
check("main 1024 → bad_size", checkImage(webpVP8(1024, 1024), "main").error === "bad_size");
check("main 40 px → bad_size", checkImage(webpVP8(40, 40), "main").error === "bad_size");
check("over 150 KB → too_large", checkImage(webpVP8(512, 512, MAX_BYTES + 1), "main").error === "too_large");
check("exactly 150 KB ok", checkImage(webpVP8(512, 512, MAX_BYTES), "main").ok);
check("empty → empty", checkImage(new Uint8Array(0), "main").error === "empty");
check("thumb 96 ok", checkImage(webpVP8(96, 96), "thumb").ok);
check("thumb 512 → bad_size", checkImage(webpVP8(512, 512), "thumb").error === "bad_size");
check("logo 256 ok, 512 refused", checkImage(webpVP8X(256, 256), "logo").ok && checkImage(webpVP8(512, 512), "logo").error === "bad_size");
check("logo PDF must be PNG", checkImage(png(128, 128), "logoPdf").ok && checkImage(webpVP8(128, 128), "logoPdf").error === "wrong_type");
check("broken webp header → bad_size", checkImage(pad(new Uint8Array([...str("RIFF"), 0, 0, 0, 0, ...str("WEBP"), ...str("XXXX")]), 100), "main").error === "bad_size");
check("jpeg without a frame header → bad_size", checkImage(pad(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2]), 100), "main").error === "bad_size");

const I = "00000000-0000-4000-a000-00000000000a", S = "00000000-0000-4000-a000-00000000000b", F = "00000000-0000-4000-a000-00000000000c";
const st = mediaPaths({ kind: "student", institutionId: I, studentId: S }, "webp", "webp", F);
check("student paths", st.main === `students/${I}/${S}/${F}.webp` && st.second === `students/${I}/${S}/${F}-t.webp`, st);
const lg = mediaPaths({ kind: "logo", institutionId: I }, "jpeg", "png", F);
check("logo paths (jpg + PDF png)", lg.main === `logos/${I}/${F}.jpg` && lg.second === `logos/${I}/${F}-pdf.png`, lg);
const av = mediaPaths({ kind: "avatar", userId: S }, "jpeg", "jpeg", F);
check("avatar paths", av.main === `avatars/${S}/${F}.jpg` && av.second === `avatars/${S}/${F}-t.jpg`, av);
const pl = mediaPaths({ kind: "platform" }, "webp", "webp", F);
check("CMS logo path (033: platform/<id>, one file, matches _media_name_ok)", pl.main === `platform/${F}.webp` && pl.second === null
  && /^platform\/[0-9a-f-]{36}\.(webp|jpg)$/.test(pl.main), pl);
check("a new random name every time", mediaPaths({ kind: "avatar", userId: S }, "webp", "webp").main !== mediaPaths({ kind: "avatar", userId: S }, "webp", "webp").main);

console.log(`\nimage-check: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
