// 把 CloudBase 环境的套餐资源点用量拉下来，写成站点上的 /status/cloudbase.json，
// App 的「站点设置 → 云服务卡」读这个文件显示额度、消耗和停服原因。
//
// 两种运行方式：
//   1) GitHub Actions：读 TCB_SECRET_ID / TCB_SECRET_KEY，直接调腾讯云接口；
//   2) 本地调试：--from <usage.json> <detail.json>，喂两份已保存的接口返回。
// 没有密钥时静默跳过（退出码 0），不会破坏站点。

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const ENV_ID = process.env.TCB_ENV || 'blog-comments-d2gksh59ma1ca2251';
const REGION = process.env.TCB_REGION || 'ap-shanghai';
const HOST = 'tcb.tencentcloudapi.com';
const VERSION = '2018-06-08';
const OUT = path.resolve('source/status/cloudbase.json');

const MODULE_LABEL = {
  PostgreSQL: 'PostgreSQL 数据库',
  CBF: '云函数 CBF',
  SCF: '云函数',
  FLEXDB: '文档型数据库',
  TDSQL: 'MySQL 数据库',
  Gateway: '接口调用',
  CLS: '日志',
  COS: '云存储',
  HOSTING: '静态网站托管',
  AI: '大模型',
  Token: '大模型 tokens',
  EO: '边缘加速',
  Storage: '云存储',
  Other: '其他',
};

function hmac(key, msg) {
  return crypto.createHmac('sha256', key).update(msg, 'utf8').digest();
}

function sha256hex(msg) {
  return crypto.createHash('sha256').update(msg, 'utf8').digest('hex');
}

/** 腾讯云 TC3-HMAC-SHA256 签名，只用标准库，避免 Action 里装 SDK。 */
async function call(action, payload) {
  const secretId = process.env.TCB_SECRET_ID;
  const secretKey = process.env.TCB_SECRET_KEY;
  const body = JSON.stringify(payload);
  const ts = Math.floor(Date.now() / 1000);
  const date = new Date(ts * 1000).toISOString().slice(0, 10);
  const service = 'tcb';
  const signedHeaders = 'content-type;host;x-tc-action';
  const canonicalRequest = [
    'POST',
    '/',
    '',
    `content-type:application/json; charset=utf-8\nhost:${HOST}\nx-tc-action:${action.toLowerCase()}\n`,
    signedHeaders,
    sha256hex(body),
  ].join('\n');
  const scope = `${date}/${service}/tc3_request`;
  const stringToSign = [
    'TC3-HMAC-SHA256',
    String(ts),
    scope,
    sha256hex(canonicalRequest),
  ].join('\n');
  const kDate = hmac('TC3' + secretKey, date);
  const kService = hmac(kDate, service);
  const kSigning = hmac(kService, 'tc3_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');
  const authorization =
    `TC3-HMAC-SHA256 Credential=${secretId}/${scope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const resp = await fetch(`https://${HOST}`, {
    method: 'POST',
    headers: {
      Authorization: authorization,
      'Content-Type': 'application/json; charset=utf-8',
      Host: HOST,
      'X-TC-Action': action,
      'X-TC-Version': VERSION,
      'X-TC-Timestamp': String(ts),
      'X-TC-Region': REGION,
    },
    body,
  });
  const text = await resp.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch (e) {
    throw new Error(`${action} 返回不是 JSON：${text.slice(0, 200)}`);
  }
  const r = json.Response || {};
  if (r.Error) throw new Error(`${action} 失败：${r.Error.Code} ${r.Error.Message}`);
  return r;
}

function ymd(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** 计费周期：开通当天起，按月滚动（体验版就是一个自然月）。 */
function cycleOf(createTime) {
  const d = new Date((createTime || '').replace(' ', 'T') + '+08:00');
  const base = isNaN(d.getTime()) ? new Date() : d;
  const start = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  const end = new Date(base.getFullYear(), base.getMonth() + 1, base.getDate() - 1);
  return { start: ymd(start), end: ymd(end) };
}

function humanBytes(n) {
  if (n >= 1024 * 1024 * 1024) return (n / 1024 / 1024 / 1024).toFixed(1) + ' GB';
  if (n >= 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' MB';
  if (n >= 1024) return (n / 1024).toFixed(1) + ' KB';
  return Math.round(n) + ' B';
}

function metricText(md, module) {
  const v = Number(md.Value || 0);
  const unit = md.Unit || '';
  if (!v) return '';
  if (unit === 'Byte') return humanBytes(v);
  if (unit === '核秒') {
    // PostgreSQL 按核算钱，换成核时更好懂；云函数的 CU 保持原单位
    return module === 'PostgreSQL'
      ? (v / 3600).toFixed(2) + ' 核时'
      : Math.round(v).toLocaleString('en-US') + ' 核秒';
  }
  if (unit === '次') return Math.round(v).toLocaleString('en-US') + ' 次';
  if (unit === 'KB') return humanBytes(v * 1024);
  return `${Math.round(v * 100) / 100} ${unit}`;
}

function build({ summary, detail }) {
  const quota = Number(summary.DeductValue || 0);
  const used = Math.round(Number(summary.OriginCredits || 0) * 100) / 100;
  const over = Math.max(0, Math.round((used - quota) * 100) / 100);

  const items = [];
  for (const u of detail.Usages || []) {
    const pts = Math.round(Number(u.OriginCredits || 0) * 100) / 100;
    if (pts <= 0) continue;
    const parts = (u.MetricUsageDetail || [])
      .filter((m) => Number(m.Value || 0) > 0)
      .map((m) => metricText(m, u.Module))
      .filter(Boolean)
      .slice(0, 2);
    items.push({
      name: MODULE_LABEL[u.Module] || u.Module,
      points: pts,
      usage: parts.join(' · '),
    });
  }
  items.sort((a, b) => b.points - a.points);

  return {
    updated: Date.now(),
    env: ENV_ID,
    quota,
    used,
    over,
    items: items.slice(0, 4),
    // 后端能不能用，由 App 实时探活覆盖；这里给的是额度层面的结论
    state: quota > 0 && used >= quota ? 'suspended' : 'ok',
  };
}

async function main() {
  const fromIdx = process.argv.indexOf('--from');
  let summary;
  let detail;
  let bill = null;

  if (fromIdx > 0) {
    const unwrap = (p) => {
      const j = JSON.parse(fs.readFileSync(p, 'utf8'));
      return j.data || j.Response || j;
    };
    summary = unwrap(process.argv[fromIdx + 1]);
    detail = unwrap(process.argv[fromIdx + 2]);
  } else {
    if (!process.env.TCB_SECRET_ID || !process.env.TCB_SECRET_KEY) {
      console.log('没有 TCB_SECRET_ID / TCB_SECRET_KEY，跳过用量刷新（保留上一份 JSON）');
      return;
    }
    bill = await call('DescribeBillingInfo', { EnvId: ENV_ID });
    const info = (bill.EnvBillingInfoList || [])[0] || {};
    const cycle = cycleOf(info.CreateTime);
    summary = await call('DescribeCreditsUsage', {
      EnvId: ENV_ID,
      StartDate: cycle.start,
      EndDate: cycle.end,
    });
    detail = await call('DescribeCreditsUsageDetail', {
      EnvId: ENV_ID,
      StartDate: cycle.start,
      EndDate: cycle.end,
      NeedUsageDetails: true,
    });
  }

  const out = build({ summary, detail });
  if (bill) {
    const info = (bill.EnvBillingInfoList || [])[0] || {};
    const cycle = cycleOf(info.CreateTime);
    out.cycleStart = cycle.start;
    out.cycleEnd = cycle.end;
    out.package = info.PackageName || '';
    out.expire = (info.ExpireTime || '').slice(0, 10);
  } else {
    // 本地从接口快照生成时，周期直接由环境变量补
    out.cycleStart = process.env.TCB_CYCLE_START || '';
    out.cycleEnd = process.env.TCB_CYCLE_END || '';
    out.package = process.env.TCB_PACKAGE || '体验版';
    out.expire = process.env.TCB_EXPIRE || '';
  }
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(out, null, 2) + '\n');
  console.log('写出', OUT);
  console.log(JSON.stringify(out, null, 2));
}

main().catch((e) => {
  console.error(e.message || e);
  process.exit(1);
});
