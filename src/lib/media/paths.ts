// Where each file goes in the private `media` bucket (migration 030 checks the same shapes). A new upload always gets a
// new random name, so a file is never overwritten and an old signed URL can never show a newer picture.
import type { ImageKind } from "./image-check";

const EXT: Record<ImageKind, string> = { webp: "webp", jpeg: "jpg", png: "png" };

export const BUCKET = "media";
/** Signed URLs live 15 minutes: long enough for a page that stays open, short enough that a copied link soon dies. */
export const SIGN_SECONDS = 15 * 60;

export type MediaTarget =
  | { kind: "student"; institutionId: string; studentId: string }
  | { kind: "logo"; institutionId: string }
  | { kind: "avatar"; userId: string };

/** The two files of one upload: the main image and its companion (list thumbnail, or the logo's PNG for receipts). */
export function mediaPaths(t: MediaTarget, main: ImageKind, second: ImageKind, id: string = crypto.randomUUID()) {
  const dir = t.kind === "student" ? `students/${t.institutionId}/${t.studentId}` : t.kind === "logo" ? `logos/${t.institutionId}` : `avatars/${t.userId}`;
  return {
    main: `${dir}/${id}.${EXT[main]}`,
    second: t.kind === "logo" ? `${dir}/${id}-pdf.png` : `${dir}/${id}-t.${EXT[second]}`,
  };
}
