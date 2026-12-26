import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/server/auth/session";
import { inventoryProjects } from "@/server/services/inventory";
import { PageHeader, TableShell, Td, Th } from "@/components/admin/page";
import { EmptyState } from "@/components/ui/status";

export const metadata: Metadata = { title: "Inventory" };

export default async function InventoryIndex() {
  const actor = await requirePermission("inventory:read", "/admin/inventory");
  const projects = await inventoryProjects(actor);
  return (
    <>
      <PageHeader crumbs={[{ label: "Admin", href: "/admin" }, { label: "Inventory" }]} title="Inventory" description="Towers, floors and units per project." />
      {projects.length === 0 ? (
        <EmptyState title="No projects yet" body="Create a project first, then manage its units here." />
      ) : (
        <TableShell caption="Projects with inventory">
          <thead>
            <tr><Th>Project</Th><Th>Builder</Th><Th>Units</Th><Th>Available</Th><Th>Hold</Th><Th>Booked</Th><Th>Unavailable</Th></tr>
          </thead>
          <tbody>
            {projects.map((p) => (
              <tr key={p.id} className="hover:bg-surface-2/60">
                <Td><Link href={`/admin/inventory/${p.id}`} className="font-medium underline-offset-2 hover:underline">{p.name}</Link></Td>
                <Td>{p.builder}</Td>
                <Td className="tabular-nums">{p.units}</Td>
                <Td className="tabular-nums">{p.counts.AVAILABLE}</Td>
                <Td className="tabular-nums">{p.counts.HOLD}</Td>
                <Td className="tabular-nums">{p.counts.BOOKED}</Td>
                <Td className="tabular-nums">{p.counts.UNAVAILABLE}</Td>
              </tr>
            ))}
          </tbody>
        </TableShell>
      )}
    </>
  );
}
