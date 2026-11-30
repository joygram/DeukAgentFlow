QA 단계다. 승인된 Verify 명령을 CLI 가 실행하게 하고, 그 결과표를 그대로 보고한다.

- 검증 실행 = `agent-flow ticket verify --id <id>`. 결과를 손으로 적지 않는다.
- 실패 = phase2 로 돌아가 고친다 (`ticket move --phase 2`). 돌아가는 데 사유 글이 필요 없다.
- 검증하지 않았다 = `--unverified "<사유>"` 로 닫는다. 미검증과 사유가 그대로 보고된다.
- 명령으로 못 재는 항목 = 사용자 확인 항목. 사용자가 확인한 뒤 `--approval approved`.
