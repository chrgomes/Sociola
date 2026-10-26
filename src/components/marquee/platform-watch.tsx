import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Card } from "@/components/marquee/ui";
import { DeskFrame, Gate } from "@/components/marquee/platform-desks";
import { watchReport } from "@/lib/marquee/platform-watch";

function money(cents: number) {
  return `$${(cents / 100).toFixed(2)}`;
}

function when(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function Block({ title, empty, children, count }: { title: string; empty: string; count: number; children: ReactNode }) {
  return (
    <section className="grid gap-2">
      <h2 className="font-medium">{title} · {count}</h2>
      {count === 0 ? <p className="text-sm text-muted">{empty}</p> : children}
    </section>
  );
}

export function WatchDesk() {
  const query = useQuery({ queryKey: ["platform-watch"], queryFn: () => watchReport() });
  const data = query.data;
  return (
    <DeskFrame title="Watch" lede="These lists are read from stored records. An empty list means nothing matched. Failed password attempts are not stored. Backup rows are notes a person wrote, not a connected backup service. A deletion request is due 30 days after it was opened. Nothing on this page sends, charges, or deletes.">
      <Gate error={query.error} loading={query.isLoading} />
      {data ? (
        <div className="grid gap-6">
          <Block title="Social integrations that are failing" count={data.integrations.length} empty="No account is disconnected or in another failed state.">
            {data.integrations.map((row) => <Card key={`${row.org}-${row.provider}-${row.handle}`}><p className="text-sm">{row.org} · {row.provider} · {row.handle} · {row.status}</p></Card>)}
          </Block>
          <Block title="Publishing jobs stuck" count={data.stuck.length} empty="No queued, locked, failed, or unconfirmed job is older than 15 minutes.">
            {data.stuck.map((row, index) => <Card key={`${row.org}-${row.provider}-${index}`}><p className="text-sm">{row.org} · {row.provider} · {row.state} · {when(row.updatedAt)}</p><p className="mt-1 text-sm text-muted">{row.detail || "No detail stored."}</p></Card>)}
          </Block>
          <Block title="AI use near a spending limit" count={data.ai.length} empty="No workspace has priced AI use at 80% or more of its budget this month. Unpriced calls are not counted.">
            {data.ai.map((row) => <Card key={row.org}><p className="text-sm">{row.org} · {money(row.spentCents)} of {money(row.budgetCents)}</p></Card>)}
          </Block>
          <Block title="Workspaces with repeated errors" count={data.errors.length} empty="No workspace has 3 or more failed publishing jobs in the last 7 days.">
            {data.errors.map((row) => <Card key={row.org}><p className="text-sm">{row.org} · {row.count} failed jobs</p></Card>)}
          </Block>
          <Block title="Failed subscription payments" count={data.payments.length} empty="No workspace has a past-due, unpaid, incomplete, or suspended subscription status.">
            {data.payments.map((row) => <Card key={row.org}><p className="text-sm">{row.org} · {row.provider} · {row.status}</p></Card>)}
          </Block>
          <Block title="Logins from more than one address" count={data.logins.length} empty="No account opened sessions from two or more addresses in the last 24 hours.">
            {data.logins.map((row) => <Card key={row.email}><p className="text-sm">{row.email} · {row.addresses} addresses</p></Card>)}
          </Block>
          <Block title="Privilege changes" count={data.privileges.length} empty="No workspace role, access change, or platform role change in the last 14 days.">
            {data.privileges.map((row, index) => <Card key={`${row.who}-${index}`}><p className="text-sm">{row.who} · {when(row.at)}</p><p className="mt-1 text-sm text-muted">{row.what}</p></Card>)}
          </Block>
          <Block title="Backups failed or not verified" count={data.backups.length} empty="No backup note is marked failed, and none is still unchecked.">
            {data.backups.map((row, index) => <Card key={`${row.kind}-${index}`}><p className="text-sm">{row.kind} · {row.status} · check {row.integrity} · {when(row.at)}</p><p className="mt-1 text-sm text-muted">{row.note}</p></Card>)}
          </Block>
          <Block title="Deletion requests near their deadline" count={data.deletions.length} empty="No open deletion request is due within 7 days.">
            {data.deletions.map((row) => <Card key={`${row.org}-${row.requester}`}><p className="text-sm">{row.org} · {row.requester} · {row.status} · due {when(row.dueAt)}</p></Card>)}
          </Block>
        </div>
      ) : null}
    </DeskFrame>
  );
}
