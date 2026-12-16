import { getTranslations } from "next-intl/server";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { StudentImport } from "@/components/students/student-import";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  return { title: `Kosh · ${(await getTranslations("students.import"))("title")}` };
}

// Existing-students import (028). Queries: layout + 1 here (class names, for the help text) = 2. The preview and the
// confirm are server actions (one RPC each); the CSV is read in the browser and never stored.
export default async function Page() {
  await requireRole("institution_admin");
  const sb = await createClient();
  const classes = await sb.from("classes").select("id, name, name_bn").is("archived_at", null).order("sort_order").order("name").limit(300);
  if (classes.error) throw new Error(`classes: ${classes.error.message}`);
  return <StudentImport classes={classes.data ?? []} />;
}
