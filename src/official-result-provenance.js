// Callers provide internal SQL aliases/expressions, never request values.
// A result is verified only for its exact official race or containing round.
export function verifiedOfficialRaceResultSql({ resultAlias, raceIdSql, roundIdSql }) {
  return `(${resultAlias}.result_status='official' AND EXISTS (
    SELECT 1 FROM source_records verified_result_source
    WHERE verified_result_source.id=${resultAlias}.source_record_id
      AND verified_result_source.source_type='official_provider'
      AND verified_result_source.quality_status='normalized_verified_subset'
      AND verified_result_source.external_id IN (
        'race:'||(${raceIdSql}), 'game:'||(${roundIdSql})
      )
  ))`;
}
