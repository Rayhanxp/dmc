"use client";
// Dev-only previews (sample props, no database). Used for screenshots of the Phase 2 screens.
import { useEffect, useState } from "react";
import { AdminsPanel, type AdminRow } from "@/components/admins/admins-panel";
import { LinkModal } from "@/components/admins/link-modal";
import { SecuritySection } from "@/components/settings/security-section";

const SAMPLE_ADMINS: AdminRow[] = [
  { id: "1", name: "Kamal Hossain", loginId: "A00101", email: "kamal@example.com", status: "active" },
  { id: "2", name: "Nasrin Akter", loginId: "A00102", email: null, status: "pending" },
  { id: "3", name: "Rafiq Ahmed", loginId: "A00103", email: "rafiq@example.com", status: "inactive" },
];

export function AdminsPreview({ showLink }: { showLink: boolean }) {
  // Open after mount: the modal portals into document.body, which the server render does not have.
  const [open, setOpen] = useState(false);
  useEffect(() => { if (showLink) setOpen(true); }, [showLink]);
  return <>
    <AdminsPanel institutionId="00000000-0000-0000-0000-000000000000" institutionName="Dhaka Management College" admins={SAMPLE_ADMINS} emailMode="link" />
    <LinkModal link={open ? "https://dmc-rust.vercel.app/auth/confirm?token_hash=pkce_3f9a1c0e8b7d6a5f4e3d2c1b0a9f8e7d6c5b4a3f2e1d0c9b8a7f6e5d&type=invite" : null}
      name="Nasrin Akter" loginId="A00102" kind="invite" onClose={() => setOpen(false)} />
  </>;
}

export function SecurityPreview() { return <SecuritySection lastChanged="14 Dec 2026" />; }
