import type { PartRequest, PartResponse } from "./types";

const BASE = import.meta.env.VITE_API_BASE ?? "http://127.0.0.1:8000";

export async function regenerate(req: PartRequest): Promise<PartResponse> {
  const res = await fetch(`${BASE}/api/regenerate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(req),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `HTTP ${res.status}`);
  }
  return res.json();
}

export async function exportParams(req: PartRequest): Promise<unknown> {
  const res = await fetch(`${BASE}/api/export`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(req),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function exportDwg(req: PartRequest): Promise<Blob> {
  const res = await fetch(`${BASE}/api/export/dwg`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(req),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.blob();
}

export async function defaultParams(): Promise<PartRequest> {
  const res = await fetch(`${BASE}/api/parameters/default`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
