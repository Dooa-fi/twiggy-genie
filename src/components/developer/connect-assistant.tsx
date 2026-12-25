"use client";

import { useState } from "react";
import { api, errorText } from "@/lib/client";

/** Makes a bearer token and the settings to paste into Claude, Cursor or another assistant. */
export function ConnectAssistant({ endpoint }: { endpoint: string }) {
  const [token, setToken] = useState("");
  const [error, setError] = useState("");

  async function create() {
    try {
      setToken((await api<{ token: string }>("/api/mcp-token", "POST")).token);
      setError("");
    } catch (e) {
      setError(errorText(e));
    }
  }

  const config = JSON.stringify({ mcpServers: { twiggy: { url: endpoint, headers: { Authorization: `Bearer ${token}` } } } }, null, 2);
  return (
    <div className="mt-4 space-y-3">
      <button onClick={create} className={token ? "btn-quiet" : "btn-primary"}>{token ? "Replace token" : "Create access token"}</button>
      <p role="alert" className="font-semibold text-tomato empty:hidden">{error}</p>
      {token && (
        <>
          <p>Copy this into your assistant&apos;s MCP settings now. The token is shown once and works for 30 days.</p>
          <pre className="overflow-x-auto rounded-xl bg-code p-4 font-mono text-[12.5px] text-[#eef4ea]">{config}</pre>
          <button onClick={() => navigator.clipboard.writeText(config)} className="btn-quiet">Copy settings</button>
        </>
      )}
    </div>
  );
}
