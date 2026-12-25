import { parseRetryAfter } from './source-error.js';

// Local conservative ceilings, NOT provider-published limits. Existing capture
// cadence and batch counts are unchanged. Only the scheduled flows opt in.
export const SCHEDULED_PROVIDER_LIMITS=Object.freeze({official:100,xlabs:80});
const iso=n=>new Date(n).toISOString();
function blocked(code,retryAfterMs) {
  const error=new Error(code==='SOURCE_ACCESS_DENIED'?'scheduled provider access paused':'scheduled provider request deferred');
  error.code=code;error.retryAfterMs=retryAfterMs;return error;
}
export function guardedScheduledFetch(env,provider,fetchImpl=fetch) {
  if(env?.SCHEDULED_PROVIDER_GUARD!==true) return fetchImpl;
  if(!Object.hasOwn(SCHEDULED_PROVIDER_LIMITS,provider)) throw new Error('unknown scheduled provider');
  return async (url,options)=>{
    const now=Date.now(), stamp=iso(now),day=stamp.slice(0,10),token=crypto.randomUUID();
    const claimed=await env.DB.prepare(`INSERT INTO scheduled_provider_guard(provider,day,requests,lease_token,lease_until)
      VALUES(?,?,1,?,?) ON CONFLICT(provider) DO UPDATE SET
        day=excluded.day,requests=CASE WHEN scheduled_provider_guard.day=excluded.day THEN scheduled_provider_guard.requests+1 ELSE 1 END,
        lease_token=excluded.lease_token,lease_until=excluded.lease_until
      WHERE (scheduled_provider_guard.day<>excluded.day OR scheduled_provider_guard.requests<?)
      AND (scheduled_provider_guard.cooldown_until IS NULL OR scheduled_provider_guard.cooldown_until<=?)
      AND (scheduled_provider_guard.lease_until IS NULL OR scheduled_provider_guard.lease_until<=?)`)
      .bind(provider,day,token,iso(now+120_000),SCHEDULED_PROVIDER_LIMITS[provider],stamp,stamp).run();
    if(Number(claimed.meta?.changes)!==1) {
      const state=await env.DB.prepare('SELECT day,requests,cooldown_until,lease_until FROM scheduled_provider_guard WHERE provider=?').bind(provider).first();
      const until=Math.max(Date.parse(state?.cooldown_until||'')||0,Date.parse(state?.lease_until||'')||0,
        state?.day===day&&state.requests>=SCHEDULED_PROVIDER_LIMITS[provider]?Date.parse(day+'T00:00:00Z')+86_400_000:0);
      throw blocked('SOURCE_RATE_LIMITED',Math.max(60_000,until-now));
    }
    let cooldown=null;
    try {
      const response=await fetchImpl(url,options);
      if(response.status===429) cooldown=iso(Date.now()+Math.max(60_000,parseRetryAfter(response.headers?.get?.('retry-after'))??15*60_000));
      if(response.status===403) cooldown=iso(Date.now()+24*60*60_000);
      return response;
    } finally {
      await env.DB.prepare(`UPDATE scheduled_provider_guard SET lease_token=NULL,lease_until=NULL,
        cooldown_until=CASE WHEN ? IS NOT NULL AND (cooldown_until IS NULL OR cooldown_until<?) THEN ? ELSE cooldown_until END
        WHERE provider=? AND lease_token=?`).bind(cooldown,cooldown,cooldown,provider,token).run();
    }
  };
}
