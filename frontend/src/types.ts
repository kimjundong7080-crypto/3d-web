export type Parameters = {
  lengthX: number;
  depthZ: number;
  heightY: number;
};

export type SourceMode = "builtin-box" | "imported";

export type PartRequest = {
  partType: "box";
  units: "mm";
  sourceMode: SourceMode;
  parameters: Parameters;
};

export type PartResponse = {
  partType: string;
  units: string;
  sourceMode: string;
  parameters: Parameters;
  volume: number;
  sizeText: string;
  stage: string;
  message: string;
  precisionSolid: boolean;
};

export const DEFAULT_PARAMS: Parameters = { lengthX: 80, depthZ: 45, heightY: 30 };

export const clampParams = (p: Parameters): Parameters => ({
  lengthX: Math.min(400, Math.max(10, p.lengthX)),
  depthZ: Math.min(400, Math.max(10, p.depthZ)),
  heightY: Math.min(300, Math.max(5, p.heightY)),
});
