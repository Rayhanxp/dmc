import { getTranslations } from "next-intl/server";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { OpeningBulk } from "@/components/dues/opening-bulk";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  return { title: `CMS · ${(await getTranslations("dues.opening"))("title")}` };
}

// Many "Previous balance" entries at once (024). Queries: layout + 1 here (class names) = 2. The
// students of a class, the preview and the confirm are server actions (one RPC each), never a list of all students.
export default async function Page() {
  await requireRole("institution_admin");
  const sb = await createClient();
  const classes = await sb.from("classes").select("id, name, name_bn").is("archived_at", null).order("sort_order").order("name").limit(300);
  if (classes.error) throw new Error(`classes: ${classes.error.message}`);
  return <OpeningBulk classes={classes.data ?? []} />;
}
