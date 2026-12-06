"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Header } from "@fragments-sdk/ui";

const NAV = [
  { href: "/", label: "Today" },
  { href: "/coach", label: "Coach" },
];

export function AppHeader() {
  const pathname = usePathname();
  return (
    <Header position="sticky">
      <Header.Brand href="/">Recovery Coach</Header.Brand>
      <Header.Nav>
        {NAV.map((item) => (
          <Header.NavItem key={item.href} active={pathname === item.href} asChild>
            <Link href={item.href}>{item.label}</Link>
          </Header.NavItem>
        ))}
      </Header.Nav>
    </Header>
  );
}
