#!/usr/bin/env bash
# 하루코스 서비스 시작·중지·재시작·점검 스크립트
#
#   ./check_project.sh start     백엔드(9533)와 프런트엔드(9513)를 빌드하고 시작
#   ./check_project.sh stop      두 서비스를 중지
#   ./check_project.sh restart   중지 후 다시 시작
#   ./check_project.sh status    실행 상태와 포트, 상태 점검(health), 도메인 점검
#   ./check_project.sh check     status와 같음 (종료 코드로 정상 여부 반환)
#   ./check_project.sh logs      최근 로그 보기 (backend | frontend, 기본 둘 다)
#   ./check_project.sh seed      시드 데이터 적재 (팀 DB, 승인된 작업만)
#
# 옵션: --no-build 빌드 건너뜀, --no-migrate 마이그레이션 건너뜀
#
# 구성: 브라우저는 프런트엔드 9513 한 곳만 본다. 프런트엔드 서버가 /api를 백엔드 9533으로 프록시한다.
#       도메인 p13.sumzip.com:9513 -> (공유기 포트포워딩) -> 이 PC 9513.
# 비밀번호와 API 키는 backend/.env 에서만 읽는다. 이 스크립트는 값을 출력하지 않는다.

set -u

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$ROOT/backend"
FRONTEND_DIR="$ROOT/frontend"
RUN_DIR="$ROOT/.run"
LOG_DIR="$ROOT/.run/logs"
DOMAIN="${SERVICE_DOMAIN:-p13.sumzip.com}"
FRONTEND_PORT="${FRONTEND_PORT:-9513}"
BACKEND_PORT="${BACKEND_PORT:-9533}"
BIND_HOST="${BIND_HOST:-0.0.0.0}"

NO_BUILD=0
NO_MIGRATE=0
CMD="${1:-}"
shift || true
EXTRA=""
for a in "$@"; do
  case "$a" in
    --no-build) NO_BUILD=1 ;;
    --no-migrate) NO_MIGRATE=1 ;;
    *) EXTRA="$a" ;;
  esac
done

mkdir -p "$RUN_DIR" "$LOG_DIR"

c_ok()   { printf '\033[32m✓\033[0m %s\n' "$*"; }
c_fail() { printf '\033[31m✗\033[0m %s\n' "$*"; }
c_warn() { printf '\033[33m!\033[0m %s\n' "$*"; }
info()   { printf '  %s\n' "$*"; }

# 포트는 .env의 PORT를 따른다 (값만 읽고 다른 항목은 읽지 않는다)
if [ -f "$BACKEND_DIR/.env" ]; then
  P="$(grep -E '^PORT=' "$BACKEND_DIR/.env" | head -1 | cut -d= -f2- | tr -d '[:space:]')"
  [ -n "$P" ] && BACKEND_PORT="$P"
fi

need() { command -v "$1" >/dev/null 2>&1 || { c_fail "$1 명령이 필요합니다"; exit 1; }; }

pid_file() { echo "$RUN_DIR/$1.pid"; }
is_running() {
  local f; f="$(pid_file "$1")"
  [ -f "$f" ] && kill -0 "$(cat "$f")" 2>/dev/null
}
port_pids() { lsof -tiTCP:"$1" -sTCP:LISTEN 2>/dev/null; }

# 이 프로젝트의 프로세스만 종료한다 (다른 프로그램이 같은 포트를 쓰면 건드리지 않는다)
belongs_to_project() {
  local pid="$1" cwd
  cwd="$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' | head -1)"
  case "$cwd" in "$ROOT"*) return 0 ;; esac
  ps -o command= -p "$pid" 2>/dev/null | grep -qE "$ROOT|dist/src/server\.js|vite(\.js)? preview|vite preview" && return 0
  return 1
}

stop_one() {
  local name="$1" port="$2" f pid
  f="$(pid_file "$name")"
  if is_running "$name"; then
    pid="$(cat "$f")"
    # 프로세스 그룹 전체에 종료 신호
    kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null
    for _ in 1 2 3 4 5 6 7 8 9 10; do kill -0 "$pid" 2>/dev/null || break; sleep 1; done
    kill -0 "$pid" 2>/dev/null && { kill -KILL -- "-$pid" 2>/dev/null || kill -KILL "$pid" 2>/dev/null; }
  fi
  rm -f "$f"
  # pid 파일 없이 남은 프로젝트 소유 프로세스 정리
  for pid in $(port_pids "$port"); do
    if belongs_to_project "$pid"; then
      kill -TERM "$pid" 2>/dev/null; sleep 1; kill -KILL "$pid" 2>/dev/null
    else
      c_warn "포트 $port 를 쓰는 다른 프로그램(pid $pid)은 건드리지 않았습니다"
    fi
  done
  if [ -z "$(port_pids "$port")" ]; then c_ok "$name 중지됨 (포트 $port 비어 있음)"; else c_fail "$name 포트 $port 가 아직 사용 중입니다"; return 1; fi
}

wait_http() { # url seconds
  local url="$1" n="${2:-30}" i=0
  while [ "$i" -lt "$n" ]; do
    curl -fsS -m 3 -o /dev/null "$url" 2>/dev/null && return 0
    sleep 1; i=$((i + 1))
  done
  return 1
}

ensure_deps() {
  local d="$1"
  if [ ! -d "$d/node_modules" ]; then
    info "$(basename "$d") 의존성 설치 중..."
    (cd "$d" && { [ -f package-lock.json ] && npm ci --no-audit --no-fund || npm install --no-audit --no-fund; }) >>"$LOG_DIR/install.log" 2>&1 \
      || { c_fail "$(basename "$d") 의존성 설치 실패 (로그: $LOG_DIR/install.log)"; exit 1; }
  fi
}

start_backend() {
  [ -f "$BACKEND_DIR/.env" ] || { c_fail "backend/.env 가 없습니다 (backend/.env.example 참고)"; exit 1; }
  if is_running backend || [ -n "$(port_pids "$BACKEND_PORT")" ]; then c_warn "백엔드가 이미 실행 중입니다 (포트 $BACKEND_PORT). restart를 사용하세요"; return 0; fi
  ensure_deps "$BACKEND_DIR"
  if [ "$NO_MIGRATE" -eq 0 ]; then
    (cd "$BACKEND_DIR" && npx tsx src/db/migrate.ts) >"$LOG_DIR/migrate.log" 2>&1 \
      && c_ok "마이그레이션 확인 ($(tail -1 "$LOG_DIR/migrate.log"))" \
      || { c_fail "마이그레이션 실패 (로그: $LOG_DIR/migrate.log)"; exit 1; }
  fi
  if [ "$NO_BUILD" -eq 0 ] || [ ! -f "$BACKEND_DIR/dist/src/server.js" ]; then
    (cd "$BACKEND_DIR" && npm run build) >"$LOG_DIR/backend-build.log" 2>&1 \
      && c_ok "백엔드 빌드" || { c_fail "백엔드 빌드 실패 (로그: $LOG_DIR/backend-build.log)"; exit 1; }
  fi
  # 서브셸 전체의 출력을 로그로 돌리고 exec 로 node 자체가 pid 가 되게 한다 (파이프를 붙잡지 않도록)
  ( cd "$BACKEND_DIR" && exec env NODE_ENV=production PORT="$BACKEND_PORT" HOST="$BIND_HOST" node dist/src/server.js ) >>"$LOG_DIR/backend.log" 2>&1 </dev/null &
  echo $! >"$(pid_file backend)"
  if wait_http "http://127.0.0.1:$BACKEND_PORT/health" 40; then port_pids "$BACKEND_PORT" | head -1 >"$(pid_file backend)"; c_ok "백엔드 시작: http://$BIND_HOST:$BACKEND_PORT"; else c_fail "백엔드가 응답하지 않습니다 (로그: $LOG_DIR/backend.log)"; tail -15 "$LOG_DIR/backend.log"; exit 1; fi
}

start_frontend() {
  [ -d "$FRONTEND_DIR" ] || { c_fail "frontend 디렉터리가 없습니다"; exit 1; }
  if is_running frontend || [ -n "$(port_pids "$FRONTEND_PORT")" ]; then c_warn "프런트엔드가 이미 실행 중입니다 (포트 $FRONTEND_PORT). restart를 사용하세요"; return 0; fi
  ensure_deps "$FRONTEND_DIR"
  if [ "$NO_BUILD" -eq 0 ] || [ ! -d "$FRONTEND_DIR/dist" ]; then
    (cd "$FRONTEND_DIR" && npm run build) >"$LOG_DIR/frontend-build.log" 2>&1 \
      && c_ok "프런트엔드 빌드" || { c_fail "프런트엔드 빌드 실패 (로그: $LOG_DIR/frontend-build.log)"; tail -20 "$LOG_DIR/frontend-build.log"; exit 1; }
  fi
  ( cd "$FRONTEND_DIR" && exec env BACKEND_PORT="$BACKEND_PORT" FRONTEND_PORT="$FRONTEND_PORT" ./node_modules/.bin/vite preview --host "$BIND_HOST" --port "$FRONTEND_PORT" --strictPort ) >>"$LOG_DIR/frontend.log" 2>&1 </dev/null &
  echo $! >"$(pid_file frontend)"
  if wait_http "http://127.0.0.1:$FRONTEND_PORT/" 40; then port_pids "$FRONTEND_PORT" | head -1 >"$(pid_file frontend)"; c_ok "프런트엔드 시작: http://$BIND_HOST:$FRONTEND_PORT"; else c_fail "프런트엔드가 응답하지 않습니다 (로그: $LOG_DIR/frontend.log)"; tail -15 "$LOG_DIR/frontend.log"; exit 1; fi
}

do_start()   { need node; need npm; need curl; need lsof; start_backend; start_frontend; echo; do_status; }
do_stop()    { stop_one frontend "$FRONTEND_PORT"; stop_one backend "$BACKEND_PORT"; }
do_restart() { do_stop; do_start; }

# 상태 점검. 하나라도 실패하면 종료 코드 1
do_status() {
  local bad=0 ip
  echo "== 하루코스 서비스 상태 ($DOMAIN) =="
  for pair in "backend:$BACKEND_PORT" "frontend:$FRONTEND_PORT"; do
    local n="${pair%%:*}" p="${pair##*:}"
    if [ -n "$(port_pids "$p")" ]; then c_ok "$n 포트 $p 수신 중 (pid $(port_pids "$p" | tr '\n' ' '))"; else c_fail "$n 포트 $p 수신 안 함"; bad=1; fi
  done
  if curl -fsS -m 5 "http://127.0.0.1:$BACKEND_PORT/health" 2>/dev/null | grep -q '"ok":true'; then c_ok "백엔드 health"; else c_fail "백엔드 health 실패"; bad=1; fi
  if curl -fsS -m 5 -o /dev/null "http://127.0.0.1:$FRONTEND_PORT/" 2>/dev/null; then c_ok "프런트엔드 페이지 응답"; else c_fail "프런트엔드 페이지 응답 실패"; bad=1; fi
  local body
  body="$(curl -fsS -m 8 "http://127.0.0.1:$FRONTEND_PORT/api/v1/dashboard/overview" 2>/dev/null)"
  if echo "$body" | grep -q '"stats"'; then
    c_ok "프런트엔드→백엔드 프록시(/api) 및 DB 조회 정상: $(echo "$body" | grep -o '"stats":{[^}]*}')"
  else c_fail "/api 프록시 또는 DB 조회 실패"; bad=1; fi
  # 도메인 점검: DNS와 외부 접속. 같은 공유기 안에서는 외부 주소 접속이 막힐 수 있어 경고로만 처리한다
  ip="$(dig +short "$DOMAIN" 2>/dev/null | tail -1)"
  [ -z "$ip" ] && ip="$(host "$DOMAIN" 2>/dev/null | awk '/has address/{print $4; exit}')"
  if [ -n "$ip" ]; then c_ok "DNS $DOMAIN -> $ip"; else c_fail "DNS 조회 실패: $DOMAIN"; bad=1; fi
  local pub; pub="$(curl -fsS -m 5 https://api.ipify.org 2>/dev/null)"
  [ -n "$pub" ] && [ -n "$ip" ] && { [ "$pub" = "$ip" ] && c_ok "도메인 IP가 이 PC의 공인 IP와 일치 ($pub)" || c_warn "도메인 IP($ip)와 이 PC 공인 IP($pub)가 다릅니다"; }
  if curl -fsS -m 8 -o /dev/null "http://$DOMAIN:$FRONTEND_PORT/" 2>/dev/null; then c_ok "http://$DOMAIN:$FRONTEND_PORT/ 접속 정상"
  else c_warn "http://$DOMAIN:$FRONTEND_PORT/ 접속 실패. 같은 공유기 안에서는 정상이어도 실패할 수 있습니다. 외부 네트워크(모바일 데이터)에서 확인하고, 공유기에서 TCP $FRONTEND_PORT 를 $(ipconfig getifaddr en0 2>/dev/null || echo '이 PC')로 포트포워딩했는지 확인하세요"; fi
  echo
  echo "접속 주소: http://$DOMAIN:$FRONTEND_PORT/   (API는 같은 주소의 /api/v1/ 로 프록시)"
  echo "백엔드 직접: http://$DOMAIN:$BACKEND_PORT/health"
  return $bad
}

do_logs() {
  case "${EXTRA:-}" in
    backend) tail -n 60 "$LOG_DIR/backend.log" ;;
    frontend) tail -n 60 "$LOG_DIR/frontend.log" ;;
    *) echo "--- backend ---"; tail -n 30 "$LOG_DIR/backend.log" 2>/dev/null; echo "--- frontend ---"; tail -n 30 "$LOG_DIR/frontend.log" 2>/dev/null ;;
  esac
}

do_seed() {
  ensure_deps "$BACKEND_DIR"
  (cd "$BACKEND_DIR" && npx tsx src/db/seed.ts --allow-team-db ${EXTRA:+"$EXTRA"})
}

case "$CMD" in
  start) do_start ;;
  stop) do_stop ;;
  restart) do_restart ;;
  status|check) do_status ;;
  logs) do_logs ;;
  seed) do_seed ;;
  *) sed -n '2,16p' "$0" | sed 's/^# \{0,1\}//'; exit 2 ;;
esac
