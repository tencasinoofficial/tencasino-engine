// TEE 증명서 — 엔진 서명 공개키를 Intel TDX 하드웨어 증명서(quote)에 묶는다.
// report_data(앞 32바이트) = SHA-256("tc-engine-key-v1|" + 엔진 공개키 PEM)
// 증명서를 받은 사람은 quote 의 report_data 가 /keys 의 공개키로 계산한 값과 같은지 본다.
// 같으면 "이 서명 키는 측정된(공개된) 그 코드가 TEE 안에서 만든 것"이고, 개인키는 TEE 밖으로 나가지 않는다.
// dstack(Phala Cloud) 게스트 에이전트에 유닉스 소켓으로 묻는다. 외부 패키지 없음.
import { request } from 'node:http';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';

const SOCKETS = ['/var/run/dstack.sock', '/run/dstack.sock', '/var/run/dstack/dstack.sock', '/run/dstack/dstack.sock'];
export const reportDataFor = pubPem => createHash('sha256').update('tc-engine-key-v1|' + pubPem).digest('hex');

function rpc(socketPath, path, payload) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify(payload);
    const req = request({ socketPath, path, method: 'POST', timeout: 30000, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), host: 'dstack' } }, res => {
      const ch = []; res.on('data', c => ch.push(c));
      res.on('end', () => { let o; try { o = JSON.parse(Buffer.concat(ch).toString('utf8')); } catch { return reject(new Error(`dstack ${path}: bad response`)); } if (o && o.error) return reject(new Error(`dstack ${path}: ${o.error}`)); resolve(o); });
    });
    req.on('timeout', () => req.destroy(new Error(`dstack ${path}: timed out`))); req.on('error', reject); req.end(body);
  });
}

// 엔진이 뜰 때 한 번 받는다 — 서명 키는 TEE 데이터 디스크에 있고 바뀌지 않는다.
export async function dstackAttestation(pubPem) {
  const sock = SOCKETS.find(p => existsSync(p)); if (!sock) throw new Error('dstack socket not found — is /var/run/dstack.sock mounted?');
  const reportData = reportDataFor(pubPem);
  const q = await rpc(sock, '/GetQuote', { report_data: reportData });
  let app = {};
  try {
    const info = await rpc(sock, '/Info', {});
    const tcb = typeof info.tcb_info === 'string' ? JSON.parse(info.tcb_info) : (info.tcb_info || {});
    // appCompose = TEE 가 측정한 앱 설정 원문(docker-compose 포함). SHA-256(appCompose) = composeHash — 누구나 다시 계산한다
    app = { appId: info.app_id || null, instanceId: info.instance_id || null, composeHash: tcb.compose_hash || null, appCompose: tcb.app_compose || null };
  } catch { /* 앱 정보는 참고용 — 증명은 quote 가 한다 */ }
  return { type: 'dstack-tdx', reportData, quote: q.quote, eventLog: q.event_log, vmConfig: q.vm_config || null, ...app };
}

// TDX quote(v4) 안 report_data 64바이트 — 헤더 48바이트 + TD 보고서 본문 520바이트 위치
export function quoteReportData(quote) {
  const s = String(quote).replace(/^0x/, ''), buf = Buffer.from(s, /^[0-9a-fA-F]+$/.test(s) ? 'hex' : 'base64');
  if (buf.length < 48 + 520 + 64) throw new Error('quote too short');
  return buf.subarray(48 + 520, 48 + 520 + 64).toString('hex');
}
