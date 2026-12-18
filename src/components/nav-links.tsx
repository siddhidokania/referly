"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cx } from "./ui";

const links = [
  { href: "/dashboard", label: "Jobs" },
  { href: "/applications", label: "Applications" },
  { href: "/settings", label: "Settings" },
];

export function NavLinks() {
  const path = usePathname();
  return (
    <nav className="flex items-center gap-1">
      {links.map((l) => (
        <Link
          key={l.href}
          href={l.href}
          className={cx(
            "rounded-md px-3 py-1.5 text-sm transition-colors",
            path.startsWith(l.href) ? "bg-zinc-100 font-medium text-zinc-900" : "text-zinc-500 hover:text-zinc-900",
          )}
        >
          {l.label}
        </Link>
      ))}
    </nav>
  );
}
