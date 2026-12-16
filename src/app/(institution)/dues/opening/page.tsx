import { getTranslations } from "next-intl/server";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { OpeningBulk } from "@/components/dues/opening-bulk";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  return { title: `Kosh · ${(await getTranslations("dues.opening"))("title")}` };
}

// Many "Previous balance" entries at once (024). Queries: layout + 2 here (class names, sections in use) = 3. The
// students of a class, the preview and the confirm are server actions (one RPC each), never a list of all students.
export default async function Page() {
  const me = await requireRole("institution_admin");
  const sb = await createClient();
  const [classes, sections] = await Promise.all([
    sb.from("classes").select("id, name, name_bn").is("archived_at", null).order("sort_order").order("name").limit(300),
    sb.rpc("student_sections", { p_inst: me.institutionId }),
  ]);
  if (classes.error) throw new Error(`classes: ${classes.error.message}`);
  if (sections.error) throw new Error(`student_sections: ${sections.error.message}`);
  return <OpeningBulk classes={classes.data ?? []} sections={(sections.data ?? []) as string[]} />;
}
