import { createRequire } from "module";
const requireDep = createRequire(import.meta.url);
let _yaml = null;
let _xstate = null;
let _marked = null;
// 서드파티 모듈은 실제로 쓰는 순간에만 올린다 — 정적 import 는 매 호출 기동 시간에 그대로 얹힌다.
export function loadYaml() {
    return (_yaml ??= requireDep("yaml"));
}
export function loadXstate() {
    return (_xstate ??= requireDep("xstate"));
}
export function loadMarked() {
    return (_marked ??= requireDep("marked"));
}
//# sourceMappingURL=lazy-deps.js.map