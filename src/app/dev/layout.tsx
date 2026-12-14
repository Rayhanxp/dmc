import { notFound } from "next/navigation";

// Dev-only tools. In a production build every /dev page is a 404 and no sample data ships to users.
export default function DevLayout({ children }: { children: React.ReactNode }) {
  if (process.env.NODE_ENV === "production") notFound();
  return children;
}
