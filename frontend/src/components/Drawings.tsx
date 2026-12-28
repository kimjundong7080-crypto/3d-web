import type { Parameters } from "../types";

function svgSize() {
  return { w: 320, h: 220 };
}

export function TopDrawing({ params }: { params: Parameters }) {
  const { w, h } = svgSize();
  const m = 34;
  const aw = w - m * 2;
  const ah = h - m * 2;
  const s = Math.min(aw / params.lengthX, ah / params.depthZ, 3);
  const pw = params.lengthX * s;
  const ph = params.depthZ * s;
  const ox = (w - pw) / 2;
  const oy = 52 + (ah - ph) / 2;

  return (
    <svg viewBox={`0 0 ${w} ${h}`} style={{ width: "100%", height: 220, background: "#fcfdfe", border: "1px solid #d8e0e8", borderRadius: 10 }}>
      <defs>
        <marker id="arrowTop" markerWidth="8" markerHeight="8" refX="4" refY="4" orient="auto">
          <path d="M0,0 L8,4 L0,8 Z" fill="#315873" />
        </marker>
      </defs>
      <rect x={ox} y={oy} width={pw} height={ph} fill="#e8f2f9" stroke="#315873" strokeWidth={1.4} />
      {/* dim X */}
      <line x1={ox} y1={oy + ph + 22} x2={ox + pw} y2={oy + ph + 22} stroke="#315873" strokeWidth={1.2} markerStart="url(#arrowTop)" markerEnd="url(#arrowTop)" />
      <text x={(ox + ox + pw) / 2} y={oy + ph + 14} textAnchor="middle" fill="#1e2935" fontSize={12}>{`X ${params.lengthX} mm`}</text>
      {/* dim Z */}
      <line x1={ox + pw + 22} y1={oy} x2={ox + pw + 22} y2={oy + ph} stroke="#315873" strokeWidth={1.2} markerStart="url(#arrowTop)" markerEnd="url(#arrowTop)" />
      <text x={ox + pw + 14} y={(oy + oy + ph) / 2} textAnchor="end" fill="#1e2935" fontSize={12}>{`Z ${params.depthZ} mm`}</text>
    </svg>
  );
}

export function FrontDrawing({ params }: { params: Parameters }) {
  const { w, h } = svgSize();
  const m = 38;
  const aw = w - m * 2;
  const ah = h - m * 2;
  const s = Math.min(aw / params.lengthX, ah / params.heightY, 3);
  const pw = params.lengthX * s;
  const ph = params.heightY * s;
  const ox = 52 + (aw - pw) / 2;
  const oy = 34 + (ah - ph) / 2;

  return (
    <svg viewBox={`0 0 ${w} ${h}`} style={{ width: "100%", height: 220, background: "#fcfdfe", border: "1px solid #d8e0e8", borderRadius: 10 }}>
      <defs>
        <marker id="arrowFront" markerWidth="8" markerHeight="8" refX="4" refY="4" orient="auto">
          <path d="M0,0 L8,4 L0,8 Z" fill="#315873" />
        </marker>
      </defs>
      <rect x={ox} y={oy} width={pw} height={ph} fill="#e8f2f9" stroke="#315873" strokeWidth={1.4} />
      <line x1={ox} y1={oy + ph + 22} x2={ox + pw} y2={oy + ph + 22} stroke="#315873" strokeWidth={1.2} markerStart="url(#arrowFront)" markerEnd="url(#arrowFront)" />
      <text x={(ox + ox + pw) / 2} y={oy + ph + 14} textAnchor="middle" fill="#1e2935" fontSize={12}>{`X ${params.lengthX} mm`}</text>
      <line x1={ox - 22} y1={oy} x2={ox - 22} y2={oy + ph} stroke="#315873" strokeWidth={1.2} markerStart="url(#arrowFront)" markerEnd="url(#arrowFront)" />
      <text x={ox - 14} y={(oy + oy + ph) / 2} textAnchor="end" fill="#1e2935" fontSize={12}>{`Y ${params.heightY} mm`}</text>
    </svg>
  );
}
