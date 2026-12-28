"""Parametric box backend (M2).

FastAPI service that owns the parameter schema and simulates part regeneration.
Precision solid (STEP/GLB) generation is deferred to M3.
"""
from __future__ import annotations

import io
import os
import tempfile
from typing import Literal

import ezdwg
from fastapi import FastAPI, HTTPException, Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

app = FastAPI(title="Parametric Box API", version="0.2.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class Parameters(BaseModel):
    lengthX: float = Field(default=80, ge=10, le=400)
    depthZ: float = Field(default=45, ge=10, le=400)
    heightY: float = Field(default=30, ge=5, le=300)


class PartRequest(BaseModel):
    partType: Literal["box"] = "box"
    units: Literal["mm"] = "mm"
    sourceMode: Literal["builtin-box", "imported"] = "builtin-box"
    parameters: Parameters = Parameters()


class PartResponse(BaseModel):
    partType: str
    units: str
    sourceMode: str
    parameters: Parameters
    volume: float
    sizeText: str
    stage: str
    message: str
    precisionSolid: bool = False


DEFAULTS = PartRequest()


@app.get("/api/health")
def health() -> dict:
    return {"status": "ok", "stage": "M2", "precisionSolid": False}


@app.get("/api/parameters/default")
def default_parameters() -> PartRequest:
    return DEFAULTS


@app.post("/api/regenerate", response_model=PartResponse)
def regenerate(req: PartRequest) -> PartResponse:
    if req.partType != "box":
        raise HTTPException(status_code=400, detail="Only 'box' is supported in M1/M2")
    p = req.parameters
    volume = p.lengthX * p.depthZ * p.heightY
    size_text = f"{p.lengthX:.1f} x {p.depthZ:.1f} x {p.heightY:.1f} mm"
    return PartResponse(
        partType=req.partType,
        units=req.units,
        sourceMode=req.sourceMode,
        parameters=p,
        volume=round(volume, 3),
        sizeText=size_text,
        stage="M2",
        message="파라미터 재생성 완료 (표시용 근사 모델, 정밀 SOLID 아님)",
        precisionSolid=False,
    )


@app.post("/api/export")
def export_params(req: PartRequest) -> dict:
    return {
        "project": "parametric-box-m2",
        "units": req.units,
        "sourceMode": req.sourceMode,
        "parameters": req.parameters.model_dump(),
        "plannedOutputs": {"precisionSolid": "STEP", "webView": "GLB/glTF", "draft": "DXF/PDF"},
    }


def _add_rect(msp, x0, y0, w, h):
    pts = [(x0, y0), (x0 + w, y0), (x0 + w, y0 + h), (x0, y0 + h), (x0, y0)]
    for i in range(4):
        msp.add_line(pts[i], pts[i + 1])


def _add_dim_h(msp, x0, y0, w, label, offset=12):
    y = y0 - offset
    msp.add_line((x0, y0), (x0, y))
    msp.add_line((x0 + w, y0), (x0 + w, y))
    msp.add_line((x0, y), (x0 + w, y))
    msp.add_text(label, insert=(x0 + w / 2 - len(label) * 1.5, y - 6), height=4)


def _add_dim_v(msp, x0, y0, h, label, offset=12):
    x = x0 + offset
    msp.add_line((x0, y0), (x, y0))
    msp.add_line((x0, y0 + h), (x, y0 + h))
    msp.add_line((x, y0), (x, y0 + h))
    msp.add_text(label, insert=(x + 2, y0 + h / 2), height=4)


def build_dwg(req: PartRequest) -> bytes:
    p = req.parameters
    d = ezdwg.new()
    msp = d.modelspace()
    # Top view: X x Z
    _add_rect(msp, 0, 0, p.lengthX, p.depthZ)
    _add_dim_h(msp, 0, 0, p.lengthX, f"X {p.lengthX:.1f} mm")
    _add_dim_v(msp, p.lengthX, 0, p.depthZ, f"Z {p.depthZ:.1f} mm")
    msp.add_text("Top view", insert=(0, p.depthZ + 20), height=5)
    # Front view offset
    off = p.lengthX + 40
    _add_rect(msp, off, 0, p.lengthX, p.heightY)
    _add_dim_h(msp, off, 0, p.lengthX, f"X {p.lengthX:.1f} mm")
    _add_dim_v(msp, off + p.lengthX, 0, p.heightY, f"Y {p.heightY:.1f} mm")
    msp.add_text("Front view", insert=(off, p.heightY + 20), height=5)
    msp.add_text("Parametric box M2 - mockup, not precision solid", insert=(0, -20), height=4)
    fd, path = tempfile.mkstemp(suffix=".dwg")
    os.close(fd)
    d.save(path)
    with open(path, "rb") as f:
        data = f.read()
    os.remove(path)
    return data


@app.post("/api/export/dwg")
def export_dwg(req: PartRequest) -> Response:
    data = build_dwg(req)
    return Response(
        content=data,
        media_type="application/acad",
        headers={"Content-Disposition": 'attachment; filename="box-drawing.dwg"'},
    )
