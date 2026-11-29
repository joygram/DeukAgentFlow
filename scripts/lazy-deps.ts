import { createRequire } from "module";

const requireDep = createRequire(import.meta.url);

type YamlModule = typeof import("yaml");
type XstateModule = typeof import("xstate");
type MarkedModule = typeof import("marked");

let _yaml: YamlModule | null = null;
let _xstate: XstateModule | null = null;
let _marked: MarkedModule | null = null;

// 서드파티 모듈은 실제로 쓰는 순간에만 올린다 — 정적 import 는 매 호출 기동 시간에 그대로 얹힌다.
export function loadYaml(): YamlModule {
  return (_yaml ??= requireDep("yaml") as YamlModule);
}

export function loadXstate(): XstateModule {
  return (_xstate ??= requireDep("xstate") as XstateModule);
}

export function loadMarked(): MarkedModule {
  return (_marked ??= requireDep("marked") as MarkedModule);
}
