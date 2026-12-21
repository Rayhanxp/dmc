"use client";
import { useTranslations } from "next-intl";
import { removeInstitutionLogo, removeMyAvatar, removePlatformLogo, uploadInstitutionLogo, uploadMyAvatar, uploadPlatformLogo } from "@/actions/media";
import { PhotoDialog } from "./photo-dialog";

/**
 * Settings card for a logo, the own profile picture or (033) the CMS logo: what it is for, the current picture (or "No
 * picture yet") and one button that opens the picker. `id` is the institution (logo; the Institution Admin's own one is
 * fixed on the server whatever is sent).
 */
export function MediaCard({ kind, name, src, id }: { kind: "logo" | "avatar" | "platform"; name: string; src: string | null; id?: string }) {
  const t = useTranslations("media");
  const sec = kind === "logo" ? "logoSection" : kind === "platform" ? "platformSection" : "avatarSection";
  const logo = kind !== "avatar";
  const platform = kind === "platform";
  const id_ = platform ? "platform-logo" : kind;   // "#platform" is the platform defaults section on SA Settings
  return (
    <section className="cd sec" id={id_} aria-labelledby={`set-${id_}`}>
      <div className="sh1" id={`set-${id_}`}>{t(`${sec}.title`)}</div>
      <div className="mc">
        <div className={`mc-pic ${logo ? "logo chk" : ""}`}>
          {src ? <img src={src} alt={t(`alt.${kind}`, { name })} width={72} height={72} decoding="async" />
            : <span className="hint">{t("none")}</span>}
        </div>
        <div className="mc-t">
          <p className="hint">{t(`${sec}.body`)}</p>
          <PhotoDialog kind={logo ? "logo" : "avatar"} name={name} src={src} id={id} look="button" platform={platform}
            upload={platform ? uploadPlatformLogo : logo ? uploadInstitutionLogo : uploadMyAvatar}
            remove={platform ? removePlatformLogo : logo ? () => removeInstitutionLogo(id ?? null) : removeMyAvatar} />
        </div>
      </div>
    </section>
  );
}
