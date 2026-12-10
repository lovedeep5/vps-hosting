"use client";

import { useEffect } from "react";
import { buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { useAccount } from "@/stores";

const item = "caps px-3 py-2.5 text-dim focus:bg-raised-2 focus:text-paper";

export function AccountMenu() {
  const account = useAccount((s) => s.data);
  const load = useAccount((s) => s.load);
  useEffect(() => void load(), [load]);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={cn(buttonVariants({ variant: "ghost" }), "max-[640px]:h-11 max-[640px]:px-3.5")}>Account</DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={8} className="w-60 border border-line p-0 shadow-none ring-0">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="px-3 py-3">
            <span className="block text-[15px] font-semibold text-paper">{account?.name ?? "…"}</span>
            <span className="block text-[13px] font-normal text-dim">{account?.email ?? ""}</span>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator className="m-0 bg-line" />
        <DropdownMenuItem className={item} disabled>Settings</DropdownMenuItem>
        <DropdownMenuItem className={item} disabled>Billing</DropdownMenuItem>
        <DropdownMenuSeparator className="m-0 bg-line" />
        <DropdownMenuItem className={item} disabled>Sign out</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
