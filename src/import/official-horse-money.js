// horse.money is whole SEK; statistics.earnings* have no verified unit.
// The source's sporting date and capture time are separate: an archived
// race can be retrieved today without being a current horse profile.
export function officialHorseMoney(value) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+$/.test(value.trim()))) return null;
  const amount = Number(value);
  return Number.isSafeInteger(amount) && amount >= 0 ? amount : null;
}

// Internal SQL fragments: aliases are supplied by source code only.
export function officialSourceEventDateSql(alias) {
  return "CASE WHEN substr("+alias+".external_id,1,5)='game:' AND substr("+alias+".external_id,9,1)='_' THEN date(substr("+alias+".external_id,10,10)) WHEN substr("+alias+".external_id,1,5)='race:' THEN date(substr("+alias+".external_id,6,10)) ELSE NULL END";
}

// The canonical balance is a cache, not a pre-race fact. A newer capture
// of the same event can correct a higher balance; no irreversible maximum.
const rankDate = alias => "COALESCE("+officialSourceEventDateSql(alias)+",date("+alias+".fetched_at))";
export const canonicalHorseMoneyUpdateSql = `CASE
  WHEN excluded.career_earnings_sek IS NULL THEN horses.career_earnings_sek
  ELSE COALESCE((
    SELECT CAST(json_extract(no.fields_json,'$.careerEarningsSek') AS INTEGER)
    FROM normalized_observations no
    JOIN source_records sr ON sr.id=no.source_record_id
    JOIN source_records incoming ON incoming.id=?
    WHERE no.entity_type='horse' AND no.entity_id=horses.id
      AND no.quality_status='normalized_verified_subset'
      AND sr.source_type='official_provider' AND sr.quality_status='normalized_verified_subset'
      AND json_type(no.fields_json,'$.careerEarningsSek')='integer'
      AND json_extract(no.fields_json,'$.careerEarningsSek') BETWEEN 0 AND 9007199254740991
      AND (
        ${rankDate('sr')} > ${rankDate('incoming')}
        OR (${rankDate('sr')} = ${rankDate('incoming')}
            AND julianday(sr.fetched_at)>julianday(incoming.fetched_at))
      )
    ORDER BY ${rankDate('sr')} DESC, julianday(sr.fetched_at) DESC,no.id DESC
    LIMIT 1
  ),excluded.career_earnings_sek) END`;
