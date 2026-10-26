import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button, Card, Field, controlClass } from "@/components/marquee/ui";
import { setPlatformFlag } from "@/lib/marquee/api";
import { DeskFrame, Gate } from "@/components/marquee/platform-desks";
import { aiReport, healthReport, saveAiAlert, saveAiRate, subscriptionReport } from "@/lib/marquee/platform-control";

function money(cents: number) {
  return `$${(cents / 100).toFixed(2)}`;
}

export function RevenueDesk() {
  const query = useQuery({ queryKey: ["platform-revenue"], queryFn: () => subscriptionReport() });
  const data = query.data;
  return (
    <DeskFrame title="Revenue" lede="Collected amounts come from Stripe charges and PayPal transactions for this month, in US dollars. Other currencies are not converted. Credits typed on the billing desk are not collected cash.">
      <Gate error={query.error} loading={query.isLoading} />
      {data ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <Card>
              <p className="text-xs text-muted">Stripe this month</p>
              <p className="mt-1 font-display text-3xl">{data.stripe.ok ? money(data.stripe.cents) : "Unavailable"}</p>
              <p className="text-xs text-muted">{data.stripe.ok ? `${data.stripe.count} succeeded charges${data.stripe.other.length ? `. Not converted: ${data.stripe.other.join(", ")}` : ""}` : data.stripe.error}</p>
            </Card>
            <Card>
              <p className="text-xs text-muted">PayPal this month</p>
              <p className="mt-1 font-display text-3xl">{data.paypal.ok ? money(data.paypal.cents) : "Unavailable"}</p>
              <p className="text-xs text-muted">{data.paypal.ok ? `${data.paypal.count} transactions${data.paypal.other.length ? `. Not converted: ${data.paypal.other.join(", ")}` : ""}` : data.paypal.error}</p>
            </Card>
          </div>
          <Card>
            <h2 className="font-medium">Webhook ledger</h2>
            <p className="mt-1 text-sm text-muted">These are payment events saved when a webhook arrived. They are not added on top of the live totals above.</p>
            {data.stored.length === 0 ? <p className="mt-2 text-sm text-muted">No payment events saved this month.</p> : null}
            {data.stored.map((row) => <p key={`${row.provider}-${row.currency}`} className="mt-2 text-sm">{row.provider} · {row.currency} · {money(row.cents)} · {row.count}</p>)}
          </Card>
          <Card>
            <p className="text-xs text-muted">Recorded credits</p>
            <p className="mt-1 font-display text-3xl">{money(data.recordedCreditCents)}</p>
            <p className="text-xs text-muted">Typed by an operator. Not collected.</p>
          </Card>
          {data.rows.map((row) => (
            <Card key={`${row.plan}-${row.provider}-${row.status}`}>
              <p className="font-medium">{row.plan} · {row.count} workspaces</p>
              <p className="mt-1 text-sm text-muted">{row.provider} · {row.status}</p>
            </Card>
          ))}
        </>
      ) : null}
    </DeskFrame>
  );
}

export function AiDesk() {
  const client = useQueryClient();
  const query = useQuery({ queryKey: ["platform-ai"], queryFn: () => aiReport() });
  const [orgId, setOrgId] = useState("");
  const [limit, setLimit] = useState("100");
  const [costLimit, setCostLimit] = useState("0");
  const [note, setNote] = useState("");
  const [provider, setProvider] = useState("gemini");
  const [model, setModel] = useState("gemini-3.8-flash");
  const [inputRate, setInputRate] = useState("");
  const [outputRate, setOutputRate] = useState("");
  return (
    <DeskFrame title="AI use" lede="Token counts are what the provider returned. Dollars are those tokens times the rate card you save here. A call with no rate, or no token count, stays unpriced. An alert does not stop a run. The workspace budget does, once a rate exists.">
      <Gate error={query.error} loading={query.isLoading} />
      {query.data ? (
        <>
          <Card className="grid gap-3">
            <h2 className="font-medium">Rate card</h2>
            <p className="text-sm text-muted">Dollars per 1 million tokens. This is the price you pay that provider. It is not read from their invoice.</p>
            <Field label="Provider">
              <select className={controlClass} value={provider} onChange={(event) => setProvider(event.target.value)}>
                <option value="gemini">Gemini</option>
                <option value="xai">xAI</option>
              </select>
            </Field>
            <Field label="Model"><input className={controlClass} value={model} onChange={(event) => setModel(event.target.value)} /></Field>
            <Field label="Input $ / 1M"><input className={controlClass} value={inputRate} onChange={(event) => setInputRate(event.target.value)} /></Field>
            <Field label="Output $ / 1M"><input className={controlClass} value={outputRate} onChange={(event) => setOutputRate(event.target.value)} /></Field>
            <Button onClick={() => void saveAiRate({ data: { provider, model, input: inputRate, output: outputRate } }).then(async (result) => {
              if (!result.ok) return toast.error(result.error);
              await client.invalidateQueries({ queryKey: ["platform-ai"] });
            })}>Save rate</Button>
            {query.data.rates.map((rate) => <p key={`${rate.provider}-${rate.model}`} className="text-sm text-muted">{rate.provider} · {rate.model} · in {rate.input} · out {rate.output}</p>)}
          </Card>
          <Card className="grid gap-3">
            <h2 className="font-medium">Spending alert</h2>
            <Field label="Workspace">
              <select className={controlClass} value={orgId} onChange={(event) => setOrgId(event.target.value)}>
                <option value="">All workspaces</option>
                {query.data.usage.map((row) => <option key={row.orgId} value={row.orgId}>{row.name}</option>)}
              </select>
            </Field>
            <Field label="Run limit"><input className={controlClass} value={limit} onChange={(event) => setLimit(event.target.value)} /></Field>
            <Field label="Cost limit cents"><input className={controlClass} value={costLimit} onChange={(event) => setCostLimit(event.target.value)} /></Field>
            <Field label="Note"><input className={controlClass} value={note} onChange={(event) => setNote(event.target.value)} /></Field>
            <Button onClick={() => void saveAiAlert({ data: { orgId, runLimit: Number(limit), costLimitCents: Number(costLimit), note } }).then(async (result) => {
              if (!result.ok) return toast.error(result.error);
              setNote("");
              await client.invalidateQueries({ queryKey: ["platform-ai"] });
            })}>Save alert</Button>
          </Card>
          {query.data.alerts.map((alert) => (
            <Card key={alert.id}>
              <p className="font-medium">{alert.orgName} · {alert.runs} / {alert.runLimit} runs · {money(alert.cents)}{alert.costLimitCents ? ` / ${money(alert.costLimitCents)}` : ""}{alert.over ? " · Over the limit" : ""}</p>
              <p className="mt-1 text-sm text-muted">{alert.note}</p>
            </Card>
          ))}
          {query.data.usage.map((row) => (
            <Card key={row.orgId}>
              <p className="text-sm">{row.name} · {row.runs} calls · {row.inputTokens} in · {row.outputTokens} out · {money(row.costCents)}{row.unpriced ? ` · ${row.unpriced} unpriced` : ""}</p>
            </Card>
          ))}
        </>
      ) : null}
    </DeskFrame>
  );
}

export function HealthDesk() {
  const client = useQueryClient();
  const query = useQuery({ queryKey: ["platform-health"], queryFn: () => healthReport() });
  const [pause, setPause] = useState("");
  async function reload() {
    await client.invalidateQueries({ queryKey: ["platform-health"] });
  }
  return (
    <DeskFrame title="Flags and health" lede="A switch stops new work of that kind. Network rows are stored account statuses, not a live call to each provider. Failed jobs were not confirmed as sent.">
      <Gate error={query.error} loading={query.isLoading} />
      {query.data ? (
        <>
          <Card>
            <p className="text-sm">Failed or dead publishing jobs: {query.data.failedJobs}</p>
          </Card>
          <Card className="grid gap-3">
            <h2 className="font-medium">Switches</h2>
            <Field label="Type PAUSE to turn a switch off"><input className={controlClass} value={pause} onChange={(event) => setPause(event.target.value)} /></Field>
            {query.data.flags.map((item) => (
              <div key={item.key} className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2 text-sm">
                <span>{item.key} · {item.enabled ? "On" : "Off"}</span>
                {item.enabled ? (
                  <Button variant="danger" onClick={() => void setPlatformFlag({ data: { key: item.key, enabled: false, confirm: pause } }).then(async (result) => {
                    if (!result.ok) return toast.error(result.error);
                    setPause("");
                    await reload();
                  })}>Turn off</Button>
                ) : (
                  <Button variant="quiet" onClick={() => void setPlatformFlag({ data: { key: item.key, enabled: true, confirm: "" } }).then(async (result) => {
                    if (!result.ok) return toast.error(result.error);
                    await reload();
                  })}>Turn on</Button>
                )}
              </div>
            ))}
          </Card>
          {query.data.accounts.map((row) => (
            <Card key={`${row.provider}-${row.status}`}><p className="text-sm">{row.provider} · {row.status} · {row.count}</p></Card>
          ))}
          {query.data.accounts.length === 0 ? <p className="text-sm text-muted">No social accounts are stored.</p> : null}
        </>
      ) : null}
    </DeskFrame>
  );
}
