"use client";
import dynamic from "next/dynamic";

/**
 * The photo editor (canvas crop + compression) is loaded only when a picture dialog or the Add-student form shows it,
 * so the student pages do not ship it in their First Load JS (rule 12).
 */
export const PhotoEditor = dynamic(() => import("./photo-editor").then((m) => m.PhotoEditor), {
  ssr: false,
  loading: () => <div className="pe-loading" aria-busy="true" />,
});
